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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-200 dark:border-[#302C26] bg-white dark:bg-[#1A1815] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-[#302C26]">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">Neo RAG Monitor</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchStats}
              disabled={loading}
              className="p-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto text-sm">
          {error && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {stats && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-3">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">Total Queries</div>
                  <div className="text-xl font-semibold text-zinc-900 dark:text-zinc-100 mt-1">{stats.totalQueries}</div>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-3">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">Avg Grounding</div>
                  <div className="text-xl font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                    {stats.avgGroundingScore}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-3">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">Citation Coverage</div>
                  <div className="text-xl font-semibold text-amber-700 dark:text-amber-300 mt-1">
                    {stats.avgCitationCoverage}%
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-3">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">Flagged Rate</div>
                  <div className="text-xl font-semibold text-rose-700 dark:text-rose-300 mt-1">
                    {stats.flaggedHallucinationRate}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-4 space-y-2.5">
                <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Grounding Tier Distribution</div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/50 py-2">
                    <div className="text-xs text-emerald-700 dark:text-emerald-300">HIGH</div>
                    <div className="text-lg font-semibold text-emerald-900 dark:text-emerald-200">{dist.HIGH}</div>
                  </div>
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/50 py-2">
                    <div className="text-xs text-amber-700 dark:text-amber-300">MODERATE</div>
                    <div className="text-lg font-semibold text-amber-900 dark:text-amber-200">{dist.MODERATE}</div>
                  </div>
                  <div className="rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/50 py-2">
                    <div className="text-xs text-rose-700 dark:text-rose-300">LOW</div>
                    <div className="text-lg font-semibold text-rose-900 dark:text-rose-200">{dist.LOW}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-4 flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
                <span>User Feedback: 👍 {stats.feedback?.upCount ?? 0} / 👎 {stats.feedback?.downCount ?? 0}</span>
                <span>Auto-Repaired: {stats.repairedCount ?? 0}</span>
              </div>

              {stats.recentFlagged?.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Recent Flagged Responses</div>
                  {stats.recentFlagged.map((item) => (
                    <div
                      key={item.messageId}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#FAF9F6] dark:bg-[#0B0C0E] p-3 text-xs space-y-1"
                    >
                      <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                        <span>{item.groundingTier} ({item.groundingScore})</span>
                        <span>{new Date(item.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-zinc-800 dark:text-zinc-200">{item.preview}...</p>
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
