const ENTITY_PATTERNS = [
  /\bEMP-\d{3,4}\b/g,
  /\bCR-\d{3,4}\b/g,
  /\bAG-\d{2,3}\b/g,
  /\bPAY-\d{4,6}\b/g,
  /\bSTR-\d{3,5}\b/g,
  /\bOVR-\d{3,5}\b/g,
  /\bPRJ-\d{2,4}\b/g,
  /\bPERM-\d{4,6}\b/g,
  /\bINC-\d{4}-\d{3,4}\b/g,
  /\bTXN-\d{5,8}\b/g,
  /\bVWR-\d{4,6}\b/g,
  /\bEM-\d{4}\b/g,
  /\bSL-\d{4}\b/g,
  /\bTHR-\d{4}\b/g,
  /\bCH-\d{2}\b/g,
  /\bPG_ERR_\d+\b/g,
  /\bERR_[A-Z0-9_]+\b/g,
  /\bIN-[A-Z0-9]{2,6}-\d{2}-\d{4,6}\b/g,
  /\b[A-Z]{2,8}-\d{2,8}\b/g,
  /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g,
];

const COMMA_NUMBER_REGEX = /\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b/g;

/**
 * Extract sorted unique MWI entity IDs, error codes, ISRCs, and IP addresses from text.
 */
export function extractEntityIds(text) {
  if (!text) return [];
  const found = new Set();
  for (const regex of ENTITY_PATTERNS) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      found.add(match[0]);
    }
  }
  return Array.from(found).sort();
}

/**
 * Normalize Indian-comma and standard comma-separated numbers (e.g. 8,00,000.00 -> 800000).
 */
export function extractShadowNumbers(text) {
  if (!text) return [];
  const shadows = new Set();
  COMMA_NUMBER_REGEX.lastIndex = 0;
  let match;
  while ((match = COMMA_NUMBER_REGEX.exec(text)) !== null) {
    const raw = match[0];
    const clean = raw.replace(/,/g, '');
    if (clean !== raw) {
      shadows.add(clean);
      if (clean.endsWith('.00')) {
        shadows.add(clean.slice(0, -3));
      }
    }
  }
  return Array.from(shadows);
}

/**
 * Append a compact shadow-number line when comma-formatted currency/numbers exist.
 */
export function appendShadowNumbers(text) {
  const shadows = extractShadowNumbers(text);
  if (shadows.length === 0) return text;
  return `${text}\n[Normalized Numbers: ${shadows.join(', ')}]`;
}

/**
 * Convert a heading string into a URL-safe citation section slug.
 */
export function slugifySection(heading, fallback = 'overview') {
  if (!heading) return fallback;
  const slug = heading
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

/**
 * Build a contextual header prepended to every chunk so retrieval sees source & citation context.
 */
export function buildContextHeader({
  sourceType,
  citationTag,
  title,
  section,
  timestampUtc,
  participants,
}) {
  const parts = [`Source: ${sourceType}`, `Citation: ${citationTag}`];
  if (title) parts.push(`Title: ${title}`);
  if (section) parts.push(`Section: ${section}`);
  if (timestampUtc) parts.push(`Timestamp: ${timestampUtc}`);
  if (participants && participants.length > 0) {
    parts.push(`Participants: ${participants.join(', ')}`);
  }
  return `[${parts.join(' | ')}]`;
}

/**
 * Split oversized Markdown text at paragraph/row boundaries while repeating GFM table headers.
 */
function splitOversizedBlock(blockText, maxChars) {
  if (blockText.length <= maxChars) return [blockText];

  const lines = blockText.split('\n');
  const pieces = [];
  let currentLines = [];
  let currentLen = 0;
  let activeTableHeader = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const nextLine = lines[i + 1] ?? '';

    const isTableRow = line.trim().startsWith('|') && line.trim().endsWith('|');
    const isTableSeparator = /^\|[\s:|-]+\|$/.test(nextLine.trim());

    if (isTableRow && isTableSeparator) {
      activeTableHeader = [line, nextLine];
    } else if (!isTableRow && !/^\|[\s:|-]+\|$/.test(line.trim())) {
      activeTableHeader = null;
    }

    const addedLen = line.length + 1;
    if (currentLen + addedLen > maxChars && currentLines.length > 0) {
      pieces.push(currentLines.join('\n').trim());
      currentLines = [];
      currentLen = 0;

      if (activeTableHeader && isTableRow && !/^\|[\s:|-]+\|$/.test(line.trim())) {
        currentLines.push(...activeTableHeader);
        currentLen += activeTableHeader.join('\n').length + 1;
      }
    }

    currentLines.push(line);
    currentLen += addedLen;
  }

  if (currentLines.length > 0) {
    pieces.push(currentLines.join('\n').trim());
  }

  return pieces.filter(Boolean);
}

/**
 * Split Markdown/plain text by headings and horizontal dividers while keeping table headers intact.
 */
export function splitMarkdownTableAware(rawText, maxChars = 2200) {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections = [];
  let currentTitle = 'Overview';
  let currentLines = [];

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    const isDivider = /^---+$/.test(line.trim());

    if (headingMatch) {
      const content = currentLines.join('\n').trim();
      if (content) {
        sections.push({ heading: currentTitle, content });
      }
      currentTitle = headingMatch[2].replace(/[`*_]/g, '').trim();
      currentLines = [line];
    } else if (isDivider) {
      const content = currentLines.join('\n').trim();
      if (content && content.length > 400) {
        sections.push({ heading: currentTitle, content });
        currentLines = [];
      }
    } else {
      currentLines.push(line);
    }
  }

  const tail = currentLines.join('\n').trim();
  if (tail) {
    sections.push({ heading: currentTitle, content: tail });
  }

  const finalBlocks = [];
  for (const sec of sections) {
    const subParts = splitOversizedBlock(sec.content, maxChars);
    subParts.forEach((part, idx) => {
      finalBlocks.push({
        heading: subParts.length > 1 ? `${sec.heading} (part ${idx + 1})` : sec.heading,
        content: part,
      });
    });
  }

  return finalBlocks;
}

/**
 * Create a standardized chunk object ready for FTS5 and LanceDB ingestion.
 */
export function makeChunk({
  chunkId,
  sourceType,
  filename,
  citationTag,
  title = '',
  section = '',
  timestampUtc = '',
  participants = [],
  parentEmailId = '',
  body,
}) {
  const cleanBody = (body || '').trim();
  const header = buildContextHeader({
    sourceType,
    citationTag,
    title,
    section,
    timestampUtc,
    participants,
  });
  const withShadows = appendShadowNumbers(cleanBody);
  const fullText = `${header}\n${withShadows}`;
  const entityIds = extractEntityIds(`${title}\n${section}\n${cleanBody}\n${participants.join(' ')}`);

  return {
    chunk_id: chunkId,
    source_type: sourceType,
    filename,
    citation_tag: citationTag,
    title,
    section,
    timestamp_utc: timestampUtc,
    participants,
    parent_email_id: parentEmailId,
    entity_ids: entityIds,
    text: fullText,
    raw_body: cleanBody,
  };
}
