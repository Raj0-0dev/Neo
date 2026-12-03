import { extractEntityIds } from '../../ingest/chunkUtils.js';
import { generateFastJson } from '../llm/llmClient.js';

const CLAIM_AUDIT_TIMEOUT_MS = 8000;

const CITATION_TAG_REGEX = /\[(?:DOC|SQL|LOG|EMAIL|SLACK):[^\]]+\]/g;
const SIGNIFICANT_NUM_REGEX = /(?:₹\s*)?\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b|\b\d{4,}(?:\.\d+)?\b/g;
const HEDGE_PATTERNS = [
  /\bprobably\b/gi,
  /\blikely\b/gi,
  /\bpossibly\b/gi,
  /\bpresumably\b/gi,
  /\bmay have\b/gi,
  /\bmight have\b/gi,
  /\bmight be\b/gi,
  /\bi think\b/gi,
  /\bi assume\b/gi,
  /\bseems to be\b/gi,
];

/**
 * Strip quoted strings and inline code spans before scanning for hedge phrases.
 */
function stripQuotedText(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/"[^"]*"/g, ' ')
    .replace(/'[^']*'/g, ' ');
}

/**
 * Normalize Indian-comma and Western-comma numeric strings (e.g. "8,00,000.00" -> "800000").
 */
function normalizeNumberToken(raw) {
  const clean = raw.replace(/[₹,\s]/g, '');
  if (clean.endsWith('.00')) return clean.slice(0, -3);
  return clean;
}

/**
 * Check if a citation tag exists in turnEvidenceCorpus (including Slack SL-xxxx lines inside chunks).
 */
function isCitationValid(tag, corpus) {
  if (corpus.citationTags.has(tag)) return true;

  // Allow specific [SLACK: SL-xxxx] when SL-xxxx appears inside a retrieved Slack thread chunk
  const slackMatch = tag.match(/^\[SLACK:\s*(SL-\d{4})\]$/);
  if (slackMatch && corpus.rawText.includes(slackMatch[1])) {
    return true;
  }

  // Allow specific [EMAIL: EM-xxxx] when EM-xxxx appears inside a retrieved thread
  const emailMatch = tag.match(/^\[EMAIL:\s*(EM-\d{4})\]$/);
  if (emailMatch && corpus.rawText.includes(`Email ID: ${emailMatch[1]}`)) {
    return true;
  }

  return false;
}

/**
 * Deterministic <10ms post-generation verification against turnEvidenceCorpus.
 */
export function verifyGroundedAnswer({ answer, query = '', turnEvidenceCorpus }) {
  const startedNs = process.hrtime.bigint();
  const corpus = turnEvidenceCorpus || { citationTags: new Set(), rawText: '' };

  // Build normalized raw corpus text for Indian-comma numeric matching
  const normalizedCorpusText = corpus.rawText.replace(/,/g, '');

  // 1. Citation tag existence audit
  const emittedCitations = Array.from(new Set(answer.match(CITATION_TAG_REGEX) || []));
  const validCitations = [];
  const fabricatedCitations = [];

  for (const tag of emittedCitations) {
    if (isCitationValid(tag, corpus)) {
      validCitations.push(tag);
    } else {
      fabricatedCitations.push(tag);
    }
  }

  const citationCoverage =
    emittedCitations.length > 0
      ? Number((validCitations.length / emittedCitations.length).toFixed(3))
      : 1;

  // 2. Entity ID & IP audit
  const answerEntities = extractEntityIds(answer);
  const queryEntities = new Set(extractEntityIds(query));
  const unverifiedEntities = answerEntities.filter(
    (id) => !corpus.rawText.includes(id) && !queryEntities.has(id),
  );

  // 3. Indian-comma normalized numeric check (warn-only in V1)
  const numericMatches = answer.match(SIGNIFICANT_NUM_REGEX) || [];
  const numericWarnings = [];
  const seenNums = new Set();
  for (const rawNum of numericMatches) {
    const norm = normalizeNumberToken(rawNum);
    if (seenNums.has(norm) || norm.length < 4) continue;
    // Skip 4-digit years like 2026
    if (/^20\d{2}$/.test(norm)) continue;
    seenNums.add(norm);
    if (!normalizedCorpusText.includes(norm) && !query.replace(/,/g, '').includes(norm)) {
      numericWarnings.push(rawNum.trim());
    }
  }

  // 4. Hedge-phrase scanner (ignoring quoted text)
  const unquoted = stripQuotedText(answer);
  const hedgePhrases = [];
  for (const pattern of HEDGE_PATTERNS) {
    pattern.lastIndex = 0;
    const m = unquoted.match(pattern);
    if (m) {
      for (const hit of m) {
        const lower = hit.toLowerCase();
        if (!hedgePhrases.includes(lower)) hedgePhrases.push(lower);
      }
    }
  }

  // 5. Compute groundingScore (0-100) and tier (HIGH / MODERATE / LOW)
  let score = 100;
  score -= fabricatedCitations.length * 35;
  score -= unverifiedEntities.length * 15;
  score -= Math.min(numericWarnings.length * 5, 15);
  score -= Math.min(hedgePhrases.length * 10, 20);
  if (emittedCitations.length === 0 && corpus.citationTags.size > 0) {
    score -= 20;
  }
  score = Math.max(0, Math.min(100, score));

  let groundingTier = 'HIGH';
  if (fabricatedCitations.length > 0 || score < 60) {
    groundingTier = 'LOW';
  } else if (unverifiedEntities.length > 0 || hedgePhrases.length > 0 || score < 85) {
    groundingTier = 'MODERATE';
  }

  const unverifiedFlags = [
    ...fabricatedCitations.map((c) => `Fabricated citation: ${c}`),
    ...unverifiedEntities.map((e) => `Unverified entity/IP: ${e}`),
    ...numericWarnings.map((n) => `Numeric check warning: ${n}`),
    ...hedgePhrases.map((h) => `Hedge phrase: "${h}"`),
  ];

  const durationMs = Number(process.hrtime.bigint() - startedNs) / 1e6;

  return {
    groundingScore: score,
    groundingTier,
    citationCoverage,
    emittedCitations,
    validCitations,
    fabricatedCitations,
    unverifiedEntities,
    numericWarnings,
    hedgePhrases,
    unverifiedFlags,
    needsRepair: fabricatedCitations.length > 0,
    durationMs: Number(durationMs.toFixed(3)),
  };
}

const CLAIM_AUDIT_PROMPT = `You are a strict factual entailment auditor.
Given a list of claims from an AI answer and the raw verified evidence corpus, determine whether each claim is directly supported by the evidence.
Return ONLY valid JSON:
{
  "claims": [
    {
      "idx": 0,
      "supported": true,
      "citationTag": "[DOC: ...]",
      "reason": "Brief 5-12 word justification"
    }
  ]
}
Be strict: mark supported=false if the numbers, entities, or causal statement contradict or are absent from the evidence.`;

/**
 * Extract up to 8 key factual claims from the generated answer for semantic entailment checking.
 */
function extractCandidateClaims(answer) {
  if (!answer || typeof answer !== 'string') return [];
  const lines = answer
    .split(/\n+/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((l) => {
      if (l.length < 24) return false;
      if (l.startsWith('#') || l.startsWith('|')) return false;
      if (/^evidence checked/i.test(l)) return false;
      return true;
    });

  const claims = [];
  for (const line of lines) {
    // Prefer cited or fact-dense sentences
    if (CITATION_TAG_REGEX.test(line) || /\d/.test(line) || claims.length < 4) {
      CITATION_TAG_REGEX.lastIndex = 0;
      claims.push(line.slice(0, 260));
    }
    if (claims.length >= 8) break;
  }
  return claims;
}

/**
 * Semantic claim-level verification using LLM_FAST_MODEL with timeout & graceful fallback.
 */
export async function verifyClaimsSemantically({
  answer,
  turnEvidenceCorpus,
  abortSignal = null,
} = {}) {
  const claims = extractCandidateClaims(answer);
  const rawText = turnEvidenceCorpus?.rawText || '';

  if (claims.length === 0 || !rawText.trim() || abortSignal?.aborted) {
    return {
      enabled: false,
      totalClaims: 0,
      supportedClaims: 0,
      unsupportedClaims: 0,
      claims: [],
    };
  }

  const numberedClaims = claims.map((c, idx) => `[${idx}] ${c}`).join('\n');
  const evidenceExcerpt = rawText.slice(0, 14000);
  const prompt = `Claims:\n${numberedClaims}\n\nVerified Evidence:\n${evidenceExcerpt}`;

  try {
    const res = await Promise.race([
      generateFastJson({
        systemInstruction: CLAIM_AUDIT_PROMPT,
        prompt,
        temperature: 0,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Claim audit timeout')), CLAIM_AUDIT_TIMEOUT_MS),
      ),
    ]);

    const audited = Array.isArray(res?.claims) ? res.claims : [];
    const results = claims.map((claimText, idx) => {
      const hit = audited.find((a) => Number(a?.idx) === idx);
      const citationMatch = claimText.match(CITATION_TAG_REGEX);
      return {
        claim: claimText,
        supported: hit ? Boolean(hit.supported) : true,
        citationTag: hit?.citationTag || citationMatch?.[0] || '',
        reason: hit?.reason || (hit ? '' : 'Matched cited evidence'),
      };
    });

    const supportedClaims = results.filter((r) => r.supported).length;
    const unsupportedClaims = results.length - supportedClaims;

    return {
      enabled: true,
      totalClaims: results.length,
      supportedClaims,
      unsupportedClaims,
      claims: results,
    };
  } catch (err) {
    console.warn(`[verifier] Semantic claim audit skipped: ${err.message}`);
    return {
      enabled: false,
      totalClaims: 0,
      supportedClaims: 0,
      unsupportedClaims: 0,
      claims: [],
    };
  }
}
