import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { env } from '../../config/env.js';
import { connectMongo } from '../../config/mongo.js';
import { KnowledgeChunk } from '../../models/KnowledgeChunk.js';
import { extractEntityIds, extractShadowNumbers } from '../../ingest/chunkUtils.js';
import { embedQuery } from './embedder.js';
import { searchKnowledgeVectors, searchProjectVectors } from './vectorStore.js';
import { rerankCandidates } from './reranker.js';

const RRF_K = 60;
const EXACT_ID_BOOST = 0.02;
const VALID_SOURCE_TYPES = new Set(['document', 'email', 'email_attachment', 'slack']);
const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'what', 'when', 'where', 'who', 'why', 'how',
  'and', 'or', 'for', 'with', 'from', 'that', 'this', 'into', 'about', 'all', 'any',
]);

let analyticsDb = null;

function getAnalyticsReadDb() {
  if (analyticsDb) return analyticsDb;
  const dbPath = path.join(env.DATA_STORE_DIR, 'analytics_logs.db');
  if (!fs.existsSync(dbPath)) return null;
  analyticsDb = new Database(dbPath, { readonly: true, fileMustExist: true });
  analyticsDb.pragma('query_only = ON');
  return analyticsDb;
}

/**
 * Build a hyphen-safe, quoted FTS5 MATCH expression from a natural language or ID query.
 */
export function buildSafeFtsQuery(rawQuery) {
  if (!rawQuery || typeof rawQuery !== 'string') return '';

  const shadowNums = extractShadowNumbers(rawQuery);
  const cleaned = rawQuery.replace(/['"`*()^:{}[\]]/g, ' ');
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);

  const tokens = [];
  const seen = new Set();

  for (const tok of [...rawTokens, ...shadowNums]) {
    const cleanTok = tok.replace(/^[,;.!?]+|[,;.!?]+$/g, '');
    if (cleanTok.length < 2) continue;
    const lower = cleanTok.toLowerCase();
    if (STOP_WORDS.has(lower) && rawTokens.length > 2) continue;
    if (!seen.has(lower)) {
      seen.add(lower);
      tokens.push(`"${cleanTok.replace(/"/g, '')}"`);
    }
  }

  return tokens.slice(0, 16).join(' OR ');
}

/**
 * Query SQLite FTS5 knowledge_fts with optional source_type and date filters.
 */
export function searchKnowledgeFts(
  queryText,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  const ftsMatch = buildSafeFtsQuery(queryText);
  if (!ftsMatch) return [];

  const db = getAnalyticsReadDb();
  if (!db) return [];
  const whereClauses = ['knowledge_fts MATCH ?'];
  const params = [ftsMatch];

  if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
    whereClauses.push('kc.source_type = ?');
    params.push(sourceType);
  }
  if (startDate) {
    whereClauses.push("kc.timestamp_utc != '' AND kc.timestamp_utc >= ?");
    params.push(startDate);
  }
  if (endDate) {
    whereClauses.push("kc.timestamp_utc != '' AND kc.timestamp_utc <= ?");
    params.push(endDate);
  }

  params.push(limit);

  const sql = `
    SELECT
      kc.chunk_id,
      kc.source_type,
      kc.filename,
      kc.citation_tag,
      kc.title,
      kc.section,
      kc.timestamp_utc,
      kc.parent_email_id,
      kc.entity_ids,
      kc.text,
      bm25(knowledge_fts) AS bm25_score
    FROM knowledge_fts
    JOIN knowledge_chunks kc ON kc.id = knowledge_fts.rowid
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY bm25_score ASC
    LIMIT ?
  `;

  const rows = db.prepare(sql).all(...params);
  return rows.map((row, idx) => ({
    chunk_id: row.chunk_id,
    source_type: row.source_type,
    filename: row.filename,
    citation_tag: row.citation_tag,
    title: row.title,
    section: row.section,
    timestamp_utc: row.timestamp_utc,
    parent_email_id: row.parent_email_id,
    entity_ids: row.entity_ids ? row.entity_ids.split(' ').filter(Boolean) : [],
    text: row.text,
    fts_rank: idx + 1,
    bm25_score: row.bm25_score,
  }));
}

/**
 * Query MongoDB text index + exact entity_ids for chunks scoped to a projectId.
 */
export async function searchProjectFts(
  projectId,
  queryText,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  if (!queryText || typeof queryText !== 'string') return [];
  await connectMongo();

  const baseFilter = { projectId };
  if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
    baseFilter.source_type = sourceType;
  }
  if (startDate) {
    baseFilter.timestamp_utc = { ...(baseFilter.timestamp_utc || {}), $gte: startDate };
  }
  if (endDate) {
    baseFilter.timestamp_utc = { ...(baseFilter.timestamp_utc || {}), $lte: endDate };
  }

  const queryIds = extractEntityIds(queryText);
  const shadowNums = extractShadowNumbers(queryText);
  const cleanText = [queryText, ...shadowNums].join(' ').trim();

  const tasks = [];

  if (queryIds.length > 0) {
    tasks.push(
      KnowledgeChunk.find({
        ...baseFilter,
        entity_ids: { $in: queryIds },
      })
        .select('-vector')
        .limit(limit)
        .lean(),
    );
  } else {
    tasks.push(Promise.resolve([]));
  }

  if (cleanText.length >= 2) {
    tasks.push(
      KnowledgeChunk.find(
        {
          ...baseFilter,
          $text: { $search: cleanText },
        },
        {
          vector: 0,
          textScore: { $meta: 'textScore' },
        },
      )
        .sort({ textScore: { $meta: 'textScore' } })
        .limit(limit)
        .lean(),
    );
  } else {
    tasks.push(Promise.resolve([]));
  }

  const [exactIdHits, textHits] = await Promise.all(tasks);
  const seen = new Set();
  const combined = [];

  for (const row of [...exactIdHits, ...textHits]) {
    if (seen.has(row.chunk_id)) continue;
    seen.add(row.chunk_id);
    combined.push({
      chunk_id: row.chunk_id,
      source_type: row.source_type,
      filename: row.filename,
      citation_tag: row.citation_tag,
      title: row.title || '',
      section: row.section || '',
      timestamp_utc: row.timestamp_utc || '',
      parent_email_id: row.parent_email_id || '',
      entity_ids: Array.isArray(row.entity_ids) ? row.entity_ids : [],
      text: row.text,
      fts_rank: combined.length + 1,
      bm25_score: row.textScore ?? 1,
    });
    if (combined.length >= limit) break;
  }

  return combined;
}

/**
 * Run hybrid search: MongoDB Atlas $vectorSearch top-20 + FTS5/Text top-20 + RRF + exact-ID boost + rerank.
 */
export async function hybridSearch(
  query,
  {
    topK = 10,
    projectId = 'mwi',
    sourceType = null,
    startDate = null,
    endDate = null,
    rerank = true,
  } = {},
) {
  const filters = { limit: 20, sourceType, startDate, endDate };

  const queryVector = await embedQuery(query);

  let vectorHits = [];
  let ftsHits = [];

  if (projectId === 'mwi') {
    const [mwiVec, projFts] = await Promise.all([
      searchKnowledgeVectors(queryVector, filters),
      searchProjectFts('mwi', query, filters),
    ]);
    vectorHits = mwiVec;
    let mwiFts = [];
    try {
      mwiFts = searchKnowledgeFts(query, filters);
    } catch {
      mwiFts = [];
    }
    const mergedFts = [];
    const seenIds = new Set();
    for (const h of [...mwiFts, ...projFts]) {
      if (!seenIds.has(h.chunk_id)) {
        seenIds.add(h.chunk_id);
        mergedFts.push({ ...h, fts_rank: mergedFts.length + 1 });
      }
    }
    ftsHits = mergedFts.slice(0, 20);
  } else {
    [vectorHits, ftsHits] = await Promise.all([
      searchProjectVectors(projectId, queryVector, filters),
      searchProjectFts(projectId, query, filters),
    ]);
  }

  const fused = new Map();

  const upsertHit = (hit, source) => {
    if (!fused.has(hit.chunk_id)) {
      fused.set(hit.chunk_id, {
        ...hit,
        rrf_score: 0,
        exact_id_boost: 0,
        match_sources: [],
      });
    }
    const entry = fused.get(hit.chunk_id);
    if (!entry.match_sources.includes(source)) {
      entry.match_sources.push(source);
    }
    return entry;
  };

  for (const hit of vectorHits) {
    const entry = upsertHit(hit, 'vector');
    entry.rrf_score += 1 / (RRF_K + hit.vector_rank);
    entry.vector_rank = hit.vector_rank;
  }

  for (const hit of ftsHits) {
    const entry = upsertHit(hit, 'fts');
    entry.rrf_score += 1 / (RRF_K + hit.fts_rank);
    entry.fts_rank = hit.fts_rank;
  }

  // Exact-ID & normalized number boost
  const queryIds = extractEntityIds(query);
  const queryShadows = extractShadowNumbers(query);
  const exactTargets = Array.from(new Set([...queryIds, ...queryShadows]));

  for (const entry of fused.values()) {
    if (exactTargets.length > 0) {
      const hasMatch = exactTargets.some(
        (id) =>
          entry.entity_ids.includes(id) ||
          entry.citation_tag.includes(id) ||
          entry.text.includes(id),
      );
      if (hasMatch) {
        entry.exact_id_boost = EXACT_ID_BOOST;
        entry.rrf_score += EXACT_ID_BOOST;
      }
    }
  }

  const rrfSorted = Array.from(fused.values()).sort((a, b) => b.rrf_score - a.rrf_score);

  if (!rerank) {
    return rrfSorted.slice(0, topK).map((c, idx) => ({
      ...c,
      rrf_rank: idx + 1,
      rerank_rank: idx + 1,
      reranked: false,
    }));
  }

  return rerankCandidates(query, rrfSorted.slice(0, 20), { topK });
}
