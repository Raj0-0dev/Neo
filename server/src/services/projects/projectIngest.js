import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import { parse as parseCsv } from 'csv-parse/sync';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { reconstructPdfPageText } from '../../ingest/parseDocs.js';
import {
  makeChunk,
  slugifySection,
  splitMarkdownTableAware,
} from '../../ingest/chunkUtils.js';
import { embedTexts } from '../retrieval/embedder.js';
import {
  upsertProjectVectors,
  deleteProjectFileVectors,
  dropProjectVectors,
} from '../retrieval/vectorStore.js';
import {
  getProjectsDb,
  getProject,
  findProjectFileByName,
  getProjectFile,
} from './projectStore.js';
import {
  openProjectTablesDb,
  getProjectTablesDbPath,
} from './projectSqlTool.js';

const SUPPORTED_EXTS = new Set(['.pdf', '.docx', '.md', '.txt', '.log', '.json', '.csv']);

function sanitizeIdentifier(raw, fallback = 'col') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^\d/.test(cleaned) ? `c_${cleaned}` : cleaned;
}

function inferSqliteColumnType(values) {
  let hasInt = false;
  let hasFloat = false;
  for (const v of values) {
    if (v === null || v === undefined || String(v).trim() === '') continue;
    const str = String(v).trim();
    if (/^-?\d+$/.test(str)) {
      hasInt = true;
    } else if (/^-?\d+(?:\.\d+)?$/.test(str)) {
      hasFloat = true;
    } else {
      return 'TEXT';
    }
  }
  if (hasFloat) return 'REAL';
  if (hasInt) return 'INTEGER';
  return 'TEXT';
}

function coerceValue(raw, type) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (str === '') return null;
  if (type === 'INTEGER') {
    const n = Number.parseInt(str, 10);
    return Number.isNaN(n) ? null : n;
  }
  if (type === 'REAL') {
    const n = Number.parseFloat(str);
    return Number.isNaN(n) ? null : n;
  }
  return str;
}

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
  const records = parseCsv(csvText, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  if (!records || records.length === 0) {
    return { tableName: '', chunks: [] };
  }

  const baseName = path.basename(filename, path.extname(filename));
  const tableName = sanitizeIdentifier(baseName, 'uploaded_table');
  const rawHeaders = Object.keys(records[0]);
  const usedCols = new Set();
  const columns = rawHeaders.map((h, i) => {
    let col = sanitizeIdentifier(h, `col_${i + 1}`);
    while (usedCols.has(col)) col = `${col}_${i + 1}`;
    usedCols.add(col);
    const sampleVals = records.slice(0, 100).map((r) => r[h]);
    return {
      raw: h,
      name: col,
      type: inferSqliteColumnType(sampleVals),
    };
  });

  const tablesDb = openProjectTablesDb(projectId, { create: true });
  try {
    tablesDb.exec(`DROP TABLE IF EXISTS "${tableName}"`);
    const colDefs = columns.map((c) => `"${c.name}" ${c.type}`).join(', ');
    tablesDb.exec(`CREATE TABLE "${tableName}" (${colDefs})`);

    const placeholders = columns.map(() => '?').join(', ');
    const insertStmt = tablesDb.prepare(
      `INSERT INTO "${tableName}" (${columns.map((c) => `"${c.name}"`).join(', ')}) VALUES (${placeholders})`,
    );

    const insertMany = tablesDb.transaction((rows) => {
      for (const row of rows) {
        insertStmt.run(...columns.map((c) => coerceValue(row[c.raw], c.type)));
      }
    });
    insertMany(records);
  } finally {
    tablesDb.close();
  }

  // Also create compact searchable chunks (grouped 20 rows per chunk) for hybrid search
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

  return { tableName, chunks };
}

/**
 * Delete a single uploaded file's chunks, vectors, and optional CSV SQL table.
 */
export async function deleteUploadedFile(projectId, fileId) {
  const file = getProjectFile(projectId, fileId);
  if (!file) return false;

  const db = getProjectsDb();
  db.prepare('DELETE FROM project_files WHERE id = ? AND project_id = ?').run(fileId, projectId);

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
 * Clean up all LanceDB vectors and SQLite tables for a deleted custom project.
 */
export async function cleanupDeletedProject(projectId) {
  await dropProjectVectors(projectId);
  const dbPath = getProjectTablesDbPath(projectId);
  const projectDir = path.dirname(dbPath);
  if (fs.existsSync(projectDir)) {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

/**
 * Parse, chunk, embed, and index an uploaded file into a project.
 */
export async function ingestUploadedFile({ projectId, filename, buffer }) {
  const project = getProject(projectId);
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
  const existing = findProjectFileByName(projectId, safeFilename);
  if (existing && existing.sha256 === sha256) {
    return { status: 'skipped_unchanged', file: existing };
  }
  if (existing) {
    await deleteUploadedFile(projectId, existing.id);
  }

  let chunks = [];
  let tableName = '';

  if (ext === '.pdf') {
    chunks = await parsePdfBuffer(buffer, safeFilename, projectId);
  } else if (ext === '.docx') {
    chunks = await parseDocxBuffer(buffer, safeFilename, projectId);
  } else if (ext === '.csv') {
    const res = importCsvToProjectDbAndChunks(buffer, safeFilename, projectId);
    tableName = res.tableName;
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
  const db = getProjectsDb();

  const insertAll = db.transaction(() => {
    db.prepare(
      `INSERT INTO project_files (id, project_id, filename, ext, size_bytes, sha256, chunk_count, table_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      fileId,
      projectId,
      safeFilename,
      ext,
      buffer.length,
      sha256,
      chunks.length,
      tableName,
      createdAt,
    );

    const insertChunk = db.prepare(
      `INSERT INTO project_chunks
       (project_id, file_id, chunk_id, source_type, filename, citation_tag, title, section, timestamp_utc, parent_email_id, entity_ids, text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const c of chunks) {
      insertChunk.run(
        projectId,
        fileId,
        c.chunk_id,
        c.source_type || 'document',
        c.filename,
        c.citation_tag,
        c.title || '',
        c.section || '',
        c.timestamp_utc || '',
        c.parent_email_id || '',
        (c.entity_ids || []).join(' '),
        c.text,
      );
    }
  });

  insertAll();
  await upsertProjectVectors(projectId, chunks, vectors);

  return {
    status: existing ? 'updated' : 'indexed',
    file: getProjectFile(projectId, fileId),
  };
}
