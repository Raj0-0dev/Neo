const CHARS_PER_TOKEN = 4;
const DEFAULT_MAX_TOKENS = 5500;

const CITATION_TAG_REGEX = /\[(?:DOC|SQL|LOG|EMAIL|SLACK):[^\]]+\]/g;

function extractCitationTags(text) {
  if (!text) return [];
  return Array.from(new Set(text.match(CITATION_TAG_REGEX) || []));
}

/**
 * Normalize raw evidence items from tools/preflight into deduplicated packable blocks.
 */
export function normalizeEvidenceItems(rawItems) {
  const deduped = new Map();

  for (const item of rawItems) {
    if (!item || !item.text) continue;
    const key = item.key || `${item.type}:${item.citation || item.text.slice(0, 80)}`;
    if (deduped.has(key)) {
      const existing = deduped.get(key);
      if ((item.priority ?? 1) > existing.priority || (item.score ?? 0) > existing.score) {
        deduped.set(key, item);
      }
    } else {
      deduped.set(key, item);
    }
  }

  // Sort: highest priority tier first (SQL/Bundles > Logs > Knowledge), then score descending
  return Array.from(deduped.values()).sort((a, b) => {
    const pDiff = (b.priority ?? 1) - (a.priority ?? 1);
    if (pDiff !== 0) return pDiff;
    return (b.score ?? 0) - (a.score ?? 0);
  });
}

/**
 * Pack whole evidence items up to maxTokens without slicing mid-item.
 * Returns packed text + turnEvidenceCorpus for deterministic post-generation verification.
 */
export function packContext(rawItems, { maxTokens = DEFAULT_MAX_TOKENS } = {}) {
  const maxChars = maxTokens * CHARS_PER_TOKEN;
  const sorted = normalizeEvidenceItems(rawItems);

  const usedItems = [];
  const sections = [];
  let currentChars = 0;
  let droppedCount = 0;

  for (const item of sorted) {
    const block = item.text.trim();
    const blockLen = block.length + 2;

    if (usedItems.length > 0 && currentChars + blockLen > maxChars) {
      droppedCount += 1;
      continue;
    }

    usedItems.push(item);
    sections.push(block);
    currentChars += blockLen;
  }

  const packedText = sections.join('\n\n');

  // Build turnEvidenceCorpus from all retrieved items (used + metadata citations)
  const validCitations = new Set();
  const corpusChunks = [];

  for (const item of usedItems) {
    if (item.citation) validCitations.add(item.citation);
    for (const tag of item.citations || []) validCitations.add(tag);
    for (const tag of extractCitationTags(item.text)) validCitations.add(tag);
    corpusChunks.push(item.text);
  }

  return {
    packedText,
    usedItems,
    droppedCount,
    estimatedTokens: Math.ceil(packedText.length / CHARS_PER_TOKEN),
    turnEvidenceCorpus: {
      citationTags: validCitations,
      rawText: corpusChunks.join('\n'),
    },
  };
}
