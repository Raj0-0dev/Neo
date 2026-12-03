import { useMemo, useState } from 'react';
import {
  FileText,
  Database,
  Terminal,
  Mail,
  Hash,
  Compass,
  ArrowUpRight,
  GitBranch,
  Layers,
} from 'lucide-react';

const TYPE_COLORS = {
  DOC: {
    pill: 'bg-stone-100 dark:bg-stone-800/90 text-stone-800 dark:text-stone-200 border-stone-300 dark:border-stone-700',
    stroke: '#a8a29e',
    icon: FileText,
  },
  SQL: {
    pill: 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800/70',
    stroke: '#10b981',
    icon: Database,
  },
  LOG: {
    pill: 'bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800/70',
    stroke: '#f43f5e',
    icon: Terminal,
  },
  EMAIL: {
    pill: 'bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800/70',
    stroke: '#f59e0b',
    icon: Mail,
  },
  SLACK: {
    pill: 'bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-800/70',
    stroke: '#14b8a6',
    icon: Hash,
  },
};

function extractEntitiesFromAnswer(text) {
  if (!text) return [];
  const found = new Set();
  const patterns = [
    /\bINC-\d{4}-\d+\b/g,
    /\b(?:EMP|CR|AG|PAY|TXN|STR|OVR|PRJ|PERM|EM|SL)-\d+\b/g,
    /\b[A-Z]{2,8}-\d{2,8}\b/g,
    /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g,
  ];
  for (const regex of patterns) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      found.add(m[0]);
    }
  }
  return Array.from(found).slice(0, 6);
}

function shortRef(ref) {
  if (!ref) return '';
  if (ref.length <= 28) return ref;
  return `${ref.slice(0, 25)}...`;
}

/**
 * Interactive 3-column cross-source evidence map linking Sources -> Neo Synthesis -> Key Entities.
 */
export default function EvidenceMap({
  citations = [],
  answerText = '',
  highlightTerms = [],
  onSelectCitation,
  onInvestigateEntity,
}) {
  const [viewMode, setViewMode] = useState('graph');
  const entities = useMemo(() => extractEntitiesFromAnswer(answerText), [answerText]);

  const siloGroups = useMemo(() => {
    const order = ['DOC', 'SQL', 'LOG', 'EMAIL', 'SLACK'];
    const labels = {
      DOC: 'Documents & Policies',
      SQL: 'Structured SQL Records',
      LOG: 'System & Audit Logs',
      EMAIL: 'Email Threads',
      SLACK: 'Slack Discussions',
    };
    const grouped = new Map();
    for (const c of citations) {
      const key = TYPE_COLORS[c.type] ? c.type : 'DOC';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(c);
    }
    return order
      .filter((k) => grouped.has(k))
      .map((k) => ({ type: k, label: labels[k], items: grouped.get(k) }));
  }, [citations]);

  const leftNodes = citations.slice(0, 7);
  const rightNodes = entities;
  const maxRows = Math.max(leftNodes.length, rightNodes.length, 1);
  const svgHeight = Math.max(150, maxRows * 46);
  const centerY = svgHeight / 2;

  const getRowY = (idx, total) => {
    if (total <= 1) return centerY;
    const pad = 24;
    const usable = svgHeight - pad * 2;
    return pad + (usable * idx) / (total - 1);
  };

  if (leftNodes.length === 0) return null;

  return (
    <div className="mt-3 rounded-2xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] p-4 overflow-x-auto">
      {/* Header + Silo Breakdown + View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-zinc-200/80 dark:border-[#2D2924]">
        <div className="flex flex-wrap items-center gap-1.5">
          {siloGroups.map((g) => {
            const meta = TYPE_COLORS[g.type] || TYPE_COLORS.DOC;
            const Icon = meta.icon;
            return (
              <span
                key={g.type}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono font-medium ${meta.pill}`}
              >
                <Icon className="w-3 h-3" />
                {g.type} ({g.items.length})
              </span>
            );
          })}
        </div>

        <div className="inline-flex rounded-lg border border-zinc-200 dark:border-[#302C26] bg-white dark:bg-[#1A1815] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode('graph')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition cursor-pointer ${
              viewMode === 'graph'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <GitBranch className="w-3 h-3" />
            Graph
          </button>
          <button
            type="button"
            onClick={() => setViewMode('flow')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition cursor-pointer ${
              viewMode === 'flow'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3 h-3" />
            Silo Flow
          </button>
        </div>
      </div>

      {viewMode === 'flow' ? (
        <div className="space-y-3">
          {siloGroups.map((group, idx) => {
            const meta = TYPE_COLORS[group.type] || TYPE_COLORS.DOC;
            const Icon = meta.icon;
            return (
              <div key={group.type} className="relative pl-6">
                {idx < siloGroups.length - 1 && (
                  <div className="absolute left-[9px] top-6 bottom-[-14px] w-px bg-zinc-300 dark:bg-[#302C26]" />
                )}
                <div className="absolute left-0 top-1.5 w-5 h-5 rounded-full border border-zinc-300 dark:border-[#302C26] bg-white dark:bg-[#1F1D19] flex items-center justify-center">
                  <Icon className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  {group.label}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => onSelectCitation?.({ type: c.type, ref: c.ref, highlightTerms })}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition cursor-pointer ${meta.pill}`}
                    >
                      <span className="opacity-70">{c.num}.</span>
                      <span>{shortRef(c.ref)}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          {rightNodes.length > 0 && (
            <div className="pt-2 border-t border-zinc-200/80 dark:border-[#2D2924] flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-500 mr-1">Linked Entities:</span>
              {rightNodes.map((ent) => (
                <button
                  key={ent}
                  type="button"
                  onClick={() => onInvestigateEntity?.(ent)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-300 dark:border-[#3D3730] bg-white dark:bg-[#1F1D19] hover:border-amber-500 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  {ent}
                  <ArrowUpRight className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-3">
        <div>
          <div>Verified Sources ({leftNodes.length})</div>
          <div className="text-[10px] normal-case tracking-normal text-zinc-400 dark:text-zinc-500 font-normal">
            Click to view evidence
          </div>
        </div>
        <div className="text-center">Cross-Source Synthesis</div>
        <div className="text-right">
          {rightNodes.length > 0 && (
            <>
              <div>Key Entities ({rightNodes.length})</div>
              <div className="text-[10px] normal-case tracking-normal text-amber-700/80 dark:text-amber-400/80 font-normal">
                Click to investigate
              </div>
            </>
          )}
        </div>
      </div>

      <div className="relative min-w-[600px]" style={{ height: svgHeight }}>
        {/* Bezier connector lines */}
        <svg
          viewBox={`0 0 600 ${svgHeight}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {leftNodes.map((c, idx) => {
            const y1 = getRowY(idx, leftNodes.length);
            const stroke = (TYPE_COLORS[c.type] || TYPE_COLORS.DOC).stroke;
            return (
              <path
                key={`l-${c.label}`}
                d={`M 185 ${y1} C 245 ${y1}, 245 ${centerY}, 295 ${centerY}`}
                fill="none"
                stroke={stroke}
                strokeWidth="1.6"
                strokeOpacity="0.55"
              />
            );
          })}

          {rightNodes.map((ent, idx) => {
            const y2 = getRowY(idx, rightNodes.length);
            return (
              <path
                key={`r-${ent}`}
                d={`M 305 ${centerY} C 355 ${centerY}, 355 ${y2}, 435 ${y2}`}
                fill="none"
                stroke="#d97706"
                strokeWidth="1.5"
                strokeDasharray="4 3"
                strokeOpacity="0.5"
              />
            );
          })}
        </svg>

        {/* Left Column: Clickable Source Nodes */}
        {leftNodes.map((c, idx) => {
          const y = getRowY(idx, leftNodes.length);
          const meta = TYPE_COLORS[c.type] || TYPE_COLORS.DOC;
          const Icon = meta.icon;
          return (
            <button
              key={c.label}
              type="button"
              title={`Open ${c.label}`}
              onClick={() => onSelectCitation?.({ type: c.type, ref: c.ref, highlightTerms })}
              style={{ top: y, transform: 'translateY(-50%)' }}
              className={`absolute left-0 w-[195px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono font-medium transition cursor-pointer shadow-2xs truncate ${meta.pill}`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="opacity-70">{c.num}.</span>
              <span className="truncate">{shortRef(c.ref)}</span>
            </button>
          );
        })}

        {/* Center Hub Node */}
        <div
          style={{ top: centerY, left: '50%', transform: 'translate(-50%, -50%)' }}
          className="absolute z-10 flex items-center gap-2 px-3.5 py-2 rounded-xl border border-amber-500/40 bg-white dark:bg-[#1F1D19] shadow-sm"
        >
          <Compass className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <div className="text-left">
            <div className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100 leading-tight">
              Neo Answer
            </div>
            <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
              {leftNodes.length} verified
            </div>
          </div>
        </div>

        {/* Right Column: Clickable Entity Nodes */}
        {rightNodes.map((ent, idx) => {
          const y = getRowY(idx, rightNodes.length);
          return (
            <button
              key={ent}
              type="button"
              title={`Investigate ${ent}`}
              onClick={() => onInvestigateEntity?.(ent)}
              style={{ top: y, transform: 'translateY(-50%)' }}
              className="group absolute right-0 w-[155px] flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-[#3D3730] bg-white dark:bg-[#1F1D19] hover:border-amber-500/70 dark:hover:border-amber-500/60 hover:bg-amber-50/60 dark:hover:bg-[#27241F] text-zinc-800 dark:text-zinc-200 text-[11px] font-mono font-medium transition cursor-pointer shadow-2xs"
            >
              <span className="truncate">{ent}</span>
              <ArrowUpRight className="w-3 h-3 shrink-0 text-zinc-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition" />
            </button>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
