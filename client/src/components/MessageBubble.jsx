import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { User, Compass, ChevronDown, BookOpen, GitBranch, Cpu, RotateCcw } from 'lucide-react';
import EvidenceMap from './EvidenceMap.jsx';
import AgentTrace from './AgentTrace.jsx';

const CITATION_REGEX = /\[(DOC|SQL|LOG|EMAIL|SLACK):\s*([^\]]+)\]/g;

const PILL_STYLES = {
  DOC: 'bg-stone-100 dark:bg-stone-800/90 text-stone-800 dark:text-stone-200 border-stone-300 dark:border-stone-700/80 hover:bg-stone-200 dark:hover:bg-stone-700/90',
  SQL: 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/70',
  LOG: 'bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-900/70',
  EMAIL: 'bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/70',
  SLACK: 'bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-800/70 hover:bg-teal-100 dark:hover:bg-teal-900/70',
};

/**
 * Replace inline [TYPE: ref] tags with compact numbered [1], [2] cite:// links,
 * clean up punctuation between adjacent citations, and return the ordered citation list.
 */
function formatNumberedCitations(markdown, storedCitations = []) {
  if (!markdown) return { formattedText: '', citations: [] };

  const keyToNum = new Map();
  const citations = [];

  const getOrAddCitation = (type, rawRef) => {
    const ref = rawRef.trim();
    const key = `${type}:${ref}`;
    if (keyToNum.has(key)) {
      return { num: keyToNum.get(key), type, ref };
    }
    const num = citations.length + 1;
    keyToNum.set(key, num);
    citations.push({ num, type, ref, label: `${type}: ${ref}` });
    return { num, type, ref };
  };

  // Remove commas sitting purely between adjacent citation tags (e.g. "[SQL: ...], [DOC: ...]" -> "[SQL: ...] [DOC: ...]")
  const normalizedInput = markdown.replace(/\]\s*,\s*\[(?=(?:DOC|SQL|LOG|EMAIL|SLACK):)/g, '] [');

  const formattedText = normalizedInput.replace(CITATION_REGEX, (_full, type, rawRef) => {
    const { num, ref } = getOrAddCitation(type, rawRef);
    return `[${num}](cite://${type}/${encodeURIComponent(ref)})`;
  });

  for (const tag of storedCitations || []) {
    const m = String(tag).match(/^\[(DOC|SQL|LOG|EMAIL|SLACK):\s*([^\]]+)\]$/);
    if (m) getOrAddCitation(m[1], m[2]);
  }

  return { formattedText, citations };
}

/**
 * Extract salient entities, code tokens, numbers, and proper names from an answer
 * so CitationDrawer can highlight matching evidence in DOC/EMAIL sources.
 */
function extractHighlightTerms(text) {
  if (!text) return [];
  const terms = new Set();

  const patterns = [
    /\b(?:EMP|CR|AG|PAY|TXN|STR|OVR|PRJ|PERM|EM|SL|THR)-\d+\b/g,
    /\b[A-Z]{2,8}-\d{2,8}\b/g,
    /\bINC-\d{4}-\d+\b/g,
    /\bPG_ERR_\d+\b|\bERR_[A-Z0-9_]+\b/g,
    /\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g,
    /`([^`]{2,40})`/g,
    /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\b/g,
    /\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b/g,
    /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}\b/g,
  ];

  for (const regex of patterns) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const val = (m[1] || m[0]).trim();
      if (val.length >= 3) terms.add(val);
    }
  }

  return Array.from(terms).slice(0, 14);
}

const makeMarkdownComponents = (onSelectCitation, highlightTerms) => ({
  h1: ({ children }) => (
    <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50 tracking-tight mt-5 mb-2.5 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-[16.5px] font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight mt-5 mb-2 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-[15.5px] font-semibold text-zinc-800 dark:text-zinc-200 mt-4 mb-1.5 first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="text-[15.5px] leading-[1.78] text-zinc-700 dark:text-zinc-200 my-3 first:mt-0 last:mb-0">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-zinc-950 dark:text-zinc-50">{children}</strong>
  ),
  em: ({ children }) => (
    <em className="italic text-zinc-600 dark:text-zinc-300">{children}</em>
  ),
  ul: ({ children }) => (
    <ul className="list-disc pl-5 my-3 space-y-2.5 text-[15.5px] leading-[1.75] text-zinc-700 dark:text-zinc-200 marker:text-amber-600 dark:marker:text-amber-400/80">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 my-3 space-y-2.5 text-[15.5px] leading-[1.75] text-zinc-700 dark:text-zinc-200 marker:text-amber-600 dark:marker:text-amber-400/80">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1 [&>p]:my-1.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-amber-500/70 pl-4 my-3.5 text-zinc-600 dark:text-zinc-300 italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-5 border-zinc-200 dark:border-zinc-800/80" />,
  code: ({ inline, className, children }) => {
    const isBlock = !inline && (className?.includes('language-') || String(children).includes('\n'));
    if (isBlock) {
      return (
        <pre className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0B0C0E] p-4 my-3.5 overflow-x-auto text-[13px] font-mono text-zinc-800 dark:text-zinc-200 leading-relaxed">
          <code>{children}</code>
        </pre>
      );
    }
    return (
      <code className="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700/60 text-amber-800 dark:text-amber-300 font-mono text-[13.5px]">
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left border-collapse text-[13.5px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-zinc-100 dark:bg-[#171A1F] text-zinc-700 dark:text-zinc-300 border-b border-zinc-200 dark:border-zinc-800">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="px-3.5 py-2.5 font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3.5 py-2.5 text-zinc-700 dark:text-zinc-300 border-t border-zinc-200 dark:border-zinc-800/70">
      {children}
    </td>
  ),
  a: ({ href, children }) => {
    if (href && href.startsWith('cite://')) {
      const rest = href.slice('cite://'.length);
      const slashIdx = rest.indexOf('/');
      const type = rest.slice(0, slashIdx);
      const ref = decodeURIComponent(rest.slice(slashIdx + 1));
      const pillClass = PILL_STYLES[type] || PILL_STYLES.DOC;

      return (
        <button
          type="button"
          title={`${type}: ${ref}`}
          onClick={() => onSelectCitation?.({ type, ref, highlightTerms })}
          className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 mx-0.5 rounded border text-[10.5px] font-mono font-semibold leading-none transition cursor-pointer align-super ${pillClass}`}
        >
          {children}
        </button>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-amber-700 dark:text-amber-400 underline underline-offset-2 hover:text-amber-600 dark:hover:text-amber-300"
      >
        {children}
      </a>
    );
  },
});

export default function MessageBubble({
  message,
  onSelectCitation,
  onInvestigateEntity = null,
  onRetry = null,
  renderFooter = null,
}) {
  const [traceOpen, setTraceOpen] = useState(false);
  const [activePanel, setActivePanel] = useState(null); // null | 'citations' | 'map'
  const isUser = message.role === 'user';

  const { formattedText, citations } = useMemo(
    () =>
      isUser
        ? { formattedText: message.content, citations: [] }
        : formatNumberedCitations(message.content, message.citations),
    [isUser, message.content, message.citations],
  );

  const highlightTerms = useMemo(
    () => (isUser ? [] : extractHighlightTerms(message.content)),
    [isUser, message.content],
  );

  const components = useMemo(
    () => makeMarkdownComponents(onSelectCitation, highlightTerms),
    [onSelectCitation, highlightTerms],
  );

  return (
    <div className={`flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="w-8 h-8 rounded-xl bg-amber-500/15 dark:bg-amber-500/10 border border-amber-500/30 dark:border-amber-500/25 flex items-center justify-center shrink-0 mt-0.5">
          <Compass className="w-4 h-4 text-amber-600 dark:text-amber-400" />
        </div>
      )}

      <div
        className={`rounded-2xl ${
          isUser
            ? 'w-fit max-w-md break-words px-4 py-3 bg-zinc-950 dark:bg-[#2B2722] border border-zinc-900 dark:border-[#3D3730] text-white dark:text-[#FAF7F2] text-[15px] leading-[1.6] shadow-sm'
            : 'max-w-4xl px-6 py-5 bg-white dark:bg-[#1F1D19] border border-zinc-300/90 dark:border-[#302C26] text-zinc-800 dark:text-[#EAE4DC] w-full shadow-sm dark:shadow-none'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <>
            {!message.isStreaming && message.trace && (
              <div className="mb-3.5 pb-3 border-b border-zinc-200/80 dark:border-[#302C26]">
                <button
                  type="button"
                  onClick={() => setTraceOpen((v) => !v)}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-[#3D3730] bg-zinc-50 dark:bg-[#171512] hover:bg-zinc-100 dark:hover:bg-[#27241F] text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300 transition cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  <span>
                    Agent Trace • {message.trace.tool_calls?.length ?? 0} tools
                    {message.verification?.durationMs != null
                      ? ` • ${message.verification.durationMs}ms audit`
                      : ''}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${traceOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {traceOpen && (
                  <AgentTrace trace={message.trace} verification={message.verification} />
                )}
              </div>
            )}

            {formattedText ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                urlTransform={(url) => url}
                components={components}
              >
                {formattedText}
              </ReactMarkdown>
            ) : (
              <span className="text-[15px] text-zinc-400 dark:text-zinc-500 italic">
                Neo is investigating...
              </span>
            )}
          </>
        )}

        {!isUser && !message.isStreaming && (citations.length > 0 || renderFooter) && (
          <div className="mt-4 pt-3 border-t border-zinc-200/80 dark:border-[#302C26]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {citations.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActivePanel((prev) => (prev === 'citations' ? null : 'citations'))
                      }
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#3D3730] bg-zinc-50 dark:bg-[#171512] hover:bg-zinc-100 dark:hover:bg-[#27241F] text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>Citations ({citations.length})</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          activePanel === 'citations' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActivePanel((prev) => (prev === 'map' ? null : 'map'))}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#3D3730] bg-zinc-50 dark:bg-[#171512] hover:bg-zinc-100 dark:hover:bg-[#27241F] text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Evidence Map</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          activePanel === 'map' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </>
                )}
              </div>

              {renderFooter && renderFooter(message)}
              {message.isError && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-700/60 bg-rose-950/50 hover:bg-rose-900/60 text-xs font-medium text-rose-200 transition cursor-pointer ml-auto"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>

            {activePanel === 'citations' && citations.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {citations.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => onSelectCitation?.({ type: c.type, ref: c.ref, highlightTerms })}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono font-medium transition cursor-pointer ${
                      PILL_STYLES[c.type] || PILL_STYLES.DOC
                    }`}
                  >
                    <span className="opacity-70">{c.num}.</span>
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            )}

            {activePanel === 'map' && citations.length > 0 && (
              <EvidenceMap
                citations={citations}
                answerText={message.content}
                highlightTerms={highlightTerms}
                onSelectCitation={onSelectCitation}
                onInvestigateEntity={onInvestigateEntity}
              />
            )}
          </div>
        )}
      </div>

      {isUser && (
        <div className="w-8 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 flex items-center justify-center shrink-0 mt-0.5">
          <User className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
        </div>
      )}
    </div>
  );
}
