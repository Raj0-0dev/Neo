import { generateFastJson } from '../llm/llmClient.js';

const RERANK_TIMEOUT_MS = 8000;

const RERANK_SYSTEM_PROMPT = `You are a precision search reranker for an enterprise RAG system.
Given a user query and numbered candidate chunks, score each candidate from 0.0 to 1.0 based on how directly it answers or provides exact evidence for the query.
Return ONLY valid JSON:
{
  "ranked": [
    { "idx": 0, "score": 0.95 }
  ]
}
Include ALL candidate indices sorted from highest score to lowest score.`;

/**
 * Second-stage LLM reranker over top RRF candidates with timeout & RRF fallback.
 */
export async function rerankCandidates(query, candidates, { topK = 10 } = {}) {
  if (!candidates || candidates.length === 0) return [];

  const withBaseRank = candidates.map((c, idx) => ({
    ...c,
    rrf_rank: idx + 1,
  }));

  if (withBaseRank.length <= 2) {
    return withBaseRank.slice(0, topK).map((c, idx) => ({
      ...c,
      rerank_rank: idx + 1,
      reranked: false,
    }));
  }

  const candidateListText = withBaseRank
    .slice(0, 20)
    .map((c, idx) => {
      const snippet = (c.text || '').replace(/\s+/g, ' ').slice(0, 360);
      return `[${idx}] ${c.citation_tag} | ${c.title || ''} | ${snippet}`;
    })
    .join('\n');

  const prompt = `Query: ${query}\n\nCandidates:\n${candidateListText}`;

  try {
    const result = await Promise.race([
      generateFastJson({
        systemInstruction: RERANK_SYSTEM_PROMPT,
        prompt,
        temperature: 0,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Rerank timeout')), RERANK_TIMEOUT_MS),
      ),
    ]);

    const ranked = Array.isArray(result?.ranked) ? result.ranked : [];
    const scoreByIdx = new Map();

    for (const item of ranked) {
      const idx = Number(item?.idx);
      const score = Number(item?.score);
      if (Number.isInteger(idx) && idx >= 0 && idx < withBaseRank.length && Number.isFinite(score)) {
        scoreByIdx.set(idx, Math.max(0, Math.min(1, score)));
      }
    }

    if (scoreByIdx.size === 0) {
      return withBaseRank.slice(0, topK).map((c, idx) => ({
        ...c,
        rerank_rank: idx + 1,
        reranked: false,
      }));
    }

    const reranked = withBaseRank
      .map((c, idx) => ({
        ...c,
        rerank_score: scoreByIdx.has(idx) ? scoreByIdx.get(idx) : 0,
        reranked: true,
      }))
      .sort((a, b) => {
        if (b.rerank_score !== a.rerank_score) return b.rerank_score - a.rerank_score;
        return b.rrf_score - a.rrf_score;
      })
      .slice(0, topK)
      .map((c, idx) => ({
        ...c,
        rerank_rank: idx + 1,
      }));

    return reranked;
  } catch (err) {
    console.warn(`[reranker] Falling back to RRF order: ${err.message}`);
    return withBaseRank.slice(0, topK).map((c, idx) => ({
      ...c,
      rerank_rank: idx + 1,
      reranked: false,
    }));
  }
}
