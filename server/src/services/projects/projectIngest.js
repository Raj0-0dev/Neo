import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { reconstructPdfPageText } from '../../ingest/parseDocs.js';
import {
  makeChunk,
  slugifySection,
  splitMarkdownTableAware,
} from '../../ingest/chunkUtils.js';
import { connectMongo } from '../../config/mongo.js';
import { ProjectFile } from '../../models/ProjectFile.js';
import { embedTexts } from '../retrieval/embedder.js';
import {
  upsertProjectVectors,
  deleteProjectFileVectors,
  dropProjectVectors,
} from '../retrieval/vectorStore.js';
import {
  getProject,
  findProjectFileByName,
  getProjectFile,
} from './projectStore.js';
import {
  openProjectTablesDb,
  getProjectTablesDbPath,
  populateCsvTableInDb,
} from './projectSqlTool.js';

const SUPPORTED_EXTS = new Set(['.pdf', '.docx', '.md', '.txt', '.log', '.json', '.csv']);

async function parsePdfBuffer(buffer, filename, projectId) {
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({ data, verbosity: 0 });
  const pdf = await loadingTask.promise;
  const chunks = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = reconstructPdfPageText(textContent);
    if (!pageText.trim()) continue;

    const pieces = splitMarkdownTableAware(pageText, 2400);
    pieces.forEach((piece, idx) => {
      const partSuffix = pieces.length > 1 ? `-part-${idx + 1}` : '';
      const contentText = typeof piece === 'string' ? piece : piece.content;
      const sectionLabel =
        typeof piece === 'object' && piece.heading && piece.heading !== 'Overview'
          ? `Page ${pageNum} - ${piece.heading}`
          : `Page ${pageNum}`;
      chunks.push(
        makeChunk({
          chunkId: `${projectId}::doc:${filename}#p${pageNum}${partSuffix}`,
          sourceType: 'document',
          filename,
          citationTag: `[DOC: ${filename}#p${pageNum}]`,
          title: filename,
          section: sectionLabel,
          body: contentText,
        }),
      );
    });
  }

  return chunks;
}

async function parseDocxBuffer(buffer, filename, projectId) {
  const result = await mammoth.extractRawText({ buffer });
  const text = (result.value || '').trim();
  if (!text) return [];

  const pieces = splitMarkdownTableAware(text, 2400);
  return pieces.map((piece, idx) => {
    const contentText = typeof piece === 'string' ? piece : piece.content;
    const section =
      typeof piece === 'object' && piece.heading && piece.heading !== 'Overview'
        ? piece.heading
        : pieces.length > 1
          ? `Section ${idx + 1}`
          : 'Overview';
    return makeChunk({
      chunkId: `${projectId}::doc:${filename}#${slugifySection(section)}-${idx + 1}`,
      sourceType: 'document',
      filename,
      citationTag: `[DOC: ${filename}#${slugifySection(section)}]`,
      title: filename,
      section,
      body: contentText,
    });
  });
}

function parsePlainTextBuffer(buffer, filename, projectId, ext) {
  const text = buffer.toString('utf8').trim();
  if (!text) return [];

  if (ext === '.log') {
    const lines = text.split(/\r?\n/);
    const chunks = [];
    const windowSize = 35;
    for (let i = 0; i < lines.length; i += windowSize) {
      const slice = lines.slice(i, i + windowSize);
      const startLine = i + 1;
      const endLine = i + slice.length;
      const numbered = slice.map((l, idx) => `L${startLine + idx}: ${l}`).join('\n');
      chunks.push(
        makeChunk({
          chunkId: `${projectId}::log:${filename}:${startLine}-${endLine}`,
          sourceType: 'document',
          filename,
          citationTag: `[LOG: ${filename}:${startLine}]`,
          title: filename,
          section: `Lines ${startLine}-${endLine}`,
          body: numbered,
        }),
      );
    }
    return chunks;
  }

  const pieces = splitMarkdownTableAware(text, 2400);
  return pieces.map((piece, idx) => {
    const contentText = typeof piece === 'string' ? piece : piece.content;
    const section =
      typeof piece === 'object' && piece.heading && piece.heading !== 'Overview'
        ? piece.heading
        : pieces.length > 1
          ? `Part ${idx + 1}`
          : 'Overview';
    return makeChunk({
      chunkId: `${projectId}::doc:${filename}#${slugifySection(section)}-${idx + 1}`,
      sourceType: 'document',
      filename,
      citationTag: `[DOC: ${filename}#${slugifySection(section)}]`,
      title: filename,
      section,
      body: contentText,
    });
  });
}

function importCsvToProjectDbAndChunks(buffer, filename, projectId) {
  const csvText = buffer.toString('utf8');
  const { tableName, columns, records } = populateCsvTableInDb(projectId, filename, csvText);

  if (!records || records.length === 0) {
    return { tableName: '', csvContent: '', chunks: [] };
  }

  const chunks = [];
  const groupSize = 20;
  for (let i = 0; i < records.length; i += groupSize) {
    const slice = records.slice(i, i + groupSize);
    const startRow = i + 1;
    const endRow = i + slice.length;
    const lines = slice.map((row, idx) => {
      const pairs = columns
        .map((c) => `${c.name}=${row[c.raw] ?? ''}`)
        .join(' | ');
      return `row_${startRow + idx}: ${pairs}`;
    });
    chunks.push(
      makeChunk({
        chunkId: `${projectId}::csv:${filename}:rows-${startRow}-${endRow}`,
        sourceType: 'document',
        filename,
        citationTag: `[DOC: ${filename}#rows-${startRow}-${endRow}]`,
        title: `${filename} (SQL table: ${tableName})`,
        section: `Rows ${startRow}-${endRow}`,
        body: lines.join('\n'),
      }),
    );
  }

  return { tableName, csvContent: csvText, chunks };
}

/**
 * Delete a single uploaded file's chunks, vectors, and optional CSV SQL table.
 */
export async function deleteUploadedFile(projectId, fileId) {
  const file = await getProjectFile(projectId, fileId);
  if (!file) return false;

  await connectMongo();
  await ProjectFile.deleteOne({ id: fileId, project_id: projectId });

  if (file.table_name) {
    const tablesDb = openProjectTablesDb(projectId, { create: false });
    if (tablesDb) {
      try {
        tablesDb.exec(`DROP TABLE IF EXISTS "${file.table_name}"`);
      } finally {
        tablesDb.close();
      }
    }
  }

  await deleteProjectFileVectors(projectId, file.filename);
  return true;
}

/**
 * Clean up all MongoDB vectors/files and local temp SQLite tables for a deleted custom project.
 */
export async function cleanupDeletedProject(projectId) {
  await connectMongo();
  await ProjectFile.deleteMany({ project_id: projectId });
  await dropProjectVectors(projectId);
  const dbPath = getProjectTablesDbPath(projectId);
  const projectDir = path.dirname(dbPath);
  if (fs.existsSync(projectDir)) {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

/**
 * Parse, chunk, embed, and index an uploaded file into a project (persisted in MongoDB).
 */
export async function ingestUploadedFile({ projectId, filename, buffer }) {
  const project = await getProject(projectId);
  if (!project) {
    throw new Error(`Project "${projectId}" not found.`);
  }

  const safeFilename = path.basename(filename).replace(/[^a-zA-Z0-9._ -]/g, '_');
  const ext = path.extname(safeFilename).toLowerCase();
  if (!SUPPORTED_EXTS.has(ext)) {
    throw new Error(
      `Unsupported file type "${ext}". Supported: ${Array.from(SUPPORTED_EXTS).join(', ')}`,
    );
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = await findProjectFileByName(projectId, safeFilename);
  if (existing && existing.sha256 === sha256) {
    return { status: 'skipped_unchanged', file: existing };
  }
  if (existing) {
    await deleteUploadedFile(projectId, existing.id);
  }

  let chunks = [];
  let tableName = '';
  let csvContent = '';

  if (ext === '.pdf') {
    chunks = await parsePdfBuffer(buffer, safeFilename, projectId);
  } else if (ext === '.docx') {
    chunks = await parseDocxBuffer(buffer, safeFilename, projectId);
  } else if (ext === '.csv') {
    const res = importCsvToProjectDbAndChunks(buffer, safeFilename, projectId);
    tableName = res.tableName;
    csvContent = res.csvContent;
    chunks = res.chunks;
  } else {
    chunks = parsePlainTextBuffer(buffer, safeFilename, projectId, ext);
  }

  if (chunks.length === 0) {
    throw new Error(`No extractable text found in "${safeFilename}".`);
  }

  const vectors = await embedTexts(
    chunks.map((c) => c.text),
    { taskType: 'RETRIEVAL_DOCUMENT', batchSize: 20 },
  );

  const fileId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  await connectMongo();
  await ProjectFile.create({
    id: fileId,
    project_id: projectId,
    filename: safeFilename,
    ext,
    size_bytes: buffer.length,
    sha256,
    chunk_count: chunks.length,
    table_name: tableName,
    csv_content: csvContent,
    created_at: createdAt,
  });

  await upsertProjectVectors(projectId, chunks, vectors, fileId);

  return {
    status: existing ? 'updated' : 'indexed',
    file: await getProjectFile(projectId, fileId),
  };
}
