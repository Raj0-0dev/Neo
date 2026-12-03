import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { env } from '../../config/env.js';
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

/**
 * Dynamically inspect tables, columns, sample rows, and low-cardinality distinct values
 * for a project's uploaded CSV/tabular SQLite database.
 */
export function getProjectSchemaSummary(projectId) {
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
export function queryProjectDb(projectId, { sql, limit = DEFAULT_LIMIT, offset = 0 } = {}) {
  const validation = validateReadOnlySql(sql);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      hint: 'Write a single SELECT or WITH query using valid table and column names from the project schema.',
    };
  }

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
      schemaHint: getProjectSchemaSummary(projectId)?.slice(0, 1500) || '',
    };
  } finally {
    db.close();
  }
}
