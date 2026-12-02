import { Type } from '@google/genai';
import { env } from '../../config/env.js';
import { generateWithTools, streamAnswer, generateText } from '../llm/llmClient.js';
import { hybridSearch } from '../retrieval/hybridSearch.js';
import { ENTERPRISE_SCHEMA_PROMPT } from '../tools/schemaPrompt.js';
import { queryEnterpriseDb } from '../tools/sqlTool.js';
import { searchLogs, getLogContext, VALID_LOG_FILENAMES } from '../tools/logTool.js';
import {
  getEntityProfile,
  getIncidentBundle,
  getThread,
  getDocPage,
} from '../tools/bundleTools.js';
import { runPreflight } from './preflight.js';
import { rewriteQuery } from './rewriter.js';
import { packContext } from './contextPacker.js';
import {
  GROUNDING_SYSTEM_PROMPT,
  buildCitationRepairPrompt,
} from '../verification/groundingPrompt.js';
import { verifyGroundedAnswer } from '../verification/verifier.js';

const MAX_ITERATIONS = 6;

const TOOL_DECLARATIONS = [
  {
    name: 'search_knowledge',
    description:
      'Hybrid vector + FTS5 search across all MWI documents, emails, email attachments, and Slack threads.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search query or entity IDs' },
        topK: { type: Type.INTEGER, description: 'Number of chunks to return (default 8)' },
        source_type: {
          type: Type.STRING,
          enum: ['document', 'email', 'email_attachment', 'slack'],
          description: 'Optional filter; omit unless user specifically asks for one source type.',
        },
        start_date: { type: Type.STRING, description: 'Optional UTC ISO start date' },
        end_date: { type: Type.STRING, description: 'Optional UTC ISO end date' },
      },
      required: ['query'],
    },
  },
  {
    name: 'query_enterprise_db',
    description:
      'Execute a read-only SQLite SELECT/WITH query against mwi_enterprise.db (and attached logs.* tables).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sql: { type: Type.STRING, description: 'Single read-only SELECT or WITH query' },
        limit: { type: Type.INTEGER, description: 'Max rows to return (default 25, max 100)' },
        offset: { type: Type.INTEGER, description: 'Row offset for pagination' },
      },
      required: ['sql'],
    },
  },
  {
    name: 'search_logs',
    description: 'Search structured and FTS5 system/audit/CSV logs with exact 1-indexed line numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: {
          type: Type.STRING,
          enum: VALID_LOG_FILENAMES,
          description: 'Optional exact log filename filter',
        },
        query: { type: Type.STRING, description: 'FTS5 or substring search text' },
        emp_id: { type: Type.STRING },
        creator_id: { type: Type.STRING },
        ip: { type: Type.STRING },
        status: { type: Type.STRING },
        action_or_event: { type: Type.STRING },
        start_date: { type: Type.STRING },
        end_date: { type: Type.STRING },
        limit: { type: Type.INTEGER },
      },
    },
  },
  {
    name: 'get_log_context',
    description: 'Fetch +-10 surrounding lines around a specific log line_number.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, enum: VALID_LOG_FILENAMES },
        line_number: { type: Type.INTEGER },
        window: { type: Type.INTEGER },
      },
      required: ['filename', 'line_number'],
    },
  },
  {
    name: 'get_entity_profile',
    description:
      'Fetch complete SQL profile for EMP-xxx, CR-xxx, AG-xxx, PAY-xxx, TXN-xxx with automatic Hybrid/Log fallback.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entity_id: { type: Type.STRING },
      },
      required: ['entity_id'],
    },
  },
  {
    name: 'get_incident_bundle',
    description: 'Fetch incident SQL row, owner, postmortem chunks, Slack threads, and logs for INC-YYYY-xxx.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        incident_id: { type: Type.STRING },
      },
      required: ['incident_id'],
    },
  },
  {
    name: 'get_thread',
    description: 'Fetch full email thread (EM-xxxx/THR-xxxx) with attachments or Slack thread (SL-xxxx).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ref_id: { type: Type.STRING },
      },
      required: ['ref_id'],
    },
  },
  {
    name: 'get_doc_page',
    description: 'Fetch a specific document page (PDF) or all sections (DOCX/MD/TXT).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING },
        page: { type: Type.INTEGER },
      },
      required: ['filename'],
    },
  },
];

function stableArgsKey(name, args) {
  const sorted = {};
  for (const k of Object.keys(args || {}).sort()) {
    sorted[k] = args[k];
  }
  return `${name}:${JSON.stringify(sorted)}`;
}

async function executeToolCall(name, args = {}) {
  switch (name) {
    case 'search_knowledge':
      return hybridSearch(args.query, {
        topK: args.topK ?? 8,
        sourceType: args.source_type ?? null,
        startDate: args.start_date ?? null,
        endDate: args.end_date ?? null,
      });
    case 'query_enterprise_db':
      return queryEnterpriseDb(args);
    case 'search_logs':
      return searchLogs(args);
    case 'get_log_context':
      return getLogContext(args);
    case 'get_entity_profile':
      return getEntityProfile(args.entity_id);
    case 'get_incident_bundle':
      return getIncidentBundle(args.incident_id);
    case 'get_thread':
      return getThread(args.ref_id);
    case 'get_doc_page':
      return getDocPage(args);
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

/**
 * Convert tool/preflight results into packable EvidenceItems with exact pre-stamped citations.
 */
function collectEvidenceFromResult(sourceName, result) {
  const items = [];
  if (!result) return items;

  if (sourceName === 'search_knowledge' && Array.isArray(result)) {
    for (const h of result) {
      items.push({
        key: h.chunk_id,
        type: 'knowledge',
        priority: 1,
        score: h.rrf_score ?? 0,
        citation: h.citation_tag,
        text: h.text,
      });
    }
    return items;
  }

  if (sourceName === 'query_enterprise_db' && result.ok && Array.isArray(result.rows)) {
    result.rows.forEach((row, idx) => {
      const cites = Array.isArray(row._citations) ? row._citations : [];
      items.push({
        key: cites[0] ? `sql:${cites[0]}:${idx}` : `sql:row:${JSON.stringify(row).slice(0, 80)}`,
        type: 'sql',
        priority: 3,
        score: 1,
        citations: cites,
        citation: cites[0] || null,
        text: `[SQL Result] ${JSON.stringify(row)}`,
      });
    });
    return items;
  }

  if (sourceName === 'search_logs' && result.ok && Array.isArray(result.hits)) {
    for (const h of result.hits) {
      items.push({
        key: `log:${h.citation}`,
        type: 'log',
        priority: 2,
        score: 0.9,
        citation: h.citation,
        text: `${h.citation} ${h.raw_line || JSON.stringify(h)}`,
      });
    }
    return items;
  }

  if (sourceName === 'get_log_context' && result.ok && Array.isArray(result.lines)) {
    const citations = result.lines.map((l) => l.citation);
    const formatted = result.lines
      .map((l) => `${l.is_target ? '>>>' : '   '} ${l.citation} ${l.text}`)
      .join('\n');
    items.push({
      key: `logctx:${result.filename}:${result.target_line}`,
      type: 'log',
      priority: 2,
      score: 0.95,
      citations,
      citation: `[LOG: ${result.filename}:${result.target_line}]`,
      text: `[Log Context ${result.filename} lines ${result.start_line}-${result.end_line}]\n${formatted}`,
    });
    return items;
  }

  if (sourceName === 'get_entity_profile' && result.ok) {
    if (result.found_in_sql) {
      items.push({
        key: `profile:${result.entity_id}`,
        type: 'bundle',
        priority: 3,
        score: 1,
        text: `[Entity Profile ${result.entity_id} (SQL)]\n${JSON.stringify(result.sql_records, null, 2)}`,
      });
    }
    for (const k of result.fallback_knowledge || []) {
      items.push({
        key: `fallback:${result.entity_id}:${k.citation_tag}:${k.text.slice(0, 40)}`,
        type: 'knowledge',
        priority: 1,
        score: 0.8,
        citation: k.citation_tag,
        text: k.text,
      });
    }
    for (const l of result.fallback_logs || []) {
      items.push({
        key: `log:${l.citation}`,
        type: 'log',
        priority: 2,
        score: 0.85,
        citation: l.citation,
        text: `${l.citation} ${l.raw_line || JSON.stringify(l)}`,
      });
    }
    return items;
  }

  if (sourceName === 'get_incident_bundle' && result.ok) {
    if (result.incident) {
      items.push({
        key: `incident:${result.incident_id}`,
        type: 'bundle',
        priority: 3,
        score: 1,
        citation: result.incident._citation,
        text: `[Incident SQL ${result.incident_id}]\n${JSON.stringify({ incident: result.incident, owner: result.owner })}`,
      });
    }
    for (const k of result.knowledge_hits || []) {
      items.push({
        key: `inc_k:${result.incident_id}:${k.citation_tag}:${k.text.slice(0, 40)}`,
        type: 'knowledge',
        priority: 1,
        score: 0.85,
        citation: k.citation_tag,
        text: k.text,
      });
    }
    for (const l of result.log_hits || []) {
      items.push({
        key: `log:${l.citation}`,
        type: 'log',
        priority: 2,
        score: 0.85,
        citation: l.citation,
        text: `${l.citation} ${l.raw_line || JSON.stringify(l)}`,
      });
    }
    return items;
  }

  if (sourceName === 'get_thread' && result.ok && Array.isArray(result.messages)) {
    const citations = result.messages.map((m) => m.citation);
    items.push({
      key: `thread:${result.thread_id || result.thread_ts || citations[0]}`,
      type: 'knowledge',
      priority: 2,
      score: 0.9,
      citations,
      citation: citations[0],
      text: `[Full ${result.type}]\n${JSON.stringify(result.messages, null, 2)}`,
    });
    return items;
  }

  if (sourceName === 'get_doc_page' && result.ok && Array.isArray(result.chunks)) {
    for (const c of result.chunks) {
      items.push({
        key: c.chunk_id,
        type: 'knowledge',
        priority: 2,
        score: 0.9,
        citation: c.citation_tag,
        text: c.text,
      });
    }
  }

  return items;
}

const PLANNER_SYSTEM_PROMPT = `You are Neo, the MWI Enterprise Investigation Assistant.
You have access to 8 investigation tools across:
1. search_knowledge (Hybrid Vector + FTS5 across docs, emails, attachments, Slack)
2. query_enterprise_db (Read-only SQLite across 11 enterprise tables + 4 logs.* tables)
3. search_logs / get_log_context (exact 1-indexed log lines)
4. get_entity_profile / get_incident_bundle / get_thread / get_doc_page

${ENTERPRISE_SCHEMA_PROMPT}

Instructions:
- Inspect the Step 1 baseline evidence already retrieved below.
- If you need exact SQL aggregations, temporal role_permissions checks, cross-DB joins, or specific log lines, call the appropriate tools in parallel.
- Do NOT repeat identical tool calls.
- When you have sufficient evidence (or confirmed a negative/missing record across sources), respond briefly with "READY_TO_SYNTHESIZE" without calling any more tools.`;

const DEFAULT_SYNTHESIS_PROMPT = `You are Neo, the MWI Enterprise Investigation Assistant.
Answer the user's question using ONLY the verified evidence below.
Rules:
1. Cite every factual claim using ONLY the exact pre-stamped tags from the evidence: [DOC: filename#pN], [SQL: table:pk], [LOG: filename:line], [EMAIL: EM-xxxx], [SLACK: SL-xxxx].
2. Separate written policy from observed operational reality if they conflict.
3. If evidence is missing after checking the sources, state explicitly what was checked and what was not found. Never invent IDs, numbers, or citations.
4. State timestamps in UTC and currency in INR (₹).`;

/**
 * Run a complete investigative agent turn: preflight + rewrite -> parallel baseline ->
 * iterative tool loop (max 6) -> context packing (5500 tokens) -> streamed answer.
 */
export async function runAgentTurn({
  query,
  history = [],
  synthesisSystemPrompt = GROUNDING_SYSTEM_PROMPT,
  onStatus = null,
  onToken = null,
  abortSignal = null,
}) {
  const emitStatus = (msg) => {
    if (onStatus) onStatus(msg);
  };

  const trace = {
    preflight: null,
    rewritten: null,
    tool_calls: [],
    iterations: 0,
  };

  // Phase 1: Preflight regex ID fetch + Fast query rewrite in parallel
  emitStatus('Analyzing query & pre-fetching entities...');
  const [preflightRes, rewritten] = await Promise.all([
    runPreflight(query),
    rewriteQuery(query, history),
  ]);
  trace.preflight = preflightRes.detectedIds;
  trace.rewritten = rewritten;

  const evidenceItems = [];
  const seenCalls = new Set();

  for (const pf of preflightRes.results) {
    if (pf.kind === 'entity_profile') {
      seenCalls.add(stableArgsKey('get_entity_profile', { entity_id: pf.id }));
      evidenceItems.push(...collectEvidenceFromResult('get_entity_profile', pf.data));
    } else if (pf.kind === 'incident_bundle') {
      seenCalls.add(stableArgsKey('get_incident_bundle', { incident_id: pf.id }));
      evidenceItems.push(...collectEvidenceFromResult('get_incident_bundle', pf.data));
    } else if (pf.kind === 'thread') {
      seenCalls.add(stableArgsKey('get_thread', { ref_id: pf.id }));
      evidenceItems.push(...collectEvidenceFromResult('get_thread', pf.data));
    } else if (pf.kind === 'ip_logs') {
      seenCalls.add(stableArgsKey('search_logs', { ip: pf.id, limit: 15 }));
      evidenceItems.push(...collectEvidenceFromResult('search_logs', pf.data));
    }
  }

  // Phase 2: Parallel Dual-Engine Step 1 Baseline
  emitStatus('Searching knowledge base & SQLite...');
  const baselineTasks = [];

  for (const subQ of (rewritten.sub_queries || [rewritten.rewritten_query]).slice(0, 2)) {
    const key = stableArgsKey('search_knowledge', { query: subQ, topK: 8 });
    if (!seenCalls.has(key)) {
      seenCalls.add(key);
      baselineTasks.push(
        hybridSearch(subQ, { topK: 8 }).then((res) => {
          trace.tool_calls.push({ tool: 'search_knowledge', args: { query: subQ } });
          return collectEvidenceFromResult('search_knowledge', res);
        }),
      );
    }
  }

  for (const entId of (rewritten.detected_entities || []).slice(0, 3)) {
    if (/^(?:EMP|CR|AG|PAY|TXN)-\d+$/i.test(entId)) {
      const key = stableArgsKey('get_entity_profile', { entity_id: entId });
      if (!seenCalls.has(key)) {
        seenCalls.add(key);
        baselineTasks.push(
          getEntityProfile(entId).then((res) => {
            trace.tool_calls.push({ tool: 'get_entity_profile', args: { entity_id: entId } });
            return collectEvidenceFromResult('get_entity_profile', res);
          }),
        );
      }
    }
  }

  const baselineResults = await Promise.all(baselineTasks);
  for (const list of baselineResults) {
    evidenceItems.push(...list);
  }

  // Phase 3: Iterative Tool Loop (MAX_ITERATIONS = 6)
  const baselinePreview = packContext(evidenceItems, { maxTokens: 2500 }).packedText;
  const contents = [
    {
      role: 'user',
      parts: [
        {
          text: `User Question: ${query}\nRewritten Query: ${rewritten.rewritten_query}\n\nStep 1 Baseline Evidence:\n${baselinePreview || '(none)'}`,
        },
      ],
    },
  ];

  for (let iter = 1; iter <= MAX_ITERATIONS; iter += 1) {
    if (abortSignal?.aborted) break;
    trace.iterations = iter;

    const plannerRes = await generateWithTools({
      model: env.LLM_REASONING_MODEL,
      systemInstruction: PLANNER_SYSTEM_PROMPT,
      contents,
      functionDeclarations: TOOL_DECLARATIONS,
      temperature: 0,
      abortSignal,
    });

    if (!plannerRes.functionCalls || plannerRes.functionCalls.length === 0) {
      break;
    }

    if (plannerRes.candidateContent) {
      contents.push(plannerRes.candidateContent);
    }

    emitStatus(
      `Running ${plannerRes.functionCalls.map((c) => c.name).join(', ')}...`,
    );

    const callOutputs = await Promise.all(
      plannerRes.functionCalls.map(async (fc) => {
        const key = stableArgsKey(fc.name, fc.args);
        if (seenCalls.has(key)) {
          return {
            name: fc.name,
            response: { skipped: true, reason: 'Duplicate tool call already executed.' },
          };
        }
        seenCalls.add(key);
        trace.tool_calls.push({ tool: fc.name, args: fc.args });

        const rawResult = await executeToolCall(fc.name, fc.args);
        const collected = collectEvidenceFromResult(fc.name, rawResult);
        evidenceItems.push(...collected);

        // Compact tool response sent back to planner
        const summaryStr = JSON.stringify(rawResult);
        return {
          name: fc.name,
          response:
            summaryStr.length > 6000
              ? { truncated_for_planner: true, preview: summaryStr.slice(0, 6000) }
              : rawResult,
        };
      }),
    );

    contents.push({
      role: 'user',
      parts: callOutputs.map((out) => ({
        functionResponse: {
          name: out.name,
          response: { result: out.response },
        },
      })),
    });
  }

  // Phase 4: Pack evidence up to 5,500 tokens & stream final grounded answer
  emitStatus('Synthesizing verified answer...');
  const packed = packContext(evidenceItems, { maxTokens: 5500 });

  const synthesisContents = [
    {
      role: 'user',
      parts: [
        {
          text: `Question: ${query}\nRewritten: ${rewritten.rewritten_query}\n\nVerified Evidence (${packed.usedItems.length} items, ~${packed.estimatedTokens} tokens):\n${packed.packedText}`,
        },
      ],
    },
  ];

  let answer = await streamAnswer({
    model: env.LLM_REASONING_MODEL,
    systemInstruction: synthesisSystemPrompt,
    contents: synthesisContents,
    temperature: 0,
    onToken,
    abortSignal,
  });

  // Phase 5: Deterministic <10ms post-generation verification + 1 targeted repair pass if citation is fabricated
  let verification = verifyGroundedAnswer({
    answer,
    query,
    turnEvidenceCorpus: packed.turnEvidenceCorpus,
  });
  let repaired = false;

  if (verification.needsRepair && !abortSignal?.aborted) {
    emitStatus('Repairing unverified citation tags...');
    const repairPrompt = buildCitationRepairPrompt({
      query,
      draftAnswer: answer,
      fabricatedCitations: verification.fabricatedCitations,
      validCitations: Array.from(packed.turnEvidenceCorpus.citationTags),
    });

    const repairedText = await generateText({
      model: env.LLM_REASONING_MODEL,
      systemInstruction: synthesisSystemPrompt,
      contents: [{ role: 'user', parts: [{ text: repairPrompt }] }],
      temperature: 0,
    });

    if (repairedText && repairedText.trim()) {
      answer = repairedText.trim();
      repaired = true;
      verification = verifyGroundedAnswer({
        answer,
        query,
        turnEvidenceCorpus: packed.turnEvidenceCorpus,
      });
    }
  }

  return {
    answer,
    citations: verification.validCitations,
    verification,
    repaired,
    packed,
    turnEvidenceCorpus: packed.turnEvidenceCorpus,
    trace,
  };
}
