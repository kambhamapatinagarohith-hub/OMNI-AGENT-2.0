import { ArrowRight, Lock, Sparkles, UserPlus, X } from 'lucide-react';
import {
  GUEST_CONVERSION_PROMPTS,
  type GuestConversionReason,
  type GuestUsageSummary,
} from '../lib/guestAccess';

interface GuestConversionModalProps {
  isOpen: boolean;
  reason: GuestConversionReason;
  guestUsage: GuestUsageSummary | null;
  guestConversationCount: number;
  onClose: () => void;
  onSelectRegister: () => void;
  onSelectLogin: () => void;
}

export function GuestConversionModal({
  isOpen,
  reason,
  guestUsage,
  guestConversationCount,
  onClose,
  onSelectRegister,
  onSelectLogin,
}: GuestConversionModalProps) {
  if (!isOpen) return null;

  const prompt = GUEST_CONVERSION_PROMPTS[reason] ?? GUEST_CONVERSION_PROMPTS.general;
  const remaining = guestUsage?.remainingMessages ?? null;
  const maxMessages = guestUsage?.maxMessages ?? null;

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
                  {prompt.title}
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

          {/* Clean contextual summary without badge clutter */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-3 text-xs text-slate-600 dark:border-[#1c386b] dark:bg-[#091834] dark:text-slate-300">
            <ul className="space-y-1.5">
              <li>
                • Unlimited AI chat history &amp; personalized workspace storage
              </li>
              <li>
                • Autonomous task execution, scheduled workflows &amp; live voice assistant
              </li>
              {guestConversationCount > 0 && (
                <li className="font-medium text-[#1d4ed8] dark:text-sky-300">
                  • Option to transfer your {guestConversationCount} active guest{' '}
                  {guestConversationCount === 1 ? 'conversation' : 'conversations'} when signing up
                </li>
              )}
              {remaining !== null && maxMessages !== null && (
                <li className="text-slate-500 dark:text-slate-400">
                  Guest preview messages remaining: {remaining} of {maxMessages}
                </li>
              )}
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
              <span>{prompt.ctaLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="guest-conversion-login-btn"
              onClick={onSelectLogin}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:border-blue-400 hover:bg-blue-50/60 dark:border-[#24437a] dark:bg-[#0b1b38] dark:text-slate-100 dark:hover:border-sky-400/60 dark:hover:bg-[#102750]"
            >
              <Lock className="h-3.5 w-3.5 text-[#1d4ed8] dark:text-sky-300" aria-hidden="true" />
              <span>Already have an account? Login</span>
            </button>

            {reason !== 'limit_reached' && (
              <button
                type="button"
                data-testid="guest-conversion-dismiss-btn"
                onClick={onClose}
                className="mt-0.5 py-1.5 text-center text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Continue Guest Preview
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
