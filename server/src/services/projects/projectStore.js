import crypto from 'node:crypto';
import { connectMongo } from '../../config/mongo.js';
import { Project } from '../../models/Project.js';
import { ProjectFile } from '../../models/ProjectFile.js';

async function ensureDefaultMwiProject() {
  await connectMongo();
  const existing = await Project.findOne({ id: 'mwi' }).lean();
  if (!existing) {
    await Project.create({
      id: 'mwi',
      name: 'MWI Enterprise Investigation',
      description: 'Built-in MWI Enterprise dataset (PDFs, Slack, Emails, Logs & SQLite) plus uploaded files',
      is_default: true,
      created_at: new Date().toISOString(),
    });
  }
}

export async function listProjects() {
  await ensureDefaultMwiProject();
  const [projects, counts] = await Promise.all([
    Project.find().sort({ is_default: -1, created_at: 1 }).lean(),
    ProjectFile.aggregate([
      { $group: { _id: '$project_id', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((c) => [c._id, c.count]));
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description || '',
    is_default: Boolean(p.is_default),
    created_at: p.created_at,
    uploaded_file_count: countMap.get(p.id) || 0,
  }));
}

export async function getProject(projectId) {
  await ensureDefaultMwiProject();
  const row = await Project.findOne({ id: projectId }).lean();
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    is_default: Boolean(row.is_default),
    created_at: row.created_at,
  };
}

export async function createProject({ name, description = '' }) {
  await ensureDefaultMwiProject();
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = crypto.randomBytes(3).toString('hex');
  const id = `${slug || 'project'}-${suffix}`;
  const createdAt = new Date().toISOString();

  await Project.create({
    id,
    name: name.trim(),
    description: description.trim(),
    is_default: false,
    created_at: createdAt,
  });

  return getProject(id);
}

export async function deleteProjectRecord(projectId) {
  if (projectId === 'mwi') {
    throw new Error('Cannot delete the built-in MWI project.');
  }
  await connectMongo();
  const res = await Project.deleteOne({ id: projectId, is_default: false });
  return res.deletedCount > 0;
}

export async function listProjectFiles(projectId) {
  await connectMongo();
  return ProjectFile.find({ project_id: projectId })
    .select('-csv_content -_id -__v')
    .sort({ created_at: -1 })
    .lean();
}

export async function getProjectFile(projectId, fileId) {
  await connectMongo();
  return ProjectFile.findOne({ id: fileId, project_id: projectId })
    .select('-csv_content -_id -__v')
    .lean();
}

export async function findProjectFileByName(projectId, filename) {
  await connectMongo();
  return ProjectFile.findOne({ project_id: projectId, filename })
    .select('-csv_content -_id -__v')
    .lean();
}
