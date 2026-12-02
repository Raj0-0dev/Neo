import fs from 'node:fs';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { parseDocuments } from '../src/ingest/parseDocs.js';
import { parseEmails } from '../src/ingest/parseEmails.js';
import { parseSlack } from '../src/ingest/parseSlack.js';

async function main() {
  console.log('Dataset dir:', env.DATASET_DIR);
  console.log('Data store dir:', env.DATA_STORE_DIR);

  const docRes = await parseDocuments(env.DATASET_DIR, env.DATA_STORE_DIR);
  const emailRes = parseEmails(env.DATASET_DIR);
  const slackRes = parseSlack(env.DATASET_DIR);

  console.log('\n=== Parse Summary ===');
  console.log('Documents:', docRes.stats, '-> chunks:', docRes.chunks.length);
  console.log('Emails:', emailRes.stats, '-> chunks:', emailRes.chunks.length);
  console.log('Slack:', slackRes.stats, '-> chunks:', slackRes.chunks.length);
  console.log(
    'Total unstructured chunks:',
    docRes.chunks.length + emailRes.chunks.length + slackRes.chunks.length,
  );

  // 1. Sample dense PDF table page
  const pdfTableChunk =
    docRes.chunks.find((c) => c.citation_tag === '[DOC: Q3_2026_Financial_Summary.pdf#p2]') ||
    docRes.chunks.find((c) => c.filename.endsWith('.pdf'));
  console.log('\n=== Sample 1: Dense PDF Page ===');
  console.log('Citation:', pdfTableChunk?.citation_tag);
  console.log('Entity IDs:', pdfTableChunk?.entity_ids);
  console.log(pdfTableChunk?.text.slice(0, 900));

  // 2. Sample EM-0070 (with inlined attachment + Indian comma shadow numbers)
  const em70 = emailRes.chunks.find(
    (c) => c.source_type === 'email' && c.citation_tag === '[EMAIL: EM-0070]',
  );
  const em70Att = emailRes.chunks.find(
    (c) => c.source_type === 'email_attachment' && c.parent_email_id === 'EM-0070',
  );
  console.log('\n=== Sample 2: EM-0070 (Inlined Attachment + Shadow Numbers) ===');
  console.log('Entity IDs:', em70?.entity_ids);
  console.log('Separate attachment chunk:', em70Att?.chunk_id, em70Att?.filename);
  console.log(em70?.text.slice(0, 1100));
  console.log('...tail...\n', em70?.text.slice(-300));

  // 3. Sample EM-0018 (CR-512 attachment)
  const em18 = emailRes.chunks.find(
    (c) => c.source_type === 'email' && c.citation_tag === '[EMAIL: EM-0018]',
  );
  console.log('\n=== Sample 3: EM-0018 (CR-512 DMCA Attachment) ===');
  console.log('Entity IDs:', em18?.entity_ids);
  console.log(em18?.text.slice(0, 600));

  // 4. Sample Slack thread chunk
  const slackThread = slackRes.chunks.find(
    (c) => c.text.includes('#incident-response') || c.text.includes('INC-2026-'),
  ) || slackRes.chunks[0];
  console.log('\n=== Sample 4: Enriched Slack Thread ===');
  console.log('Citation:', slackThread?.citation_tag);
  console.log('Entity IDs:', slackThread?.entity_ids);
  console.log(slackThread?.text.slice(0, 900));

  // 5. Verify glossary.json
  const glossaryPath = path.join(env.DATA_STORE_DIR, 'glossary.json');
  const glossary = JSON.parse(fs.readFileSync(glossaryPath, 'utf8'));
  console.log('\n=== Sample 5: glossary.json ===');
  console.log('Entries:', glossary.length);
  console.log(glossary.slice(0, 4));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
