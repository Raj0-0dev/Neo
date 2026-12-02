import path from 'node:path';
import Database from 'better-sqlite3';
import { env } from './env.js';

let enterpriseDb = null;

/**
 * Return the read-only singleton connection to mwi_enterprise.db.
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
  return enterpriseDb;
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
 * Close the enterprise SQLite singleton if open.
 */
export function closeSqlite() {
  if (enterpriseDb) {
    enterpriseDb.close();
    enterpriseDb = null;
  }
}
