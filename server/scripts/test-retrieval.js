import { hybridSearch, buildSafeFtsQuery } from '../src/services/retrieval/hybridSearch.js';

async function main() {
  const queries = [
    {
      label: 'Policy query (Partner ad-revenue split)',
      query: 'What is the standard Partner ad revenue split and when is VP sign-off required?',
      options: { topK: 5, sourceType: 'document' },
    },
    {
      label: 'Indian-comma normalized number + email ID',
      query: 'EM-0070 800000',
      options: { topK: 5 },
    },
    {
      label: 'Attachment-only entity missing from SQLite (CR-601)',
      query: 'CR-601',
      options: { topK: 5 },
    },
  ];

  for (const q of queries) {
    console.log(`\n=== ${q.label} ===`);
    console.log('Query:', q.query);
    console.log('FTS5 query:', buildSafeFtsQuery(q.query));
    const hits = await hybridSearch(q.query, q.options);
    hits.forEach((h, i) => {
      console.log(
        `  #${i + 1} ${h.citation_tag} [${h.source_type}] rrf=${h.rrf_score.toFixed(4)} sources=${h.match_sources.join('+')} boost=${h.exact_id_boost}`,
      );
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
