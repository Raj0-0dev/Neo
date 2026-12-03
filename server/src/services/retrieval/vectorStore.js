import fs from 'node:fs';
import path from 'node:path';
import * as lancedb from '@lancedb/lancedb';
import { env } from '../../config/env.js';

const TABLE_NAME = 'knowledge_chunks';
const VALID_SOURCE_TYPES = new Set(['document', 'email', 'email_attachment', 'slack']);
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?$/;

let lanceConnection = null;
let cachedTable = null;

async function getLanceConnection() {
  if (lanceConnection) return lanceConnection;
  const lanceDir = path.join(env.DATA_STORE_DIR, 'lancedb');
  fs.mkdirSync(lanceDir, { recursive: true });
  lanceConnection = await lancedb.connect(lanceDir);
  return lanceConnection;
}

async function getKnowledgeTable() {
  if (cachedTable) return cachedTable;
  const db = await getLanceConnection();
  cachedTable = await db.openTable(TABLE_NAME);
  return cachedTable;
}

/**
 * Overwrite the LanceDB knowledge_chunks table with freshly embedded records.
 */
export async function ingestKnowledgeVectors(chunks, vectors) {
  if (chunks.length !== vectors.length) {
    throw new Error(`Vector count (${vectors.length}) does not match chunk count (${chunks.length})`);
  }

  const db = await getLanceConnection();
  const records = chunks.map((c, idx) => ({
    chunk_id: c.chunk_id,
    source_type: c.source_type,
    filename: c.filename,
    citation_tag: c.citation_tag,
    title: c.title || '',
    section: c.section || '',
    timestamp_utc: c.timestamp_utc || '',
    parent_email_id: c.parent_email_id || '',
    entity_ids: (c.entity_ids || []).join(' '),
    text: c.text,
    vector: vectors[idx],
  }));

  cachedTable = await db.createTable(TABLE_NAME, records, { mode: 'overwrite' });
  return records.length;
}

/**
 * Build a validated SQL-style metadata filter for LanceDB queries.
 */
function buildLanceFilter({ sourceType, startDate, endDate }) {
  const clauses = [];
  if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
    clauses.push(`source_type = '${sourceType}'`);
  }
  if (startDate && ISO_DATE_REGEX.test(startDate)) {
    clauses.push(`timestamp_utc >= '${startDate}'`);
  }
  if (endDate && ISO_DATE_REGEX.test(endDate)) {
    clauses.push(`timestamp_utc <= '${endDate}'`);
  }
  return clauses.length > 0 ? clauses.join(' AND ') : null;
}

/**
 * Search LanceDB knowledge_chunks by vector similarity with optional metadata filters.
 */
export async function searchKnowledgeVectors(
  queryVector,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  const table = await getKnowledgeTable();
  let query = table.vectorSearch(queryVector).limit(limit);

  const filterClause = buildLanceFilter({ sourceType, startDate, endDate });
  if (filterClause) {
    query = query.where(filterClause);
  }

  const rows = await query.toArray();
  return rows.map((row, idx) => ({
    chunk_id: row.chunk_id,
    source_type: row.source_type,
    filename: row.filename,
    citation_tag: row.citation_tag,
    title: row.title,
    section: row.section,
    timestamp_utc: row.timestamp_utc,
    parent_email_id: row.parent_email_id,
    entity_ids: row.entity_ids ? row.entity_ids.split(' ').filter(Boolean) : [],
    text: row.text,
    vector_rank: idx + 1,
    vector_distance: row._distance ?? null,
  }));
}

function projectTableName(projectId) {
  const safe = String(projectId || 'mwi').replace(/[^a-zA-Z0-9_]/g, '_');
  return `project_${safe}_chunks`;
}

function toLanceRecords(chunks, vectors) {
  return chunks.map((c, idx) => ({
    chunk_id: c.chunk_id,
    source_type: c.source_type || 'document',
    filename: c.filename,
    citation_tag: c.citation_tag,
    title: c.title || '',
    section: c.section || '',
    timestamp_utc: c.timestamp_utc || '',
    parent_email_id: c.parent_email_id || '',
    entity_ids: (c.entity_ids || []).join(' '),
    text: c.text,
    vector: vectors[idx],
  }));
}

export async function upsertProjectVectors(projectId, chunks, vectors) {
  if (!chunks || chunks.length === 0) return 0;
  if (chunks.length !== vectors.length) {
    throw new Error(`Vector count (${vectors.length}) does not match chunk count (${chunks.length})`);
  }

  const db = await getLanceConnection();
  const tableName = projectTableName(projectId);
  const records = toLanceRecords(chunks, vectors);
  const existingTables = await db.tableNames();

  if (existingTables.includes(tableName)) {
    const table = await db.openTable(tableName);
    await table.add(records);
  } else {
    await db.createTable(tableName, records, { mode: 'overwrite' });
  }
  return records.length;
}

export async function deleteProjectFileVectors(projectId, filename) {
  const db = await getLanceConnection();
  const tableName = projectTableName(projectId);
  const existingTables = await db.tableNames();
  if (!existingTables.includes(tableName)) return;

  const table = await db.openTable(tableName);
  const escaped = String(filename).replace(/'/g, "''");
  await table.delete(`filename = '${escaped}'`);
}

export async function dropProjectVectors(projectId) {
  const db = await getLanceConnection();
  const tableName = projectTableName(projectId);
  const existingTables = await db.tableNames();
  if (existingTables.includes(tableName)) {
    await db.dropTable(tableName);
  }
}

export async function searchProjectVectors(
  projectId,
  queryVector,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  const db = await getLanceConnection();
  const tableName = projectTableName(projectId);
  const existingTables = await db.tableNames();
  if (!existingTables.includes(tableName)) return [];

  const table = await db.openTable(tableName);
  let query = table.vectorSearch(queryVector).limit(limit);

  const filterClause = buildLanceFilter({ sourceType, startDate, endDate });
  if (filterClause) {
    query = query.where(filterClause);
  }

  const rows = await query.toArray();
  return rows.map((row, idx) => ({
    chunk_id: row.chunk_id,
    source_type: row.source_type,
    filename: row.filename,
    citation_tag: row.citation_tag,
    title: row.title,
    section: row.section,
    timestamp_utc: row.timestamp_utc,
    parent_email_id: row.parent_email_id,
    entity_ids: row.entity_ids ? row.entity_ids.split(' ').filter(Boolean) : [],
    text: row.text,
    vector_rank: idx + 1,
    vector_distance: row._distance ?? null,
  }));
}
