import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { parse as parseCsv } from 'csv-parse/sync';
import { env } from '../../config/env.js';
import { connectMongo } from '../../config/mongo.js';
import { ProjectFile } from '../../models/ProjectFile.js';
import { validateReadOnlySql } from '../tools/sqlTool.js';

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;
const MAX_CHAR_BUDGET = 12000;

export function getProjectTablesDbPath(projectId) {
  const safe = String(projectId || 'mwi').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(env.DATA_STORE_DIR, 'projects', safe, 'tables.db');
}

export function openProjectTablesDb(projectId, { create = false } = {}) {
  const dbPath = getProjectTablesDbPath(projectId);
  if (!create && !fs.existsSync(dbPath)) {
    return null;
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return new Database(dbPath);
}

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

/**
 * Import a CSV string into project's local tables.db and return { tableName, columns, records }.
 */
export function populateCsvTableInDb(projectId, filename, csvText) {
  const records = parseCsv(csvText, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  if (!records || records.length === 0) {
    return { tableName: '', columns: [], records: [] };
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

  return { tableName, columns, records };
}

/**
 * Hydrate local tables.db from MongoDB ProjectFile csv_content if the container disk was reset.
 */
export async function ensureProjectTablesDb(projectId) {
  const dbPath = getProjectTablesDbPath(projectId);
  if (fs.existsSync(dbPath)) return true;

  await connectMongo();
  const csvFiles = await ProjectFile.find({
    project_id: projectId,
    ext: '.csv',
    csv_content: { $ne: '' },
  }).lean();

  if (csvFiles.length === 0) return false;
  for (const f of csvFiles) {
    populateCsvTableInDb(projectId, f.filename, f.csv_content);
  }
  return fs.existsSync(dbPath);
}

/**
 * Dynamically inspect tables, columns, sample rows, and low-cardinality distinct values
 * for a project's uploaded CSV/tabular SQLite database.
 */
export async function getProjectSchemaSummary(projectId) {
  await ensureProjectTablesDb(projectId);
  const db = openProjectTablesDb(projectId, { create: false });
  if (!db) return null;

  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((r) => r.name);

    if (tables.length === 0) return null;

    const sections = [];
    for (const table of tables) {
      const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
      const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${table}"`).get();
      const sampleRows = db.prepare(`SELECT * FROM "${table}" LIMIT 3`).all();

      const colLines = cols.map((col) => {
        let extra = '';
        if (col.type === 'TEXT') {
          try {
            const distinct = db
              .prepare(
                `SELECT DISTINCT "${col.name}" AS val FROM "${table}" WHERE "${col.name}" IS NOT NULL AND "${col.name}" != '' LIMIT 9`,
              )
              .all()
              .map((r) => r.val);
            if (distinct.length > 0 && distinct.length <= 8) {
              extra = ` (values: ${distinct.map((v) => JSON.stringify(v)).join(', ')})`;
            }
          } catch {
            // Ignore distinct lookup errors
          }
        }
        return `  - ${col.name}: ${col.type || 'TEXT'}${extra}`;
      });

      sections.push(
        `Table "${table}" (${countRow?.cnt ?? 0} rows):\n${colLines.join('\n')}\nSample rows:\n${JSON.stringify(sampleRows, null, 2)}`,
      );
    }

    return sections.join('\n\n');
  } finally {
    db.close();
  }
}

/**
 * Execute a read-only SELECT/WITH query against a custom project's uploaded tables.db.
 */
export async function queryProjectDb(projectId, { sql, limit = DEFAULT_LIMIT, offset = 0 } = {}) {
  const validation = validateReadOnlySql(sql);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      hint: 'Write a single SELECT or WITH query using valid table and column names from the project schema.',
    };
  }

  await ensureProjectTablesDb(projectId);
  const dbPath = getProjectTablesDbPath(projectId);
  if (!fs.existsSync(dbPath)) {
    return {
      ok: false,
      error: 'No tabular/CSV datasets have been uploaded to this project yet.',
    };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const cleanSql = validation.sql;

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  db.pragma('query_only = ON');

  try {
    const wrappedSql = `SELECT * FROM (${cleanSql}) AS _sub LIMIT ? OFFSET ?`;
    const rawRows = db.prepare(wrappedSql).all(safeLimit + 1, safeOffset);

    const hasMore = rawRows.length > safeLimit;
    const rows = hasMore ? rawRows.slice(0, safeLimit) : rawRows;

    const tableMatch = cleanSql.match(/\bFROM\s+["'`]?([a-zA-Z0-9_]+)["'`]?/i);
    const primaryTable = tableMatch?.[1] || 'table';

    const annotatedRows = [];
    let charCount = 0;
    let truncatedByBudget = false;

    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx];
      const rowKey = row.id ?? row.row_id ?? safeOffset + idx + 1;
      const citationTag = `[SQL: ${primaryTable}:row_${rowKey}]`;
      const enriched = { ...row, _citation_tags: [citationTag] };
      const serialized = JSON.stringify(enriched);
      if (charCount + serialized.length > MAX_CHAR_BUDGET && annotatedRows.length > 0) {
        truncatedByBudget = true;
        break;
      }
      annotatedRows.push(enriched);
      charCount += serialized.length;
    }

    return {
      ok: true,
      rowCount: annotatedRows.length,
      hasMore: hasMore || truncatedByBudget,
      rows: annotatedRows,
    };
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      schemaHint: (await getProjectSchemaSummary(projectId))?.slice(0, 1500) || '',
    };
  } finally {
    db.close();
  }
}
