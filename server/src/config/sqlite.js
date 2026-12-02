import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { env } from './env.js';

let enterpriseDb = null;
let analyticsDb = null;
let logsAttached = false;

/**
 * Return the read-only singleton connection to mwi_enterprise.db,
 * with data_store/analytics_logs.db attached as `logs` when present.
 */
export function getEnterpriseDb() {
  if (enterpriseDb) {
    return enterpriseDb;
  }

  const dbPath = path.join(env.DATASET_DIR, 'database', 'mwi_enterprise.db');
  enterpriseDb = new Database(dbPath, {
    readonly: true,
    fileMustExist: true,
  });
  enterpriseDb.pragma('query_only = ON');
  enterpriseDb.pragma('busy_timeout = 5000');

  const analyticsPath = path.join(env.DATA_STORE_DIR, 'analytics_logs.db');
  if (fs.existsSync(analyticsPath)) {
    const escaped = analyticsPath.replace(/'/g, "''");
    enterpriseDb.exec(`ATTACH DATABASE '${escaped}' AS logs`);
    logsAttached = true;
  }

  return enterpriseDb;
}

/**
 * Return whether data_store/analytics_logs.db is attached as `logs`.
 */
export function isLogsAttached() {
  getEnterpriseDb();
  return logsAttached;
}

/**
 * Return a standalone read-only singleton for data_store/analytics_logs.db.
 */
export function getAnalyticsDb() {
  if (analyticsDb) {
    return analyticsDb;
  }

  const analyticsPath = path.join(env.DATA_STORE_DIR, 'analytics_logs.db');
  analyticsDb = new Database(analyticsPath, {
    readonly: true,
    fileMustExist: true,
  });
  analyticsDb.pragma('query_only = ON');
  analyticsDb.pragma('busy_timeout = 5000');
  return analyticsDb;
}

/**
 * Verify SQLite read-only database connectivity.
 */
export function getSqliteStatus() {
  try {
    const db = getEnterpriseDb();
    const row = db.prepare('SELECT 1 AS ok').get();
    return row?.ok === 1 ? 'ready' : 'error';
  } catch (err) {
    console.error('[sqlite] Health check failed:', err.message);
    return 'error';
  }
}

/**
 * Close open SQLite singletons cleanly.
 */
export function closeSqlite() {
  if (enterpriseDb) {
    enterpriseDb.close();
    enterpriseDb = null;
    logsAttached = false;
  }
  if (analyticsDb) {
    analyticsDb.close();
    analyticsDb = null;
  }
}
