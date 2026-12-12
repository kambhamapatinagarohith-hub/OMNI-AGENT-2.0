import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Gauge,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Server,
  Globe,
  Wifi,
} from 'lucide-react';
import {
  fetchItmsTokenAnalytics,
  verifyAiProviderHealth,
} from '../lib/autonomousClient';
import type { ItmsTelemetrySnapshot } from '../lib/itms/types';
import type { StorageHealthSnapshot } from '../lib/serverStore';
import type {
  ComponentHealthState,
  ErrorCategory,
  ErrorPriority,
  HealthClassification,
  OperationalState,
  SystemHealthSnapshot,
} from '../lib/systemTelemetry';

const CLASSIFICATION_META: Record<
  HealthClassification,
  { label: HealthClassification; badgeClass: string; dotClass: string }
> = {
  GREEN: {
    label: 'GREEN',
    badgeClass:
      'border-emerald-300 bg-emerald-100/90 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/70 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  AMBER: {
    label: 'AMBER',
    badgeClass:
      'border-amber-300 bg-amber-100/90 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/70 dark:text-amber-300',
    dotClass: 'bg-amber-500',
  },
  RED: {
    label: 'RED',
    badgeClass:
      'border-rose-300 bg-rose-100/90 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/70 dark:text-rose-300',
    dotClass: 'bg-rose-500',
  },
  RECOVERING: {
    label: 'RECOVERING',
    badgeClass:
      'border-sky-300 bg-sky-100/90 text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/70 dark:text-sky-300',
    dotClass: 'bg-sky-500',
  },
};

function resolveClassification(
  state?: HealthClassification | OperationalState | ComponentHealthState
): HealthClassification {
  if (state === 'GREEN' || state === 'AMBER' || state === 'RED' || state === 'RECOVERING') {
    return state;
  }
  if (state === 'operational' || state === 'healthy') return 'GREEN';
  if (state === 'recovering') return 'RECOVERING';
  if (state === 'failed' || state === 'attention') return 'RED';
  return 'AMBER';
}

const OP_STATE_META: Record<
  OperationalState,
  { label: string; textClass: string; borderClass: string; bgClass: string }
> = {
  operational: {
    label: 'Operational',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    borderClass: 'border-emerald-200 dark:border-emerald-500/35',
    bgClass: 'bg-emerald-50/70 dark:bg-emerald-950/35',
  },
  recovering: {
    label: 'Recovering',
    textClass: 'text-sky-700 dark:text-sky-300',
    borderClass: 'border-sky-200 dark:border-sky-500/35',
    bgClass: 'bg-sky-50/70 dark:bg-sky-950/35',
  },
  degraded: {
    label: 'Degraded',
    textClass: 'text-amber-700 dark:text-amber-300',
    borderClass: 'border-amber-200 dark:border-amber-500/35',
    bgClass: 'bg-amber-50/70 dark:bg-amber-950/35',
  },
  maintenance: {
    label: 'Maintenance',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    borderClass: 'border-indigo-200 dark:border-indigo-500/35',
    bgClass: 'bg-indigo-50/70 dark:bg-indigo-950/35',
  },
  failed: {
    label: 'Failed',
    textClass: 'text-rose-700 dark:text-rose-300',
    borderClass: 'border-rose-200 dark:border-rose-500/35',
    bgClass: 'bg-rose-50/70 dark:bg-rose-950/35',
  },
};

const PRIORITY_BADGE: Record<ErrorPriority, string> = {
  P0: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-500/40',
  P1: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-500/40',
  P2: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-500/40',
  P3: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-500/40',
  P4: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

interface SystemHealthPanelProps {
  diagnostics: SystemHealthSnapshot | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const STATUS_META: Record<
  ComponentHealthState,
  { label: string; textClass: string; borderClass: string; bgClass: string }
> = {
  healthy: {
    label: 'Operational',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    borderClass: 'border-emerald-200 dark:border-emerald-500/35',
    bgClass: 'bg-emerald-50/70 dark:bg-emerald-950/35',
  },
  degraded: {
    label: 'Degraded',
    textClass: 'text-amber-700 dark:text-amber-300',
    borderClass: 'border-amber-200 dark:border-amber-500/35',
    bgClass: 'bg-amber-50/70 dark:bg-amber-950/35',
  },
  attention: {
    label: 'Attention',
    textClass: 'text-rose-700 dark:text-rose-300',
    borderClass: 'border-rose-200 dark:border-rose-500/35',
    bgClass: 'bg-rose-50/70 dark:bg-rose-950/35',
  },
};

const CATEGORY_LABELS: Record<ErrorCategory, string> = {
  ai_model: 'AI Service',
  network: 'Network',
  validation: 'Validation',
  document: 'Document / File',
  auth: 'Authentication',
  storage: 'Storage',
  frontend: 'Frontend UI',
  internal: 'Internal Core',
};

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ${sec % 60}s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return `${hours}h ${remMins}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function getComponentIcon(id: string) {
  switch (id) {
    case 'frontend':
      return Globe;
    case 'backend':
      return Server;
    case 'aiService':
      return Sparkles;
    case 'aiProvider':
      return Cpu;
    case 'orchestration':
      return Bot;
    case 'api':
      return Activity;
    case 'storage':
      return Database;
    default:
      return Cpu;
  }
}

export const SystemHealthPanel: React.FC<SystemHealthPanelProps> = ({
  diagnostics,
  loading,
  error,
  onRefresh,
}) => {
  const [trendWindow, setTrendWindow] = useState<'daily' | 'weekly'>('daily');
  const [itmsOverride, setItmsOverride] = useState<ItmsTelemetrySnapshot | null>(null);
  const [storageOverride, setStorageOverride] = useState<StorageHealthSnapshot | null>(null);
  const [itmsRefreshing, setItmsRefreshing] = useState(false);
  const [verifiedSnapshot, setVerifiedSnapshot] = useState<SystemHealthSnapshot | null>(null);
  const [verifyingProvider, setVerifyingProvider] = useState(false);
  const [verifyProviderError, setVerifyProviderError] = useState<string | null>(null);

  useEffect(() => {
    setVerifiedSnapshot(null);
  }, [diagnostics]);

  const activeDiagnostics = verifiedSnapshot ?? diagnostics;

  const handleVerifyProvider = async () => {
    setVerifyingProvider(true);
    setVerifyProviderError(null);
    try {
      const result = await verifyAiProviderHealth();
      setVerifiedSnapshot(result.diagnostics);
    } catch (err) {
      setVerifyProviderError(
        err instanceof Error ? err.message : 'Unable to verify live AI provider connectivity.'
      );
    } finally {
      setVerifyingProvider(false);
    }
  };

  const handleRefreshItms = async () => {
    setItmsRefreshing(true);
    try {
      const fresh = await fetchItmsTokenAnalytics(50);
      setItmsOverride(fresh);
      if (fresh.storageHealth) {
        setStorageOverride(fresh.storageHealth);
      }
    } catch {
      // Fall back to existing diagnostics snapshot silently
    } finally {
      setItmsRefreshing(false);
    }
  };

  if (loading && !activeDiagnostics) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-500 dark:text-slate-400">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
        Loading system health diagnostics…
      </div>
    );
  }

  if (error && !activeDiagnostics) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-sm text-slate-700 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-slate-200">
        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          Unable to load diagnostics
        </div>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#2563eb] hover:text-[#1d4ed8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  if (!activeDiagnostics) return null;

  const overallMeta = activeDiagnostics.operationalState
    ? OP_STATE_META[activeDiagnostics.operationalState]
    : STATUS_META[activeDiagnostics.overallStatus];
  const overallClass = resolveClassification(
    activeDiagnostics.healthClassification ??
      activeDiagnostics.operationalState ??
      activeDiagnostics.overallStatus
  );
  const overallClassMeta = CLASSIFICATION_META[overallClass];
  const circuitBreakers = activeDiagnostics.phase2?.circuitBreakers ?? [];
  const { metrics } = activeDiagnostics;
  const providerProbe = activeDiagnostics.providerProbe;
  const probeClass = resolveClassification(
    providerProbe?.classification ??
      (providerProbe?.status === 'healthy'
        ? 'GREEN'
        : providerProbe?.status === 'unavailable'
          ? 'RED'
          : 'AMBER')
  );
  const probeClassMeta = CLASSIFICATION_META[probeClass];
  const recoverySummary = activeDiagnostics.phase2?.recoverySummary;
  const dbHealth = activeDiagnostics.phase2?.orchestration?.databaseHealth;
  const storageHealthy = activeDiagnostics.checks.storageHealthy && (dbHealth?.healthy ?? true);
  const maxLatency = Math.max(
    50,
    ...activeDiagnostics.recentApiLatencies.map((item) => item.durationMs)
  );
  const categoryEntries = (Object.entries(activeDiagnostics.errorsByCategory) as Array<
    [ErrorCategory, number]
  >).sort((a, b) => b[1] - a[1]);
  const totalCategorized = categoryEntries.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="space-y-6">
      {/* Top Status Summary Strip (5-State Operational Model + GREEN/AMBER/RED/RECOVERING Classification) */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border ${overallMeta.borderClass} ${overallMeta.bgClass} p-4`}
      >
        <div className="flex items-start gap-3">
          {activeDiagnostics.operationalState === 'operational' ||
          (!activeDiagnostics.operationalState && activeDiagnostics.overallStatus === 'healthy') ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle
              className={`mt-0.5 h-5 w-5 shrink-0 ${overallMeta.textClass}`}
            />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <span>Operational Status:</span>
              <span className={overallMeta.textClass}>{overallMeta.label}</span>
              <span
                data-testid="overall-health-classification"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide ${overallClassMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${overallClassMeta.dotClass}`} />
                {overallClassMeta.label}
              </span>
              <span className="rounded border border-slate-200/80 bg-white/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300">
                {activeDiagnostics.operationalState ?? activeDiagnostics.overallStatus}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Uptime {formatUptime(activeDiagnostics.uptimeSec)} · Memory {metrics.memoryHeapUsedMb} MB
              heap / {metrics.memoryRssMb} MB RSS · DB{' '}
              <span className={storageHealthy ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold text-rose-700 dark:text-rose-300'}>
                {storageHealthy ? 'Connected' : 'Issue'}
              </span>{' '}
              · Updated {new Date(activeDiagnostics.generatedAt).toLocaleTimeString()}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="verify-ai-provider-btn"
            onClick={() => void handleVerifyProvider()}
            disabled={verifyingProvider || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/90 px-3 py-1.5 text-xs font-semibold text-[#1d4ed8] transition-colors hover:border-[#2563eb] hover:bg-blue-100/80 disabled:opacity-60 dark:border-sky-500/40 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/70"
          >
            <Wifi className={`h-3.5 w-3.5 ${verifyingProvider ? 'animate-pulse' : ''}`} />
            {verifyingProvider ? 'Probing AI Provider…' : 'Verify AI Provider'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#2563eb] hover:text-[#1d4ed8] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-400 dark:hover:text-sky-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh metrics
          </button>
        </div>
      </div>

      {/* Live AI Provider Connectivity Verification Card */}
      <section
        data-testid="ai-provider-probe-panel"
        className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-[#2563eb] dark:text-sky-400" aria-hidden="true" />
            <div>
              <h3 className="text-xs font-bold uppercase tracking-[0.07em] text-slate-700 dark:text-slate-200">
                Live AI Provider Connectivity &amp; Pool Health
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {providerProbe?.message ?? 'Live upstream provider probe pending.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${probeClassMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${probeClassMeta.dotClass}`} />
              {probeClassMeta.label}
            </span>
            {providerProbe?.latencyMs !== null && providerProbe?.latencyMs !== undefined && (
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Probe {providerProbe.latencyMs}ms
              </span>
            )}
            <span className="text-[10px] text-slate-400">
              {providerProbe?.checkedAt
                ? `Checked ${new Date(providerProbe.checkedAt).toLocaleTimeString()}`
                : 'Not yet probed'}
            </span>
          </div>
        </div>
        {verifyProviderError && (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs text-rose-700 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-300">
            {verifyProviderError}
          </p>
        )}
        {providerProbe?.poolResults && providerProbe.poolResults.length > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {providerProbe.poolResults.map((pool) => (
              <div
                key={pool.model}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                  pool.ok
                    ? 'border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-950/30'
                    : 'border-amber-200/80 bg-amber-50/50 dark:border-amber-500/30 dark:bg-amber-950/30'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                    {pool.model}
                  </div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400" title={pool.detail}>
                    {pool.detail}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div
                    className={`text-[11px] font-bold ${
                      pool.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {pool.ok ? 'OK' : pool.httpStatus ? `HTTP ${pool.httpStatus}` : 'FAIL'}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {pool.latencyMs}ms
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Active System Alerts */}
      {activeDiagnostics.alerts && activeDiagnostics.alerts.length > 0 && (
        <div className="space-y-2" role="region" aria-label="Active system alerts">
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
            Active Alerts ({activeDiagnostics.alerts.length})
          </h3>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {activeDiagnostics.alerts.map((alert) => {
              const isCritical = alert.severity === 'critical';
              return (
                <div
                  key={alert.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    isCritical
                      ? 'border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200'
                      : 'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  <ShieldAlert
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      isCritical ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold">
                      <span
                        className={`mr-1.5 font-mono text-[10px] uppercase tracking-wide ${
                          isCritical ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        [{alert.severity}]
                      </span>
                      {alert.title}
                    </div>
                    <p
                      className={`mt-0.5 text-[11px] leading-relaxed ${
                        isCritical ? 'text-rose-800/90 dark:text-rose-200/85' : 'text-amber-900/80 dark:text-amber-200/85'
                      }`}
                    >
                      {alert.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Component Health Grid (AI Service & AI Provider cleanly separated with GREEN/AMBER/RED/RECOVERING badges) */}
      <div>
        <h3 className="mb-2.5 text-xs font-bold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
          Core Services
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {activeDiagnostics.components.map((comp) => {
            const meta = STATUS_META[comp.status];
            const compClass = resolveClassification(comp.classification ?? comp.status);
            const compClassMeta = CLASSIFICATION_META[compClass];
            const Icon = getComponentIcon(comp.id);
            return (
              <div
                key={comp.id}
                data-testid={`core-service-${comp.id}`}
                className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Icon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    {comp.label}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${compClassMeta.badgeClass}`}
                    title={meta.label}
                  >
                    {compClassMeta.label}
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{comp.detail}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Primary Operational & Provider Telemetry KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Provider Latency</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {(metrics.aiProviderLatencyAvgMs ?? metrics.aiAvgMs) > 0
              ? `${metrics.aiProviderLatencyAvgMs ?? metrics.aiAvgMs}ms`
              : '—'}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
            P95 {metrics.aiProviderLatencyP95Ms ?? metrics.aiP95Ms}ms · API {metrics.apiP95Ms}ms
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Provider Success / Fail</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {metrics.aiProviderSuccessRatePct ?? metrics.aiProviderAvailabilityPct}%
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
            Fail {metrics.aiProviderFailureRatePct ?? 0}% · {metrics.aiProviderAttemptsTotal ?? 0} calls
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">AI Avg / TTFT</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.aiAvgMs > 0 ? `${(metrics.aiAvgMs / 1000).toFixed(1)}s` : '—'}
          </div>
          <div className="mt-0.5 text-[10.5px] text-slate-400 tabular-nums">
            {metrics.aiTtftAvgMs > 0 ? `TTFT ${metrics.aiTtftAvgMs}ms · ` : ''}
            {metrics.successfulAiGenerations}/{metrics.totalAiGenerations} ok
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Retries / Timeouts</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.aiRetriesCount} / {metrics.aiTimeoutCount ?? metrics.aiFailureReasons.timeout_504}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
            {metrics.timeoutFrequencyPct ?? 0}% timeout · {metrics.aiFallbacksCount} fallback
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Recovery Queue</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {metrics.promptRecoverySuccessRatePct ?? metrics.recoveryRatePct}%
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
            {metrics.recoveryQueuePending ?? 0} pending · {recoverySummary?.recoveredCount ?? 0} recovered
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Memory &amp; DB</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.memoryHeapUsedMb} MB
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
            RSS {metrics.memoryRssMb} MB · {metrics.totalApiRequests} API
          </div>
        </div>
      </div>

      {/* Phase 2 Enterprise Analytics */}
      {activeDiagnostics.phase2 && (() => {
        const p2 = activeDiagnostics.phase2;
        const totalRoutes = p2.specialistRouting.reduce((sum, item) => sum + item.count, 0);
        const totalSecEvents = Object.values(p2.securityEvents).reduce((sum, v) => sum + v, 0);
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
                Enterprise Intelligence & Governance Analytics
              </h3>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                Encryption at rest:{' '}
                <span
                  className={
                    p2.encryptionAtRestEnabled
                      ? 'font-semibold text-emerald-700'
                      : 'font-semibold text-slate-700'
                  }
                >
                  {p2.encryptionAtRestEnabled ? 'AES-256-GCM Active' : 'Optional (Env Unset)'}
                </span>
              </span>
            </div>

            {/* Secondary KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Total Tokens</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                  {p2.tokens.totalTokens.toLocaleString()}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                  {p2.tokens.totalInput.toLocaleString()} in · {p2.tokens.totalOutput.toLocaleString()} out
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">RAG Queries</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                  {p2.rag.totalQueries}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {p2.rag.avgLatencyMs}ms avg · {p2.rag.avgHitsPerQuery} hits/q
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">RAG Cache Hit Rate</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#1d4ed8]">
                  {p2.rag.cacheHitRatePct}%
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {p2.rag.cacheSize}/{p2.rag.cacheMaxEntries} entries · {p2.rag.cacheHits} hits
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Knowledge Docs</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                  {p2.knowledge.totalDocs}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {p2.knowledge.outdatedDocs} outdated · {p2.knowledge.qualityIssues} findings
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Workflows</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                  {p2.workflows.total}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {p2.workflows.running} live · {p2.workflows.awaitingApproval} hold · {p2.workflows.failed} fail
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                <div className="text-[11px] font-medium text-slate-500">User Feedback</div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700">
                  {p2.feedback.total > 0 ? `${p2.feedback.positiveRatePct}%` : '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {p2.feedback.positive} pos · {p2.feedback.negative} neg
                </div>
              </div>
            </div>

            {/* Detailed Breakdown Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Token Usage by Model */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] text-slate-600">
                    <Sparkles className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                    Model Token Usage
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {p2.tokens.byModel.length} model{p2.tokens.byModel.length === 1 ? '' : 's'}
                  </span>
                </div>
                {p2.tokens.byModel.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    Token accounting updates automatically after live chat generations.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-slate-100 text-[10px] font-semibold uppercase text-slate-400">
                        <tr>
                          <th className="py-1.5 pr-2">Model</th>
                          <th className="py-1.5 px-1 text-right">Calls</th>
                          <th className="py-1.5 pl-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {p2.tokens.byModel.map((m) => (
                          <tr key={m.model}>
                            <td className="max-w-[130px] truncate py-1.5 pr-2 text-slate-800" title={m.model}>
                              {m.model}
                            </td>
                            <td className="py-1.5 px-1 text-right text-slate-500">{m.requests}</td>
                            <td className="py-1.5 pl-2 text-right font-semibold text-slate-900">
                              {m.totalTokens.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Specialist Routing Distribution */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] text-slate-600">
                    <Bot className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                    Specialist Routing
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {totalRoutes} routed
                  </span>
                </div>
                {p2.specialistRouting.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No prompts routed yet in this server session.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {p2.specialistRouting.slice(0, 6).map((item) => {
                      const pct = totalRoutes > 0 ? Math.round((item.count / totalRoutes) * 100) : 0;
                      return (
                        <div key={item.agentId} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="truncate font-medium text-slate-700" title={item.agentName}>
                              {item.agentName}
                            </span>
                            <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                              {item.count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#2563eb]/80"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Security & Rate Limiter Telemetry */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] text-slate-600">
                    <Search className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Guardrails & Rate Limiter
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {totalSecEvents} events
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                  <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                    <dt className="text-slate-500">Injections blocked</dt>
                    <dd className="font-mono text-sm font-bold tabular-nums text-rose-700">
                      {p2.securityEvents.injection_blocked}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                    <dt className="text-slate-500">PII masked</dt>
                    <dd className="font-mono text-sm font-bold tabular-nums text-amber-700">
                      {p2.securityEvents.pii_masked}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                    <dt className="text-slate-500">RBAC denials</dt>
                    <dd className="font-mono text-sm font-bold tabular-nums text-slate-800">
                      {p2.securityEvents.rbac_denied}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                    <dt className="text-slate-500">Rate limited</dt>
                    <dd className="font-mono text-sm font-bold tabular-nums text-slate-800">
                      {p2.securityEvents.rate_limited}
                    </dd>
                  </div>
                </dl>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500 tabular-nums">
                  <span>Chat blocked: {p2.rateLimiter.chatBlocked} ({p2.rateLimiter.chatTrackedKeys} keys)</span>
                  <span>API blocked: {p2.rateLimiter.apiBlocked}</span>
                </div>
              </div>
            </div>

            {/* Internal Administrator-Only Multi-Agent Orchestration Telemetry */}
            {p2.orchestration && (() => {
              const orch = p2.orchestration;
              const lRawTotal =
                orch.levelDistribution.level1Single +
                orch.levelDistribution.level2Parallel +
                orch.levelDistribution.level3Sequential;
              const l1Pct = lRawTotal > 0 ? Math.round((orch.levelDistribution.level1Single / lRawTotal) * 100) : 0;
              const l2Pct = lRawTotal > 0 ? Math.round((orch.levelDistribution.level2Parallel / lRawTotal) * 100) : 0;
              const l3Pct = lRawTotal > 0 ? Math.max(0, 100 - l1Pct - l2Pct) : 0;
              const db = orch.databaseHealth;
              return (
                <section
                  data-testid="admin-orchestration-panel"
                  className="rounded-xl border border-indigo-200/80 bg-gradient-to-br from-white via-[#f8faff] to-indigo-50/40 p-4 shadow-xs dark:border-indigo-500/25 dark:from-slate-900 dark:via-slate-900/95 dark:to-indigo-950/30"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#1e1b4b] to-[#2563eb] text-white shadow-xs">
                        <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-[0.07em] text-[#1e1b4b] dark:text-indigo-200">
                          Multi-Agent Orchestration Engine
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Admin-only routing efficiency, latency, retries & bottleneck monitor
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="rounded-md border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-950/60 dark:text-indigo-200">
                        {orch.totalRuns} run{orch.totalRuns === 1 ? '' : 's'}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-semibold ${
                          orch.bottlenecks.some((b) => b.severity === 'critical')
                            ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300'
                            : orch.bottlenecks.length > 0
                              ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {orch.bottlenecks.length === 0
                          ? 'No bottlenecks'
                          : `${orch.bottlenecks.length} notice${orch.bottlenecks.length === 1 ? '' : 's'}`}
                      </span>
                    </div>
                  </div>

                  {/* Primary KPI Strip */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Active Agents
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-[#1e1b4b] tabular-nums dark:text-white">
                        {orch.activeAgents}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        Peak: {orch.peakConcurrentAgents}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Agents / Req
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-[#2563eb] tabular-nums dark:text-sky-300">
                        {orch.avgAgentsPerRequest.toFixed(2)}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {orch.totalAgentsSkipped} pruned
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Success Rate
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                        {orch.successRatePct.toFixed(1)}%
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {orch.partialRuns} partial · {orch.failedRuns} fail
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Avg Latency
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {Math.round(orch.latency.avgTotalMs)}ms
                      </div>
                      <div
                        className="truncate font-mono text-[10px] text-slate-400 tabular-nums"
                        title={`TTFT ${Math.round(orch.latency.avgInitialResponseMs)}ms · p95 ${Math.round(orch.latency.p95TotalMs)}ms`}
                      >
                        TTFT {Math.round(orch.latency.avgInitialResponseMs)}ms · p95 {Math.round(orch.latency.p95TotalMs)}ms
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Retry Freq
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {orch.reliability.retryRatePct.toFixed(1)}%
                      </div>
                      <div
                        className="truncate font-mono text-[10px] text-slate-400 tabular-nums"
                        title={`${orch.reliability.totalRetries} retries · ${orch.reliability.apiFailures} API err`}
                      >
                        {orch.reliability.totalRetries} retries · {orch.reliability.apiFailures} API err
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Tokens Saved
                      </div>
                      <div className="mt-0.5 font-mono text-base font-bold text-violet-700 tabular-nums dark:text-violet-300">
                        {orch.tokens.estimatedTokensSaved.toLocaleString()}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {orch.reliability.deduplicatedCalls} dedup call{orch.reliability.deduplicatedCalls === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  {/* Execution Level Breakdown + Per-Agent Performance */}
                  <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        <span>Execution Level Routing</span>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {orch.reliability.parallelWavesExecuted} parallel wave{orch.reliability.parallelWavesExecuted === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="space-y-2 text-[11px]">
                        <div>
                          <div className="flex justify-between">
                            <span className="text-slate-600 dark:text-slate-300">Level 1 · Single Agent</span>
                            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                              {orch.levelDistribution.level1Single} ({orch.totalRuns > 0 ? l1Pct : 0}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-[#2563eb]"
                              style={{ width: `${orch.totalRuns > 0 ? Math.max(2, l1Pct) : 0}%` }}
                            />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between">
                            <span className="text-slate-600 dark:text-slate-300">Level 2 · Parallel Multi</span>
                            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                              {orch.levelDistribution.level2Parallel} ({orch.totalRuns > 0 ? l2Pct : 0}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-violet-500"
                              style={{ width: `${orch.totalRuns > 0 ? Math.max(2, l2Pct) : 0}%` }}
                            />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between">
                            <span className="text-slate-600 dark:text-slate-300">Level 3 · Sequential Multi</span>
                            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                              {orch.levelDistribution.level3Sequential} ({orch.totalRuns > 0 ? l3Pct : 0}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-indigo-900 dark:bg-indigo-400"
                              style={{ width: `${orch.totalRuns > 0 ? Math.max(2, l3Pct) : 0}%` }}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500 tabular-nums dark:border-slate-700 dark:text-slate-400">
                        <span>Parallel saved: {orch.reliability.parallelStepsSavedMs}ms</span>
                        <span>Synth avg: {Math.round(orch.latency.avgSynthesisMs)}ms</span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 lg:col-span-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        <span>Per-Agent Execution Duration</span>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {orch.tokens.totalTokens.toLocaleString()} total tokens
                        </span>
                      </div>
                      {orch.byAgent.length === 0 ? (
                        <p className="py-5 text-center text-xs text-slate-400 dark:text-slate-500">
                          Agent execution timings will populate after the first routed request.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px]">
                            <thead>
                              <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.04em] text-slate-400 dark:border-slate-700">
                                <th className="py-1 pr-2 font-semibold">Agent</th>
                                <th className="py-1 px-1.5 text-right font-semibold">Runs</th>
                                <th className="py-1 px-1.5 text-right font-semibold">OK/Fail</th>
                                <th className="py-1 px-1.5 text-right font-semibold">Retries</th>
                                <th className="py-1 px-1.5 text-right font-semibold">Avg</th>
                                <th className="py-1 px-1.5 text-right font-semibold">p95</th>
                                <th className="py-1 pl-1.5 text-right font-semibold">Tokens</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-700/70">
                              {orch.byAgent.slice(0, 6).map((a) => (
                                <tr key={a.agentId}>
                                  <td className="max-w-[160px] truncate py-1.5 pr-2 font-sans font-medium text-slate-800 dark:text-slate-100" title={a.agentName}>
                                    {a.agentName}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right text-slate-600 dark:text-slate-300">{a.executions}</td>
                                  <td className="py-1.5 px-1.5 text-right">
                                    <span className="text-emerald-700 dark:text-emerald-400">{a.succeeded}</span>
                                    <span className="text-slate-300 dark:text-slate-600">/</span>
                                    <span className={a.failed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}>
                                      {a.failed}
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right text-slate-500 dark:text-slate-400">{a.retries}</td>
                                  <td className="py-1.5 px-1.5 text-right text-slate-700 dark:text-slate-200">{Math.round(a.avgDurationMs)}ms</td>
                                  <td className="py-1.5 px-1.5 text-right text-slate-500 dark:text-slate-400">{Math.round(a.p95DurationMs)}ms</td>
                                  <td className="py-1.5 pl-1.5 text-right font-semibold text-slate-900 dark:text-white">
                                    {a.totalTokens.toLocaleString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bottlenecks & Database Write Efficiency */}
                  <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        <Gauge className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-400" aria-hidden="true" />
                        <span>Bottleneck & Anomaly Analysis</span>
                      </div>
                      {orch.bottlenecks.length === 0 ? (
                        <p className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          All orchestration pools, retries, and latencies are within healthy thresholds.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-[11px]">
                          {orch.bottlenecks.slice(0, 4).map((b) => (
                            <li
                              key={b.id}
                              className={`rounded-md border px-2.5 py-1.5 ${
                                b.severity === 'critical'
                                  ? 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200'
                                  : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200'
                              }`}
                            >
                              <div className="font-semibold">{b.component}: {b.summary}</div>
                              <div className="text-[10px] opacity-85">{b.recommendation}</div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {db && (
                      <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          <span className="inline-flex items-center gap-1.5">
                            <Database className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                            Database Write Efficiency
                          </span>
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              db.healthy
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {db.healthy ? 'Healthy' : 'Degraded'}
                          </span>
                        </div>
                        <dl className="grid grid-cols-4 gap-2 text-center font-mono text-[11px] tabular-nums">
                          <div className="rounded-md bg-slate-50 px-2 py-1.5 dark:bg-slate-900/60">
                            <dt className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Writes</dt>
                            <dd className="font-bold text-slate-900 dark:text-white">{db.persistedWrites ?? 0}</dd>
                          </div>
                          <div className="rounded-md bg-slate-50 px-2 py-1.5 dark:bg-slate-900/60">
                            <dt className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Skipped</dt>
                            <dd className="font-bold text-emerald-700 dark:text-emerald-300">{db.skippedRedundantWrites ?? 0}</dd>
                          </div>
                          <div className="rounded-md bg-slate-50 px-2 py-1.5 dark:bg-slate-900/60">
                            <dt className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Batched</dt>
                            <dd className="font-bold text-[#2563eb] dark:text-sky-300">{db.batchedTransactions ?? 0}</dd>
                          </div>
                          <div className="rounded-md bg-slate-50 px-2 py-1.5 dark:bg-slate-900/60">
                            <dt className="font-sans text-[10px] text-slate-500 dark:text-slate-400">Failed</dt>
                            <dd className={`font-bold ${(db.failedWrites ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                              {db.failedWrites ?? 0}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                </section>
              );
            })()}

            {/* Admin-Only AI Response Engine, Queue Scheduler & Availability Monitor */}
            {(() => {
              const queue = p2.aiQueue;
              const reasons = metrics.aiFailureReasons ?? {
                rate_limit_429: 0,
                service_unavailable_503: 0,
                timeout_504: 0,
                context_overflow: 0,
                auth_config: 0,
                network_drop: 0,
                cancelled: 0,
                validation_400: 0,
                internal_500: 0,
              };
              const reasonEntries: Array<{ key: string; label: string; count: number; tone: string }> = [
                { key: 'rate_limit_429', label: 'Rate Limit (429)', count: reasons.rate_limit_429, tone: 'text-amber-700 dark:text-amber-300' },
                { key: 'service_unavailable_503', label: 'Overload (503)', count: reasons.service_unavailable_503, tone: 'text-amber-700 dark:text-amber-300' },
                { key: 'timeout_504', label: 'Timeout / Stall (504)', count: reasons.timeout_504, tone: 'text-rose-700 dark:text-rose-300' },
                { key: 'context_overflow', label: 'Context Limit (413)', count: reasons.context_overflow, tone: 'text-indigo-700 dark:text-indigo-300' },
                { key: 'auth_config', label: 'Auth / Config', count: reasons.auth_config, tone: 'text-rose-700 dark:text-rose-300' },
                { key: 'network_drop', label: 'Network Drop', count: reasons.network_drop, tone: 'text-slate-700 dark:text-slate-300' },
                { key: 'cancelled', label: 'User Cancelled', count: reasons.cancelled, tone: 'text-slate-500 dark:text-slate-400' },
                { key: 'internal_500', label: 'Other / 500', count: reasons.internal_500 + reasons.validation_400, tone: 'text-slate-600 dark:text-slate-400' },
              ];
              return (
                <section
                  data-testid="admin-ai-engine-panel"
                  className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-indigo-600">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-[0.07em] text-slate-800 dark:text-slate-100">
                          Response Speed Engine, Queue & Availability
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          TTFT percentiles, concurrency queue scheduler, provider availability & error taxonomy
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                      Availability {metrics.aiProviderAvailabilityPct}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        TTFT Avg / P95
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {metrics.aiTtftAvgMs}ms
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        p95: {metrics.aiTtftP95Ms}ms
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        AI Latency P95
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {metrics.aiP95Ms}ms
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        avg: {metrics.aiAvgMs}ms
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Completion Rate
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                        {metrics.aiCompletionRatePct}%
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {metrics.cancelledAiGenerations} cancelled
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Fallback Rate
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-[#2563eb] tabular-nums dark:text-sky-300">
                        {metrics.aiFallbackRatePct}%
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {metrics.aiFallbacksCount} pool switch{metrics.aiFallbacksCount === 1 ? '' : 'es'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Queue Active / Depth
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {queue ? `${queue.activeCount}/${queue.maxGlobalConcurrent}` : '0/8'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {queue ? `${queue.queuedCount} queued · ${queue.totalDispatched} runs` : 'idle'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700/70 dark:bg-slate-800/60">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                        Queue Wait Avg / P95
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {queue ? `${queue.avgQueueWaitMs}ms` : '0ms'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {queue ? `p95: ${queue.p95QueueWaitMs}ms · ${queue.totalRejected} rej` : 'p95: 0ms'}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-700/70 dark:bg-slate-800/40">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <span>AI Failure Reason Breakdown</span>
                      {queue && (
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          Queue priority: {queue.byPriority.realtime_stream} stream · {queue.byPriority.chat} chat · {queue.byPriority.autonomous} auto
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                      {reasonEntries.map((entry) => (
                        <div
                          key={entry.key}
                          className="rounded-md border border-slate-200/70 bg-white px-2 py-1.5 text-center dark:border-slate-700 dark:bg-slate-900/70"
                        >
                          <div className="truncate text-[10px] text-slate-500 dark:text-slate-400" title={entry.label}>
                            {entry.label}
                          </div>
                          <div className={`font-mono text-xs font-bold tabular-nums ${entry.count > 0 ? entry.tone : 'text-slate-400'}`}>
                            {entry.count}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              );
            })()}

            {/* Internal Administrator-Only ITMS Performance Traceability Dashboard */}
            {(() => {
              const itms = itmsOverride ?? p2.itms;
              const storage = storageOverride ?? p2.storageHealth;
              if (!itms) return null;
              const t = itms.totals;
              const activeBuckets =
                trendWindow === 'daily' ? itms.trends.daily : itms.trends.weekly;
              const maxBucketTokens = Math.max(
                1,
                ...activeBuckets.map((b) =>
                  b.actualTotalTokens > 0 ? b.actualTotalTokens : b.estimatedInputTokens
                )
              );

              return (
                <div
                  data-testid="itms-admin-dashboard"
                  className="space-y-4 rounded-xl border border-blue-200/90 bg-[#f6faff] p-4 dark:border-[#1e3a6d] dark:bg-[#08152e]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/70 pb-3 dark:border-[#1e3a6d]">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-[#1d4ed8] dark:text-sky-300">
                        <Gauge className="h-4 w-4" aria-hidden="true" />
                        <span>Intelligent Token Management System (ITMS) — Admin Only</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                        Live token monitoring, savings attribution, exception detection, and zero-PII operation trace.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRefreshItms()}
                      disabled={itmsRefreshing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#2563eb] hover:text-[#1d4ed8] disabled:opacity-60 dark:border-[#24437a] dark:bg-[#0c1e3e] dark:text-slate-200 dark:hover:border-sky-400"
                    >
                      <RefreshCw className={`h-3 w-3 ${itmsRefreshing ? 'animate-spin' : ''}`} />
                      <span>Refresh ITMS</span>
                    </button>
                  </div>

                  {/* A. Token Analytics & B. Efficiency Metrics KPIs */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        Actual Tokens
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {t.actualTotalTokens.toLocaleString()}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        {t.providerReportedRequests} API · {t.estimatedOnlyRequests} est
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        Avg / Request
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {t.totalRequests > 0 ? t.avgTokensPerRequest.toLocaleString() : '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        Task avg: {t.avgTokensPerTask !== null ? t.avgTokensPerTask.toLocaleString() : '—'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        In : Out Ratio
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {t.inputOutputRatio !== null ? `${t.inputOutputRatio}:1` : '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        {t.actualInputTokens.toLocaleString()} in · {t.actualOutputTokens.toLocaleString()} out
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        Token Savings
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {t.totalRequests > 0 ? `${t.avgInputSavingsPct}%` : '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        {t.inputTokensSaved.toLocaleString()} saved
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        Context Opt Rate
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#1d4ed8] dark:text-sky-300">
                        {t.totalRequests > 0 ? `${t.contextOptimizationRatePct}%` : '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        {itms.optimizationEvents.redundantTurnsRemoved} turns · {itms.optimizationEvents.ragSkippedForEfficiency} RAG skip
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200/90 bg-white p-3 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                        Budget Util / Acc
                      </div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {t.budgetUtilizationPct !== null ? `${t.budgetUtilizationPct}%` : '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                        Est acc: {t.avgEstimationAccuracyPct !== null ? `${t.avgEstimationAccuracyPct}%` : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Daily/Weekly Trend + Mode Split + Exceptions */}
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                    {/* Trend Chart */}
                    <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                          <BarChart3 className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-400" />
                          Consumption Trend
                        </span>
                        <div className="inline-flex rounded border border-slate-200 text-[10px] dark:border-[#24437a]">
                          <button
                            type="button"
                            onClick={() => setTrendWindow('daily')}
                            className={`px-2 py-0.5 font-semibold ${
                              trendWindow === 'daily'
                                ? 'bg-[#2563eb] text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            14d
                          </button>
                          <button
                            type="button"
                            onClick={() => setTrendWindow('weekly')}
                            className={`px-2 py-0.5 font-semibold ${
                              trendWindow === 'weekly'
                                ? 'bg-[#2563eb] text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            8w
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 flex h-20 items-end gap-1 border-b border-slate-100 pb-1 dark:border-[#1e3a6d]">
                        {activeBuckets.map((b) => {
                          const value =
                            b.actualTotalTokens > 0
                              ? b.actualTotalTokens
                              : b.estimatedInputTokens;
                          const pct =
                            value > 0 ? Math.max(10, Math.round((value / maxBucketTokens) * 100)) : 4;
                          return (
                            <div
                              key={b.bucket}
                              title={`${b.label}: ${b.requests} req · ${value.toLocaleString()} tok · ${b.inputTokensSaved.toLocaleString()} saved`}
                              className={`flex-1 rounded-t-xs transition-all ${
                                b.exceptionsCount > 0
                                  ? 'bg-amber-500'
                                  : value > 0
                                    ? 'bg-[#2563eb]/85 dark:bg-sky-400/85'
                                    : 'bg-slate-200/70 dark:bg-[#162d57]'
                              }`}
                              style={{ height: `${pct}%` }}
                            />
                          );
                        })}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                        <span>{t.trackedSessionsCount} sessions</span>
                        <span>{t.trackedOrchestrationsCount} tasks</span>
                      </div>
                    </div>

                    {/* Execution Modes & Agent Rollup */}
                    <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                        Modes &amp; Agent Consumption
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-center font-mono text-[10.5px] tabular-nums">
                        {(['economy', 'balanced', 'advanced'] as const).map((m) => (
                          <div
                            key={m}
                            className="rounded border border-slate-100 bg-slate-50 px-1.5 py-1 dark:border-[#1e3a6d] dark:bg-[#071329]"
                          >
                            <div className="font-sans text-[10px] font-semibold capitalize text-slate-600 dark:text-slate-300">
                              {m}
                            </div>
                            <div className="font-bold text-slate-900 dark:text-white">
                              {itms.modes[m].requests}
                            </div>
                            <div className="text-[9.5px] text-emerald-700 dark:text-emerald-400">
                              {itms.modes[m].avgSavingsPct}% saved
                            </div>
                          </div>
                        ))}
                      </div>
                      {itms.byAgent.length === 0 ? (
                        <p className="mt-3 text-center text-[11px] text-slate-400">
                          Agent attribution appears after AI requests run.
                        </p>
                      ) : (
                        <div className="mt-2.5 space-y-1 text-[11px]">
                          {itms.byAgent.slice(0, 4).map((ag) => (
                            <div
                              key={ag.agentId}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate text-slate-700 dark:text-slate-200">
                                {ag.agentName}
                              </span>
                              <span className="shrink-0 font-mono text-[10.5px] text-slate-500 tabular-nums dark:text-slate-300">
                                {(ag.actualTotalTokens || ag.estimatedInputTokens).toLocaleString()} ({ag.requests})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* C. Exception Monitoring */}
                    <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          Exception Monitoring
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {itms.exceptions.totalCount} total
                        </span>
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-1.5 text-[10.5px]">
                        <div className="rounded border border-slate-100 bg-slate-50 px-2 py-1 dark:border-[#1e3a6d] dark:bg-[#071329]">
                          <dt className="text-slate-500 dark:text-slate-400">Threshold &gt; {Math.round(t.exceptionThresholdTokens / 1000)}k</dt>
                          <dd className="font-mono font-bold text-slate-900 dark:text-white">
                            {itms.exceptions.thresholdViolations}
                          </dd>
                        </div>
                        <div className="rounded border border-slate-100 bg-slate-50 px-2 py-1 dark:border-[#1e3a6d] dark:bg-[#071329]">
                          <dt className="text-slate-500 dark:text-slate-400">Spikes (&gt;2.5×)</dt>
                          <dd className="font-mono font-bold text-amber-700 dark:text-amber-300">
                            {itms.exceptions.consumptionSpikes}
                          </dd>
                        </div>
                        <div className="rounded border border-slate-100 bg-slate-50 px-2 py-1 dark:border-[#1e3a6d] dark:bg-[#071329]">
                          <dt className="text-slate-500 dark:text-slate-400">Alloc failures</dt>
                          <dd className="font-mono font-bold text-rose-700 dark:text-rose-300">
                            {itms.exceptions.allocationFailures}
                          </dd>
                        </div>
                        <div className="rounded border border-slate-100 bg-slate-50 px-2 py-1 dark:border-[#1e3a6d] dark:bg-[#071329]">
                          <dt className="text-slate-500 dark:text-slate-400">Context overflows</dt>
                          <dd className="font-mono font-bold text-rose-700 dark:text-rose-300">
                            {itms.exceptions.contextOverflows}
                          </dd>
                        </div>
                      </dl>
                      {itms.exceptions.recent.length > 0 && (
                        <p
                          className="mt-2 truncate text-[10.5px] text-amber-800 dark:text-amber-300"
                          title={itms.exceptions.recent[0].message}
                        >
                          Latest: {itms.exceptions.recent[0].message}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* D. Automated Timestamped Operation Log (Zero PII) */}
                  <div className="rounded-lg border border-slate-200/90 bg-white p-3.5 dark:border-[#1e3a6d] dark:bg-[#0b1b38]">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                        Automated Token Operation Log ({itms.operationLogs.length})
                      </span>
                      <span className="text-[10.5px] text-slate-400">
                        Zero raw prompts or PII stored · Persisted across restarts
                      </span>
                    </div>
                    {itms.operationLogs.length === 0 ? (
                      <p className="rounded border border-slate-100 bg-slate-50/70 py-4 text-center text-xs text-slate-500 dark:border-[#1e3a6d] dark:bg-[#071329] dark:text-slate-400">
                        No token operations logged yet. Send a chat or run an autonomous workflow to inspect traceability records.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded border border-slate-200/80 dark:border-[#1e3a6d]">
                        <table className="min-w-full border-collapse text-left text-[11px]">
                          <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500 dark:bg-[#071329] dark:text-slate-400">
                            <tr>
                              <th className="px-2.5 py-1.5">Time</th>
                              <th className="px-2.5 py-1.5">Req / Session</th>
                              <th className="px-2.5 py-1.5">Agent</th>
                              <th className="px-2.5 py-1.5">Mode</th>
                              <th className="px-2.5 py-1.5 text-right">Tokens</th>
                              <th className="px-2.5 py-1.5 text-right">Saved</th>
                              <th className="px-2.5 py-1.5">Action</th>
                              <th className="px-2.5 py-1.5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono text-[10.5px] tabular-nums text-slate-700 dark:divide-[#1e3a6d] dark:text-slate-200">
                            {itms.operationLogs.slice(0, 12).map((row) => (
                              <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#0f2447]/60">
                                <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                                  {new Date(row.timestamp).toLocaleTimeString()}
                                </td>
                                <td className="max-w-[115px] truncate px-2.5 py-1.5" title={row.requestId}>
                                  {row.requestId}
                                </td>
                                <td className="max-w-[120px] truncate px-2.5 py-1.5 font-sans">
                                  {row.agentName}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-1.5 capitalize font-sans">
                                  {row.mode}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-1.5 text-right">
                                  {row.totalTokens.toLocaleString()}
                                  <span className="ml-1 text-[9.5px] text-slate-400">
                                    {row.usageSource === 'provider_actual' ? 'api' : 'est'}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-1.5 text-right text-emerald-700 dark:text-emerald-400">
                                  {row.tokensSaved.toLocaleString()}
                                </td>
                                <td className="max-w-[140px] truncate px-2.5 py-1.5 font-sans text-slate-600 dark:text-slate-300" title={row.optimizationAction}>
                                  {row.optimizationAction}
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-1.5 font-sans font-semibold capitalize">
                                  <span
                                    className={
                                      row.executionStatus === 'failed'
                                        ? 'text-rose-700 dark:text-rose-300'
                                        : row.executionStatus === 'degraded'
                                          ? 'text-amber-700 dark:text-amber-300'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                    }
                                  >
                                    {row.executionStatus}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* E. Storage & ACPRS Recovery Health Line */}
                  {storage && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-200/70 pt-2.5 font-mono text-[10.5px] text-slate-600 tabular-nums dark:border-[#1e3a6d] dark:text-slate-300">
                      <span>
                        <strong className="font-sans font-semibold text-slate-800 dark:text-slate-100">
                          Storage &amp; ACPRS:
                        </strong>{' '}
                        {storage.totalConversations} chats · {storage.totalUsers} users ·{' '}
                        {storage.backupFileExists ? 'Rolling .bak ready' : 'Pending .bak'}
                        {storage.recoveredFromBackup ? ' (restored from backup)' : ''}
                      </span>
                      <span>
                        Recovered: {storage.recoveredInterruptedTasks} tasks /{' '}
                        {storage.recoveredInterruptedConversations} chats
                        {storage.integrityChecksumSha256
                          ? ` · SHA256 ${storage.integrityChecksumSha256.slice(0, 10)}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* Latency Trend + Error Category Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
              <Clock className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-400" />
              Recent API Latency (last {activeDiagnostics.recentApiLatencies.length})
            </span>
            <span className="font-mono text-[11px] text-slate-400">Peak {maxLatency}ms</span>
          </div>
          {activeDiagnostics.recentApiLatencies.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">No API samples recorded yet.</p>
          ) : (
            <div className="mt-4 flex h-24 items-end gap-1 border-b border-slate-100 pb-1 dark:border-slate-800">
              {activeDiagnostics.recentApiLatencies.map((point, idx) => {
                const heightPct = Math.max(8, Math.round((point.durationMs / maxLatency) * 100));
                return (
                  <div
                    key={`${point.timestamp}_${idx}`}
                    title={`${point.label} · ${point.durationMs}ms${point.ok ? '' : ' (5xx)'}`}
                    className={`flex-1 rounded-t-sm transition-all ${
                      point.ok ? 'bg-[#3b82f6]/80 hover:bg-[#2563eb]' : 'bg-rose-500 hover:bg-rose-600'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Events by Category
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {totalCategorized} total tracked
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {categoryEntries.map(([cat, count]) => {
              const pct = totalCategorized > 0 ? Math.round((count / totalCategorized) * 100) : 0;
              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{CATEGORY_LABELS[cat]}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {count} {totalCategorized > 0 ? `(${pct}%)` : ''}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-[#2563eb]/75 transition-all dark:bg-sky-400/80"
                      style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Model Pool Circuit Breakers */}
      {circuitBreakers.length > 0 && (
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
              Upstream Model Circuit Breakers
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              {circuitBreakers.filter((c) => c.state === 'closed').length}/{circuitBreakers.length} healthy
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {circuitBreakers.map((cb) => (
              <div
                key={cb.name}
                className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-700/70 dark:bg-slate-800/60"
              >
                <div>
                  <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">{cb.name}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Failures: {cb.consecutiveFailures}/{cb.failureThreshold} · Trips: {cb.totalTrips} · Recovered: {cb.totalRecovered}
                  </div>
                </div>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    cb.state === 'closed'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : cb.state === 'half_open'
                        ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/35 dark:bg-sky-950/50 dark:text-sky-300'
                        : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/35 dark:bg-rose-950/50 dark:text-rose-300'
                  }`}
                >
                  {cb.state.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Structured Error Logs (sanitized, P0–P4) */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
            Recent Structured Diagnostics (Sanitized)
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeDiagnostics.errorsByPriority &&
              (['P0', 'P1', 'P2', 'P3', 'P4'] as ErrorPriority[]).map((p) => (
                <span
                  key={p}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${PRIORITY_BADGE[p]}`}
                >
                  {p}: {activeDiagnostics.errorsByPriority[p] ?? 0}
                </span>
              ))}
          </div>
        </div>
        {activeDiagnostics.recentErrors.length === 0 ? (
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
            No error or recovery events have been recorded since server startup.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200/80 dark:border-slate-700/70">
            <table className="min-w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">Error / Req ID</th>
                  <th className="px-3 py-2">Component</th>
                  <th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-200">
                {activeDiagnostics.recentErrors.slice(0, 20).map((err) => {
                  const prio: ErrorPriority = err.priority ?? 'P3';
                  return (
                    <tr key={err.errorId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(err.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${PRIORITY_BADGE[prio]}`}
                        >
                          {prio}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div>{err.errorId}</div>
                        <div className="text-[10px] text-slate-400">{err.requestId}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-800 dark:text-slate-100">
                        {err.component}
                        <span className="ml-1 text-[10px] text-slate-400">· {err.source}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`font-semibold capitalize ${
                            err.severity === 'critical' || err.severity === 'high'
                              ? 'text-rose-700 dark:text-rose-300'
                              : err.severity === 'medium'
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {err.severity}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`font-semibold ${
                            err.recoveryStatus === 'failed'
                              ? 'text-rose-700 dark:text-rose-300'
                              : err.recoveryStatus === 'retrying'
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {err.recoveryStatus.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="max-w-xs truncate px-3 py-2 text-slate-700 dark:text-slate-200" title={err.diagnostic}>
                        {err.summary}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Error Knowledge Repository */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900/90">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
            <BookOpen className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-400" />
            Error Knowledge Repository ({activeDiagnostics.knowledgeBase.length} verified patterns)
          </h3>
          <span className="text-[11px] text-slate-400">Sorted by live recurrence count</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {activeDiagnostics.knowledgeBase.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3 text-xs dark:border-slate-700/70 dark:bg-slate-800/50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-slate-800 dark:text-slate-100">{entry.title}</div>
                <span
                  className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                    entry.occurrences > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-400'
                  }`}
                >
                  {entry.occurrences} hit{entry.occurrences === 1 ? '' : 's'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Root cause:</span> {entry.rootCause}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Resolution:</span>{' '}
                {entry.verifiedResolution}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Prevention:</span>{' '}
                {entry.preventiveControl}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
