import { runAgentTurn } from '../src/services/orchestrator/agentLoop.js';
import { closeSqlite } from '../src/config/sqlite.js';

async function main() {
  const history = [];

  // Query 1: Cross-source incident (INC-2026-008)
  console.log('\n================ QUERY 1: INC-2026-008 ================');
  const q1 = 'What caused INC-2026-008, who owned it, and how long did it take to notify users?';
  const r1 = await runAgentTurn({
    query: q1,
    history,
    onStatus: (s) => console.log('[status]', s),
  });
  console.log('Tools called:', r1.trace.tool_calls.map((t) => t.tool));
  console.log('Valid citations in corpus:', r1.turnEvidenceCorpus.citationTags.size);
  console.log('\nAnswer:\n', r1.answer);

  // Query 2: EM-0070 / AG-09 fraud alert
  console.log('\n================ QUERY 2: EM-0070 / AG-09 ================');
  const q2 = 'What did HDFC flag in EM-0070 regarding NovaTalent Agency (AG-09), and which creators/payouts were listed?';
  const r2 = await runAgentTurn({
    query: q2,
    history,
    onStatus: (s) => console.log('[status]', s),
  });
  console.log('Tools called:', r2.trace.tool_calls.map((t) => t.tool));
  console.log('\nAnswer:\n', r2.answer);

  history.push({ role: 'user', content: q2 });
  history.push({ role: 'assistant', content: r2.answer });

  // Query 3: Follow-up using "they" / coreference resolution
  console.log('\n================ QUERY 3: Follow-up ("they") ================');
  const q3 = 'In SQLite, what is their current payout status and are there any fraud overrides for those creators?';
  const r3 = await runAgentTurn({
    query: q3,
    history,
    onStatus: (s) => console.log('[status]', s),
  });
  console.log('Rewritten query:', r3.trace.rewritten.rewritten_query);
  console.log('Tools called:', r3.trace.tool_calls.map((t) => t.tool));
  console.log('\nAnswer:\n', r3.answer);

  closeSqlite();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
