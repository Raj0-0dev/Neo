import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../config/env.js';
import { getAnalyticsDb } from '../../config/sqlite.js';
import { buildSafeFtsQuery } from '../retrieval/hybridSearch.js';

export const VALID_LOG_FILENAMES = [
  'auth_access.log',
  'moderation_audit.log',
  'rtmp_ingest.log',
  'cloud_acl_audit.json',
  'gifting_events.csv',
  'payment_gateway.csv',
];

const SYSTEM_LOG_FILES = new Set([
  'auth_access.log',
  'moderation_audit.log',
  'rtmp_ingest.log',
]);

/**
 * Search structured and FTS5 log tables while preserving exact 1-indexed line_number citations.
 */
export function searchLogs({
  filename = null,
  query = null,
  emp_id = null,
  creator_id = null,
  ip = null,
  status = null,
  action_or_event = null,
  start_date = null,
  end_date = null,
  limit = 25,
} = {}) {
  if (filename && !VALID_LOG_FILENAMES.includes(filename)) {
    return {
      ok: false,
      error: `Invalid log filename "${filename}". Must be one of: ${VALID_LOG_FILENAMES.join(', ')}`,
    };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const db = getAnalyticsDb();

  // Route 1: Specific CSV / JSONL log table
  if (filename === 'cloud_acl_audit.json') {
    const where = [];
    const params = [];
    if (emp_id) { where.push('emp_id = ?'); params.push(emp_id); }
    if (ip) { where.push('actor_ip = ?'); params.push(ip); }
    if (status) { where.push('status = ?'); params.push(status); }
    if (action_or_event) { where.push('action = ?'); params.push(action_or_event); }
    if (start_date) { where.push('timestamp_utc >= ?'); params.push(start_date); }
    if (end_date) { where.push('timestamp_utc <= ?'); params.push(end_date); }
    if (query) {
      where.push('(details LIKE ? OR resource LIKE ?)');
      params.push(`%${query}%`, `%${query}%`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM cloud_acl_audit_log ${whereSql} ORDER BY line_number ASC LIMIT ?`)
      .all(...params, safeLimit + 1);

    const truncated = rows.length > safeLimit;
    const hits = (truncated ? rows.slice(0, safeLimit) : rows).map((r) => ({
      citation: `[LOG: cloud_acl_audit.json:${r.line_number}]`,
      filename: 'cloud_acl_audit.json',
      ...r,
    }));

    return { ok: true, returned_count: hits.length, truncated, hits };
  }

  if (filename === 'gifting_events.csv') {
    const where = [];
    const params = [];
    if (creator_id) { where.push('creator_id = ?'); params.push(creator_id); }
    if (ip) { where.push('viewer_ip = ?'); params.push(ip); }
    if (action_or_event) { where.push('item_type = ?'); params.push(action_or_event); }
    if (start_date) { where.push('timestamp_utc >= ?'); params.push(start_date); }
    if (end_date) { where.push('timestamp_utc <= ?'); params.push(end_date); }
    if (query) {
      where.push('(viewer_id LIKE ? OR creator_id LIKE ? OR viewer_ip LIKE ?)');
      params.push(`%${query}%`, `%${query}%`, `%${query}%`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM gifting_events_log ${whereSql} ORDER BY line_number ASC LIMIT ?`)
      .all(...params, safeLimit + 1);

    const truncated = rows.length > safeLimit;
    const hits = (truncated ? rows.slice(0, safeLimit) : rows).map((r) => ({
      citation: `[LOG: gifting_events.csv:${r.line_number}]`,
      filename: 'gifting_events.csv',
      ...r,
    }));

    return { ok: true, returned_count: hits.length, truncated, hits };
  }

  if (filename === 'payment_gateway.csv') {
    const where = [];
    const params = [];
    if (status) { where.push('status = ?'); params.push(status); }
    if (action_or_event) { where.push('event_type = ?'); params.push(action_or_event); }
    if (start_date) { where.push('timestamp_utc >= ?'); params.push(start_date); }
    if (end_date) { where.push('timestamp_utc <= ?'); params.push(end_date); }
    if (query) {
      where.push('(txn_id LIKE ? OR gateway_ref LIKE ? OR error_code LIKE ?)');
      params.push(`%${query}%`, `%${query}%`, `%${query}%`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM payment_gateway_log ${whereSql} ORDER BY line_number ASC LIMIT ?`)
      .all(...params, safeLimit + 1);

    const truncated = rows.length > safeLimit;
    const hits = (truncated ? rows.slice(0, safeLimit) : rows).map((r) => ({
      citation: `[LOG: payment_gateway.csv:${r.line_number}]`,
      filename: 'payment_gateway.csv',
      ...r,
    }));

    return { ok: true, returned_count: hits.length, truncated, hits };
  }

  // Route 2: System logs (.log files or cross-file search)
  const where = [];
  const params = [];
  let joinClause = '';

  const ftsExpr = query ? buildSafeFtsQuery(query) : '';
  if (ftsExpr) {
    joinClause = 'JOIN system_logs_fts ON system_logs.id = system_logs_fts.rowid';
    where.push('system_logs_fts MATCH ?');
    params.push(ftsExpr);
  }
  if (filename && SYSTEM_LOG_FILES.has(filename)) {
    where.push('system_logs.filename = ?');
    params.push(filename);
  }
  if (emp_id) { where.push('system_logs.emp_id = ?'); params.push(emp_id); }
  if (creator_id) { where.push('system_logs.creator_id = ?'); params.push(creator_id); }
  if (ip) { where.push('system_logs.ip = ?'); params.push(ip); }
  if (status) { where.push('system_logs.status = ?'); params.push(status); }
  if (action_or_event) { where.push('system_logs.event_or_action = ?'); params.push(action_or_event); }
  if (start_date) { where.push('system_logs.timestamp_utc >= ?'); params.push(start_date); }
  if (end_date) { where.push('system_logs.timestamp_utc <= ?'); params.push(end_date); }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT system_logs.* FROM system_logs ${joinClause} ${whereSql} ORDER BY system_logs.timestamp_utc ASC, system_logs.line_number ASC LIMIT ?`,
    )
    .all(...params, safeLimit + 1);

  const truncated = rows.length > safeLimit;
  const hits = (truncated ? rows.slice(0, safeLimit) : rows).map((r) => ({
    citation: `[LOG: ${r.filename}:${r.line_number}]`,
    filename: r.filename,
    line_number: r.line_number,
    timestamp_utc: r.timestamp_utc,
    level: r.level,
    emp_id: r.emp_id,
    creator_id: r.creator_id,
    ip: r.ip,
    event_or_action: r.event_or_action,
    status: r.status,
    raw_line: r.raw_line,
  }));

  return { ok: true, returned_count: hits.length, truncated, hits };
}

/**
 * Return ±window surrounding lines around a specific 1-indexed line_number in a log/CSV/JSONL file.
 */
export function getLogContext({ filename, line_number, window = 10 } = {}) {
  if (!VALID_LOG_FILENAMES.includes(filename)) {
    return {
      ok: false,
      error: `Invalid log filename "${filename}". Must be one of: ${VALID_LOG_FILENAMES.join(', ')}`,
    };
  }

  const targetLine = Number(line_number);
  if (!Number.isInteger(targetLine) || targetLine < 1) {
    return { ok: false, error: 'line_number must be a positive integer (1-indexed).' };
  }

  const safeWindow = Math.min(Math.max(Number(window) || 10, 1), 50);
  const filePath = path.join(env.DATASET_DIR, 'logs', filename);
  const allLines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

  const startLine = Math.max(1, targetLine - safeWindow);
  const endLine = Math.min(allLines.length, targetLine + safeWindow);

  const lines = [];
  for (let ln = startLine; ln <= endLine; ln += 1) {
    const text = allLines[ln - 1];
    if (ln === allLines.length && text === '') continue;
    lines.push({
      line_number: ln,
      is_target: ln === targetLine,
      citation: `[LOG: ${filename}:${ln}]`,
      text,
    });
  }

  return {
    ok: true,
    filename,
    target_line: targetLine,
    start_line: startLine,
    end_line: endLine,
    lines,
  };
}
