import { getEnterpriseDb } from '../../config/sqlite.js';

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;
const MAX_CHAR_BUDGET = 12000;

const FORBIDDEN_SQL_REGEX =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK)\b/i;

const PK_TO_TABLE = [
  ['emp_id', 'employees'],
  ['perm_id', 'role_permissions'],
  ['agency_id', 'agencies'],
  ['strike_id', 'dmca_strikes'],
  ['project_id', 'projects'],
  ['txn_id', 'transactions'],
  ['payout_id', 'payouts'],
  ['override_id', 'fraud_overrides'],
  ['incident_id', 'incidents'],
  ['creator_id', 'creators'],
];

/**
 * Strip single-quoted SQL string literals before keyword/semicolon safety checks.
 */
function stripStringLiterals(sql) {
  return sql.replace(/'(?:''|[^'])*'/g, "''");
}

/**
 * Validate that the SQL statement is a single read-only SELECT or WITH query.
 */
export function validateReadOnlySql(rawSql) {
  if (!rawSql || typeof rawSql !== 'string') {
    return { valid: false, error: 'SQL query must be a non-empty string.' };
  }

  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  if (!trimmed) {
    return { valid: false, error: 'SQL query is empty.' };
  }

  const stripped = stripStringLiterals(trimmed);
  if (stripped.includes(';')) {
    return { valid: false, error: 'Multi-statement SQL queries are not allowed.' };
  }

  if (!/^(SELECT|WITH)\b/i.test(stripped)) {
    return { valid: false, error: 'Only read-only SELECT or WITH queries are permitted.' };
  }

  const forbidden = stripped.match(FORBIDDEN_SQL_REGEX);
  if (forbidden) {
    return {
      valid: false,
      error: `Forbidden SQL keyword "${forbidden[0].toUpperCase()}" in read-only sandbox.`,
    };
  }

  return { valid: true, sql: trimmed };
}

/**
 * Infer [SQL: table:pk] and/or [LOG: file:line] citation tags for a returned SQL row.
 */
function inferRowCitations(row, originalSql) {
  const citations = [];
  const lowerSql = originalSql.toLowerCase();

  // Check if row comes from logs.* with line_number
  if (row.line_number != null) {
    if (row.filename) {
      citations.push(`[LOG: ${row.filename}:${row.line_number}]`);
    } else if (lowerSql.includes('payment_gateway_log')) {
      citations.push(`[LOG: payment_gateway.csv:${row.line_number}]`);
    } else if (lowerSql.includes('gifting_events_log')) {
      citations.push(`[LOG: gifting_events.csv:${row.line_number}]`);
    } else if (lowerSql.includes('cloud_acl_audit_log')) {
      citations.push(`[LOG: cloud_acl_audit.json:${row.line_number}]`);
    }
  }

  for (const [pkCol, defaultTable] of PK_TO_TABLE) {
    if (row[pkCol] == null) continue;
    let table = defaultTable;
    if (pkCol === 'creator_id' && lowerSql.includes('channel_status') && !lowerSql.includes('creators')) {
      table = 'channel_status';
    }
    const tag = `[SQL: ${table}:${row[pkCol]}]`;
    if (!citations.includes(tag)) {
      citations.push(tag);
    }
  }

  return citations;
}

/**
 * Execute a read-only SQL query against mwi_enterprise.db (with `logs` attached).
 * Enforces LIMIT+1 overflow detection and a 12,000-character output cap.
 */
export function queryEnterpriseDb({ sql, limit = DEFAULT_LIMIT, offset = 0 } = {}) {
  const validation = validateReadOnlySql(sql);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      hint: 'Write a single SELECT or WITH query using valid tables from the schema.',
    };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const cleanSql = validation.sql;

  try {
    const db = getEnterpriseDb();
    const wrappedSql = `SELECT * FROM (${cleanSql}) AS _sub LIMIT ? OFFSET ?`;
    const rawRows = db.prepare(wrappedSql).all(safeLimit + 1, safeOffset);

    let overflowed = rawRows.length > safeLimit;
    let candidateRows = overflowed ? rawRows.slice(0, safeLimit) : rawRows;

    const stampedRows = [];
    let charCount = 0;

    for (const row of candidateRows) {
      const citations = inferRowCitations(row, cleanSql);
      const stamped = citations.length > 0 ? { _citations: citations, ...row } : row;
      const serializedLen = JSON.stringify(stamped).length;

      if (stampedRows.length > 0 && charCount + serializedLen > MAX_CHAR_BUDGET) {
        overflowed = true;
        break;
      }

      stampedRows.push(stamped);
      charCount += serializedLen;
    }

    let totalMatchingRows = safeOffset + stampedRows.length;
    if (overflowed) {
      const countRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM (${cleanSql}) AS _cnt`)
        .get();
      totalMatchingRows = countRow?.cnt ?? totalMatchingRows;
    }

    return {
      ok: true,
      total_matching_rows: totalMatchingRows,
      returned_count: stampedRows.length,
      offset: safeOffset,
      truncated: overflowed,
      next_offset: overflowed ? safeOffset + stampedRows.length : null,
      rows: stampedRows,
    };
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      hint: 'Check column/table names against the schema (use `logs.` prefix for log/CSV tables) and retry.',
    };
  }
}
