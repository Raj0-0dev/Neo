import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { connectMongo, closeMongo } from './config/mongo.js';
import { getEnterpriseDb, closeSqlite } from './config/sqlite.js';
import { parseDocuments } from './ingest/parseDocs.js';
import { parseEmails } from './ingest/parseEmails.js';
import { parseSlack } from './ingest/parseSlack.js';
import { buildAnalyticsAndKnowledgeDb } from './ingest/indexLogs.js';
import healthRouter from './routes/health.js';
import chatRouter from './routes/chat.js';
import conversationsRouter from './routes/conversations.js';
import evidenceRouter from './routes/evidence.js';
import projectsRouter from './routes/projects.js';

export const app = express();
app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
  }),
);
// Allow larger base64 file payloads on /api/projects before the global 1mb JSON limit
app.use('/api/projects', express.json({ limit: '25mb' }), projectsRouter);
app.use(express.json({ limit: '1mb' }));

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many chat requests, please slow down.' },
});

app.use('/api/health', healthRouter);
app.use('/api/chat', chatLimiter, chatRouter);
app.use('/api/conversations', conversationsRouter);
app.use('/api/evidence', evidenceRouter);

if (env.NODE_ENV === 'production') {
  const clientDistDir = path.join(env.REPO_ROOT, 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }
}

app.use((err, _req, res, _next) => {
  console.error('[server] Unhandled error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
  });
});

/**
 * Initialize database connections and start the HTTP server.
 */
export async function startServer() {
  const analyticsDbPath = path.join(env.DATA_STORE_DIR, 'analytics_logs.db');
  if (!fs.existsSync(analyticsDbPath) && fs.existsSync(env.DATASET_DIR)) {
    console.log('[server] Building analytics_logs.db (FTS5 & logs) on startup...');
    const [docRes, emailRes, slackRes] = await Promise.all([
      parseDocuments(env.DATASET_DIR, env.DATA_STORE_DIR),
      Promise.resolve(parseEmails(env.DATASET_DIR)),
      Promise.resolve(parseSlack(env.DATASET_DIR)),
    ]);
    buildAnalyticsAndKnowledgeDb(env.DATASET_DIR, env.DATA_STORE_DIR, [
      ...docRes.chunks,
      ...emailRes.chunks,
      ...slackRes.chunks,
    ]);
    console.log('[server] analytics_logs.db ready.');
  }

  getEnterpriseDb();
  await connectMongo();

  const server = app.listen(env.PORT, () => {
    console.log(`[server] Neo MWI RAG API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    server.close();
    closeSqlite();
    await closeMongo();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return server;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  startServer();
}
