import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { env } from '../config/env.js';
import { getEnterpriseDb } from '../config/sqlite.js';
import { getLogContext } from '../services/tools/logTool.js';
import { getDocPage, getThread } from '../services/tools/bundleTools.js';
import { getProjectsDb } from '../services/projects/projectStore.js';

const router = Router();

const SQL_TABLE_PK = {
  employees: 'emp_id',
  role_permissions: 'perm_id',
  agencies: 'agency_id',
  creators: 'creator_id',
  channel_status: 'creator_id',
  dmca_strikes: 'strike_id',
  projects: 'project_id',
  transactions: 'txn_id',
  payouts: 'payout_id',
  fraud_overrides: 'override_id',
  incidents: 'incident_id',
};

router.get('/', (req, res) => {
  const type = String(req.query.type || '').trim().toUpperCase();
  const ref = String(req.query.ref || '').trim();

  if (!type || !ref) {
    return res.status(400).json({ error: 'Query parameters "type" and "ref" are required.' });
  }

  if (type === 'DOC') {
    const [filename, fragment] = ref.split('#');
    const pageMatch = fragment ? fragment.match(/^p(\d+)$/i) : null;
    const page = pageMatch ? Number(pageMatch[1]) : null;
    const docRes = getDocPage({ filename, page });

    if (!docRes.ok) {
      const pdb = getProjectsDb();
      let rows = pdb
        .prepare('SELECT chunk_id, filename, citation_tag, title, section, text FROM project_chunks WHERE filename = ? ORDER BY id ASC')
        .all(filename);
      if (fragment && rows.length > 0) {
        const targetTag = `[DOC: ${filename}#${fragment}]`;
        const exact = rows.filter((c) => c.citation_tag === targetTag);
        if (exact.length > 0) rows = exact;
      }
      if (rows.length === 0) {
        return res.status(404).json(docRes);
      }
      return res.json({
        ok: true,
        type: 'DOC',
        ref,
        filename,
        page,
        chunks: rows,
      });
    }

    let chunks = docRes.chunks;
    if (fragment && !page) {
      const targetTag = `[DOC: ${filename}#${fragment}]`;
      const exact = chunks.filter((c) => c.citation_tag === targetTag);
      if (exact.length > 0) chunks = exact;
    }

    return res.json({
      ok: true,
      type: 'DOC',
      ref,
      filename,
      page,
      chunks,
    });
  }

  if (type === 'EMAIL') {
    const emailsPath = path.join(env.DATASET_DIR, 'emails', 'emails.json');
    const attDir = path.join(env.DATASET_DIR, 'emails', 'attachments');
    const emails = JSON.parse(fs.readFileSync(emailsPath, 'utf8'));
    const email = emails.find((e) => e.email_id === ref.toUpperCase());

    if (!email) {
      return res.status(404).json({ ok: false, error: `Email ${ref} not found.` });
    }

    const attachments = (email.attachments || []).map((name) => {
      const full = path.join(attDir, name);
      return {
        filename: name,
        content: fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null,
      };
    });

    return res.json({
      ok: true,
      type: 'EMAIL',
      ref,
      email,
      attachments,
    });
  }

  if (type === 'SLACK') {
    const threadRes = getThread(ref);
    if (!threadRes.ok) {
      return res.status(404).json(threadRes);
    }
    return res.json({
      ok: true,
      type: 'SLACK',
      ref,
      target_message_id: ref.toUpperCase(),
      ...threadRes,
    });
  }

  if (type === 'SQL') {
    const colonIdx = ref.indexOf(':');
    if (colonIdx === -1) {
      return res.status(400).json({ ok: false, error: 'SQL ref must be <table>:<primary_key>' });
    }
    const table = ref.slice(0, colonIdx).trim();
    const pkVal = ref.slice(colonIdx + 1).trim();
    const pkCol = SQL_TABLE_PK[table];

    if (!pkCol) {
      return res.status(400).json({ ok: false, error: `Unknown SQL table "${table}".` });
    }

    const db = getEnterpriseDb();
    const row = db.prepare(`SELECT * FROM ${table} WHERE ${pkCol} = ?`).get(pkVal);
    if (!row) {
      return res.status(404).json({ ok: false, error: `Row ${ref} not found.` });
    }

    return res.json({
      ok: true,
      type: 'SQL',
      ref,
      table,
      primary_key: pkVal,
      row,
    });
  }

  if (type === 'LOG') {
    const lastColon = ref.lastIndexOf(':');
    if (lastColon === -1) {
      return res.status(400).json({ ok: false, error: 'LOG ref must be <filename>:<line_number>' });
    }
    const filename = ref.slice(0, lastColon).trim();
    const lineNum = Number(ref.slice(lastColon + 1).trim());
    const ctx = getLogContext({ filename, line_number: lineNum, window: 10 });

    if (!ctx.ok) {
      return res.status(404).json(ctx);
    }

    return res.json({
      ok: true,
      type: 'LOG',
      ref,
      ...ctx,
    });
  }

  return res.status(400).json({ error: `Unsupported evidence type "${type}".` });
});

export default router;
