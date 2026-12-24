import { ArrowRight, Lock, UserPlus } from 'lucide-react';
import { GUEST_ACCESS_RESTRICTED_COPY } from '../lib/guestAccess';

interface GuestLockedPanelProps {
  featureName?: string;
  onSelectRegister: () => void;
  onSelectLogin: () => void;
  compact?: boolean;
}

export function GuestLockedPanel({
  featureName,
  onSelectRegister,
  onSelectLogin,
  compact = false,
}: GuestLockedPanelProps) {
  return (
    <div
      data-testid="guest-locked-panel"
      className={`omni-modal-panel relative w-full overflow-hidden rounded-2xl text-left ${
        compact ? 'p-5' : 'p-6 sm:p-7'
      }`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#1d4ed8] via-[#38bdf8] to-[#2563eb]"
      />
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[#1d4ed8] dark:border-sky-400/30 dark:bg-[#0c2147] dark:text-sky-300">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="font-cinema text-[10.5px] font-semibold tracking-[0.2em] text-[#1d4ed8] uppercase dark:text-sky-300">
            {featureName ? `${featureName} · Account Required` : 'OMNI 2.0 Workspace'}
          </p>
          <h2 className="font-display mt-0.5 text-base font-bold text-slate-900 sm:text-lg dark:text-white">
            {GUEST_ACCESS_RESTRICTED_COPY.heading}
          </h2>
        </div>
      </div>

      <p className="mt-3.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        {GUEST_ACCESS_RESTRICTED_COPY.message}
      </p>

      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          data-testid="guest-locked-register-btn"
          onClick={onSelectRegister}
          className="omni-cta-primary inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold tracking-[0.12em] text-white uppercase whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{GUEST_ACCESS_RESTRICTED_COPY.registerAction}</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="guest-locked-login-btn"
          onClick={onSelectLogin}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold tracking-[0.1em] text-slate-800 uppercase whitespace-nowrap transition-colors hover:border-blue-400 hover:bg-blue-50/60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:border-sky-400/60 dark:hover:bg-[#102750]"
        >
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#1d4ed8] dark:text-sky-300" aria-hidden="true" />
          <span>{GUEST_ACCESS_RESTRICTED_COPY.loginAction}</span>
        </button>
      </div>
    </div>
  );
}
