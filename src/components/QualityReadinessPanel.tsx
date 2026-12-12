import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookCheck,
  Bot,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  FileWarning,
  GitPullRequest,
  HardDrive,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { reauthenticateSession, ReauthRequiredError } from '../lib/autonomousClient';
import {
  createDefectApi,
  createSnapshotApi,
  downloadQualityReportApi,
  fetchQualityCertificationApi,
  fetchQualityOverviewApi,
  fetchQualityReportApi,
  fetchSnapshotsApi,
  restoreSnapshotApi,
  runQualityCertificationApi,
  runQualityGatesApi,
  updateDefectApi,
  type QualityOverviewResponse,
} from '../lib/phase2Client';
import type {
  CertificationGateStatus,
  QualityCertificationReport,
} from '../lib/qualityCertification';
import type {
  DefectCategory,
  DefectRecord,
  DefectSeverity,
  ReadinessGateStatus,
  RootCauseType,
  WorkflowStageId,
} from '../lib/qualityControl';
import type { EnterpriseRole } from '../lib/securityGuard';
import type { RecoverySnapshotMetadata } from '../lib/serverStore';

interface QualityReadinessPanelProps {
  userRole: EnterpriseRole;
}

type QualitySubTab = 'gates' | 'certification' | 'snapshots' | 'defects' | 'agents' | 'docs' | 'workflow';

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

function severityTone(severity: DefectSeverity): string {
  switch (severity) {
    case 'critical':
      return 'text-red-700 font-semibold';
    case 'high':
      return 'text-amber-700 font-semibold';
    case 'medium':
      return 'text-[#1d4ed8] font-medium';
    default:
      return 'text-slate-600 font-medium';
  }
}

function gateStatusBadge(status: ReadinessGateStatus) {
  if (status === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Pass
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-amber-700">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Warn
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-red-700">
      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
      Fail
    </span>
  );
}

function healthTone(state: 'healthy' | 'degraded' | 'critical'): string {
  if (state === 'healthy') return 'text-emerald-700';
  if (state === 'degraded') return 'text-amber-700';
  return 'text-red-700';
}

export function QualityReadinessPanel({ userRole }: QualityReadinessPanelProps) {
  const canRun = userRole === 'admin' || userRole === 'architect';
  const isAdmin = userRole === 'admin';

  const [data, setData] = useState<QualityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningGates, setRunningGates] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<QualitySubTab>('gates');

  // Defects state
  const [severityFilter, setSeverityFilter] = useState<DefectSeverity | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [expandedDefectId, setExpandedDefectId] = useState<string | null>('DEF-001');
  const [showNewDefect, setShowNewDefect] = useState(false);
  const [savingDefect, setSavingDefect] = useState(false);
  const [updatingDefectId, setUpdatingDefectId] = useState<string | null>(null);

  // New defect form
  const [newTitle, setNewTitle] = useState('');
  const [newSeverity, setNewSeverity] = useState<DefectSeverity>('medium');
  const [newCategory, setNewCategory] = useState<DefectCategory>('backend');
  const [newRcType, setNewRcType] = useState<RootCauseType>('implementation');
  const [newComponents, setNewComponents] = useState('');
  const [newExecPath, setNewExecPath] = useState('');
  const [newRootCause, setNewRootCause] = useState('');
  const [newStrategy, setNewStrategy] = useState('');

  // Report preview state
  const [reportMd, setReportMd] = useState<string | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  // 15-Gate Certification state
  const [certification, setCertification] = useState<QualityCertificationReport | null>(null);
  const [loadingCert, setLoadingCert] = useState(false);
  const [runningCert, setRunningCert] = useState(false);

  // Recovery snapshots & rollback state (Admin only)
  const [snapshots, setSnapshots] = useState<RecoverySnapshotMetadata[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [reauthNeededForId, setReauthNeededForId] = useState<string | null>(null);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthMfa, setReauthMfa] = useState('');
  const [reauthing, setReauthing] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await fetchQualityOverviewApi();
      setData(overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load engineering quality data.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCertification = useCallback(async () => {
    setLoadingCert(true);
    try {
      const cert = await fetchQualityCertificationApi();
      setCertification(cert);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load 15-gate certification.');
    } finally {
      setLoadingCert(false);
    }
  }, []);

  const loadSnapshots = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingSnapshots(true);
    try {
      const res = await fetchSnapshotsApi();
      setSnapshots(res.snapshots);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load recovery snapshots.');
    } finally {
      setLoadingSnapshots(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadOverview();
    void loadCertification();
    if (isAdmin) {
      void loadSnapshots();
    }
  }, [loadOverview, loadCertification, loadSnapshots, isAdmin]);

  useEffect(() => {
    if (subTab === 'workflow' && reportMd === null && !loadingReport) {
      setLoadingReport(true);
      void fetchQualityReportApi()
        .then((res) => setReportMd(res.markdown))
        .catch(() => setReportMd(null))
        .finally(() => setLoadingReport(false));
    }
  }, [subTab, reportMd, loadingReport]);

  const handleRunCertification = async () => {
    if (!canRun || runningCert) return;
    setRunningCert(true);
    setError(null);
    setNotice(null);
    try {
      const cert = await runQualityCertificationApi();
      setCertification(cert);
      await loadOverview();
      setNotice(
        `15-gate certification complete: ${cert.verdict} (${cert.passedGates}/15 passed, ${cert.warnedGates} warned, ${cert.failedGates} failed).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute 15-gate certification.');
    } finally {
      setRunningCert(false);
    }
  };

  const handleCreateSnapshot = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || creatingSnapshot) return;
    setCreatingSnapshot(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createSnapshotApi(snapshotLabel.trim() || undefined);
      setSnapshots(res.snapshots);
      setSnapshotLabel('');
      await loadCertification();
      setNotice(
        `Created recovery snapshot ${res.snapshot.id} (sha256:${res.snapshot.checksumSha256.slice(0, 12)}…).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create recovery snapshot.');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (!isAdmin || restoringId) return;
    setRestoringId(snapshotId);
    setError(null);
    setNotice(null);
    try {
      const res = await restoreSnapshotApi(snapshotId);
      setSnapshots(res.snapshots);
      setConfirmRestoreId(null);
      setReauthNeededForId(null);
      setReauthPassword('');
      setReauthMfa('');
      await Promise.all([loadOverview(), loadCertification()]);
      setNotice(
        `Restored snapshot ${res.restored.id}. Safety checkpoint saved as ${res.preRollbackSnapshot.id}.`
      );
    } catch (err) {
      if (err instanceof ReauthRequiredError) {
        setReauthNeededForId(snapshotId);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Snapshot restore failed.');
      }
    } finally {
      setRestoringId(null);
    }
  };

  const handleReauthAndRestore = async (e: FormEvent) => {
    e.preventDefault();
    if (!reauthNeededForId || !reauthPassword.trim() || reauthing) return;
    setReauthing(true);
    setError(null);
    try {
      await reauthenticateSession({
        password: reauthPassword,
        mfaCode: reauthMfa.trim() || undefined,
      });
      const targetId = reauthNeededForId;
      setReauthNeededForId(null);
      setReauthPassword('');
      setReauthMfa('');
      await handleRestoreSnapshot(targetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-authentication failed.');
    } finally {
      setReauthing(false);
    }
  };

  const handleRunAllGates = async () => {
    if (!canRun || runningGates) return;
    setRunningGates(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await runQualityGatesApi();
      setData(updated);
      setReportMd(null);
      setNotice(
        `Readiness evaluation completed (${updated.readiness.passedGates}/12 passed, ${updated.readiness.warnedGates} warnings, ${updated.readiness.failedGates} failed).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute readiness gates.');
    } finally {
      setRunningGates(false);
    }
  };

  const handleDownloadReport = async (format?: 'phase15') => {
    if (downloading) return;
    setDownloading(true);
    setError(null);
    try {
      await downloadQualityReportApi(format);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download acceptance report.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyReport = async () => {
    if (!reportMd) return;
    try {
      await navigator.clipboard.writeText(reportMd);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // ignore clipboard denial in constrained iframes
    }
  };

  const handleCreateDefect = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || savingDefect) return;
    setSavingDefect(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createDefectApi({
        title: newTitle.trim(),
        severity: newSeverity,
        category: newCategory,
        rootCauseType: newRcType,
        affectedComponents: newComponents
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        executionPath: newExecPath.trim() || undefined,
        rootCause: newRootCause.trim() || undefined,
        correctionStrategy: newStrategy.trim() || undefined,
      });
      setNewTitle('');
      setNewComponents('');
      setNewExecPath('');
      setNewRootCause('');
      setNewStrategy('');
      setShowNewDefect(false);
      setExpandedDefectId(created.id);
      setReportMd(null);
      await loadOverview();
      setNotice(`Logged defect ${created.id}. Readiness gates updated automatically.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create defect record.');
    } finally {
      setSavingDefect(false);
    }
  };

  const handleUpdateDefect = async (
    defect: DefectRecord,
    patch: { workflowStage?: WorkflowStageId; status?: DefectRecord['status']; approve?: boolean }
  ) => {
    setUpdatingDefectId(defect.id);
    setError(null);
    setNotice(null);
    try {
      await updateDefectApi(defect.id, patch);
      setReportMd(null);
      await loadOverview();
      setNotice(`Updated ${defect.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update defect.');
    } finally {
      setUpdatingDefectId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-xs text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
        Running live architecture, security, agent, and documentation quality checks…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50/60 p-5 text-xs text-red-800">
        <p className="font-semibold">Unable to load Engineering Quality Dashboard</p>
        <p className="mt-1 text-red-700">{error || 'Please refresh and try again.'}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const { metrics, defects, readiness, agentReliability, documentation, workflowStages } = data;

  const verdictStyle =
    readiness.verdict === 'READY FOR PRODUCTION'
      ? {
          border: 'border-emerald-200 bg-emerald-50/60',
          title: 'text-emerald-900',
          icon: <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0" />,
        }
      : readiness.verdict === 'READY WITH ACCEPTED LIMITATIONS'
        ? {
            border: 'border-amber-200 bg-amber-50/50',
            title: 'text-amber-950',
            icon: <ShieldAlert className="h-5 w-5 text-amber-700 shrink-0" />,
          }
        : {
            border: 'border-red-200 bg-red-50/60',
            title: 'text-red-900',
            icon: <FileWarning className="h-5 w-5 text-red-700 shrink-0" />,
          };

  const filteredDefects = defects.filter((d) => {
    if (severityFilter !== 'all' && d.severity !== severityFilter) return false;
    if (statusFilter === 'open' && d.status === 'resolved') return false;
    if (statusFilter === 'resolved' && d.status !== 'resolved') return false;
    return true;
  });

  const subTabs: Array<{ id: QualitySubTab; label: string; count?: string | number; icon: typeof ShieldCheck }> = [
    { id: 'gates', label: 'Readiness Gates', count: `${readiness.passedGates}/12`, icon: ShieldCheck },
    {
      id: 'certification',
      label: '15-Gate Certification',
      count: certification ? `${certification.passedGates}/15` : '15',
      icon: Calculator,
    },
    ...(isAdmin
      ? [
          {
            id: 'snapshots' as QualitySubTab,
            label: 'Recovery Snapshots',
            count: snapshots.length,
            icon: HardDrive,
          },
        ]
      : []),
    { id: 'defects', label: 'Defects & RCA', count: defects.length, icon: ClipboardList },
    {
      id: 'agents',
      label: 'Agent Reliability',
      count: `${agentReliability.passedChecks}/${agentReliability.totalChecks}`,
      icon: Bot,
    },
    {
      id: 'docs',
      label: 'Docs Inventory',
      count: `${documentation.overallScorePct}%`,
      icon: BookCheck,
    },
    { id: 'workflow', label: 'Workflow & Report', icon: GitPullRequest },
  ];

  const certStatusBadge = (status: CertificationGateStatus) => {
    if (status === 'not_verified') {
      return (
        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Not Verified
        </span>
      );
    }
    return gateStatusBadge(status);
  };

  return (
    <div className="space-y-4">
      {/* Verdict Banner */}
      <div className={`rounded-xl border p-4 ${verdictStyle.border}`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5">{verdictStyle.icon}</div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Production Readiness Verdict
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-mono text-[10px] text-slate-500">
                  Evaluated {formatShortTime(readiness.evaluatedAt)}
                </span>
              </div>
              <h3 className={`mt-0.5 font-display text-base font-bold tracking-tight ${verdictStyle.title}`}>
                {readiness.verdict}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                {readiness.verdictReason}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canRun && (
              <button
                type="button"
                onClick={() => void handleRunAllGates()}
                disabled={runningGates}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {runningGates ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>{runningGates ? 'Evaluating…' : 'Run All Gates'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadReport()}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Export Report (.md)</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Honest KPI Matrix */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-4 lg:grid-cols-8">
        {[
          { label: 'Total Defects', value: metrics.totalDefects, tone: 'text-slate-900' },
          {
            label: 'Critical / High',
            value: `${metrics.criticalDefects} / ${metrics.highDefects}`,
            tone: metrics.openDefects > 0 ? 'text-red-700' : 'text-slate-800',
          },
          {
            label: 'Open / Resolved',
            value: `${metrics.openDefects + metrics.pendingApprovalDefects} / ${metrics.resolvedDefects}`,
            tone: metrics.openDefects > 0 ? 'text-amber-700' : 'text-emerald-700',
          },
          {
            label: 'Recurring Hits',
            value: metrics.recurringTelemetryGroups,
            tone: metrics.recurringTelemetryGroups > 0 ? 'text-amber-700' : 'text-slate-800',
          },
          {
            label: 'Regression Suite',
            value: `${metrics.regressionPassed}/${metrics.regressionTotal}`,
            tone: metrics.regressionPassRatePct === 100 ? 'text-emerald-700' : 'text-red-700',
          },
          {
            label: 'Agent Checks',
            value: `${metrics.agentReliabilityPassed}/${metrics.agentReliabilityTotal}`,
            tone: metrics.agentReliabilityPassRatePct === 100 ? 'text-emerald-700' : 'text-red-700',
          },
          {
            label: 'Docs Coverage',
            value: `${metrics.docCompletenessPct}%`,
            tone: metrics.docCompletenessPct >= 85 ? 'text-[#1d4ed8]' : 'text-amber-700',
          },
          {
            label: 'Dep. Vulns',
            value: metrics.dependencyVulnerabilities,
            tone: metrics.dependencyVulnerabilities === 0 ? 'text-emerald-700' : 'text-red-700',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white px-3 py-2.5">
            <div className={`font-mono text-sm font-semibold tabular-nums ${kpi.tone}`}>
              {kpi.value}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* Component Health Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2 text-xs">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Live Components
        </span>
        {(
          [
            ['API', readiness.componentHealth.api],
            ['Backend', readiness.componentHealth.backend],
            ['Frontend', readiness.componentHealth.frontend],
            ['AI Agents', readiness.componentHealth.aiAgents],
            ['Security', readiness.componentHealth.security],
            ['Performance', readiness.componentHealth.performance],
          ] as const
        ).map(([name, state]) => (
          <span key={name} className="inline-flex items-center gap-1.5 text-slate-700">
            <span className="font-medium">{name}:</span>
            <span className={`font-mono text-[11px] font-semibold uppercase ${healthTone(state)}`}>
              {state}
            </span>
          </span>
        ))}
      </div>

      {/* Sub-Tabs */}
      <div className="flex overflow-x-auto border-b border-slate-200 gap-1">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#2563eb] text-[#1d4ed8]'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. Readiness Gates (A–L) */}
      {subTab === 'gates' && (
        <div className="space-y-4">
          {readiness.blockers.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-3.5 text-xs">
              <div className="font-semibold text-red-900">Production Blockers ({readiness.blockers.length})</div>
              <ul className="mt-1.5 space-y-1 text-red-800 list-disc pl-4">
                {readiness.blockers.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}

          {readiness.acceptedLimitations.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 text-xs">
              <div className="font-semibold text-amber-950">
                Non-Blocking Operational Warnings &amp; Accepted Limitations ({readiness.acceptedLimitations.length})
              </div>
              <ul className="mt-1.5 space-y-1 text-amber-900 list-disc pl-4">
                {readiness.acceptedLimitations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {readiness.gates.map((gate) => (
              <div
                key={gate.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-slate-400">
                        GATE {gate.id}
                      </span>
                      {gate.critical && (
                        <span className="ml-2 font-mono text-[10px] uppercase tracking-wide text-slate-500">
                          · Mandatory
                        </span>
                      )}
                      <h4 className="font-semibold text-slate-900">{gate.name}</h4>
                    </div>
                    {gateStatusBadge(gate.status)}
                  </div>
                  <p className="mt-1.5 text-slate-700 leading-relaxed">{gate.summary}</p>
                  <ul className="mt-2 space-y-0.5 border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-500">
                    {gate.evidence.map((ev, idx) => (
                      <li key={idx}>• {ev}</li>
                    ))}
                  </ul>
                </div>
                {gate.actionRequired && (
                  <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-amber-800">
                    Next step: {gate.actionRequired}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Defects & RCA */}
      {subTab === 'defects' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter defects by severity"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as DefectSeverity | 'all')}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="all">All Severities ({defects.length})</option>
                <option value="critical">Critical ({metrics.criticalDefects})</option>
                <option value="high">High ({metrics.highDefects})</option>
                <option value="medium">Medium ({metrics.mediumDefects})</option>
                <option value="low">Low ({metrics.lowDefects})</option>
              </select>
              <select
                aria-label="Filter defects by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'resolved')}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open / Pending ({metrics.openDefects + metrics.pendingApprovalDefects})</option>
                <option value="resolved">Resolved ({metrics.resolvedDefects})</option>
              </select>
            </div>
            {canRun && (
              <button
                type="button"
                onClick={() => setShowNewDefect((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#2563eb] hover:text-[#1d4ed8]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showNewDefect ? 'Cancel' : 'Log Defect'}</span>
              </button>
            )}
          </div>

          {showNewDefect && canRun && (
            <form
              onSubmit={(e) => void handleCreateDefect(e)}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
            >
              <div className="font-semibold text-slate-900">Record New Defect &amp; Root-Cause Analysis</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  minLength={5}
                  placeholder="Defect title (concise symptom)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <select
                  value={newSeverity}
                  onChange={(e) => setNewSeverity(e.target.value as DefectSeverity)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="critical">Critical (blocks release)</option>
                  <option value="high">High (admin approval)</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as DefectCategory)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="security">Security</option>
                  <option value="auth_authz">Auth / RBAC</option>
                  <option value="backend">Backend</option>
                  <option value="frontend">Frontend</option>
                  <option value="api">API</option>
                  <option value="ai_response">AI Response</option>
                  <option value="agent_orchestration">Agent Orchestration</option>
                  <option value="document">Document / RAG</option>
                  <option value="storage">Storage</option>
                  <option value="performance">Performance</option>
                  <option value="integration">Integration</option>
                  <option value="config_deployment">Config / Deploy</option>
                </select>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="text"
                  placeholder="Affected files/components (comma-separated)"
                  value={newComponents}
                  onChange={(e) => setNewComponents(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <select
                  value={newRcType}
                  onChange={(e) => setNewRcType(e.target.value as RootCauseType)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="implementation">Implementation</option>
                  <option value="architectural">Architectural</option>
                  <option value="configuration">Configuration</option>
                  <option value="data">Data</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="Execution path (optional)"
                value={newExecPath}
                onChange={(e) => setNewExecPath(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
              />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <textarea
                  rows={2}
                  placeholder="Underlying root cause"
                  value={newRootCause}
                  onChange={(e) => setNewRootCause(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <textarea
                  rows={2}
                  placeholder="Correction strategy"
                  value={newStrategy}
                  onChange={(e) => setNewStrategy(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingDefect}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {savingDefect && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Defect Record
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {filteredDefects.map((defect) => {
              const isOpen = expandedDefectId === defect.id;
              const stageInfo = workflowStages.find((s) => s.id === defect.workflowStage);
              return (
                <div key={defect.id} className="text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedDefectId(isOpen ? null : defect.id)}
                    className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/70"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-500">
                            {defect.id}
                          </span>
                          <span className={`font-mono text-[10px] uppercase ${severityTone(defect.severity)}`}>
                            {defect.severity}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {defect.category} / {defect.rootCauseType}
                          </span>
                        </div>
                        <p className="mt-0.5 font-medium text-slate-900">{defect.title}</p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          defect.status === 'resolved'
                            ? 'text-emerald-700'
                            : defect.status === 'pending_approval'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {defect.status.replace('_', ' ')}
                      </span>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        Stage {stageInfo?.order ?? '?'}/14
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5">
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Affected Components
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-800">
                            {defect.affectedComponents.join(' · ')}
                          </p>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Execution Path
                          </div>
                          <p className="mt-0.5 text-slate-700">{defect.executionPath}</p>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Root Cause
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-700">{defect.rootCause}</p>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            System-Wide Correction
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-700">
                            {defect.correctionStrategy}
                          </p>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            System-Wide Impact
                          </div>
                          <p className="mt-0.5 text-slate-700">{defect.systemWideImpact}</p>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Regression Test &amp; Verification Record
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-[#1d4ed8]">
                            {defect.regressionTestRef || 'Pending regression test'}
                          </p>
                          {defect.verificationEvidence && (
                            <p className="mt-0.5 text-slate-600">{defect.verificationEvidence}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                        <div className="font-mono text-[10px] text-slate-500">
                          Detected {formatShortTime(defect.detectedAt)}
                          {defect.resolvedAt && ` · Resolved ${formatShortTime(defect.resolvedAt)}`}
                          {defect.approvedBy && ` · Approved by ${defect.approvedBy}`}
                        </div>

                        {canRun && (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Workflow stage for ${defect.id}`}
                              disabled={updatingDefectId === defect.id}
                              value={defect.workflowStage}
                              onChange={(e) =>
                                void handleUpdateDefect(defect, {
                                  workflowStage: e.target.value as WorkflowStageId,
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                            >
                              {workflowStages.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.order}. {st.label}
                                </option>
                              ))}
                            </select>

                            {defect.status !== 'resolved' &&
                              (!defect.approvalRequired || isAdmin) && (
                                <button
                                  type="button"
                                  disabled={updatingDefectId === defect.id}
                                  onClick={() =>
                                    void handleUpdateDefect(defect, {
                                      status: 'resolved',
                                      workflowStage: 'closed_with_evidence',
                                      approve: defect.approvalRequired,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  {defect.approvalRequired ? 'Approve & Close' : 'Mark Resolved'}
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredDefects.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                No defects match the active severity/status filter.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. AI Agent Reliability */}
      {subTab === 'agents' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                <span className="text-slate-500">Specialists validated:</span>{' '}
                <strong className="font-mono text-slate-900">
                  {agentReliability.agentsValidatedCount}/16
                </strong>
              </span>
              <span>
                <span className="text-slate-500">Vendor isolation:</span>{' '}
                <strong
                  className={`font-mono ${
                    agentReliability.vendorIsolationPassed ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {agentReliability.vendorIsolationPassed ? 'PASS' : 'FAIL'}
                </strong>
              </span>
              <span>
                <span className="text-slate-500">Repeated-request consistency:</span>{' '}
                <strong
                  className={`font-mono ${
                    agentReliability.consistencyPassed ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {agentReliability.consistencyPassed ? 'PASS (3x3)' : 'FAIL'}
                </strong>
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              {agentReliability.durationMs}ms · {formatShortTime(agentReliability.runAt)}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="px-3.5 py-2.5">Validation Check</th>
                  <th className="px-3.5 py-2.5">Category</th>
                  <th className="px-3.5 py-2.5">Actual Outcome</th>
                  <th className="px-3.5 py-2.5 text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agentReliability.checks.map((chk) => (
                  <tr key={chk.id} className="hover:bg-slate-50/50">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-slate-900">{chk.label}</div>
                      <div className="text-[11px] text-slate-500">{chk.detail}</div>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {chk.category}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-700">
                      {chk.actual}
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      {chk.passed ? (
                        <span className="font-mono text-[11px] font-semibold text-emerald-700">
                          PASS
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] font-semibold text-red-700">
                          FAIL
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. 14-Area Documentation Inventory */}
      {subTab === 'docs' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <div>
              <span className="font-semibold text-slate-900">
                Documentation Completeness: {documentation.overallScorePct}%
              </span>
              <span className="ml-2 text-slate-500">
                ({documentation.completeCount} complete · {documentation.partialCount} partial ·{' '}
                {documentation.missingCount} missing)
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Critical blockers: {documentation.criticalBlockers.length}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {documentation.areas.map((area) => (
              <div
                key={area.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] text-slate-400">
                      {String(area.order).padStart(2, '0')} / 14
                      {area.critical ? ' · CRITICAL' : ''}
                    </span>
                    <h4 className="font-semibold text-slate-900">{area.area}</h4>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold uppercase tabular-nums ${
                      area.status === 'complete'
                        ? 'text-emerald-700'
                        : area.status === 'partial'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }`}
                  >
                    {area.status} · {area.scorePct}%
                  </span>
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${
                      area.status === 'complete'
                        ? 'bg-emerald-600'
                        : area.status === 'partial'
                          ? 'bg-amber-500'
                          : 'bg-red-600'
                    } ${
                      area.scorePct >= 98
                        ? 'w-full'
                        : area.scorePct >= 90
                          ? 'w-11/12'
                          : area.scorePct >= 80
                            ? 'w-5/6'
                            : area.scorePct >= 70
                              ? 'w-3/4'
                              : area.scorePct >= 55
                                ? 'w-3/5'
                                : area.scorePct >= 35
                                  ? 'w-2/5'
                                  : 'w-1/6'
                    }`}
                  />
                </div>

                <div className="mt-2 font-mono text-[10px] text-slate-400">
                  Sources: {area.sources.join(', ')}
                </div>

                <ul className="mt-2 space-y-0.5 text-slate-700">
                  {area.verifiedFacts.map((fact, idx) => (
                    <li key={idx}>• {fact}</li>
                  ))}
                </ul>

                {area.assumptions.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-600">Assumption:</span>{' '}
                    {area.assumptions.join(' ')}
                  </p>
                )}

                {area.needsConfirmation.length > 0 && (
                  <p className="mt-1 text-[11px] text-amber-800">
                    <span className="font-semibold">Needs confirmation:</span>{' '}
                    {area.needsConfirmation.join(' ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. 14-Stage Safe Correction Workflow & Acceptance Report */}
      {subTab === 'workflow' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h4 className="text-xs font-semibold text-slate-900">
              Safe Automated Correction Lifecycle (14 Mandatory Stages)
            </h4>
            <p className="mt-0.5 text-[11px] text-slate-500">
              High-risk and critical production changes require explicit Administrator approval at
              stages 11 and 14 before closure.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
              {workflowStages.map((st) => (
                <div
                  key={st.id}
                  className={`rounded-lg border p-2.5 text-[11px] ${
                    st.requiresAdminApproval
                      ? 'border-[#4886d2]/60 bg-[#d8eafd]/30'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="font-mono text-[10px] font-semibold text-slate-400">
                    {String(st.order).padStart(2, '0')}
                    {st.requiresAdminApproval ? ' · ADMIN' : ''}
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-900">{st.label}</div>
                  <p className="mt-0.5 leading-snug text-slate-600">{st.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
              <div className="text-xs font-semibold text-slate-900">
                14-Section Final Production Acceptance Report (Live Preview)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyReport()}
                  disabled={!reportMd}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {copiedReport ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                  {copiedReport ? 'Copied' : 'Copy Markdown'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadReport()}
                  disabled={downloading}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  <Download className="h-3 w-3" />
                  Download .md
                </button>
              </div>
            </div>
            <div className="max-h-[420px] overflow-y-auto p-4">
              {loadingReport ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                  Generating live Markdown acceptance report…
                </div>
              ) : reportMd ? (
                <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-700">
                  {reportMd}
                </pre>
              ) : (
                <p className="text-xs text-slate-500">
                  Could not load live report preview. Try downloading directly above.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {/* 15-Gate End-to-End Certification */}
      {subTab === 'certification' && (
        <div className="space-y-4">
          {loadingCert && !certification ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" />
              Running 15-gate engineering certification and math/framework checks…
            </div>
          ) : certification ? (
            <>
              <div
                className={`flex flex-col gap-3 rounded-xl border p-4 lg:flex-row lg:items-center lg:justify-between ${
                  certification.verdict === 'PRODUCTION READY'
                    ? 'border-emerald-200 bg-emerald-50/60'
                    : certification.verdict === 'CONDITIONALLY READY'
                      ? 'border-amber-200 bg-amber-50/60'
                      : 'border-red-200 bg-red-50/60'
                }`}
              >
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    End-to-End 15-Gate Certification · Operational State: {certification.operationalState.toUpperCase()}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {certification.verdict} ({certification.passedGates}/15 pass · {certification.warnedGates} warn · {certification.failedGates} fail)
                  </div>
                  <p className="mt-1 text-xs text-slate-700">{certification.verdictReason}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canRun && (
                    <button
                      type="button"
                      onClick={() => void handleRunCertification()}
                      disabled={runningCert}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                    >
                      {runningCert ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                      {runningCert ? 'Certifying…' : 'Re-run 15 Gates'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDownloadReport('phase15')}
                    disabled={downloading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    17-Section Report (.md)
                  </button>
                </div>
              </div>

              {/* 15 Gates Matrix */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Gate</th>
                      <th className="px-3 py-2">Domain</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Verification Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {certification.gates.map((gate) => (
                      <tr key={gate.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-semibold text-slate-700">
                          {gate.id}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">{gate.name}</td>
                        <td className="whitespace-nowrap px-3 py-2">{certStatusBadge(gate.status)}</td>
                        <td className="px-3 py-2 text-slate-600">
                          <div>{gate.summary}</div>
                          {gate.actionRequired && (
                            <div className="mt-0.5 text-[11px] text-amber-800">
                              Action: {gate.actionRequired}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Deterministic Math & Enterprise Framework Suites */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      Math Accuracy Suite ({certification.mathValidation.passedDomains}/{certification.mathValidation.totalDomains} Domains)
                    </h4>
                    <span className={`font-mono text-xs font-semibold ${certification.mathValidation.allPassed ? 'text-emerald-700' : 'text-red-700'}`}>
                      {certification.mathValidation.passedChecks}/{certification.mathValidation.totalChecks} ({certification.mathValidation.passRatePct}%)
                    </span>
                  </div>
                  <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                    {certification.mathValidation.checks.map((c) => (
                      <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-1.5">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-500">{c.id}</span>{' '}
                          <span className="font-medium text-slate-800">{c.label}</span>
                          <div className="truncate text-[10px] text-slate-500">Actual: {c.actual}</div>
                        </div>
                        <span className={`shrink-0 font-mono font-semibold ${c.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                          {c.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      Enterprise Frameworks, OPMIE & Sanitization
                    </h4>
                    <span className={`font-mono text-xs font-semibold ${certification.frameworkValidation.allPassed ? 'text-emerald-700' : 'text-red-700'}`}>
                      {certification.frameworkValidation.passedChecks}/{certification.frameworkValidation.totalChecks} ({certification.frameworkValidation.passRatePct}%)
                    </span>
                  </div>
                  <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                    {certification.frameworkValidation.checks.map((c) => (
                      <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-1.5">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-500">{c.id}</span>{' '}
                          <span className="font-medium text-slate-800">{c.label}</span>
                          <div className="truncate text-[10px] text-slate-500">{c.actual}</div>
                        </div>
                        <span className={`shrink-0 font-mono font-semibold ${c.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                          {c.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Remediated Phase 15 Defects & Explicit NOT VERIFIED Items */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
                  <h4 className="font-bold uppercase tracking-wide text-slate-700">
                    Resolved Audit Defects ({certification.resolvedPhase15Defects.length})
                  </h4>
                  <ul className="mt-2 space-y-1.5 text-[11px] text-slate-700">
                    {certification.resolvedPhase15Defects.map((d) => (
                      <li key={d.id} className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                        <span className="font-mono font-semibold text-emerald-700">{d.id}</span>{' '}
                        <span className="font-semibold text-slate-900">{d.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <h4 className="font-bold uppercase tracking-wide text-slate-700">
                    Explicitly Not Verified (Environment-Dependent)
                  </h4>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-[11px] text-slate-600">
                    {certification.notVerifiedItems.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Admin Backup Snapshots & Verified Rollback */}
      {subTab === 'snapshots' && isAdmin && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleCreateSnapshot(e)}
            className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="Snapshot label (e.g., Pre-release baseline checkpoint)"
              maxLength={120}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingSnapshot}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {creatingSnapshot ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              {creatingSnapshot ? 'Creating…' : 'Create Snapshot'}
            </button>
          </form>

          {reauthNeededForId && (
            <form
              onSubmit={(e) => void handleReauthAndRestore(e)}
              className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-xs"
            >
              <div className="font-semibold text-amber-950">
                Confirm administrator identity to restore snapshot <span className="font-mono">{reauthNeededForId}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="password"
                  required
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Current password"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                />
                <input
                  type="text"
                  value={reauthMfa}
                  onChange={(e) => setReauthMfa(e.target.value)}
                  placeholder="2FA code (if enabled)"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={reauthing}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {reauthing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                  Verify & Rollback
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReauthNeededForId(null);
                    setReauthPassword('');
                    setReauthMfa('');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <span className="text-xs font-semibold text-slate-900">
                SHA-256 Verified Recovery Snapshots ({snapshots.length}/15 retained)
              </span>
              <button
                type="button"
                onClick={() => void loadSnapshots()}
                disabled={loadingSnapshots}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
              >
                <RefreshCw className={`h-3 w-3 ${loadingSnapshots ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            {snapshots.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No recovery snapshots stored yet. Create one above before major policy or deployment changes.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Created</th>
                      <th className="px-3 py-2">Label / ID</th>
                      <th className="px-3 py-2">Records</th>
                      <th className="px-3 py-2">SHA-256</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshots.map((snap) => (
                      <tr key={snap.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-500">
                          {formatShortTime(snap.createdAt)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{snap.label}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {snap.id} · {snap.reason} · {Math.round(snap.sizeBytes / 1024)} KB
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-600">
                          {snap.totalUsers}u · {snap.totalConversations}c · {snap.totalTasks}t
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-slate-500" title={snap.checksumSha256}>
                          {snap.checksumSha256.slice(0, 14)}…
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {confirmRestoreId === snap.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleRestoreSnapshot(snap.id)}
                                disabled={restoringId === snap.id}
                                className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {restoringId === snap.id ? 'Restoring…' : 'Confirm Rollback'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRestoreId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreId(snap.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-rose-400 hover:text-rose-700"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Restore
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
