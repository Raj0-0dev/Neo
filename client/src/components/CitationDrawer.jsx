import { Children, cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { X, FileText, Mail, Hash, Database, Terminal, Loader2 } from 'lucide-react';

const TYPE_META = {
  DOC: {
    label: 'Document',
    icon: FileText,
    color: 'text-stone-800 dark:text-stone-200 border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800/80',
  },
  EMAIL: {
    label: 'Email',
    icon: Mail,
    color: 'text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/70',
  },
  SLACK: {
    label: 'Slack',
    icon: Hash,
    color: 'text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/70',
  },
  SQL: {
    label: 'SQLite Row',
    icon: Database,
    color: 'text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/70',
  },
  LOG: {
    label: 'Log Context',
    icon: Terminal,
    color: 'text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/70',
  },
};

function buildHighlightRegex(terms) {
  if (!terms || terms.length === 0) return null;
  const escaped = [...terms]
    .filter((t) => typeof t === 'string' && t.trim().length >= 3)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return null;
  return new RegExp(`(${escaped.join('|')})`, 'gi');
}

function highlightString(text, regex) {
  if (!regex || typeof text !== 'string') return text;
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="bg-amber-300/75 dark:bg-amber-500/35 text-zinc-950 dark:text-amber-100 rounded px-0.5 font-medium"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function highlightChildren(children, regex) {
  if (!regex) return children;
  return Children.map(children, (child) => {
    if (typeof child === 'string') return highlightString(child, regex);
    if (isValidElement(child) && child.props?.children) {
      return cloneElement(child, {
        ...child.props,
        children: highlightChildren(child.props.children, regex),
      });
    }
    return child;
  });
}

export default function CitationDrawer({ citation, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const bodyRef = useRef(null);

  const highlightRegex = useMemo(
    () => buildHighlightRegex(citation?.highlightTerms),
    [citation?.highlightTerms],
  );

  useEffect(() => {
    if (!citation) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);

    fetch(
      `/api/evidence?type=${encodeURIComponent(citation.type)}&ref=${encodeURIComponent(citation.ref)}`,
    )
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load evidence');
        return json;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [citation]);

  useEffect(() => {
    if (!data || !bodyRef.current) return;
    const timer = setTimeout(() => {
      const firstMark = bodyRef.current?.querySelector('mark');
      if (firstMark) {
        firstMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [data]);

  if (!citation) return null;

  const meta = TYPE_META[citation.type] || TYPE_META.DOC;
  const Icon = meta.icon;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 dark:bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-white dark:bg-[#1A1815] border-l border-zinc-200 dark:border-[#302C26] h-full flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-[#302C26]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${meta.color}`}>
              <Icon className="w-3.5 h-3.5" />
              {meta.label}
            </span>
            <code className="text-sm text-zinc-800 dark:text-zinc-200 truncate">{citation.ref}</code>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div ref={bodyRef} className="flex-1 overflow-y-auto p-5 text-sm space-y-4">
          {loading && (
            <div className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-600 dark:text-amber-400" />
              <span>Loading verified source...</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {data?.type === 'DOC' && (
            <div className="space-y-4">
              {data.chunks.map((c) => {
                const cleanBody = (c.text || '').replace(/^\[Source:[^\n]+\]\n?/, '');
                return (
                  <div key={c.chunk_id} className="rounded-xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] p-4 space-y-2">
                    <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      {c.citation_tag} — {c.section}
                    </div>
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h1: ({ children }) => <h1 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mt-3 mb-1.5">{highlightChildren(children, highlightRegex)}</h1>,
                        h2: ({ children }) => <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-3 mb-1">{highlightChildren(children, highlightRegex)}</h2>,
                        h3: ({ children }) => <h3 className="text-sm font-medium text-zinc-800 dark:text-zinc-200 mt-2.5 mb-1">{highlightChildren(children, highlightRegex)}</h3>,
                        p: ({ children }) => <p className="text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 my-2">{highlightChildren(children, highlightRegex)}</p>,
                        ul: ({ children }) => <ul className="list-disc pl-5 my-2 space-y-1 text-sm text-zinc-800 dark:text-zinc-200">{children}</ul>,
                        ol: ({ children }) => <ol className="list-decimal pl-5 my-2 space-y-1 text-sm text-zinc-800 dark:text-zinc-200">{children}</ol>,
                        li: ({ children }) => <li className="pl-0.5">{highlightChildren(children, highlightRegex)}</li>,
                        table: ({ children }) => (
                          <div className="my-2.5 overflow-x-auto rounded-lg border border-zinc-200 dark:border-[#302C26]">
                            <table className="w-full text-left border-collapse text-xs">{children}</table>
                          </div>
                        ),
                        thead: ({ children }) => <thead className="bg-zinc-100 dark:bg-[#1F1D19] border-b border-zinc-200 dark:border-[#302C26]">{children}</thead>,
                        th: ({ children }) => <th className="px-3 py-2 font-semibold text-zinc-900 dark:text-zinc-100">{highlightChildren(children, highlightRegex)}</th>,
                        td: ({ children }) => <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300 border-t border-zinc-200 dark:border-[#302C26]/70">{highlightChildren(children, highlightRegex)}</td>,
                      }}
                    >
                      {cleanBody}
                    </ReactMarkdown>
                  </div>
                );
              })}
            </div>
          )}

          {data?.type === 'EMAIL' && data.email && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] p-4 space-y-1.5">
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 text-base">
                  {highlightString(data.email.subject, highlightRegex)}
                </h3>
                <div className="text-xs text-zinc-600 dark:text-zinc-400 space-y-0.5">
                  <div><strong className="text-zinc-800 dark:text-zinc-300">From:</strong> {data.email.sender}</div>
                  <div><strong className="text-zinc-800 dark:text-zinc-300">To:</strong> {(data.email.recipients || []).join(', ')}</div>
                  {data.email.cc?.length > 0 && (
                    <div><strong className="text-zinc-800 dark:text-zinc-300">Cc:</strong> {data.email.cc.join(', ')}</div>
                  )}
                  <div><strong className="text-zinc-800 dark:text-zinc-300">Date (UTC):</strong> {data.email.timestamp_utc}</div>
                </div>
                <pre className="pt-3 whitespace-pre-wrap font-sans text-zinc-800 dark:text-zinc-200 leading-relaxed border-t border-zinc-200 dark:border-[#302C26] mt-3">
                  {highlightString(data.email.body, highlightRegex)}
                </pre>
              </div>
              {data.attachments?.map((att) => (
                <div key={att.filename} className="rounded-xl border border-amber-300 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/20 p-4">
                  <div className="text-xs font-medium text-amber-800 dark:text-amber-300 mb-2">
                    Attachment: {att.filename}
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-xs text-zinc-800 dark:text-zinc-200 overflow-x-auto">
                    {highlightString(att.content, highlightRegex)}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {data?.type === 'SLACK' && (
            <div className="space-y-2.5">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Channel: <span className="text-teal-700 dark:text-teal-300 font-medium">{data.channel_name}</span>
              </div>
              {data.messages?.map((m) => {
                const isTarget = m.message_id === data.target_message_id;
                return (
                  <div
                    key={m.message_id}
                    className={`rounded-xl border p-3 ${
                      isTarget
                        ? 'border-teal-400 dark:border-teal-600/60 bg-teal-50 dark:bg-teal-950/30'
                        : 'border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                      <span className="font-medium text-zinc-900 dark:text-zinc-200">
                        {m.user_name} ({m.emp_id}, {m.role})
                      </span>
                      <span>{m.message_id} • {m.timestamp_utc}</span>
                    </div>
                    <p className="text-zinc-800 dark:text-zinc-200">
                      {highlightString(m.text, highlightRegex)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {data?.type === 'SQL' && data.row && (
            <div className="rounded-xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] overflow-hidden">
              <div className="px-4 py-2.5 bg-zinc-100 dark:bg-[#1F1D19] border-b border-zinc-200 dark:border-[#302C26] text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Table: {data.table} | Key: {data.primary_key}
              </div>
              <table className="w-full text-left border-collapse">
                <tbody>
                  {Object.entries(data.row).map(([k, v]) => (
                    <tr key={k} className="border-b border-zinc-200 dark:border-[#302C26]/70">
                      <td className="px-4 py-2 font-mono text-xs text-zinc-500 dark:text-zinc-400 w-44">{k}</td>
                      <td className="px-4 py-2 text-zinc-900 dark:text-zinc-100 break-all">{String(v ?? 'NULL')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data?.type === 'LOG' && (
            <div className="rounded-xl border border-zinc-200 dark:border-[#302C26] bg-[#FAF9F6] dark:bg-[#131210] overflow-hidden">
              <div className="px-4 py-2 bg-zinc-100 dark:bg-[#1F1D19] border-b border-zinc-200 dark:border-[#302C26] text-xs text-zinc-600 dark:text-zinc-400">
                {data.filename} (lines {data.start_line}–{data.end_line})
              </div>
              <div className="font-mono text-xs divide-y divide-zinc-200/70 dark:divide-[#26231E]">
                {data.lines?.map((l) => (
                  <div
                    key={l.line_number}
                    className={`flex gap-3 px-3 py-1.5 ${
                      l.is_target
                        ? 'bg-rose-100/80 dark:bg-rose-500/15 text-rose-950 dark:text-rose-100'
                        : 'text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <span className="w-12 shrink-0 text-right text-zinc-400 dark:text-zinc-500 select-none">
                      {l.line_number}
                    </span>
                    <span className="break-all whitespace-pre-wrap">{l.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
