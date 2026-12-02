import { useEffect, useRef, useState } from 'react';
import { Send, Square, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import MessageBubble from './MessageBubble.jsx';

const STARTER_PROMPTS = [
  'What caused INC-2026-008, who owned it, and how long did user notification take?',
  'What did HDFC flag in EM-0070 for NovaTalent Agency (AG-09), and what are their SQL payout statuses?',
  'What is the standard Partner ad-revenue split and when is VP sign-off required?',
  'Which cloud_acl_audit.json entries executed PUT_BUCKET_ACL and who had prod-sec-admin permission then?',
];

export default function ChatWindow({
  messages,
  isStreaming,
  statusText,
  error,
  onSend,
  onStop,
  onSelectCitation,
  renderMessageFooter = null,
}) {
  const [input, setInput] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusText]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    onSend(input);
    setInput('');
  };

  return (
    <div className="flex-1 flex flex-col h-screen min-w-0 bg-slate-950">
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {messages.length === 0 ? (
            <div className="pt-12 space-y-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs font-medium">
                  <Sparkles className="w-3.5 h-3.5" />
                  Hybrid RAG + Read-Only SQL + Logs
                </div>
                <h2 className="text-2xl font-semibold text-slate-100">
                  Ask Neo to investigate MWI records
                </h2>
                <p className="text-sm text-slate-400">
                  Every factual claim is backed by clickable [DOC], [SQL], [LOG], [EMAIL], or [SLACK] citations.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSend(prompt)}
                    className="text-left rounded-xl border border-slate-800 bg-slate-900/70 hover:bg-slate-900 hover:border-slate-700 p-4 text-sm text-slate-300 transition cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <MessageBubble
                key={msg._id}
                message={msg}
                onSelectCitation={onSelectCitation}
                renderFooter={renderMessageFooter}
              />
            ))
          )}

          {isStreaming && statusText && (
            <div className="flex items-center gap-2 text-xs text-sky-400 pl-11">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{statusText}</span>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-800 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-800 bg-slate-950/90 px-6 py-4"
      >
        <div className="max-w-4xl mx-auto flex items-end gap-3">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Ask Neo about incidents, payouts, policies, emails, Slack, or logs..."
            className="flex-1 resize-none rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-3 text-sm font-medium transition cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white px-4 py-3 text-sm font-medium transition cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
