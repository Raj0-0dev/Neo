import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, Loader2, AlertCircle, ArrowUpRight, Upload, RotateCcw } from 'lucide-react';
import MessageBubble from './MessageBubble.jsx';
import NeoMascot from './NeoMascot.jsx';

const STARTER_PROMPTS = [
  {
    label: 'INC-2026-008 root cause & SLA',
    text: 'What caused INC-2026-008, who owned it, and how long did user notification take?',
  },
  {
    label: 'EM-0070 fraud alert & AG-09 payouts',
    text: 'What did HDFC flag in EM-0070 for NovaTalent Agency (AG-09), and what are their SQL payout statuses?',
  },
  {
    label: 'Partner ad-revenue split policy',
    text: 'What is the standard Partner ad-revenue split and when is VP sign-off required?',
  },
];

export default function ChatWindow({
  activeProject = null,
  projectFilesCount = 0,
  onOpenFiles = null,
  messages,
  isStreaming,
  statusText,
  error,
  onSend,
  onRetry = null,
  onStop,
  onSelectCitation,
  renderMessageFooter = null,
}) {
  const [input, setInput] = useState('');
  const bottomRef = useRef(null);
  const requiresUpload = Boolean(
    activeProject && activeProject.id !== 'mwi' && projectFilesCount === 0,
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, statusText]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    onSend(input);
    setInput('');
  };

  const lastMsg = messages[messages.length - 1];
  const isSpeaking = isStreaming && lastMsg?.role === 'assistant' && Boolean(lastMsg.content);
  const mascotMood = error
    ? 'error'
    : isSpeaking
      ? 'speaking'
      : isStreaming
        ? 'investigating'
        : input.trim().length > 0
          ? 'typing'
          : 'idle';

  return (
    <div className="flex-1 flex flex-col h-screen min-w-0 bg-[#F2F1ED] dark:bg-[#131210] transition-colors">
      <div className="flex-1 overflow-y-auto px-6 py-8">
        <div className="max-w-4xl mx-auto space-y-6">
          {messages.length === 0 ? (
            <div className="min-h-[65vh] flex flex-col items-center justify-center text-center space-y-6">
              <NeoMascot mood={mascotMood} statusText={statusText} size="lg" theme="dark" />

              <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
                {!activeProject || activeProject.id === 'mwi'
                  ? 'What are we investigating?'
                  : `Ask anything about ${activeProject.name}`}
              </h2>

              {requiresUpload && (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-300/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-5 py-4 max-w-md text-xs text-amber-900 dark:text-amber-200">
                  <p>
                    This workspace has no files yet. Upload at least one document, log, or CSV to start querying.
                  </p>
                  {onOpenFiles && (
                    <button
                      type="button"
                      onClick={onOpenFiles}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-medium transition cursor-pointer shadow-xs"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Files
                    </button>
                  )}
                </div>
              )}

              {(!activeProject || activeProject.id === 'mwi') && (
                <div className="flex flex-wrap items-center justify-center gap-3 max-w-3xl">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt.label}
                      type="button"
                      onClick={() => onSend(prompt.text)}
                      className="group inline-flex items-center gap-2 rounded-full border border-zinc-300/90 dark:border-[#302C26] bg-white dark:bg-[#1F1D19] hover:bg-zinc-50 dark:hover:bg-[#27241F] hover:border-amber-500/60 dark:hover:border-amber-500/50 px-4 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer shadow-2xs"
                    >
                      <span>{prompt.label}</span>
                      <ArrowUpRight className="w-4 h-4 text-zinc-400 dark:text-zinc-500 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) => (
              <MessageBubble
                key={msg._id}
                message={msg}
                onSelectCitation={onSelectCitation}
                onInvestigateEntity={(entity) => {
                  if (!isStreaming) {
                    onSend(`Investigate all records, communications, and logs for ${entity}.`);
                  }
                }}
                onRetry={onRetry}
                renderFooter={renderMessageFooter}
              />
            ))
          )}

          {isStreaming && statusText && (
            <div className="flex items-center gap-2 text-xs font-medium text-amber-800 dark:text-amber-300/90 pl-11">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{statusText}</span>
            </div>
          )}

          {error && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-300 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span className="truncate">{error}</span>
              </div>
              {onRetry && !isStreaming && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-rose-400/50 dark:border-rose-700/70 bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-200 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-zinc-300/80 dark:border-[#2D2924] bg-[#F2F1ED] dark:bg-[#131210] px-6 py-4"
      >
        <div className="max-w-2xl mx-auto flex items-end gap-2.5 rounded-2xl border border-zinc-800 dark:border-[#3D3730] bg-zinc-950 dark:bg-[#26231E] p-2 shadow-sm focus-within:border-zinc-600 dark:focus-within:border-[#E89B54]/60 transition">
          <textarea
            rows={1}
            value={input}
            disabled={requiresUpload}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!requiresUpload) handleSubmit(e);
              }
            }}
            placeholder={
              requiresUpload
                ? 'Upload at least one file to this project before querying...'
                : 'Ask Neo about incidents, payouts, policies, emails, Slack, or logs...'
            }
            className="flex-1 resize-none bg-transparent px-3 py-2 text-[15px] text-zinc-100 placeholder:text-zinc-400 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3.5 py-2 text-xs font-medium transition cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={requiresUpload || !input.trim()}
              title="Send message"
              className="flex items-center justify-center rounded-xl bg-zinc-100 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed text-zinc-950 p-2.5 transition cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
