import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { connectMongo, closeMongo } from './config/mongo.js';
import { getEnterpriseDb, closeSqlite } from './config/sqlite.js';
import healthRouter from './routes/health.js';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));

app.use('/api/health', healthRouter);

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
    console.log(`[server] MWI RAG API listening on http://localhost:${env.PORT}`);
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
