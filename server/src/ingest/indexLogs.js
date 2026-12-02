import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { parse } from 'csv-parse/sync';

const TIMESTAMP_REGEX = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s+(.*)$/;
const EMP_REGEX = /\bEMP-\d{3,4}\b/;
const CREATOR_REGEX = /\bCR-\d{3,4}\b/;
const IP_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;

/**
 * Extract structured metadata from a mixed key=value or prose system log line.
 */
function parseSystemLogLine(line) {
  const tsMatch = line.match(TIMESTAMP_REGEX);
  const timestampUtc = tsMatch ? tsMatch[1] : null;
  const rest = tsMatch ? tsMatch[2] : line;

  const levelMatch = rest.match(/^\[(AUTH|AUDIT|INFO|WARN|ERROR)\]/);
  const level = levelMatch ? levelMatch[1] : 'SYSLOG';

  const empMatch =
    rest.match(/\b(?:emp_id|actor)=(EMP-\d{3,4})\b/) || rest.match(EMP_REGEX);
  const empId = empMatch ? empMatch[1] || empMatch[0] : null;

  const creatorMatch =
    rest.match(/\b(?:creator_id|target)=(CR-\d{3,4})\b/) || rest.match(CREATOR_REGEX);
  const creatorId = creatorMatch ? creatorMatch[1] || creatorMatch[0] : null;

  const ipMatch = rest.match(/\bip=((?:\d{1,3}\.){3}\d{1,3})\b/) || rest.match(IP_REGEX);
  const ip = ipMatch ? ipMatch[1] || ipMatch[0] : null;

  const eventMatch = rest.match(/\b(?:event|action|method)=([A-Z0-9_]+)/);
  const eventOrAction = eventMatch ? eventMatch[1] : null;

  const statusMatch = rest.match(/\bstatus=([A-Z0-9_]+)/);
  const status = statusMatch ? statusMatch[1] : null;

  return {
    timestamp_utc: timestampUtc,
    level,
    emp_id: empId,
    creator_id: creatorId,
    ip,
    event_or_action: eventOrAction,
    status,
  };
}

/**
 * Create all tables, indexes, and FTS5 virtual tables in analytics_logs.db.
 */
function initAnalyticsSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    DROP TABLE IF EXISTS gifting_events_log;
    DROP TABLE IF EXISTS payment_gateway_log;
    DROP TABLE IF EXISTS cloud_acl_audit_log;
    DROP TABLE IF EXISTS system_logs_fts;
    DROP TABLE IF EXISTS system_logs;
    DROP TABLE IF EXISTS knowledge_fts;
    DROP TABLE IF EXISTS knowledge_chunks;

    CREATE TABLE gifting_events_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      line_number INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      viewer_id TEXT NOT NULL,
      viewer_created_at TEXT,
      viewer_ip TEXT,
      creator_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      amount_inr REAL NOT NULL
    );

    CREATE TABLE payment_gateway_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      line_number INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      txn_id TEXT NOT NULL,
      gateway_ref TEXT,
      event_type TEXT NOT NULL,
      amount_inr REAL NOT NULL,
      status TEXT NOT NULL,
      error_code TEXT
    );

    CREATE TABLE cloud_acl_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      line_number INTEGER NOT NULL,
      timestamp_utc TEXT NOT NULL,
      actor_ip TEXT,
      resource TEXT,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      details TEXT,
      emp_id TEXT
    );

    CREATE TABLE system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      line_number INTEGER NOT NULL,
      timestamp_utc TEXT,
      level TEXT,
      emp_id TEXT,
      creator_id TEXT,
      ip TEXT,
      event_or_action TEXT,
      status TEXT,
      raw_line TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE system_logs_fts USING fts5(
      filename,
      line_number UNINDEXED,
      timestamp_utc UNINDEXED,
      raw_line,
      content='system_logs',
      content_rowid='id'
    );

    CREATE TABLE knowledge_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chunk_id TEXT UNIQUE NOT NULL,
      source_type TEXT NOT NULL,
      filename TEXT NOT NULL,
      citation_tag TEXT NOT NULL,
      title TEXT,
      section TEXT,
      timestamp_utc TEXT,
      participants TEXT,
      parent_email_id TEXT,
      entity_ids TEXT,
      text TEXT NOT NULL,
      raw_body TEXT
    );

    CREATE VIRTUAL TABLE knowledge_fts USING fts5(
      chunk_id UNINDEXED,
      source_type UNINDEXED,
      filename UNINDEXED,
      citation_tag UNINDEXED,
      entity_ids,
      text,
      content='knowledge_chunks',
      content_rowid='id'
    );
  `);
}

/**
 * Create secondary indexes after bulk insert for fast SQL lookups.
 */
function createAnalyticsIndexes(db) {
  db.exec(`
    CREATE INDEX idx_gifting_creator_ts ON gifting_events_log(creator_id, timestamp_utc);
    CREATE INDEX idx_gifting_ip ON gifting_events_log(viewer_ip);
    CREATE INDEX idx_gifting_line ON gifting_events_log(line_number);

    CREATE INDEX idx_pgw_txn ON payment_gateway_log(txn_id);
    CREATE INDEX idx_pgw_status_err ON payment_gateway_log(status, error_code);
    CREATE INDEX idx_pgw_line ON payment_gateway_log(line_number);

    CREATE INDEX idx_acl_action_status ON cloud_acl_audit_log(action, status);
    CREATE INDEX idx_acl_emp ON cloud_acl_audit_log(emp_id);
    CREATE INDEX idx_acl_ip ON cloud_acl_audit_log(actor_ip);
    CREATE INDEX idx_acl_line ON cloud_acl_audit_log(line_number);

    CREATE INDEX idx_syslog_file_line ON system_logs(filename, line_number);
    CREATE INDEX idx_syslog_emp ON system_logs(emp_id);
    CREATE INDEX idx_syslog_creator ON system_logs(creator_id);
    CREATE INDEX idx_syslog_ip ON system_logs(ip);
    CREATE INDEX idx_syslog_ts ON system_logs(timestamp_utc);

    CREATE INDEX idx_kchunks_type ON knowledge_chunks(source_type);
    CREATE INDEX idx_kchunks_ts ON knowledge_chunks(timestamp_utc);
  `);
}

/**
 * Populate data_store/analytics_logs.db with all 6 log/CSV/JSONL files and FTS5 mirrors.
 */
export function buildAnalyticsAndKnowledgeDb(datasetDir, dataStoreDir, knowledgeChunks = []) {
  fs.mkdirSync(dataStoreDir, { recursive: true });
  const dbPath = path.join(dataStoreDir, 'analytics_logs.db');
  const db = new Database(dbPath);

  initAnalyticsSchema(db);

  const logsDir = path.join(datasetDir, 'logs');
  const stats = {
    gifting_events_csv: 0,
    payment_gateway_csv: 0,
    cloud_acl_audit_json: 0,
    system_logs: {},
    knowledge_chunks: 0,
  };

  // 1. gifting_events.csv (header is line 1, first data row is line 2)
  const giftingRaw = fs.readFileSync(path.join(logsDir, 'gifting_events.csv'), 'utf8');
  const giftingRows = parse(giftingRaw, { columns: true, skip_empty_lines: true });
  const insertGifting = db.prepare(`
    INSERT INTO gifting_events_log
      (line_number, timestamp_utc, viewer_id, viewer_created_at, viewer_ip, creator_id, item_type, amount_inr)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction((rows) => {
    rows.forEach((row, idx) => {
      insertGifting.run(
        idx + 2,
        row.timestamp_utc,
        row.viewer_id,
        row.viewer_created_at || null,
        row.viewer_ip || null,
        row.creator_id,
        row.item_type,
        Number(row.amount_inr),
      );
    });
  })(giftingRows);
  stats.gifting_events_csv = giftingRows.length;

  // 2. payment_gateway.csv (header is line 1, first data row is line 2)
  const pgwRaw = fs.readFileSync(path.join(logsDir, 'payment_gateway.csv'), 'utf8');
  const pgwRows = parse(pgwRaw, { columns: true, skip_empty_lines: true });
  const insertPgw = db.prepare(`
    INSERT INTO payment_gateway_log
      (line_number, timestamp_utc, txn_id, gateway_ref, event_type, amount_inr, status, error_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction((rows) => {
    rows.forEach((row, idx) => {
      insertPgw.run(
        idx + 2,
        row.timestamp_utc,
        row.txn_id,
        row.gateway_ref || null,
        row.event_type,
        Number(row.amount_inr),
        row.status,
        row.error_code || null,
      );
    });
  })(pgwRows);
  stats.payment_gateway_csv = pgwRows.length;

  // 3. cloud_acl_audit.json (NDJSON, 1-indexed line_number)
  const aclLines = fs
    .readFileSync(path.join(logsDir, 'cloud_acl_audit.json'), 'utf8')
    .split(/\r?\n/);
  const insertAcl = db.prepare(`
    INSERT INTO cloud_acl_audit_log
      (line_number, timestamp_utc, actor_ip, resource, action, status, details, emp_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction((lines) => {
    lines.forEach((raw, idx) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const obj = JSON.parse(trimmed);
      const empMatch = (obj.details || '').match(EMP_REGEX);
      insertAcl.run(
        idx + 1,
        obj.timestamp_utc,
        obj.actor_ip || null,
        obj.resource || null,
        obj.action,
        obj.status,
        obj.details || null,
        empMatch ? empMatch[0] : null,
      );
      stats.cloud_acl_audit_json += 1;
    });
  })(aclLines);

  // 4. auth_access.log, moderation_audit.log, rtmp_ingest.log (1-indexed line_number)
  const insertSyslog = db.prepare(`
    INSERT INTO system_logs
      (filename, line_number, timestamp_utc, level, emp_id, creator_id, ip, event_or_action, status, raw_line)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const logFiles = ['auth_access.log', 'moderation_audit.log', 'rtmp_ingest.log'];
  for (const filename of logFiles) {
    const lines = fs
      .readFileSync(path.join(logsDir, filename), 'utf8')
      .split(/\r?\n/);
    let count = 0;
    db.transaction((arr) => {
      arr.forEach((raw, idx) => {
        if (!raw.trim()) return;
        const meta = parseSystemLogLine(raw);
        insertSyslog.run(
          filename,
          idx + 1,
          meta.timestamp_utc,
          meta.level,
          meta.emp_id,
          meta.creator_id,
          meta.ip,
          meta.event_or_action,
          meta.status,
          raw,
        );
        count += 1;
      });
    })(lines);
    stats.system_logs[filename] = count;
  }

  db.exec(`INSERT INTO system_logs_fts(system_logs_fts) VALUES('rebuild');`);

  // 5. Unstructured knowledge chunks + FTS5 mirror
  if (knowledgeChunks.length > 0) {
    const insertChunk = db.prepare(`
      INSERT INTO knowledge_chunks
        (chunk_id, source_type, filename, citation_tag, title, section, timestamp_utc, participants, parent_email_id, entity_ids, text, raw_body)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.transaction((chunks) => {
      for (const c of chunks) {
        insertChunk.run(
          c.chunk_id,
          c.source_type,
          c.filename,
          c.citation_tag,
          c.title || '',
          c.section || '',
          c.timestamp_utc || '',
          JSON.stringify(c.participants || []),
          c.parent_email_id || '',
          (c.entity_ids || []).join(' '),
          c.text,
          c.raw_body || '',
        );
      }
    })(knowledgeChunks);
    db.exec(`INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild');`);
    stats.knowledge_chunks = knowledgeChunks.length;
  }

  createAnalyticsIndexes(db);
  db.close();

  return { dbPath, stats };
}
