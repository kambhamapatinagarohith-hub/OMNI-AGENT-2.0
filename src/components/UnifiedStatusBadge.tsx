import type { UnifiedAgentHeaderStatus } from '../lib/conversationExperience';

interface UnifiedStatusBadgeProps {
  status: UnifiedAgentHeaderStatus;
  /** Compact mode hides clock time on very narrow viewports */
  hideTimeOnXs?: boolean;
  className?: string;
}

const DOT_TONE: Record<UnifiedAgentHeaderStatus['state'], string> = {
  ready: 'bg-emerald-500 dark:bg-emerald-400',
  working: 'bg-[#4f46e5] animate-pulse dark:bg-indigo-400',
  awaiting_approval: 'bg-amber-500 dark:bg-amber-400',
  offline: 'bg-[#8391ab] dark:bg-slate-500',
  error: 'bg-rose-600 dark:bg-rose-400',
};

const LABEL_TONE: Record<UnifiedAgentHeaderStatus['state'], string> = {
  ready: 'text-[#1e295b] dark:text-slate-200',
  working: 'text-[#3730a3] dark:text-indigo-300',
  awaiting_approval: 'text-amber-800 dark:text-amber-300',
  offline: 'text-[#52607a] dark:text-slate-400',
  error: 'text-rose-800 dark:text-rose-300',
};

/**
 * Minimal, consistent Ready Status / Ready Time indicator shared across
 * Chat, Automation, Voice, and in-thread Automation task headers.
 */
export function UnifiedStatusBadge({
  status,
  hideTimeOnXs = false,
  className = '',
}: UnifiedStatusBadgeProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={status.ariaLabel}
      data-testid="unified-ready-status"
      data-ready-state={status.state}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${LABEL_TONE[status.state]} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONE[status.state]}`}
      />
      <span>{status.label}</span>
      {status.timeLabel && (
        <span
          className={`font-mono text-[11px] font-normal text-slate-500 tabular-nums dark:text-slate-400 ${
            hideTimeOnXs ? 'hidden sm:inline' : 'inline'
          }`}
        >
          <span aria-hidden="true" className="mr-1 text-slate-400 dark:text-slate-500">
            {'· '}
          </span>
          {status.timeLabel}
        </span>
      )}
    </span>
  );
}
