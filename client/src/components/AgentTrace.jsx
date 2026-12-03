import { Cpu, Search, Layers, ShieldCheck, Sparkles } from 'lucide-react';

/**
 * Map internal tool names + args to clean, abstracted user-facing action labels
 * without exposing raw SQL queries, table schemas, or internal tool signatures.
 */
function formatAbstractAction(tc) {
  const args = tc?.args || {};
  switch (tc?.tool) {
    case 'search_knowledge':
      return {
        label: 'Hybrid Knowledge Search',
        detail: args.source_type ? `Filtered by ${args.source_type}` : 'Docs, emails & Slack',
      };
    case 'query_enterprise_db':
      return {
        label: 'Enterprise Data Lookup',
        detail: 'Cross-referenced structured records & aggregations',
      };
    case 'query_project_db':
      return {
        label: 'Project SQL Lookup',
        detail: 'Queried uploaded tabular/CSV dataset',
      };
    case 'search_logs':
      return {
        label: 'Telemetry & Log Scan',
        detail: args.filename ? `Scanned ${args.filename}` : 'System & audit logs',
      };
    case 'get_log_context':
      return {
        label: 'Log Context Inspection',
        detail: args.filename ? `Surrounding lines in ${args.filename}` : 'Surrounding log window',
      };
    case 'get_entity_profile':
      return {
        label: 'Entity Profile Lookup',
        detail: args.entity_id ? `Profile & cross-source check for ${args.entity_id}` : 'Entity records',
      };
    case 'get_incident_bundle':
      return {
        label: 'Incident Bundle Lookup',
        detail: args.incident_id ? `Compiled evidence for ${args.incident_id}` : 'Incident records',
      };
    case 'get_thread':
      return {
        label: 'Thread Context Retrieval',
        detail: args.ref_id ? `Loaded full thread ${args.ref_id}` : 'Full conversation thread',
      };
    case 'get_doc_page':
      return {
        label: 'Document Page Retrieval',
        detail: args.filename ? `Read ${args.filename}` : 'Document section',
      };
    default:
      return {
        label: 'Evidence Lookup',
        detail: 'Retrieved supporting records',
      };
  }
}

/**
 * Collapsible, abstracted investigation trace showing high-level reasoning steps
 * without exposing raw SQL queries or internal schema details.
 */
export default function AgentTrace({ trace, verification }) {
  if (!trace) return null;

  const pf = trace.preflight || {};
  const preflightIds = [
    ...(pf.entityIds || []),
    ...(pf.incidentIds || []),
    ...(pf.threadIds || []),
    ...(pf.ips || []),
  ];

  const rewritten = trace.rewritten || {};
  const toolCalls = trace.tool_calls || [];
  const routeMode = trace.routeMode || 'deep';
  const rerankStats = trace.rerankStats;

  return (
    <div className="mt-3 rounded-2xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] p-4 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-zinc-200/80 dark:border-[#2D2924]">
        <span
          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
            routeMode === 'fast'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}
        >
          {routeMode === 'fast' ? 'Fast Path (1-hop)' : `Deep Investigation (${trace.iterations || 1} iter)`}
        </span>
        {rerankStats?.rerankedHits > 0 && (
          <span className="px-2 py-0.5 rounded-full text-[11px] bg-zinc-200/70 dark:bg-[#27241F] text-zinc-700 dark:text-zinc-300">
            Reranked {rerankStats.rerankedHits} hits
            {rerankStats.promotedHits > 0 ? ` (${rerankStats.promotedHits} promoted)` : ''}
          </span>
        )}
      </div>
      {/* 1. Preflight */}
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 p-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <Sparkles className="w-3.5 h-3.5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-zinc-800 dark:text-zinc-200">
            1. Entity Detection (&lt;1ms)
          </div>
          <div className="text-zinc-600 dark:text-zinc-400 mt-0.5">
            {preflightIds.length > 0 ? (
              <span className="flex flex-wrap gap-1.5 mt-1">
                {preflightIds.map((id) => (
                  <code
                    key={id}
                    className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-[#27241F] text-zinc-800 dark:text-zinc-200 font-mono text-[11px]"
                  >
                    {id}
                  </code>
                ))}
              </span>
            ) : (
              'Interpreted natural-language query directly.'
            )}
          </div>
        </div>
      </div>

      {/* 2. Query Normalization */}
      {rewritten.rewritten_query && (
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 p-1.5 rounded-lg bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
            <Search className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              2. Query Normalization &amp; Context Resolution
            </div>
            <p className="text-zinc-700 dark:text-zinc-300 mt-0.5 leading-relaxed">
              {rewritten.rewritten_query}
            </p>
          </div>
        </div>
      )}

      {/* 3. Abstracted Evidence Retrieval Steps */}
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 p-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <Layers className="w-3.5 h-3.5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-zinc-800 dark:text-zinc-200">
            3. Cross-Source Retrieval ({toolCalls.length} step{toolCalls.length === 1 ? '' : 's'})
          </div>
          {toolCalls.length > 0 ? (
            <div className="mt-1.5 space-y-1.5">
              {toolCalls.map((tc, i) => {
                const { label, detail } = formatAbstractAction(tc);
                return (
                  <div
                    key={`${tc.tool}-${i}`}
                    className="rounded-lg border border-zinc-200 dark:border-[#2D2924] bg-white dark:bg-[#1A1815] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-emerald-700 dark:text-emerald-300">
                      {label}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {detail}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
              Resolved from pre-fetched entity context.
            </div>
          )}
        </div>
      </div>

      {/* 4. Verification */}
      {verification && (
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 p-1.5 rounded-lg bg-teal-500/15 text-teal-700 dark:text-teal-300">
            <ShieldCheck className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
              <span>4. Grounding &amp; Citation Audit</span>
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 font-normal">
                ({verification.durationMs ?? 0}ms)
              </span>
            </div>
            <div className="text-zinc-600 dark:text-zinc-400 mt-0.5 flex items-center gap-2">
              <Cpu className="w-3 h-3 shrink-0" />
              <span>
                Confidence: <strong className="text-zinc-800 dark:text-zinc-200">{verification.groundingScore}/100</strong> ({verification.groundingTier})
                {verification.repaired ? ' • Citation auto-repaired' : ''}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
