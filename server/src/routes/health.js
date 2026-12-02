import { Router } from 'express';
import { getMongoStatus } from '../config/mongo.js';
import { getSqliteStatus } from '../config/sqlite.js';

const router = Router();

router.get('/', (_req, res) => {
  const mongo = getMongoStatus();
  const sqlite = getSqliteStatus();
  const ok = mongo === 'connected' && sqlite === 'ready';

  res.status(ok ? 200 : 503).json({
    ok,
    mongo,
    sqlite,
    timestamp: new Date().toISOString(),
  });
});

export default router;
