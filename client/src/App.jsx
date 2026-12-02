import { useEffect, useState } from 'react';
import { ShieldCheck, Database, AlertCircle } from 'lucide-react';

export default function App() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealth(data))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl space-y-4">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-emerald-400" />
          <h1 className="text-xl font-semibold">Neo — MWI Enterprise Investigation</h1>
        </div>
        <p className="text-sm text-slate-400">
          Commit 1 scaffold active. Checking backend health and database connectors.
        </p>

        {error && (
          <div className="flex items-center gap-2 rounded-lg bg-rose-950/60 border border-rose-800 p-3 text-sm text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>API unreachable: {error}</span>
          </div>
        )}

        {health && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 text-sm space-y-2">
            <div className="flex items-center gap-2 font-medium text-slate-200">
              <Database className="w-4 h-4 text-sky-400" />
              <span>System Health</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-slate-300">
              <span>Status:</span>
              <span className={health.ok ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                {health.ok ? 'OK' : 'Degraded'}
              </span>
              <span>MongoDB:</span>
              <span>{health.mongo}</span>
              <span>SQLite (mwi_enterprise.db):</span>
              <span>{health.sqlite}</span>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
