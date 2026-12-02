import { queryEnterpriseDb } from '../src/services/tools/sqlTool.js';
import { searchLogs, getLogContext } from '../src/services/tools/logTool.js';
import {
  getEntityProfile,
  getIncidentBundle,
  getThread,
  getDocPage,
} from '../src/services/tools/bundleTools.js';
import { isLogsAttached, closeSqlite } from '../src/config/sqlite.js';

async function main() {
  console.log('Logs DB attached to enterprise DB:', isLogsAttached());

  // 1. Cross-DB join: transactions <-> logs.payment_gateway_log
  console.log('\n=== Test 1: Cross-DB Join (transactions <-> logs.payment_gateway_log) ===');
  const joinRes = queryEnterpriseDb({
    sql: `
      SELECT t.txn_id, t.creator_id, t.amount_inr, t.status AS txn_status,
             p.line_number, p.event_type, p.error_code
      FROM transactions t
      JOIN logs.payment_gateway_log p ON t.txn_id = p.txn_id
      WHERE p.status = 'FAILED'
      ORDER BY p.line_number ASC
    `,
    limit: 5,
  });
  console.log('ok:', joinRes.ok, 'returned:', joinRes.returned_count, 'total:', joinRes.total_matching_rows, 'truncated:', joinRes.truncated);
  console.log('sample row:', joinRes.rows?.[0]);

  // 2. Overflow detection
  console.log('\n=== Test 2: SQL Overflow (transactions limit=3) ===');
  const overflowRes = queryEnterpriseDb({
    sql: 'SELECT txn_id, creator_id, amount_inr FROM transactions ORDER BY txn_id',
    limit: 3,
    offset: 0,
  });
  console.log({
    total_matching_rows: overflowRes.total_matching_rows,
    returned_count: overflowRes.returned_count,
    truncated: overflowRes.truncated,
    next_offset: overflowRes.next_offset,
  });

  // 3. Read-only guard check
  console.log('\n=== Test 3: Read-Only SQL Guard ===');
  console.log(queryEnterpriseDb({ sql: 'DELETE FROM employees' }));

  // 4. get_entity_profile("CR-601") + SQL->Hybrid Fallback ("EMP-125")
  console.log('\n=== Test 4: getEntityProfile("CR-601", "EMP-125") ===');
  const cr601 = await getEntityProfile('CR-601');
  console.log('CR-601 found_in_sql:', cr601.found_in_sql, 'payouts:', cr601.sql_records.payouts?.length);
  const emp125 = await getEntityProfile('EMP-125');
  console.log('EMP-125 found_in_sql:', emp125.found_in_sql, 'fallback citations:', emp125.fallback_knowledge.map((k) => k.citation_tag));

  // 5. search_logs & get_log_context
  console.log('\n=== Test 5: searchLogs + getLogContext ===');
  const logSearch = searchLogs({
    filename: 'cloud_acl_audit.json',
    action_or_event: 'PUT_BUCKET_ACL',
    limit: 3,
  });
  console.log('cloud_acl hits:', logSearch.returned_count, 'first citation:', logSearch.hits?.[0]?.citation);
  if (logSearch.hits?.[0]) {
    const ctx = getLogContext({
      filename: 'cloud_acl_audit.json',
      line_number: logSearch.hits[0].line_number,
      window: 2,
    });
    console.log('context lines:', ctx.lines.map((l) => `${l.is_target ? '>>>' : '   '} ${l.citation}`));
  }

  // 6. Incident bundle + Thread + Doc page
  console.log('\n=== Test 6: Incident Bundle, Thread, Doc Page ===');
  const inc = await getIncidentBundle('INC-2026-008');
  console.log('INC-2026-008:', inc.incident?._citation, 'owner:', inc.owner?.name, 'knowledge_hits:', inc.knowledge_hits.length);
  const thr = getThread('EM-0070');
  console.log('EM-0070 thread:', thr.thread_id, 'messages:', thr.messages?.length);
  const page = getDocPage({ filename: 'Q3_2026_Financial_Summary.pdf', page: 2 });
  console.log('Doc page chunks:', page.chunks.length, page.chunks[0]?.citation_tag);

  closeSqlite();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
