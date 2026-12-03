import { useState } from 'react';
import { ShieldCheck, ShieldAlert, AlertTriangle, ChevronDown } from 'lucide-react';

const TIER_STYLES = {
  HIGH: {
    badge: 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800/70',
    icon: ShieldCheck,
  },
  MODERATE: {
    badge: 'bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800/70',
    icon: AlertTriangle,
  },
  LOW: {
    badge: 'bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800/70',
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
  const claimAudit = verification.claimAudit;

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
        {claimAudit?.enabled && (
          <span className="opacity-80 font-mono text-[10px]">
            • {claimAudit.supportedClaims}/{claimAudit.totalClaims} claims
          </span>
        )}
        <ChevronDown className={`w-3 h-3 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 bottom-full mb-2 w-80 z-30 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#171A1F] p-3.5 shadow-xl text-xs space-y-2">
          <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
            <span>Citation Coverage</span>
            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{coveragePct}%</span>
          </div>
          <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
            <span>Valid Citations</span>
            <span className="font-mono text-zinc-900 dark:text-zinc-100">
              {verification.validCitations?.length ?? 0} / {verification.emittedCitations?.length ?? 0}
            </span>
          </div>
          {claimAudit?.enabled && (
            <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
              <span>Claims Verified (NLI)</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {claimAudit.supportedClaims} / {claimAudit.totalClaims}
              </span>
            </div>
          )}
          {verification.repaired && (
            <div className="text-amber-700 dark:text-amber-300">Auto-repaired invalid citation tag(s)</div>
          )}
          {claimAudit?.enabled && claimAudit.claims?.length > 0 && (
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 max-h-36 overflow-y-auto">
              <div className="font-medium text-zinc-800 dark:text-zinc-300">Claim Audit</div>
              {claimAudit.claims.map((c, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-[11px]">
                  <span className={c.supported ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {c.supported ? '✓' : '✗'}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-400 line-clamp-2">
                    {c.reason || c.claim}
                  </span>
                </div>
              ))}
            </div>
          )}
          {flags.length > 0 ? (
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
              <div className="font-medium text-zinc-800 dark:text-zinc-300">Audit Flags</div>
              {flags.map((flag, i) => (
                <div key={i} className="text-amber-700 dark:text-amber-300/90 break-words">
                  • {flag}
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 text-emerald-700 dark:text-emerald-400">
              All citations & entities verified in turn evidence.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
