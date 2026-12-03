import express, { Router } from 'express';
import { z } from 'zod';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Feedback } from '../models/Feedback.js';
import {
  listProjects,
  getProject,
  createProject,
  deleteProjectRecord,
  listProjectFiles,
} from '../services/projects/projectStore.js';
import {
  ingestUploadedFile,
  deleteUploadedFile,
  cleanupDeletedProject,
} from '../services/projects/projectIngest.js';
import { getProjectSchemaSummary } from '../services/projects/projectSqlTool.js';

const router = Router();

const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name is required').max(80),
  description: z.string().trim().max(240).optional().default(''),
});

const uploadFilesSchema = z.object({
  files: z
    .array(
      z.object({
        filename: z.string().trim().min(1).max(180),
        contentBase64: z.string().min(1),
      }),
    )
    .min(1)
    .max(10),
});

router.get('/', async (_req, res, next) => {
  try {
    const projects = await listProjects();
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    }
    const project = await createProject(parsed.data);
    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

router.delete('/:projectId', async (req, res, next) => {
  try {
    const { projectId } = req.params;
    if (projectId === 'mwi') {
      return res.status(400).json({ error: 'Cannot delete the built-in MWI project.' });
    }
    const existing = await getProject(projectId);
    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const convs = await Conversation.find({ projectId }).select('_id').lean();
    const convIds = convs.map((c) => c._id);
    if (convIds.length > 0) {
      await Promise.all([
        Message.deleteMany({ conversationId: { $in: convIds } }),
        Feedback.deleteMany({ conversationId: { $in: convIds } }),
        Conversation.deleteMany({ _id: { $in: convIds } }),
      ]);
    }

    await cleanupDeletedProject(projectId);
    await deleteProjectRecord(projectId);

    res.json({ ok: true, deletedProjectId: projectId });
  } catch (err) {
    next(err);
  }
});

router.get('/:projectId/files', async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await getProject(projectId);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    const [files, schemaSummary] = await Promise.all([
      listProjectFiles(projectId),
      getProjectSchemaSummary(projectId),
    ]);
    res.json({
      project,
      files,
      hasSqlTables: Boolean(schemaSummary),
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:projectId/files',
  express.json({ limit: '25mb' }),
  async (req, res, next) => {
    try {
      const { projectId } = req.params;
      const project = await getProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Project not found' });
      }

      const parsed = uploadFilesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
      }

      const results = [];
      for (const item of parsed.data.files) {
        const buffer = Buffer.from(item.contentBase64, 'base64');
        const outcome = await ingestUploadedFile({
          projectId,
          filename: item.filename,
          buffer,
        });
        results.push(outcome);
      }

      res.status(201).json({
        ok: true,
        results,
        files: await listProjectFiles(projectId),
      });
    } catch (err) {
      if (err.message?.startsWith('Unsupported file type') || err.message?.startsWith('No extractable')) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  },
);

router.delete('/:projectId/files/:fileId', async (req, res, next) => {
  try {
    const { projectId, fileId } = req.params;
    const deleted = await deleteUploadedFile(projectId, fileId);
    if (!deleted) {
      return res.status(404).json({ error: 'Uploaded file not found' });
    }
    res.json({
      ok: true,
      deletedFileId: fileId,
      files: await listProjectFiles(projectId),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
