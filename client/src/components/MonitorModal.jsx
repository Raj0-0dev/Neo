import { useEffect, useState } from 'react';
import { X, RefreshCw, Activity } from 'lucide-react';

export default function MonitorModal({ open, onClose }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchStats = () => {
    setLoading(true);
    setError(null);
    fetch('/api/monitor')
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load monitor');
        return json;
      })
      .then((json) => setStats(json))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) fetchStats();
  }, [open]);

  if (!open) return null;

  const dist = stats?.groundingDistribution || { HIGH: 0, MODERATE: 0, LOW: 0 };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            <h3 className="font-semibold text-slate-100">Neo RAG Monitor</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchStats}
              disabled={loading}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto text-sm">
          {error && (
            <div className="rounded-lg border border-rose-800 bg-rose-950/60 p-3 text-rose-200">
              {error}
            </div>
          )}

          {stats && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-xs text-slate-400">Total Queries</div>
                  <div className="text-xl font-semibold text-slate-100 mt-1">{stats.totalQueries}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-xs text-slate-400">Avg Grounding</div>
                  <div className="text-xl font-semibold text-emerald-400 mt-1">
                    {stats.avgGroundingScore}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-xs text-slate-400">Citation Coverage</div>
                  <div className="text-xl font-semibold text-sky-400 mt-1">
                    {stats.avgCitationCoverage}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                  <div className="text-xs text-slate-400">Flagged Rate</div>
                  <div className="text-xl font-semibold text-amber-400 mt-1">
                    {stats.flaggedHallucinationRate}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
                <div className="text-xs font-medium text-slate-300">Grounding Tier Distribution</div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 py-2">
                    <div className="text-xs text-emerald-300">HIGH</div>
                    <div className="text-lg font-semibold text-emerald-200">{dist.HIGH}</div>
                  </div>
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 py-2">
                    <div className="text-xs text-amber-300">MODERATE</div>
                    <div className="text-lg font-semibold text-amber-200">{dist.MODERATE}</div>
                  </div>
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/20 py-2">
                    <div className="text-xs text-rose-300">LOW</div>
                    <div className="text-lg font-semibold text-rose-200">{dist.LOW}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 flex items-center justify-between text-xs text-slate-300">
                <span>User Feedback: 👍 {stats.feedback?.upCount ?? 0} / 👎 {stats.feedback?.downCount ?? 0}</span>
                <span>Auto-Repaired: {stats.repairedCount ?? 0}</span>
              </div>

              {stats.recentFlagged?.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-300">Recent Flagged Responses</div>
                  {stats.recentFlagged.map((item) => (
                    <div
                      key={item.messageId}
                      className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1"
                    >
                      <div className="flex justify-between text-slate-400">
                        <span>{item.groundingTier} ({item.groundingScore})</span>
                        <span>{new Date(item.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-slate-200">{item.preview}...</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
