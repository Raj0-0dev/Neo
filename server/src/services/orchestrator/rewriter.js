import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../config/env.js';
import { generateFastJson } from '../llm/llmClient.js';
import { extractEntityIds, extractShadowNumbers } from '../../ingest/chunkUtils.js';

let glossaryCache = null;

function loadGlossary() {
  if (glossaryCache) return glossaryCache;
  const glossaryPath = path.join(env.DATA_STORE_DIR, 'glossary.json');
  if (!fs.existsSync(glossaryPath)) {
    glossaryCache = [];
    return glossaryCache;
  }
  glossaryCache = JSON.parse(fs.readFileSync(glossaryPath, 'utf8'));
  return glossaryCache;
}

function findMatchingGlossaryEntries(combinedText) {
  const glossary = loadGlossary();
  const lower = combinedText.toLowerCase();
  return glossary
    .filter((entry) => {
      if (lower.includes(entry.term.toLowerCase())) return true;
      return (entry.aliases || []).some((a) => a.length >= 2 && lower.includes(a.toLowerCase()));
    })
    .slice(0, 12);
}

const REWRITER_SYSTEM_PROMPT = `You are a query rewriter for Neo, the MWI Enterprise Investigation RAG assistant.
Given the recent conversation turns, matched MWI glossary entries, and the latest user question, output a JSON object with:
{
  "rewritten_query": "self-contained question with pronouns/coreferences resolved",
  "sub_queries": ["1 to 3 focused search queries"],
  "detected_entities": ["explicit IDs like EMP-001, CR-601, INC-2026-008, AG-09"]
}

Rules:
1. Resolve pronouns ("he", "she", "they", "his", "that incident", "that agency") using the recent turns.
2. Expand MWI acronyms/terms when helpful using the glossary.
3. Convert any IST (UTC+05:30) dates/times to UTC (subtract 5h30m, ISO YYYY-MM-DDTHH:MM:SSZ).
4. Normalize Indian currency words/commas ("8 lakh", "8,00,000") by keeping or adding bare numbers ("800000").
5. Split multi-part questions into up to 3 focused sub_queries. If simple, sub_queries has 1 item.`;

/**
 * Rewrite a user query using the fast model, last 2-3 turns, and glossary.json.
 */
export async function rewriteQuery(query, history = [], { useGlossary = true } = {}) {
  const recentTurns = (history || [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${(m.content || '').slice(0, 400)}`)
    .join('\n');

  const combinedText = `${recentTurns}\n${query}`;
  const glossaryMatches = useGlossary ? findMatchingGlossaryEntries(combinedText) : [];
  const glossaryContext = glossaryMatches
    .map((g) => `- ${g.raw_term}: ${g.definition}`)
    .join('\n');

  const prompt = [
    recentTurns ? `Recent conversation:\n${recentTurns}` : 'Recent conversation: (none)',
    glossaryContext ? `\nRelevant MWI Glossary:\n${glossaryContext}` : '',
    `\nLatest User Question:\n${query}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const result = await generateFastJson({
      systemInstruction: REWRITER_SYSTEM_PROMPT,
      prompt,
      temperature: 0,
    });

    const rewrittenQuery =
      typeof result?.rewritten_query === 'string' && result.rewritten_query.trim()
        ? result.rewritten_query.trim()
        : query;
    const subQueries =
      Array.isArray(result?.sub_queries) && result.sub_queries.length > 0
        ? result.sub_queries.slice(0, 3).map(String)
        : [rewrittenQuery];

    const entities = Array.from(
      new Set([
        ...(Array.isArray(result?.detected_entities) ? result.detected_entities : []),
        ...extractEntityIds(rewrittenQuery),
      ]),
    );

    return {
      original_query: query,
      rewritten_query: rewrittenQuery,
      sub_queries: subQueries,
      detected_entities: entities,
      shadow_numbers: extractShadowNumbers(rewrittenQuery),
    };
  } catch (err) {
    console.warn('[rewriter] Falling back to raw query:', err.message);
    return {
      original_query: query,
      rewritten_query: query,
      sub_queries: [query],
      detected_entities: extractEntityIds(query),
      shadow_numbers: extractShadowNumbers(query),
    };
  }
}
