import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..', '..');
const REPO_ROOT = path.resolve(SERVER_DIR, '..');

dotenv.config({ path: path.join(SERVER_DIR, '.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/mwi_rag'),
  GEMINI_API_KEY: z.string().default(''),
  LLM_FAST_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  LLM_REASONING_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
  DATASET_DIR: z.string().min(1).default('../mwi_dataset'),
  DATA_STORE_DIR: z.string().min(1).default('../data_store'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

/**
 * Validated runtime configuration with resolved absolute dataset and store paths.
 */
export const env = {
  ...raw,
  SERVER_DIR,
  REPO_ROOT,
  DATASET_DIR: path.resolve(SERVER_DIR, raw.DATASET_DIR),
  DATA_STORE_DIR: path.resolve(SERVER_DIR, raw.DATA_STORE_DIR),
};
