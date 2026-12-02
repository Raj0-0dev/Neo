import { useEffect, useState } from 'react';
import { X, FileText, Mail, Hash, Database, Terminal, Loader2 } from 'lucide-react';

const TYPE_META = {
  DOC: { label: 'Document', icon: FileText, color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' },
  EMAIL: { label: 'Email', icon: Mail, color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  SLACK: { label: 'Slack', icon: Hash, color: 'text-purple-400 border-purple-500/30 bg-purple-500/10' },
  SQL: { label: 'SQLite Row', icon: Database, color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
  LOG: { label: 'Log Context', icon: Terminal, color: 'text-rose-400 border-rose-500/30 bg-rose-500/10' },
};

export default function CitationDrawer({ citation, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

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

  if (!citation) return null;

  const meta = TYPE_META[citation.type] || TYPE_META.DOC;
  const Icon = meta.icon;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${meta.color}`}>
              <Icon className="w-3.5 h-3.5" />
              {meta.label}
            </span>
            <code className="text-sm text-slate-200 truncate">{citation.ref}</code>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-sm space-y-4">
          {loading && (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading verified source...</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-800 bg-rose-950/60 p-3 text-rose-200">
              {error}
            </div>
          )}

          {data?.type === 'DOC' && (
            <div className="space-y-4">
              {data.chunks.map((c) => (
                <div key={c.chunk_id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="text-xs font-medium text-sky-400 mb-2">
                    {c.citation_tag} — {c.section}
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-slate-200 leading-relaxed">
                    {c.text}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {data?.type === 'EMAIL' && data.email && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
                <h3 className="font-semibold text-slate-100 text-base">{data.email.subject}</h3>
                <div className="text-xs text-slate-400 space-y-0.5">
                  <div><strong className="text-slate-300">From:</strong> {data.email.sender}</div>
                  <div><strong className="text-slate-300">To:</strong> {(data.email.recipients || []).join(', ')}</div>
                  {data.email.cc?.length > 0 && (
                    <div><strong className="text-slate-300">Cc:</strong> {data.email.cc.join(', ')}</div>
                  )}
                  <div><strong className="text-slate-300">Date (UTC):</strong> {data.email.timestamp_utc}</div>
                </div>
                <pre className="pt-3 whitespace-pre-wrap font-sans text-slate-200 leading-relaxed border-t border-slate-800 mt-3">
                  {data.email.body}
                </pre>
              </div>
              {data.attachments?.map((att) => (
                <div key={att.filename} className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4">
                  <div className="text-xs font-medium text-amber-300 mb-2">
                    Attachment: {att.filename}
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-xs text-slate-200 overflow-x-auto">
                    {att.content}
                  </pre>
                </div>
              ))}
            </div>
          )}

          {data?.type === 'SLACK' && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-400">
                Channel: <span className="text-purple-300 font-medium">{data.channel_name}</span>
              </div>
              {data.messages?.map((m) => {
                const isTarget = m.message_id === data.target_message_id;
                return (
                  <div
                    key={m.message_id}
                    className={`rounded-xl border p-3 ${
                      isTarget
                        ? 'border-purple-500/60 bg-purple-950/30'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="font-medium text-slate-200">
                        {m.user_name} ({m.emp_id}, {m.role})
                      </span>
                      <span>{m.message_id} • {m.timestamp_utc}</span>
                    </div>
                    <p className="text-slate-200">{m.text}</p>
                  </div>
                );
              })}
            </div>
          )}

          {data?.type === 'SQL' && data.row && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-medium text-emerald-400">
                Table: {data.table} | Key: {data.primary_key}
              </div>
              <table className="w-full text-left border-collapse">
                <tbody>
                  {Object.entries(data.row).map(([k, v]) => (
                    <tr key={k} className="border-b border-slate-800/70">
                      <td className="px-4 py-2 font-mono text-xs text-slate-400 w-44">{k}</td>
                      <td className="px-4 py-2 text-slate-100 break-all">{String(v ?? 'NULL')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data?.type === 'LOG' && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 text-xs text-slate-400">
                {data.filename} (lines {data.start_line}–{data.end_line})
              </div>
              <div className="font-mono text-xs divide-y divide-slate-900">
                {data.lines?.map((l) => (
                  <div
                    key={l.line_number}
                    className={`flex gap-3 px-3 py-1.5 ${
                      l.is_target ? 'bg-rose-500/15 text-rose-100' : 'text-slate-300'
                    }`}
                  >
                    <span className="w-12 shrink-0 text-right text-slate-500 select-none">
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
