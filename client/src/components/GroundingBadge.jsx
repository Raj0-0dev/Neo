import { useState } from 'react';
import { ShieldCheck, ShieldAlert, AlertTriangle, ChevronDown } from 'lucide-react';

const TIER_STYLES = {
  HIGH: {
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: ShieldCheck,
  },
  MODERATE: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: AlertTriangle,
  },
  LOW: {
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: ShieldAlert,
  },
};

export default function GroundingBadge({ verification }) {
  const [open, setOpen] = useState(false);
  if (!verification) return null;

  const tier = verification.groundingTier || 'HIGH';
  const style = TIER_STYLES[tier] || TIER_STYLES.HIGH;
  const Icon = style.icon;
  const coveragePct = Math.round((verification.citationCoverage ?? 1) * 100);
  const flags = verification.unverifiedFlags || [];

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer ${style.badge}`}
      >
        <Icon className="w-3.5 h-3.5" />
        <span>{tier}</span>
        <span className="opacity-75">({verification.groundingScore ?? 100})</span>
        <ChevronDown className={`w-3 h-3 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 bottom-full mb-2 w-72 z-30 rounded-xl border border-slate-700 bg-slate-900 p-3.5 shadow-xl text-xs space-y-2">
          <div className="flex items-center justify-between text-slate-300">
            <span>Citation Coverage</span>
            <span className="font-mono font-semibold text-slate-100">{coveragePct}%</span>
          </div>
          <div className="flex items-center justify-between text-slate-300">
            <span>Valid Citations</span>
            <span className="font-mono text-slate-100">
              {verification.validCitations?.length ?? 0} / {verification.emittedCitations?.length ?? 0}
            </span>
          </div>
          {verification.repaired && (
            <div className="text-amber-300">Auto-repaired invalid citation tag(s)</div>
          )}
          {flags.length > 0 ? (
            <div className="pt-2 border-t border-slate-800 space-y-1">
              <div className="font-medium text-slate-300">Audit Flags</div>
              {flags.map((flag, i) => (
                <div key={i} className="text-amber-300/90 break-words">
                  • {flag}
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-2 border-t border-slate-800 text-emerald-400">
              All citations & entities verified in turn evidence.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
