import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  makeChunk,
  slugifySection,
  splitMarkdownTableAware,
} from './chunkUtils.js';

/**
 * Decode common HTML entities produced by mammoth.convertToHtml().
 */
function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Strip inline HTML tags and collapse internal whitespace inside a single table cell or line.
 */
function cleanHtmlText(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Convert an HTML <table> block into a GitHub-flavored Markdown table.
 */
function htmlTableToMarkdown(tableHtml) {
  const rows = [];
  const rowMatches = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];

  for (const rowHtml of rowMatches) {
    const cellMatches = rowHtml.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
    const cells = cellMatches.map((cell) => cleanHtmlText(cell).replace(/\|/g, '\\|'));
    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return `| ${copy.join(' | ')} |`;
  });

  if (padded.length === 1) return padded[0];
  const separator = `| ${Array(colCount).fill('---').join(' | ')} |`;
  return `\n${padded[0]}\n${separator}\n${padded.slice(1).join('\n')}\n`;
}

/**
 * Convert mammoth HTML output into clean Markdown preserving headings, lists, and tables.
 */
function mammothHtmlToMarkdown(html) {
  let md = html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (table) =>
    htmlTableToMarkdown(table),
  );

  md = md
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, inner) => {
      const hashes = '#'.repeat(Math.min(4, Number(level)));
      return `\n${hashes} ${cleanHtmlText(inner)}\n`;
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${cleanHtmlText(inner)}`)
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => {
      const text = cleanHtmlText(inner);
      return text ? `\n${text}\n` : '';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(md)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Reconstruct a single PDF page in top-to-bottom, left-to-right visual order using item coordinates.
 */
export function reconstructPdfPageText(textContent) {
  const items = (textContent?.items || [])
    .filter((item) => typeof item.str === 'string' && item.str.trim().length > 0)
    .map((item) => ({
      str: item.str,
      x: item.transform?.[4] ?? 0,
      y: item.transform?.[5] ?? 0,
      width: item.width ?? 0,
    }));

  if (items.length === 0) return '';

  // Sort top-to-bottom (descending y), then left-to-right (ascending x)
  items.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 3) return b.y - a.y;
    return a.x - b.x;
  });

  const rows = [];
  for (const item of items) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow.y - item.y) <= 3) {
      lastRow.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  const lines = rows.map((row) => {
    row.items.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEnd = null;
    for (const it of row.items) {
      const text = it.str.trim();
      if (!text) continue;
      if (prevEnd !== null) {
        const gap = it.x - prevEnd;
        if (gap > 16) {
          line += ' | ';
        } else if (gap > 0.5) {
          line += ' ';
        }
      }
      line += text;
      prevEnd = it.x + (it.width > 0 ? it.width : text.length * 4.5);
    }
    return line.trim();
  });

  return lines.filter(Boolean).join('\n');
}

/**
 * Extract structured glossary entries from internal_glossary_and_acronyms.md.
 */
export function extractGlossaryEntries(markdownText) {
  const entries = [];
  let currentCategory = 'General';
  const lines = markdownText.replace(/\r\n/g, '\n').split('\n');

  for (const line of lines) {
    const headingMatch = line.match(/^##\s+(.+)$/);
    if (headingMatch) {
      currentCategory = headingMatch[1].trim();
      continue;
    }

    if (!line.trim().startsWith('|')) continue;
    if (/^\|[\s:|-]+\|$/.test(line.trim())) continue;

    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());

    if (cells.length < 2) continue;
    const rawTerm = cells[0].replace(/\*\*/g, '').replace(/`/g, '').trim();
    if (/^(Term \/ Acronym|Formal Policy Term|Artifact \/ Table)$/i.test(rawTerm)) {
      continue;
    }

    const definition = cells
      .slice(1)
      .join(' — ')
      .replace(/\*\*/g, '')
      .trim();

    const parenMatch = rawTerm.match(/^(.+?)\s*\(([^)]+)\)$/);
    const aliases = [];
    let primaryTerm = rawTerm;
    if (parenMatch) {
      primaryTerm = parenMatch[1].trim();
      aliases.push(parenMatch[2].trim());
    }
    if (primaryTerm.includes('/')) {
      for (const part of primaryTerm.split('/')) {
        const trimmed = part.trim();
        if (trimmed) aliases.push(trimmed);
      }
    }

    entries.push({
      term: primaryTerm,
      raw_term: rawTerm,
      aliases: Array.from(new Set(aliases)),
      definition,
      category: currentCategory,
    });
  }

  return entries;
}

/**
 * Parse a single PDF document into page-indexed chunks ([DOC: filename#pN]).
 */
async function parsePdfFile(filePath, filename) {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdf = await pdfjsLib.getDocument({ data, verbosity: 0 }).promise;
  const chunks = [];
  const docTitle = filename.replace(/\.pdf$/i, '').replace(/_/g, ' ');

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = reconstructPdfPageText(textContent);
    if (!pageText) continue;

    const citationTag = `[DOC: ${filename}#p${pageNum}]`;
    const blocks = splitMarkdownTableAware(pageText, 2400);

    blocks.forEach((block, idx) => {
      const suffix = blocks.length > 1 ? `_part${idx + 1}` : '';
      chunks.push(
        makeChunk({
          chunkId: `doc::${filename}::p${pageNum}${suffix}`,
          sourceType: 'document',
          filename,
          citationTag,
          title: docTitle,
          section: `Page ${pageNum}${blocks.length > 1 ? ` (${idx + 1}/${blocks.length})` : ''}`,
          body: block.content,
        }),
      );
    });
  }

  return { chunks, pageCount: pdf.numPages };
}

/**
 * Parse a DOCX document into heading/table-aware chunks ([DOC: filename#section]).
 */
async function parseDocxFile(filePath, filename) {
  const { value: html } = await mammoth.convertToHtml({ path: filePath });
  const markdown = mammothHtmlToMarkdown(html);
  const blocks = splitMarkdownTableAware(markdown, 2200);
  const docTitle = filename.replace(/\.docx$/i, '').replace(/_/g, ' ');

  return blocks.map((block, idx) => {
    const slug = slugifySection(block.heading, `sec-${idx + 1}`);
    return makeChunk({
      chunkId: `doc::${filename}::${idx + 1}_${slug}`,
      sourceType: 'document',
      filename,
      citationTag: `[DOC: ${filename}#${slug}]`,
      title: docTitle,
      section: block.heading,
      body: block.content,
    });
  });
}

/**
 * Parse an MD or TXT document into heading/table-aware chunks ([DOC: filename#section]).
 */
function parseTextOrMarkdownFile(filePath, filename) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const blocks = splitMarkdownTableAware(raw, 2200);
  const docTitle = filename.replace(/\.(md|txt)$/i, '').replace(/_/g, ' ');

  const chunks = blocks.map((block, idx) => {
    const slug = slugifySection(block.heading, `sec-${idx + 1}`);
    return makeChunk({
      chunkId: `doc::${filename}::${idx + 1}_${slug}`,
      sourceType: 'document',
      filename,
      citationTag: `[DOC: ${filename}#${slug}]`,
      title: docTitle,
      section: block.heading,
      body: block.content,
    });
  });

  return { chunks, raw };
}

/**
 * Parse all 30 files in mwi_dataset/documents/ and write data_store/glossary.json.
 */
export async function parseDocuments(datasetDir, dataStoreDir) {
  const docsDir = path.join(datasetDir, 'documents');
  const files = fs.readdirSync(docsDir).sort();

  const allChunks = [];
  const stats = {
    totalFiles: files.length,
    pdfFiles: 0,
    pdfPages: 0,
    docxFiles: 0,
    mdFiles: 0,
    txtFiles: 0,
    glossaryCount: 0,
  };

  for (const filename of files) {
    const filePath = path.join(docsDir, filename);
    const ext = path.extname(filename).toLowerCase();

    if (ext === '.pdf') {
      const { chunks, pageCount } = await parsePdfFile(filePath, filename);
      allChunks.push(...chunks);
      stats.pdfFiles += 1;
      stats.pdfPages += pageCount;
    } else if (ext === '.docx') {
      const chunks = await parseDocxFile(filePath, filename);
      allChunks.push(...chunks);
      stats.docxFiles += 1;
    } else if (ext === '.md' || ext === '.txt') {
      const { chunks, raw } = parseTextOrMarkdownFile(filePath, filename);
      allChunks.push(...chunks);
      if (ext === '.md') stats.mdFiles += 1;
      else stats.txtFiles += 1;

      if (filename === 'internal_glossary_and_acronyms.md') {
        const glossary = extractGlossaryEntries(raw);
        stats.glossaryCount = glossary.length;
        if (dataStoreDir) {
          fs.mkdirSync(dataStoreDir, { recursive: true });
          fs.writeFileSync(
            path.join(dataStoreDir, 'glossary.json'),
            JSON.stringify(glossary, null, 2),
            'utf8',
          );
        }
      }
    }
  }

  return { chunks: allChunks, stats };
}
