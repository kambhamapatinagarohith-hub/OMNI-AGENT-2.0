import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Info,
  Loader2,
  MessageSquare,
  MinusCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  countAutomationByFilter,
  DEFAULT_RECENT_ACTIVITY_LIMIT,
  filterAutomationActivity,
  formatAutomationDuration,
  mergeHydratedConversationIntoRecord,
  type AutomationActivityFilter,
  type AutomationActivityRecord,
  type AutomationActivityStatus,
} from '../lib/automationActivity';
import type { PersistedConversationRecord } from '../lib/acprs';

export interface AutomationActivityHubProps {
  records: AutomationActivityRecord[];
  isAuthenticated: boolean;
  isLoading: boolean;
  isBusy: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onClose: () => void;
  onOpenConsole: () => void;
  onOpenAutomationMode: () => void;
  onOpenConversation: (sessionId: string) => void;
  onHydrateConversation: (sessionId: string) => Promise<PersistedConversationRecord | null>;
  onResumeTask: (taskId: string) => void;
  onSignIn: () => void;
}

const FILTER_TABS: Array<{ key: AutomationActivityFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'attention', label: 'Issues' },
];

function StatusIndicator({ status }: { status: AutomationActivityStatus }) {
  if (status === 'running') {
    return (
      <Loader2
        className="h-3 w-3 shrink-0 animate-spin text-[#2563eb] dark:text-sky-400"
        aria-hidden="true"
      />
    );
  }
  const dotColor =
    status === 'completed'
      ? 'bg-emerald-600 dark:bg-emerald-400'
      : status === 'failed'
        ? 'bg-rose-600 dark:bg-rose-400'
        : status === 'interrupted' || status === 'awaiting_approval' || status === 'paused'
          ? 'bg-amber-500 dark:bg-amber-400'
          : status === 'scheduled' || status === 'pending'
            ? 'bg-[#4f46e5] dark:bg-indigo-400'
            : 'bg-slate-400 dark:bg-slate-500';

  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />;
}

function getStatusTextClass(status: AutomationActivityStatus): string {
  switch (status) {
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'running':
      return 'text-[#1d4ed8] dark:text-sky-300';
    case 'failed':
      return 'text-rose-700 dark:text-rose-300';
    case 'paused':
    case 'interrupted':
    case 'awaiting_approval':
      return 'text-amber-700 dark:text-amber-300';
    case 'scheduled':
    case 'pending':
      return 'text-[#3730a3] dark:text-indigo-300';
    default:
      return 'text-[#52607a] dark:text-slate-400';
  }
}

function StepStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return (
        <CheckCircle2
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
      );
    case 'running':
      return (
        <Loader2
          className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#2563eb] dark:text-sky-400"
          aria-hidden="true"
        />
      );
    case 'awaiting_approval':
      return (
        <ShieldAlert
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
      );
    case 'failed':
    case 'rejected':
      return (
        <XCircle
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden="true"
        />
      );
    default:
      return (
        <MinusCircle
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500"
          aria-hidden="true"
        />
      );
  }
}

export function AutomationActivityHub({
  records,
  isAuthenticated,
  isLoading,
  isBusy,
  loadError,
  onRefresh,
  onClose,
  onOpenConsole,
  onOpenAutomationMode,
  onOpenConversation,
  onHydrateConversation,
  onResumeTask,
  onSignIn,
}: AutomationActivityHubProps) {
  const baseId = useId();
  const [filter, setFilter] = useState<AutomationActivityFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(DEFAULT_RECENT_ACTIVITY_LIMIT);
  const [hydratedConversations, setHydratedConversations] = useState<
    Record<string, PersistedConversationRecord>
  >({});
  const [hydratingSessionIds, setHydratingSessionIds] = useState<Record<string, boolean>>({});
  const [hydrationErrors, setHydrationErrors] = useState<Record<string, string>>({});
  const requestedSessionIdsRef = useRef<Set<string>>(new Set());

  const mergedRecords = useMemo(
    () =>
      records.map((rec) => {
        if (rec.sessionId && hydratedConversations[rec.sessionId]) {
          return mergeHydratedConversationIntoRecord(rec, hydratedConversations[rec.sessionId]);
        }
        return rec;
      }),
    [records, hydratedConversations]
  );

  const counts = useMemo(() => countAutomationByFilter(mergedRecords), [mergedRecords]);
  const filteredRecords = useMemo(
    () => filterAutomationActivity(mergedRecords, filter),
    [mergedRecords, filter]
  );
  const visibleRecords = useMemo(
    () => filteredRecords.slice(0, visibleCount),
    [filteredRecords, visibleCount]
  );
  const remainingCount = Math.max(0, filteredRecords.length - visibleRecords.length);

  // Reset pagination slice when switching filters so the list opens cleanly at the top
  useEffect(() => {
    setVisibleCount(DEFAULT_RECENT_ACTIVITY_LIMIT);
  }, [filter]);

  const requestHydration = useCallback(
    async (sessionId: string, forceRetry = false) => {
      if (!isAuthenticated || !sessionId) return;
      if (!forceRetry && requestedSessionIdsRef.current.has(sessionId)) return;
      requestedSessionIdsRef.current.add(sessionId);

      setHydratingSessionIds((prev) => ({ ...prev, [sessionId]: true }));
      setHydrationErrors((prev) => {
        if (!prev[sessionId]) return prev;
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });

      try {
        const conv = await onHydrateConversation(sessionId);
        if (conv) {
          setHydratedConversations((prev) => ({ ...prev, [sessionId]: conv }));
        }
      } catch (err) {
        requestedSessionIdsRef.current.delete(sessionId);
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Unable to load execution details.';
        setHydrationErrors((prev) => ({ ...prev, [sessionId]: msg }));
      } finally {
        setHydratingSessionIds((prev) => {
          const next = { ...prev };
          delete next[sessionId];
          return next;
        });
      }
    },
    [isAuthenticated, onHydrateConversation]
  );

  const handleToggleCard = (record: AutomationActivityRecord) => {
    const nextExpanded = expandedId === record.id ? null : record.id;
    setExpandedId(nextExpanded);
    if (
      nextExpanded &&
      record.needsDetailHydration &&
      record.sessionId &&
      isAuthenticated &&
      !hydratedConversations[record.sessionId]
    ) {
      void requestHydration(record.sessionId);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Automation Activity Hub"
      data-testid="automation-activity-hub"
      className="omni-notice-enter absolute right-2.5 top-12 sm:right-6 sm:top-14 z-30 flex max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100%-4.25rem)] w-[calc(100%-1.25rem)] sm:w-[460px] max-w-lg flex-col overflow-hidden rounded-2xl border border-[#d9e1f2] bg-[#f8faff] shadow-[0_20px_44px_-18px_rgba(20,27,58,0.28)] dark:border-[#213362] dark:bg-[#091229] dark:shadow-slate-950/80"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f5] bg-white/90 px-3.5 py-2.5 sm:px-4 sm:py-3 dark:border-[#1c2d58] dark:bg-[#0c1633]/95">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <Activity
            className="h-4 w-4 shrink-0 text-[#2563eb] dark:text-sky-400"
            aria-hidden="true"
          />
          <h2 className="truncate font-display text-[12.5px] sm:text-[13px] font-bold tracking-tight text-[#141b3a] dark:text-slate-100">
            Automation Activity Hub
          </h2>
          {mergedRecords.length > 0 && (
            <span className="font-mono text-[11px] font-medium text-[#52607a] tabular-nums dark:text-slate-400">
              {mergedRecords.length}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {isAuthenticated && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh automation activity"
              title="Refresh activity"
              className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#1e295b] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-[#15244d] dark:hover:text-slate-100"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenConsole();
            }}
            className="inline-flex h-7 sm:h-8 items-center gap-1 rounded-lg px-1.5 sm:px-2 text-[11px] sm:text-xs font-medium text-[#2563eb] transition-colors hover:bg-[#eef2ff] hover:text-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-sky-300 dark:hover:bg-[#15244d] dark:hover:text-sky-200"
          >
            <span>Console</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Automation Activity Hub"
            className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-[#15244d] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      {(mergedRecords.length > 0 || isLoading) && (
        <div
          role="tablist"
          aria-label="Filter automation activity"
          className="flex items-center gap-1 border-b border-[#e7ecf7] bg-white/60 px-3.5 py-2 dark:border-[#192850] dark:bg-[#0a132c]/80"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.key;
            const tabCount = counts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                  active
                    ? 'bg-[#eef2ff] text-[#1e295b] dark:bg-[#172856] dark:text-indigo-100'
                    : 'text-[#52607a] hover:bg-[#f1f4fc] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#111f45] dark:hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {tabCount > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active
                        ? 'text-[#3730a3] dark:text-indigo-300'
                        : 'text-[#73809a] dark:text-slate-500'
                    }`}
                  >
                    {tabCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
        {loadError && (
          <div
            role="alert"
            className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-200"
          >
            <span className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{loadError}</span>
            </span>
            <button
              type="button"
              onClick={onRefresh}
              className="shrink-0 font-semibold text-amber-800 underline underline-offset-2 hover:text-amber-950 dark:text-amber-200 dark:hover:text-white"
            >
              Retry
            </button>
          </div>
        )}

        {isLoading && mergedRecords.length === 0 ? (
          <div className="space-y-2" aria-label="Loading automation activity">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="animate-pulse rounded-xl border border-[#e2e8f5] bg-white px-3.5 py-3 dark:border-[#1c2d58] dark:bg-[#0d1736]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3 w-20 rounded bg-slate-200 dark:bg-[#1c2e5e]" />
                  <div className="h-3 w-24 rounded bg-slate-100 dark:bg-[#16254d]" />
                </div>
                <div className="mt-2 h-3.5 w-3/4 rounded bg-slate-200 dark:bg-[#1c2e5e]" />
                <div className="mt-1.5 h-3 w-11/12 rounded bg-slate-100 dark:bg-[#16254d]" />
              </div>
            ))}
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#cfd8ec] bg-white/80 px-4 py-7 text-center dark:border-[#24396b] dark:bg-[#0c1633]/70">
            <p className="text-[13px] font-semibold text-[#141b3a] dark:text-slate-100">
              {mergedRecords.length > 0
                ? `No ${filter === 'attention' ? 'flagged' : filter} automations`
                : isAuthenticated
                  ? 'No automation activity yet'
                  : 'Sign in to view automation history'}
            </p>
            <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-[#52607a] dark:text-slate-400">
              {mergedRecords.length > 0
                ? 'Switch filters to inspect your other workflow runs.'
                : isAuthenticated
                  ? 'Multi-step objectives run in Automation Mode appear here with step outcomes and linked conversations.'
                  : 'Your completed, running, and recovered automation runs are preserved securely under your account.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {mergedRecords.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="rounded-lg border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs font-medium text-[#1e295b] transition-colors hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
                >
                  Show all runs
                </button>
              ) : isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAutomationMode();
                  }}
                  className="omni-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                >
                  Switch to Automation Mode
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignIn();
                  }}
                  className="omni-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="space-y-2" aria-label="Automation activity list">
            {visibleRecords.map((record, index) => {
              const isExpanded = expandedId === record.id;
              const detailId = `${baseId}-detail-${index}`;
              const isHydrating = Boolean(
                record.sessionId && hydratingSessionIds[record.sessionId]
              );
              const hydrationErr = record.sessionId
                ? hydrationErrors[record.sessionId]
                : undefined;
              const hasDiagnostics =
                record.errors.length > 0 ||
                record.warnings.length > 0 ||
                Boolean(record.recoveryNote);

              return (
                <li
                  key={record.id}
                  data-testid={`activity-card-${record.status}`}
                  className={`rounded-xl border transition-colors duration-150 ${
                    isExpanded
                      ? 'border-[#b9c6ea] bg-white shadow-[0_8px_22px_-16px_rgba(30,41,91,0.22)] dark:border-[#2f4987] dark:bg-[#0e193a]'
                      : 'border-[#dfe5f3] bg-white hover:border-[#c3d0ee] dark:border-[#1d2f5d] dark:bg-[#0b1532] dark:hover:border-[#2c4480]'
                  }`}
                >
                  {/* Compact Collapsed Card Button */}
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={detailId}
                    onClick={() => handleToggleCard(record)}
                    className="w-full rounded-xl px-3.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#4f46e5]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <StatusIndicator status={record.status} />
                        <span
                          className={`text-[11px] font-semibold tracking-tight ${getStatusTextClass(record.status)}`}
                        >
                          {record.statusLabel}
                        </span>
                        {record.triggerLabel && (
                          <span className="text-[11px] text-[#64748b] dark:text-slate-400">
                            · {record.triggerLabel}
                          </span>
                        )}
                      </span>

                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-[#5c6a84] dark:text-slate-400">
                        <time
                          dateTime={record.executedAt}
                          className="font-mono tabular-nums"
                        >
                          {record.timestampLabel}
                        </time>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180 text-[#3730a3] dark:text-indigo-300' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </span>
                    </div>

                    <div className="mt-1 truncate font-display text-[13px] font-semibold leading-snug text-[#141b3a] dark:text-slate-100">
                      {record.title}
                    </div>

                    <p className="mt-0.5 truncate text-xs leading-relaxed text-[#52607a] dark:text-slate-300/90">
                      {record.oneLineSummary}
                    </p>
                  </button>

                  {/* Expanded Execution Details */}
                  {isExpanded && (
                    <div
                      id={detailId}
                      className="omni-notice-enter border-t border-[#e8edf8] px-3.5 pb-3.5 pt-3 dark:border-[#1c2e5d]"
                    >
                      {isHydrating && (
                        <div className="mb-2.5 flex items-center gap-2 text-xs text-[#2563eb] dark:text-sky-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Loading execution details…</span>
                        </div>
                      )}

                      {hydrationErr && record.sessionId && (
                        <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-300">
                          <span className="truncate">{hydrationErr}</span>
                          <button
                            type="button"
                            onClick={() => void requestHydration(record.sessionId!, true)}
                            className="shrink-0 font-semibold underline underline-offset-2"
                          >
                            Retry
                          </button>
                        </div>
                      )}

                      {/* Unboxed Inline Metrics Strip */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52607a] dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Duration:</span>
                          <span className="font-mono font-semibold text-[#141b3a] tabular-nums dark:text-slate-100">
                            {record.durationLabel}
                          </span>
                        </span>

                        {record.totalStepsCount > 0 && (
                          <span className="tabular-nums">
                            · Steps: {record.completedStepsCount}/{record.totalStepsCount}
                          </span>
                        )}

                        {record.outputsCount > 0 && (
                          <span className="tabular-nums">
                            · {record.outputsCount} deliverable{record.outputsCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {/* Complete Summary */}
                      <div className="mt-2.5">
                        <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b] dark:text-slate-400">
                          Execution Summary
                        </h3>
                        <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#25304a] dark:text-slate-200">
                          {record.fullSummary}
                        </p>
                      </div>

                      {/* Steps & Outcomes */}
                      {record.steps.length > 0 && (
                        <div className="mt-3">
                          <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b] dark:text-slate-400">
                            Steps & Outcomes
                          </h3>
                          <ol className="mt-1.5 space-y-2">
                            {record.steps.map((step) => (
                              <li key={step.id} className="flex items-start gap-2 text-xs">
                                <StepStatusIcon status={step.status} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                                    <span className="font-medium text-[#141b3a] dark:text-slate-100">
                                      {step.order}. {step.title}
                                    </span>
                                    <span className="font-mono text-[11px] text-[#64748b] tabular-nums dark:text-slate-400">
                                      {step.statusLabel}
                                      {step.durationMs !== undefined
                                        ? ` · ${formatAutomationDuration(step.durationMs)}`
                                        : ''}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-[#64748b] dark:text-slate-400">
                                    {step.agentName}
                                  </div>
                                  {step.outcome && (
                                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#3d4a66] dark:text-slate-300">
                                      {step.outcome}
                                    </p>
                                  )}
                                  {step.error && (
                                    <p className="mt-0.5 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
                                      {step.error}
                                    </p>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {/* Errors, Warnings & Recovery Information */}
                      {hasDiagnostics && (
                        <div className="mt-3 space-y-2 rounded-lg bg-[#f4f6fc] px-3 py-2.5 text-xs dark:bg-[#0a1228]">
                          {record.errors.length > 0 && (
                            <div>
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Errors</span>
                              </div>
                              <ul className="mt-1 space-y-0.5 pl-5 text-[11px] leading-relaxed text-rose-800 dark:text-rose-200">
                                {record.errors.map((errText, i) => (
                                  <li key={i} className="list-disc">
                                    {errText}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {record.warnings.length > 0 && (
                            <div>
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Warnings</span>
                              </div>
                              <ul className="mt-1 space-y-0.5 pl-5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                                {record.warnings.map((warnText, i) => (
                                  <li key={i} className="list-disc">
                                    {warnText}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {record.recoveryNote && (
                            <div>
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#3730a3] dark:text-indigo-300">
                                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Recovery Information</span>
                              </div>
                              <p className="mt-0.5 pl-5 text-[11px] leading-relaxed text-[#2b364f] dark:text-slate-300">
                                {record.recoveryNote}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Conversation Reference & Actions */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eef2fa] pt-2.5 dark:border-[#172852]">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-[#52607a] dark:text-slate-400">
                          <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {record.conversationTitle || 'No linked conversation'}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {record.canResume && record.taskId && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onResumeTask(record.taskId!)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-950/80"
                            >
                              <Play className="h-3 w-3" aria-hidden="true" />
                              <span>Resume</span>
                            </button>
                          )}

                          {record.sessionId && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                onOpenConversation(record.sessionId!);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1 text-[11px] font-semibold text-[#1e295b] transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0c1633] dark:text-indigo-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#162756]"
                            >
                              <span>Open Conversation</span>
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {remainingCount > 0 && (
          <div className="mt-2.5 text-center">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + DEFAULT_RECENT_ACTIVITY_LIMIT)}
              className="w-full rounded-xl border border-[#dfe5f3] bg-white px-3 py-2 text-xs font-medium text-[#2b364f] transition-colors hover:border-[#c3d0ee] hover:bg-[#f1f4fc] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#1d2f5d] dark:bg-[#0b1532] dark:text-slate-200 dark:hover:bg-[#13224a]"
            >
              Show earlier runs ({remainingCount} more)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
