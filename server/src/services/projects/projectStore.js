import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { env } from '../../config/env.js';

let projectsDb = null;

/**
 * Open or initialize data_store/projects.db for multi-workspace projects,
 * uploaded file metadata, and uploaded chunk FTS5 indexing.
 */
export function getProjectsDb() {
  if (projectsDb) return projectsDb;
  fs.mkdirSync(env.DATA_STORE_DIR, { recursive: true });
  const dbPath = path.join(env.DATA_STORE_DIR, 'projects.db');
  projectsDb = new Database(dbPath);
  projectsDb.pragma('journal_mode = WAL');
  projectsDb.pragma('foreign_keys = ON');

  projectsDb.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      ext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      table_name TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS project_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      file_id TEXT NOT NULL,
      chunk_id TEXT NOT NULL UNIQUE,
      source_type TEXT NOT NULL DEFAULT 'document',
      filename TEXT NOT NULL,
      citation_tag TEXT NOT NULL,
      title TEXT DEFAULT '',
      section TEXT DEFAULT '',
      timestamp_utc TEXT DEFAULT '',
      parent_email_id TEXT DEFAULT '',
      entity_ids TEXT DEFAULT '',
      text TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (file_id) REFERENCES project_files(id) ON DELETE CASCADE
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS project_chunks_fts USING fts5(
      text,
      title,
      section,
      entity_ids,
      filename,
      content='project_chunks',
      content_rowid='id',
      tokenize='porter unicode61'
    );

    CREATE TRIGGER IF NOT EXISTS project_chunks_ai AFTER INSERT ON project_chunks BEGIN
      INSERT INTO project_chunks_fts(rowid, text, title, section, entity_ids, filename)
      VALUES (new.id, new.text, new.title, new.section, new.entity_ids, new.filename);
    END;

    CREATE TRIGGER IF NOT EXISTS project_chunks_ad AFTER DELETE ON project_chunks BEGIN
      INSERT INTO project_chunks_fts(project_chunks_fts, rowid, text, title, section, entity_ids, filename)
      VALUES ('delete', old.id, old.text, old.title, old.section, old.entity_ids, old.filename);
    END;
  `);

  // Seed default protected MWI project if missing
  const existingMwi = projectsDb.prepare('SELECT id FROM projects WHERE id = ?').get('mwi');
  if (!existingMwi) {
    projectsDb
      .prepare(
        'INSERT INTO projects (id, name, description, is_default, created_at) VALUES (?, ?, ?, 1, ?)',
      )
      .run(
        'mwi',
        'MWI Enterprise Investigation',
        'Built-in MWI Enterprise dataset (PDFs, Slack, Emails, Logs & SQLite) plus uploaded files',
        new Date().toISOString(),
      );
  }

  return projectsDb;
}

export function listProjects() {
  const db = getProjectsDb();
  const projects = db
    .prepare(
      `SELECT p.*, COUNT(f.id) AS uploaded_file_count
       FROM projects p
       LEFT JOIN project_files f ON f.project_id = p.id
       GROUP BY p.id
       ORDER BY p.is_default DESC, p.created_at ASC`,
    )
    .all();
  return projects.map((p) => ({
    ...p,
    is_default: Boolean(p.is_default),
  }));
}

export function getProject(projectId) {
  const db = getProjectsDb();
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!row) return null;
  return { ...row, is_default: Boolean(row.is_default) };
}

export function createProject({ name, description = '' }) {
  const db = getProjectsDb();
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = crypto.randomBytes(3).toString('hex');
  const id = `${slug || 'project'}-${suffix}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    'INSERT INTO projects (id, name, description, is_default, created_at) VALUES (?, ?, ?, 0, ?)',
  ).run(id, name.trim(), description.trim(), createdAt);

  return getProject(id);
}

export function deleteProjectRecord(projectId) {
  if (projectId === 'mwi') {
    throw new Error('Cannot delete the built-in MWI project.');
  }
  const db = getProjectsDb();
  const info = db.prepare('DELETE FROM projects WHERE id = ? AND is_default = 0').run(projectId);
  return info.changes > 0;
}

export function listProjectFiles(projectId) {
  const db = getProjectsDb();
  return db
    .prepare(
      `SELECT id, project_id, filename, ext, size_bytes, sha256, chunk_count, table_name, created_at
       FROM project_files
       WHERE project_id = ?
       ORDER BY created_at DESC`,
    )
    .all(projectId);
}

export function getProjectFile(projectId, fileId) {
  const db = getProjectsDb();
  return db
    .prepare('SELECT * FROM project_files WHERE id = ? AND project_id = ?')
    .get(fileId, projectId);
}

export function findProjectFileByName(projectId, filename) {
  const db = getProjectsDb();
  return db
    .prepare('SELECT * FROM project_files WHERE project_id = ? AND filename = ?')
    .get(projectId, filename);
}
