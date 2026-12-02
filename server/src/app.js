import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { connectMongo, closeMongo } from './config/mongo.js';
import { getEnterpriseDb, closeSqlite } from './config/sqlite.js';
import healthRouter from './routes/health.js';
import chatRouter from './routes/chat.js';
import conversationsRouter from './routes/conversations.js';
import evidenceRouter from './routes/evidence.js';
import feedbackRouter from './routes/feedback.js';
import monitorRouter from './routes/monitor.js';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
  }),
);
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
app.use('/api/feedback', feedbackRouter);
app.use('/api/monitor', monitorRouter);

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
