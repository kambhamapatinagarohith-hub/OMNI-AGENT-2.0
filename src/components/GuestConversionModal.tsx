import { ArrowRight, Lock, Sparkles, UserPlus, X } from 'lucide-react';
import {
  GUEST_ACCESS_RESTRICTED_COPY,
  GUEST_CONVERSION_PROMPTS,
  type GuestConversionReason,
  type GuestUsageSummary,
} from '../lib/guestAccess';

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
      className={`relative w-full overflow-hidden rounded-2xl border border-blue-200/90 bg-white text-left shadow-[0_20px_50px_rgba(2,8,23,0.14)] dark:border-sky-400/30 dark:bg-[#061126] dark:shadow-[0_24px_70px_rgba(0,0,0,0.65)] ${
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
            {featureName ? `${featureName} · Account Required` : 'OMNI AGENT 2.0 Workspace'}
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

interface GuestConversionModalProps {
  isOpen: boolean;
  reason: GuestConversionReason;
  guestUsage?: GuestUsageSummary | null;
  guestConversationCount?: number;
  onClose: () => void;
  onSelectRegister: () => void;
  onSelectLogin: () => void;
}

export function GuestConversionModal({
  isOpen,
  reason,
  onClose,
  onSelectRegister,
  onSelectLogin,
}: GuestConversionModalProps) {
  if (!isOpen) return null;

  const prompt = GUEST_CONVERSION_PROMPTS[reason] ?? GUEST_CONVERSION_PROMPTS.general;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-conversion-title"
      data-testid="guest-conversion-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-blue-200/80 bg-white shadow-[0_24px_60px_rgba(2,8,23,0.28)] dark:border-sky-400/30 dark:bg-[#061126] dark:shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
        {/* Top subtle atmospheric accent line */}
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-[#1d4ed8] via-[#38bdf8] to-[#2563eb]"
        />

        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[#1d4ed8] dark:border-sky-400/30 dark:bg-[#0c2147] dark:text-sky-300">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-cinema text-[10.5px] font-semibold tracking-[0.2em] text-[#1d4ed8] uppercase dark:text-sky-300">
                  OMNI AGENT 2.0 Workspace
                </p>
                <h2
                  id="guest-conversion-title"
                  className="font-display mt-0.5 text-lg font-bold text-slate-900 dark:text-white"
                >
                  {GUEST_ACCESS_RESTRICTED_COPY.heading}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close registration prompt"
              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#10264e] dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            {prompt.message}
          </p>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-3 text-xs text-slate-600 dark:border-[#1c386b] dark:bg-[#091834] dark:text-slate-300">
            <ul className="space-y-1.5">
              <li>
                • Full access to AI Chat, Document Studio, Image Studio &amp; My Creations
              </li>
              <li>
                • Autonomous task execution, ERP Specialist, OmniMath &amp; scheduled workflows
              </li>
              <li>
                • Persistent workspace storage, file uploads, and downloadable outputs
              </li>
            </ul>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              data-testid="guest-conversion-register-btn"
              onClick={onSelectRegister}
              className="omni-cta-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold tracking-[0.14em] text-white uppercase whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{GUEST_ACCESS_RESTRICTED_COPY.registerAction}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="guest-conversion-login-btn"
              onClick={onSelectLogin}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2 text-xs font-bold tracking-[0.1em] text-slate-800 uppercase whitespace-nowrap transition-colors hover:border-blue-400 hover:bg-blue-50/60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:border-sky-400/60 dark:hover:bg-[#102750]"
            >
              <Lock className="h-3.5 w-3.5 text-[#1d4ed8] dark:text-sky-300" aria-hidden="true" />
              <span>{GUEST_ACCESS_RESTRICTED_COPY.loginAction}</span>
            </button>

            <button
              type="button"
              data-testid="guest-conversion-dismiss-btn"
              onClick={onClose}
              className="mt-0.5 py-1.5 text-center text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Back to Public Overview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
