import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';

let aiClient = null;

function getAiClient() {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY === 'your_gemini_api_key_here') {
    throw new Error('GEMINI_API_KEY is missing or unset in server/.env');
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return aiClient;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parse retryDelay (e.g. "51s" or "51.05s") from Gemini 429 RESOURCE_EXHAUSTED errors.
 */
function parseRetryDelayMs(err) {
  const msg = String(err?.message || '');
  const match = msg.match(/retry(?:Delay["':\s]+| in )(\d+(?:\.\d+)?)s/i);
  if (match) {
    return Math.ceil(Number(match[1]) * 1000) + 2000;
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 62000;
  }
  return null;
}

async function embedBatchWithRetry(ai, contents, taskType, maxRetries = 6) {
  let attempt = 0;
  while (true) {
    try {
      const response = await ai.models.embedContent({
        model: env.EMBEDDING_MODEL,
        contents,
        config: {
          taskType,
        },
      });
      return (response.embeddings || []).map((e) => e.values);
    } catch (err) {
      attempt += 1;
      if (attempt > maxRetries) throw err;
      const quotaDelay = parseRetryDelayMs(err);
      const delay = quotaDelay ?? 1500 * 2 ** (attempt - 1);
      console.warn(
        `[embedder] Batch retry ${attempt}/${maxRetries} after ${Math.round(delay / 1000)}s: ${err.message.slice(0, 140)}`,
      );
      await sleep(delay);
    }
  }
}

/**
 * Generate embeddings for an array of document/chunk texts in rate-limit-friendly batches.
 */
export async function embedTexts(
  texts,
  { taskType = 'RETRIEVAL_DOCUMENT', batchSize = 20, onProgress = null } = {},
) {
  if (!texts || texts.length === 0) return [];
  const ai = getAiClient();
  const vectors = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const batchVectors = await embedBatchWithRetry(ai, batch, taskType);
    vectors.push(...batchVectors);
    if (onProgress) {
      onProgress(Math.min(i + batchSize, texts.length), texts.length);
    }
  }

  return vectors;
}

/**
 * Generate a single query embedding using RETRIEVAL_QUERY task type.
 */
export async function embedQuery(queryText) {
  const [vector] = await embedTexts([queryText], {
    taskType: 'RETRIEVAL_QUERY',
    batchSize: 1,
  });
  return vector;
}
