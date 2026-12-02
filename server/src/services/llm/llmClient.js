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

function parseRetryDelayMs(err) {
  const msg = String(err?.message || '');
  const match = msg.match(/retry(?:Delay["':\s]+| in )(\d+(?:\.\d+)?)s/i);
  if (match) return Math.ceil(Number(match[1]) * 1000) + 1500;
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 15000;
  return null;
}

async function callWithRetry(fn, maxRetries = 3, abortSignal = null) {
  let attempt = 0;
  while (true) {
    if (abortSignal?.aborted) {
      throw new Error('Request aborted by client');
    }
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      const delay = parseRetryDelayMs(err);
      if (attempt > maxRetries || (!delay && err?.status !== 503)) {
        throw err;
      }
      const waitMs = delay ?? 1500 * 2 ** (attempt - 1);
      console.warn(`[llmClient] Retry ${attempt}/${maxRetries} in ${Math.round(waitMs / 1000)}s: ${err.message.slice(0, 120)}`);
      await sleep(waitMs);
    }
  }
}

/**
 * Call the fast model expecting a JSON response (used by query rewriter).
 */
export async function generateFastJson({ systemInstruction, prompt, temperature = 0 }) {
  const ai = getAiClient();
  const response = await callWithRetry(() =>
    ai.models.generateContent({
      model: env.LLM_FAST_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        temperature,
        responseMimeType: 'application/json',
      },
    }),
  );

  const rawText = (response.text || '').trim();
  return JSON.parse(rawText);
}

/**
 * Call a Gemini model with function declarations for tool-calling iterations.
 */
export async function generateWithTools({
  model = env.LLM_REASONING_MODEL,
  systemInstruction,
  contents,
  functionDeclarations,
  temperature = 0,
  abortSignal = null,
}) {
  const ai = getAiClient();
  const run = (targetModel) =>
    callWithRetry(
      () =>
        ai.models.generateContent({
          model: targetModel,
          contents,
          config: {
            systemInstruction,
            temperature,
            tools: functionDeclarations?.length ? [{ functionDeclarations }] : undefined,
          },
        }),
      3,
      abortSignal,
    );

  let response;
  try {
    response = await run(model);
  } catch (err) {
    if (err?.status === 404 && model !== env.LLM_FAST_MODEL) {
      console.warn(`[llmClient] Model ${model} unavailable (404); falling back to ${env.LLM_FAST_MODEL}`);
      response = await run(env.LLM_FAST_MODEL);
    } else {
      throw err;
    }
  }

  return {
    text: response.text || '',
    functionCalls: response.functionCalls || [],
    candidateContent: response.candidates?.[0]?.content || null,
  };
}

/**
 * Stream a final grounded answer token-by-token using generateContentStream.
 */
export async function streamAnswer({
  model = env.LLM_REASONING_MODEL,
  systemInstruction,
  contents,
  temperature = 0,
  onToken = null,
  abortSignal = null,
}) {
  const ai = getAiClient();
  const runStream = (targetModel) =>
    callWithRetry(
      () =>
        ai.models.generateContentStream({
          model: targetModel,
          contents,
          config: {
            systemInstruction,
            temperature,
          },
        }),
      3,
      abortSignal,
    );

  let stream;
  try {
    stream = await runStream(model);
  } catch (err) {
    if (err?.status === 404 && model !== env.LLM_FAST_MODEL) {
      console.warn(`[llmClient] Stream model ${model} unavailable (404); falling back to ${env.LLM_FAST_MODEL}`);
      stream = await runStream(env.LLM_FAST_MODEL);
    } else {
      throw err;
    }
  }

  let fullText = '';
  for await (const chunk of stream) {
    if (abortSignal?.aborted) {
      break;
    }
    const delta = chunk.text || '';
    if (delta) {
      fullText += delta;
      if (onToken) onToken(delta);
    }
  }

  return fullText;
}

/**
 * Non-streaming single generation helper (used for targeted citation repair if needed).
 */
export async function generateText({
  model = env.LLM_REASONING_MODEL,
  systemInstruction,
  contents,
  temperature = 0,
}) {
  const ai = getAiClient();
  const run = (targetModel) =>
    callWithRetry(() =>
      ai.models.generateContent({
        model: targetModel,
        contents,
        config: {
          systemInstruction,
          temperature,
        },
      }),
    );

  try {
    const response = await run(model);
    return response.text || '';
  } catch (err) {
    if (err?.status === 404 && model !== env.LLM_FAST_MODEL) {
      const response = await run(env.LLM_FAST_MODEL);
      return response.text || '';
    }
    throw err;
  }
}
