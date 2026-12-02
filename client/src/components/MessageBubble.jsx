import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { User, Bot } from 'lucide-react';

const CITATION_REGEX = /\[(DOC|SQL|LOG|EMAIL|SLACK):\s*([^\]]+)\]/g;

const PILL_STYLES = {
  DOC: 'bg-sky-500/15 text-sky-300 border-sky-500/30 hover:bg-sky-500/25',
  SQL: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25',
  LOG: 'bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/25',
  EMAIL: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
  SLACK: 'bg-purple-500/15 text-purple-300 border-purple-500/30 hover:bg-purple-500/25',
};

/**
 * Convert [TYPE: ref] citation tags into internal cite:// links for ReactMarkdown.
 */
function preprocessCitations(markdown) {
  if (!markdown) return '';
  return markdown.replace(CITATION_REGEX, (_full, type, rawRef) => {
    const cleanRef = rawRef.trim();
    return `[${type}: ${cleanRef}](cite://${type}/${encodeURIComponent(cleanRef)})`;
  });
}

export default function MessageBubble({
  message,
  onSelectCitation,
  renderFooter = null,
}) {
  const isUser = message.role === 'user';
  const processedContent = isUser ? message.content : preprocessCitations(message.content);

  return (
    <div className={`flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0 mt-0.5">
          <Bot className="w-4 h-4 text-emerald-400" />
        </div>
      )}

      <div
        className={`max-w-3xl rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? 'bg-emerald-600/20 border border-emerald-500/30 text-slate-100'
            : 'bg-slate-900/90 border border-slate-800 text-slate-200 w-full'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="prose prose-invert prose-sm max-w-none prose-p:my-2 prose-ul:my-2 prose-li:my-0.5 prose-headings:text-slate-100 prose-code:text-sky-300 prose-table:border-collapse prose-th:border prose-th:border-slate-700 prose-th:px-2.5 prose-th:py-1.5 prose-td:border prose-td:border-slate-800 prose-td:px-2.5 prose-td:py-1.5">
            {processedContent ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                urlTransform={(url) => url}
                components={{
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
                          onClick={() => onSelectCitation?.({ type, ref })}
                          className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md border text-[11px] font-mono font-medium transition cursor-pointer align-baseline ${pillClass}`}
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
                        className="text-sky-400 underline"
                      >
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {processedContent}
              </ReactMarkdown>
            ) : (
              <span className="text-slate-500 italic">Neo is investigating...</span>
            )}
          </div>
        )}

        {!isUser && !message.isStreaming && renderFooter && renderFooter(message)}
      </div>

      {isUser && (
        <div className="w-8 h-8 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
          <User className="w-4 h-4 text-slate-300" />
        </div>
      )}
    </div>
  );
}
