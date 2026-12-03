import { connectMongo } from '../../config/mongo.js';
import { KnowledgeChunk } from '../../models/KnowledgeChunk.js';

const VALID_SOURCE_TYPES = new Set(['document', 'email', 'email_attachment', 'slack']);
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?$/;

let vectorSearchUnsupportedLogged = false;

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function toChunkDocs(projectId, chunks, vectors, fileId = '') {
  return chunks.map((c, idx) => ({
    projectId,
    fileId,
    chunk_id: c.chunk_id,
    source_type: c.source_type || 'document',
    filename: c.filename,
    citation_tag: c.citation_tag,
    title: c.title || '',
    section: c.section || '',
    timestamp_utc: c.timestamp_utc || '',
    parent_email_id: c.parent_email_id || '',
    entity_ids: Array.isArray(c.entity_ids) ? c.entity_ids : [],
    text: c.text,
    vector: vectors[idx],
  }));
}

/**
 * Overwrite built-in MWI knowledge chunks & vectors in MongoDB.
 */
export async function ingestKnowledgeVectors(chunks, vectors) {
  if (chunks.length !== vectors.length) {
    throw new Error(`Vector count (${vectors.length}) does not match chunk count (${chunks.length})`);
  }
  await connectMongo();
  await KnowledgeChunk.deleteMany({ projectId: 'mwi', fileId: '' });

  const docs = toChunkDocs('mwi', chunks, vectors, '');
  const batchSize = 100;
  for (let i = 0; i < docs.length; i += batchSize) {
    await KnowledgeChunk.insertMany(docs.slice(i, i + batchSize), { ordered: false });
  }
  return docs.length;
}

export async function upsertProjectVectors(projectId, chunks, vectors, fileId = '') {
  if (!chunks || chunks.length === 0) return 0;
  if (chunks.length !== vectors.length) {
    throw new Error(`Vector count (${vectors.length}) does not match chunk count (${chunks.length})`);
  }
  await connectMongo();
  const docs = toChunkDocs(projectId, chunks, vectors, fileId);
  await KnowledgeChunk.insertMany(docs, { ordered: false });
  return docs.length;
}

export async function deleteProjectFileVectors(projectId, filename) {
  await connectMongo();
  await KnowledgeChunk.deleteMany({
    projectId,
    filename,
    fileId: { $ne: '' },
  });
}

export async function dropProjectVectors(projectId) {
  if (projectId === 'mwi') {
    throw new Error('Cannot drop built-in MWI vectors.');
  }
  await connectMongo();
  await KnowledgeChunk.deleteMany({ projectId });
}

function buildMongoFindFilter({ projectId, sourceType, startDate, endDate, fileIdFilter }) {
  const filter = { projectId };
  if (fileIdFilter !== undefined) {
    filter.fileId = fileIdFilter;
  }
  if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
    filter.source_type = sourceType;
  }
  if (startDate && ISO_DATE_REGEX.test(startDate)) {
    filter.timestamp_utc = { ...(filter.timestamp_utc || {}), $gte: startDate };
  }
  if (endDate && ISO_DATE_REGEX.test(endDate)) {
    filter.timestamp_utc = { ...(filter.timestamp_utc || {}), $lte: endDate };
  }
  return filter;
}

function buildAtlasVectorFilter({ projectId, sourceType, startDate, endDate }) {
  const conditions = [{ projectId: { $eq: projectId } }];
  if (sourceType && VALID_SOURCE_TYPES.has(sourceType)) {
    conditions.push({ source_type: { $eq: sourceType } });
  }
  if (startDate && ISO_DATE_REGEX.test(startDate)) {
    conditions.push({ timestamp_utc: { $gte: startDate } });
  }
  if (endDate && ISO_DATE_REGEX.test(endDate)) {
    conditions.push({ timestamp_utc: { $lte: endDate } });
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions };
}

async function searchVectorsMongo(
  queryVector,
  { projectId = 'mwi', limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  await connectMongo();

  // Primary path: MongoDB Atlas $vectorSearch
  try {
    const atlasFilter = buildAtlasVectorFilter({ projectId, sourceType, startDate, endDate });
    const rows = await KnowledgeChunk.aggregate([
      {
        $vectorSearch: {
          index: 'vector_index',
          path: 'vector',
          queryVector,
          numCandidates: Math.max(limit * 10, 100),
          limit,
          filter: atlasFilter,
        },
      },
      {
        $project: {
          vector: 0,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);

    if (rows.length > 0) {
      return rows.map((row, idx) => ({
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
        vector_rank: idx + 1,
        vector_distance: row.score != null ? 1 - row.score : null,
      }));
    }
  } catch (err) {
    if (!vectorSearchUnsupportedLogged) {
      vectorSearchUnsupportedLogged = true;
      console.warn(
        `[vectorStore] Atlas $vectorSearch unavailable (${err.message.slice(0, 120)}); using exact cosine fallback.`,
      );
    }
  }

  // Fallback path: exact cosine similarity in-process (works on local MongoDB & unindexed Atlas)
  const mongoFilter = buildMongoFindFilter({ projectId, sourceType, startDate, endDate });
  const candidates = await KnowledgeChunk.find(mongoFilter).lean();
  if (candidates.length === 0) return [];

  const scored = candidates
    .map((doc) => ({
      doc,
      sim: cosineSimilarity(queryVector, doc.vector),
    }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, limit);

  return scored.map(({ doc, sim }, idx) => ({
    chunk_id: doc.chunk_id,
    source_type: doc.source_type,
    filename: doc.filename,
    citation_tag: doc.citation_tag,
    title: doc.title || '',
    section: doc.section || '',
    timestamp_utc: doc.timestamp_utc || '',
    parent_email_id: doc.parent_email_id || '',
    entity_ids: Array.isArray(doc.entity_ids) ? doc.entity_ids : [],
    text: doc.text,
    vector_rank: idx + 1,
    vector_distance: 1 - sim,
  }));
}

export async function searchKnowledgeVectors(
  queryVector,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  return searchVectorsMongo(queryVector, {
    projectId: 'mwi',
    limit,
    sourceType,
    startDate,
    endDate,
  });
}

export async function searchProjectVectors(
  projectId,
  queryVector,
  { limit = 20, sourceType = null, startDate = null, endDate = null } = {},
) {
  return searchVectorsMongo(queryVector, {
    projectId,
    limit,
    sourceType,
    startDate,
    endDate,
  });
}
