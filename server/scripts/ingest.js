import { env } from '../src/config/env.js';
import { closeMongo } from '../src/config/mongo.js';
import { parseDocuments } from '../src/ingest/parseDocs.js';
import { parseEmails } from '../src/ingest/parseEmails.js';
import { parseSlack } from '../src/ingest/parseSlack.js';
import { buildAnalyticsAndKnowledgeDb } from '../src/ingest/indexLogs.js';
import { embedTexts } from '../src/services/retrieval/embedder.js';
import { ingestKnowledgeVectors } from '../src/services/retrieval/vectorStore.js';

async function main() {
  const started = Date.now();
  console.log('[ingest] Parsing documents, emails, and Slack...');

  const [docRes, emailRes, slackRes] = await Promise.all([
    parseDocuments(env.DATASET_DIR, env.DATA_STORE_DIR),
    Promise.resolve(parseEmails(env.DATASET_DIR)),
    Promise.resolve(parseSlack(env.DATASET_DIR)),
  ]);

  const allChunks = [...docRes.chunks, ...emailRes.chunks, ...slackRes.chunks];
  console.log(
    `[ingest] Parsed ${allChunks.length} chunks (docs=${docRes.chunks.length}, emails=${emailRes.chunks.length}, slack=${slackRes.chunks.length})`,
  );

  console.log('[ingest] Building data_store/analytics_logs.db (logs, CSVs, FTS5)...');
  const { dbPath, stats } = buildAnalyticsAndKnowledgeDb(
    env.DATASET_DIR,
    env.DATA_STORE_DIR,
    allChunks,
  );
  console.log('[ingest] analytics_logs.db ready:', dbPath);
  console.log('[ingest] Row counts:', stats);

  console.log(`[ingest] Embedding ${allChunks.length} chunks using ${env.EMBEDDING_MODEL}...`);
  const vectors = await embedTexts(
    allChunks.map((c) => c.text),
    {
      taskType: 'RETRIEVAL_DOCUMENT',
      batchSize: 20,
      onProgress: (done, total) => {
        console.log(`[ingest] Embedded ${done}/${total} chunks`);
      },
    },
  );

  console.log('[ingest] Writing chunks & vectors to MongoDB (knowledgechunks)...');
  const insertedCount = await ingestKnowledgeVectors(allChunks, vectors);
  const dims = vectors[0]?.length || 0;

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(2);
  console.log(`[ingest] Completed: ${insertedCount} vectors (dim=${dims}) indexed in ${elapsedSec}s.`);
  await closeMongo();
}

main().catch((err) => {
  console.error('[ingest] Failed:', err);
  process.exit(1);
});
