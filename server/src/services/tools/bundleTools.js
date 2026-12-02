import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../config/env.js';
import { getEnterpriseDb, getAnalyticsDb } from '../../config/sqlite.js';
import { hybridSearch } from '../retrieval/hybridSearch.js';
import { searchLogs } from './logTool.js';

function stampRows(table, pkCol, rows) {
  return rows.map((r) => ({
    _citation: `[SQL: ${table}:${r[pkCol]}]`,
    ...r,
  }));
}

/**
 * Fetch a full entity profile from mwi_enterprise.db, automatically falling back
 * to Hybrid Search + Logs when the entity is absent from SQLite (e.g. CR-512, CR-601, EMP-125).
 */
export async function getEntityProfile(entityId) {
  if (!entityId || typeof entityId !== 'string') {
    return { ok: false, error: 'entity_id is required.' };
  }

  const id = entityId.trim().toUpperCase();
  const db = getEnterpriseDb();
  const profile = {
    ok: true,
    entity_id: id,
    found_in_sql: false,
    sql_records: {},
    fallback_knowledge: [],
    fallback_logs: [],
  };

  if (/^EMP-\d+$/i.test(id)) {
    const emp = db.prepare('SELECT * FROM employees WHERE emp_id = ?').get(id);
    if (emp) {
      profile.found_in_sql = true;
      profile.sql_records.employee = { _citation: `[SQL: employees:${emp.emp_id}]`, ...emp };
      profile.sql_records.role_permissions = stampRows(
        'role_permissions',
        'perm_id',
        db.prepare('SELECT * FROM role_permissions WHERE emp_id = ? ORDER BY granted_at').all(id),
      );
      profile.sql_records.projects_led = stampRows(
        'projects',
        'project_id',
        db.prepare('SELECT * FROM projects WHERE lead_emp_id = ?').all(id),
      );
      profile.sql_records.incidents_owned = stampRows(
        'incidents',
        'incident_id',
        db.prepare('SELECT * FROM incidents WHERE owner_id = ?').all(id),
      );
    }
  } else if (/^CR-\d+$/i.test(id)) {
    const creator = db.prepare('SELECT * FROM creators WHERE creator_id = ?').get(id);
    if (creator) {
      profile.found_in_sql = true;
      profile.sql_records.creator = { _citation: `[SQL: creators:${creator.creator_id}]`, ...creator };
      const ch = db.prepare('SELECT * FROM channel_status WHERE creator_id = ?').get(id);
      if (ch) {
        profile.sql_records.channel_status = { _citation: `[SQL: channel_status:${ch.creator_id}]`, ...ch };
      }
      profile.sql_records.dmca_strikes = stampRows(
        'dmca_strikes',
        'strike_id',
        db.prepare('SELECT * FROM dmca_strikes WHERE creator_id = ?').all(id),
      );
      profile.sql_records.payouts = stampRows(
        'payouts',
        'payout_id',
        db.prepare('SELECT * FROM payouts WHERE creator_id = ?').all(id),
      );
      profile.sql_records.fraud_overrides = stampRows(
        'fraud_overrides',
        'override_id',
        db.prepare('SELECT * FROM fraud_overrides WHERE creator_id = ?').all(id),
      );
    }
  } else if (/^AG-\d+$/i.test(id)) {
    const agency = db.prepare('SELECT * FROM agencies WHERE agency_id = ?').get(id);
    if (agency) {
      profile.found_in_sql = true;
      profile.sql_records.agency = { _citation: `[SQL: agencies:${agency.agency_id}]`, ...agency };
      profile.sql_records.creators = stampRows(
        'creators',
        'creator_id',
        db.prepare('SELECT * FROM creators WHERE agency_id = ?').all(id),
      );
    }
  } else if (/^PAY-\d+$/i.test(id)) {
    const payout = db.prepare('SELECT * FROM payouts WHERE payout_id = ?').get(id);
    if (payout) {
      profile.found_in_sql = true;
      profile.sql_records.payout = { _citation: `[SQL: payouts:${payout.payout_id}]`, ...payout };
    }
  } else if (/^TXN-\d+$/i.test(id)) {
    const txn = db.prepare('SELECT * FROM transactions WHERE txn_id = ?').get(id);
    if (txn) {
      profile.found_in_sql = true;
      profile.sql_records.transaction = { _citation: `[SQL: transactions:${txn.txn_id}]`, ...txn };
    }
  }

  // Always check cross-source fallback if absent from SQLite
  if (!profile.found_in_sql) {
    const [knowledgeHits, logRes] = await Promise.all([
      hybridSearch(id, { topK: 6 }),
      Promise.resolve(searchLogs({ query: id, limit: 10 })),
    ]);
    profile.fallback_knowledge = knowledgeHits.map((h) => ({
      citation_tag: h.citation_tag,
      source_type: h.source_type,
      title: h.title,
      text: h.text,
    }));
    profile.fallback_logs = logRes.ok ? logRes.hits : [];
  }

  return profile;
}

/**
 * Fetch an incident record from SQLite along with related postmortems, Slack threads, and logs.
 */
export async function getIncidentBundle(incidentId) {
  if (!incidentId || typeof incidentId !== 'string') {
    return { ok: false, error: 'incident_id is required.' };
  }

  const id = incidentId.trim().toUpperCase();
  const db = getEnterpriseDb();
  const incident = db.prepare('SELECT * FROM incidents WHERE incident_id = ?').get(id);
  let owner = null;
  if (incident?.owner_id) {
    owner = db.prepare('SELECT * FROM employees WHERE emp_id = ?').get(incident.owner_id);
  }

  const [knowledgeHits, logRes] = await Promise.all([
    hybridSearch(id, { topK: 8 }),
    Promise.resolve(searchLogs({ query: id, limit: 10 })),
  ]);

  return {
    ok: true,
    incident_id: id,
    incident: incident ? { _citation: `[SQL: incidents:${incident.incident_id}]`, ...incident } : null,
    owner: owner ? { _citation: `[SQL: employees:${owner.emp_id}]`, ...owner } : null,
    knowledge_hits: knowledgeHits.map((h) => ({
      citation_tag: h.citation_tag,
      source_type: h.source_type,
      title: h.title,
      text: h.text,
    })),
    log_hits: logRes.ok ? logRes.hits : [],
  };
}

/**
 * Retrieve a complete email thread (EM-xxxx / THR-xxxx) with attachments or Slack thread (SL-xxxx).
 */
export function getThread(refId) {
  if (!refId || typeof refId !== 'string') {
    return { ok: false, error: 'ref_id (EM-xxxx, THR-xxxx, or SL-xxxx) is required.' };
  }

  const id = refId.trim().toUpperCase();

  if (id.startsWith('EM-') || id.startsWith('THR-')) {
    const emailsPath = path.join(env.DATASET_DIR, 'emails', 'emails.json');
    const attDir = path.join(env.DATASET_DIR, 'emails', 'attachments');
    const emails = JSON.parse(fs.readFileSync(emailsPath, 'utf8'));

    let targetThreadId = id;
    if (id.startsWith('EM-')) {
      const match = emails.find((e) => e.email_id === id);
      if (!match) return { ok: false, error: `Email ${id} not found.` };
      targetThreadId = match.thread_id;
    }

    const threadEmails = emails
      .filter((e) => e.thread_id === targetThreadId)
      .sort((a, b) => a.timestamp_utc.localeCompare(b.timestamp_utc))
      .map((e) => {
        const attachments = (e.attachments || []).map((name) => {
          const p = path.join(attDir, name);
          return {
            filename: name,
            content: fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null,
          };
        });
        return {
          citation: `[EMAIL: ${e.email_id}]`,
          ...e,
          attachment_contents: attachments,
        };
      });

    if (threadEmails.length === 0) {
      return { ok: false, error: `Email thread ${targetThreadId} not found.` };
    }

    return { ok: true, type: 'email_thread', thread_id: targetThreadId, messages: threadEmails };
  }

  if (id.startsWith('SL-')) {
    const slackDir = path.join(env.DATASET_DIR, 'slack');
    const messages = JSON.parse(fs.readFileSync(path.join(slackDir, 'messages.json'), 'utf8'));
    const users = JSON.parse(fs.readFileSync(path.join(slackDir, 'users.json'), 'utf8'));
    const userMap = new Map(users.map((u) => [u.user_id, u]));

    const target = messages.find((m) => m.message_id === id);
    if (!target) return { ok: false, error: `Slack message ${id} not found.` };

    const threadMsgs = target.thread_ts
      ? messages.filter(
          (m) => m.channel_id === target.channel_id && m.thread_ts === target.thread_ts,
        )
      : [target];

    threadMsgs.sort((a, b) => a.timestamp_utc.localeCompare(b.timestamp_utc));

    return {
      ok: true,
      type: 'slack_thread',
      channel_name: target.channel_name,
      thread_ts: target.thread_ts,
      messages: threadMsgs.map((m) => {
        const u = userMap.get(m.user_id) || {};
        return {
          citation: `[SLACK: ${m.message_id}]`,
          message_id: m.message_id,
          timestamp_utc: m.timestamp_utc,
          user_name: u.name || m.user_id,
          emp_id: m.emp_id || u.emp_id,
          role: u.role || 'Staff',
          text: m.text,
        };
      }),
    };
  }

  return { ok: false, error: `Unsupported thread ID format: ${id}` };
}

/**
 * Fetch a specific document page (PDF) or full sections (DOCX/MD/TXT) from knowledge_chunks.
 */
export function getDocPage({ filename, page = null } = {}) {
  const docsDir = path.join(env.DATASET_DIR, 'documents');
  const validFiles = fs.readdirSync(docsDir);

  if (!filename || !validFiles.includes(filename)) {
    return {
      ok: false,
      error: `Invalid document filename "${filename}".`,
      valid_filenames: validFiles.sort(),
    };
  }

  const db = getAnalyticsDb();
  let rows;
  if (page != null && filename.toLowerCase().endsWith('.pdf')) {
    const tag = `[DOC: ${filename}#p${Number(page)}]`;
    rows = db
      .prepare('SELECT chunk_id, citation_tag, section, text FROM knowledge_chunks WHERE filename = ? AND citation_tag = ? ORDER BY id')
      .all(filename, tag);
  } else {
    rows = db
      .prepare('SELECT chunk_id, citation_tag, section, text FROM knowledge_chunks WHERE filename = ? ORDER BY id')
      .all(filename);
  }

  return {
    ok: true,
    filename,
    page: page != null ? Number(page) : null,
    chunks: rows,
  };
}
