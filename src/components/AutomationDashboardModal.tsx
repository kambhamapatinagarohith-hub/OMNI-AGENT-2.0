import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Activity,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock,
  CloudUpload,
  Database,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  GitBranch,
  Layers,
  Loader2,
  Pause,
  Play,
  PlugZap,
  Plus,
  Presentation,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  getAgentProfile,
  type AutonomousTask,
  type GeneratedOutputArtifact,
  type MemoryEntry,
  type NotificationItem,
} from '../lib/autonomous';
import type { DashboardSnapshot } from '../lib/autonomousClient';
import { formatFileSize } from '../lib/documents';
import { ENTERPRISE_WORKFLOW_PLAYBOOKS } from '../lib/multiAgentRouter';
import { describeScheduleRecurrence, type ScheduleFrequency } from '../lib/scheduler';
import type { EnterpriseRole } from '../lib/securityGuard';
import type { SystemHealthSnapshot } from '../lib/systemTelemetry';
import { partitionWorkflowTasks } from '../lib/workflowGraph';
import { ErrorBoundary } from './ErrorBoundary';
import { resolveUnifiedAgentHeaderStatus } from '../lib/conversationExperience';

const AdminAnalyticsPanel = lazy(() =>
  import('./AdminAnalyticsPanel').then((m) => ({ default: m.AdminAnalyticsPanel }))
);
const AiEvaluationPanel = lazy(() =>
  import('./AiEvaluationPanel').then((m) => ({ default: m.AiEvaluationPanel }))
);
const DeliverablesStudioPanel = lazy(() =>
  import('./DeliverablesStudioPanel').then((m) => ({ default: m.DeliverablesStudioPanel }))
);
const IntegrationsDocsPanel = lazy(() =>
  import('./IntegrationsDocsPanel').then((m) => ({ default: m.IntegrationsDocsPanel }))
);
const KnowledgeRagPanel = lazy(() =>
  import('./KnowledgeRagPanel').then((m) => ({ default: m.KnowledgeRagPanel }))
);
const MultiAgentHubPanel = lazy(() =>
  import('./MultiAgentHubPanel').then((m) => ({ default: m.MultiAgentHubPanel }))
);
const QualityReadinessPanel = lazy(() =>
  import('./QualityReadinessPanel').then((m) => ({ default: m.QualityReadinessPanel }))
);
const SecurityGovernancePanel = lazy(() =>
  import('./SecurityGovernancePanel').then((m) => ({ default: m.SecurityGovernancePanel }))
);
const SystemHealthPanel = lazy(() =>
  import('./SystemHealthPanel').then((m) => ({ default: m.SystemHealthPanel }))
);
import { STATUS_TONE_STYLES } from '../lib/statusTone';
import { OmniAgentLogo } from './OmniAgentLogo';
import { UnifiedStatusBadge } from './UnifiedStatusBadge';
import { WorkflowFlowChart } from './WorkflowFlowChart';

export type DashboardTab =
  | 'admin_analytics'
  | 'tasks'
  | 'flowchart'
  | 'schedules'
  | 'notifications'
  | 'knowledge'
  | 'deliverables'
  | 'outputs'
  | 'agents'
  | 'evaluation'
  | 'memory'
  | 'audit'
  | 'quality'
  | 'health'
  | 'ecosystem';

type TaskStatusFilter =
  | 'all'
  | 'pending'
  | 'paused'
  | 'scheduled'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed';

export interface CreateScheduleFormPayload {
  name: string;
  objective: string;
  frequency: ScheduleFrequency;
  runAtIso?: string;
  delaySeconds?: number;
  timeOfDay?: string;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  customIntervalMinutes?: number;
  cronExpression?: string;
}

interface AutomationDashboardModalProps {
  isOpen: boolean;
  initialTab?: DashboardTab;
  currentUserRole?: EnterpriseRole;
  currentUserEmail?: string;
  snapshot: DashboardSnapshot | null;
  isLoadingSnapshot: boolean;
  systemDiagnostics?: SystemHealthSnapshot | null;
  isLoadingDiagnostics?: boolean;
  diagnosticsError?: string | null;
  onRefreshDiagnostics?: () => void;
  isBusy: boolean;
  isOnline?: boolean;
  readyAtIso?: string | null;
  hasActiveProject: boolean;
  activeProjectName?: string;
  savedCloudArtifactIds?: Set<string>;
  onClose: () => void;
  onRefresh: () => void;
  onRunObjective: (objective: string) => void;
  onApproveStep: (taskId: string, stepId: string, decision: 'approved' | 'rejected') => void;
  onPauseTask?: (taskId: string) => void;
  onResumeTask: (taskId: string) => void;
  onContinueTask?: (taskId: string, followUpObjective: string) => Promise<void> | void;
  onCancelTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onCreateSchedule: (payload: CreateScheduleFormPayload) => Promise<void>;
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void>;
  onTriggerScheduleNow: (scheduleId: string) => Promise<void>;
  onDeleteSchedule: (scheduleId: string) => Promise<void>;
  onMarkNotificationRead: (notificationId: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onDeleteNotification: (notificationId: string) => Promise<void>;
  onSaveOutputToCloud: (artifact: GeneratedOutputArtifact) => void;
  onDownloadOutput: (artifact: GeneratedOutputArtifact) => void;
  onAttachOutputToProject?: (artifact: GeneratedOutputArtifact) => void;
  onSaveMemory: (input: {
    key: string;
    value: string;
    category: MemoryEntry['category'];
  }) => Promise<void>;
  isSuperAdmin?: boolean;
  isAssumingRole?: boolean;
  onRoleContextChanged?: (user: import('../lib/autonomousClient').OperatorUser) => void;
  onDeleteMemory: (memoryId: string) => Promise<void>;
}

const WEEKDAYS = [
  { label: 'Sun', value: 0 },
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
];

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

function renderStatusBadge(status: AutonomousTask['status']) {
  switch (status) {
    case 'completed':
      return <span className="font-medium text-emerald-700">Completed</span>;
    case 'scheduled':
      return <span className="font-medium text-[#1d4ed8]">Scheduled</span>;
    case 'running':
    case 'planning':
      return <span className="font-medium text-[#1d4ed8]">Running ({status})</span>;
    case 'awaiting_approval':
      return <span className="font-medium text-amber-700">Waiting for approval</span>;
    case 'paused':
      return <span className="font-medium text-amber-700">Paused</span>;
    case 'failed':
      return <span className="font-medium text-red-700">Failed</span>;
    case 'cancelled':
      return <span className="font-medium text-slate-500">Cancelled</span>;
    default:
      return <span className="font-medium text-slate-600">Pending</span>;
  }
}

function renderOutputIcon(format: GeneratedOutputArtifact['format']) {
  switch (format) {
    case 'xlsx':
      return <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />;
    case 'pptx':
      return <Presentation className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />;
    default:
      return <FileText className="h-4 w-4 text-[#1d4ed8] shrink-0" aria-hidden="true" />;
  }
}

function renderNotificationIcon(type: NotificationItem['type']) {
  switch (type) {
    case 'task_completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />;
    case 'task_failed':
      return <XCircle className="h-4 w-4 text-red-700 shrink-0" aria-hidden="true" />;
    case 'approval_required':
      return <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />;
    case 'missing_resources':
      return <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />;
    default:
      return <Sparkles className="h-4 w-4 text-[#1d4ed8] shrink-0" aria-hidden="true" />;
  }
}

export function AutomationDashboardModal({
  isOpen,
  initialTab,
  currentUserRole = 'operator',
  currentUserEmail,
  isSuperAdmin = false,
  isAssumingRole = false,
  onRoleContextChanged,
  snapshot,
  isLoadingSnapshot,
  systemDiagnostics = null,
  isLoadingDiagnostics = false,
  diagnosticsError = null,
  onRefreshDiagnostics,
  isBusy,
  isOnline = true,
  readyAtIso = null,
  hasActiveProject,
  activeProjectName,
  savedCloudArtifactIds,
  onClose,
  onRefresh,
  onRunObjective,
  onApproveStep,
  onPauseTask,
  onResumeTask,
  onContinueTask,
  onCancelTask,
  onDeleteTask,
  onCreateSchedule,
  onToggleSchedule,
  onTriggerScheduleNow,
  onDeleteSchedule,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onSaveOutputToCloud,
  onDownloadOutput,
  onAttachOutputToProject,
  onSaveMemory,
  onDeleteMemory,
}: AutomationDashboardModalProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab ?? 'tasks');
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [objectiveInput, setObjectiveInput] = useState('');
  const [followUpObjective, setFollowUpObjective] = useState('');
  const [isContinuingTask, setIsContinuingTask] = useState(false);
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');
  const [memoryCategory, setMemoryCategory] = useState<MemoryEntry['category']>('preference');
  const [memoryError, setMemoryError] = useState('');
  const [isSavingMemory, setIsSavingMemory] = useState(false);
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);
  const [confirmDeleteScheduleId, setConfirmDeleteScheduleId] = useState<string | null>(null);

  // Schedule builder state
  const [schedName, setSchedName] = useState('');
  const [schedObjective, setSchedObjective] = useState('');
  const [schedFrequency, setSchedFrequency] = useState<ScheduleFrequency>('daily');
  const [schedOneTimeMode, setSchedOneTimeMode] = useState<'10s' | '60s' | 'custom'>('10s');
  const [schedRunAtLocal, setSchedRunAtLocal] = useState('');
  const [schedTimeOfDay, setSchedTimeOfDay] = useState('09:00');
  const [schedDaysOfWeek, setSchedDaysOfWeek] = useState<number[]>([1, 3, 5]);
  const [schedDayOfMonth, setSchedDayOfMonth] = useState(1);
  const [schedCustomType, setSchedCustomType] = useState<'interval' | 'cron'>('interval');
  const [schedIntervalMinutes, setSchedIntervalMinutes] = useState(15);
  const [schedCronExpr, setSchedCronExpr] = useState('*/15 * * * *');
  const [schedError, setSchedError] = useState('');
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const isAdmin = currentUserRole === 'admin';

  useEffect(() => {
    if (isOpen && initialTab) {
      if (!isAdmin && (initialTab === 'admin_analytics' || initialTab === 'health')) {
        setActiveTab('tasks');
      } else {
        setActiveTab(initialTab);
      }
    }
  }, [isOpen, initialTab, isAdmin]);

  useEffect(() => {
    if (!isAdmin && (activeTab === 'admin_analytics' || activeTab === 'health')) {
      setActiveTab('tasks');
    }
  }, [isAdmin, activeTab]);

  if (!isOpen) return null;

  const tasks = snapshot?.tasks ?? [];
  const activeWorkflowCount = partitionWorkflowTasks(tasks).activeTasks.length;
  const schedules = snapshot?.schedules ?? [];
  const notifications = snapshot?.notifications ?? [];
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const counts = snapshot?.metrics.counts ?? {
    total: 0,
    active: 0,
    pending: 0,
    scheduled: 0,
    awaitingApproval: 0,
    completed: 0,
    failed: 0,
  };
  const toolUsage = snapshot?.metrics.toolUsage ?? [];
  const agentPerformance = snapshot?.metrics.agentPerformance ?? [];
  const agents = snapshot?.agents ?? [];
  const memories = snapshot?.memories ?? [];
  const auditLogs = snapshot?.auditLogs ?? [];
  const workerStatus = snapshot?.workerStatus;

  const nextScheduledTimestamp = schedules
    .filter((s) => s.enabled && s.nextRunAt)
    .map((s) => s.nextRunAt!)
    .sort()[0];

  const filteredTasks = tasks.filter((t) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'running') return t.status === 'running' || t.status === 'planning';
    if (statusFilter === 'failed') return t.status === 'failed' || t.status === 'cancelled';
    return t.status === statusFilter;
  });

  const selectedTask =
    filteredTasks.find((t) => t.id === selectedTaskId) ?? filteredTasks[0] ?? null;

  const allOutputs = tasks.flatMap((t) =>
    t.outputs.map((o) => ({ artifact: o, taskObjective: t.objective }))
  );

  const handleLaunchObjective = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = objectiveInput.trim();
    if (!trimmed || isBusy) return;
    setObjectiveInput('');
    onRunObjective(trimmed);
  };

  const handleContinueSelectedTask = async (e: FormEvent, taskId: string) => {
    e.preventDefault();
    const trimmed = followUpObjective.trim();
    if (!trimmed || !onContinueTask || isContinuingTask) return;
    setIsContinuingTask(true);
    try {
      await onContinueTask(taskId, trimmed);
      setFollowUpObjective('');
    } finally {
      setIsContinuingTask(false);
    }
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    setMemoryError('');
    if (!memoryKey.trim() || !memoryValue.trim()) {
      setMemoryError('Both key and value are required.');
      return;
    }
    setIsSavingMemory(true);
    try {
      await onSaveMemory({
        key: memoryKey.trim(),
        value: memoryValue.trim(),
        category: memoryCategory,
      });
      setMemoryKey('');
      setMemoryValue('');
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : 'Could not save memory.');
    } finally {
      setIsSavingMemory(false);
    }
  };

  const handleCreateScheduleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSchedError('');
    if (!schedName.trim() || !schedObjective.trim()) {
      setSchedError('Automation name and objective are required.');
      return;
    }

    const payload: CreateScheduleFormPayload = {
      name: schedName.trim(),
      objective: schedObjective.trim(),
      frequency: schedFrequency,
    };

    if (schedFrequency === 'one_time') {
      if (schedOneTimeMode === '10s') {
        payload.delaySeconds = 8;
      } else if (schedOneTimeMode === '60s') {
        payload.delaySeconds = 60;
      } else {
        const parsed = Date.parse(schedRunAtLocal);
        if (!Number.isFinite(parsed)) {
          setSchedError('Please choose a valid execution date and time.');
          return;
        }
        payload.runAtIso = new Date(parsed).toISOString();
      }
    } else if (schedFrequency === 'daily') {
      payload.timeOfDay = schedTimeOfDay;
    } else if (schedFrequency === 'weekly') {
      if (schedDaysOfWeek.length === 0) {
        setSchedError('Select at least one weekday.');
        return;
      }
      payload.timeOfDay = schedTimeOfDay;
      payload.daysOfWeek = schedDaysOfWeek;
    } else if (schedFrequency === 'monthly') {
      payload.timeOfDay = schedTimeOfDay;
      payload.dayOfMonth = schedDayOfMonth;
    } else if (schedFrequency === 'custom') {
      if (schedCustomType === 'cron') {
        payload.cronExpression = schedCronExpr.trim();
      } else {
        payload.customIntervalMinutes = schedIntervalMinutes;
      }
    }

    setIsSavingSchedule(true);
    try {
      await onCreateSchedule(payload);
      setSchedName('');
      setSchedObjective('');
    } catch (err) {
      setSchedError(err instanceof Error ? err.message : 'Failed to create schedule.');
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const navSections: Array<{
    section: string;
    items: Array<{
      id: DashboardTab;
      label: string;
      shortLabel: string;
      count?: string | number;
      icon: typeof Layers;
      alert?: boolean;
    }>;
  }> = [
    {
      section: 'Operations',
      items: [
        { id: 'tasks', label: 'Tasks & Playbooks', shortLabel: 'Tasks', count: tasks.length, icon: Layers },
        {
          id: 'flowchart',
          label: 'Flow Chart',
          shortLabel: 'Flow Chart',
          count: activeWorkflowCount > 0 ? activeWorkflowCount : undefined,
          icon: GitBranch,
        },
        { id: 'schedules', label: 'Scheduled', shortLabel: 'Scheduled', count: schedules.length, icon: CalendarClock },
        {
          id: 'notifications',
          label: 'Notifications',
          shortLabel: 'Alerts',
          count: unreadNotifCount > 0 ? unreadNotifCount : notifications.length,
          icon: Bell,
          alert: unreadNotifCount > 0,
        },
      ],
    },
    {
      section: 'Intelligence',
      items: [
        {
          id: 'knowledge',
          label: 'Knowledge & RAG',
          shortLabel: 'Knowledge',
          count: systemDiagnostics?.phase2?.knowledge.totalDocs,
          icon: BookOpen,
        },
        { id: 'deliverables', label: 'Deliverables', shortLabel: 'Deliverables', icon: FileCheck2 },
        { id: 'outputs', label: 'Outputs', shortLabel: 'Outputs', count: allOutputs.length, icon: FileText },
        { id: 'agents', label: 'Multi-Agent Hub', shortLabel: 'Agents', count: 13, icon: Bot },
        { id: 'evaluation', label: 'AI Evaluation', shortLabel: 'Evaluation', icon: Award },
        { id: 'memory', label: 'Memory', shortLabel: 'Memory', count: memories.length, icon: Database },
      ],
    },
    {
      section: 'Governance',
      items: [
        ...(isAdmin
          ? [
              {
                id: 'admin_analytics' as DashboardTab,
                label: 'Admin Centre',
                shortLabel: 'Admin',
                icon: BarChart3,
              },
            ]
          : []),
        { id: 'audit', label: 'Security & RBAC', shortLabel: 'Security', count: auditLogs.length, icon: Shield },
        { id: 'quality', label: 'Quality & Readiness', shortLabel: 'Quality', count: '12', icon: ShieldCheck },
        ...(isAdmin
          ? [
              {
                id: 'health' as DashboardTab,
                label: 'Analytics & Health',
                shortLabel: 'Health',
                icon: Activity,
                alert: Boolean(
                  systemDiagnostics &&
                    (systemDiagnostics.overallStatus !== 'healthy' ||
                      (systemDiagnostics.alerts?.length ?? 0) > 0)
                ),
              },
            ]
          : []),
        { id: 'ecosystem', label: 'Integrations & Docs', shortLabel: 'Integrations', icon: PlugZap },
      ],
    },
  ];

  const allNavItems = navSections.flatMap((s) => s.items);

  const selectTab = (tabId: DashboardTab) => {
    setActiveTab(tabId);
    if (tabId === 'health') {
      onRefreshDiagnostics?.();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enterprise Console & Automation Dashboard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1229]/50 p-2 backdrop-blur-[2px] sm:p-4 dark:bg-black/75"
    >
      <div className="omni-notice-enter flex h-[calc(100%-0.5rem)] sm:h-[min(94dvh,900px)] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-[#d5def0] bg-white shadow-2xl dark:border-[#213362] dark:bg-[#09122a]">
        {/* Unified Minimal Automation Header */}
        <header className="omni-surface-header flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div
              aria-label="OMNI 2.0"
              title="OMNI 2.0"
              className="omni-logo-badge omni-logo-sheen inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl p-1"
            >
              <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_8px_rgba(37,99,235,0.4)]" />
            </div>
            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-[#cdd7ec] dark:bg-[#233768]"
            />
            <UnifiedStatusBadge
              status={resolveUnifiedAgentHeaderStatus({
                surface: 'automation',
                isOnline,
                isBusy: isBusy || isLoadingSnapshot,
                activeTaskCount: counts.active,
                awaitingApprovalCount: counts.awaitingApproval,
                readyAtIso: readyAtIso ?? tasks[0]?.completedAt ?? tasks[0]?.updatedAt ?? null,
              })}
              hideTimeOnXs
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoadingSnapshot}
              aria-label="Refresh dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5def0] bg-white/95 px-3 py-1.5 text-xs font-medium text-[#2b364f] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.98] disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingSnapshot ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close automation dashboard"
              className="rounded-lg border border-[#d5def0] bg-white/95 p-1.5 text-[#52607a] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#141b3a] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Summary KPI Strip */}
        <div className="flex shrink-0 overflow-x-auto gap-px border-b border-[#dce3f2] bg-[#dce3f2] sm:grid sm:grid-cols-7 dark:border-[#1d2d57] dark:bg-[#1d2d57]">
          {[
            { label: 'Total Tasks', value: counts.total, tone: 'text-[#141b3a] dark:text-slate-100' },
            { label: 'Scheduled', value: Math.max(counts.scheduled, schedules.filter((s) => s.enabled).length), tone: 'text-[#3730a3] dark:text-indigo-300' },
            { label: 'Running', value: counts.active, tone: 'text-[#2563eb] dark:text-sky-400' },
            { label: 'Pending', value: counts.pending, tone: 'text-[#2b364f] dark:text-slate-200' },
            { label: 'Waiting Approval', value: counts.awaitingApproval, tone: 'text-[#b45309] dark:text-amber-300' },
            { label: 'Completed', value: counts.completed, tone: 'text-[#047857] dark:text-emerald-400' },
            { label: 'Failed', value: counts.failed, tone: 'text-[#be123c] dark:text-rose-400' },
          ].map((item) => (
            <div
              key={item.label}
              className="min-w-[92px] flex-1 bg-[#fbfcff] px-2.5 py-2 text-center sm:min-w-0 sm:text-left dark:bg-[#081128]"
            >
              <div className={`font-mono text-base font-semibold tabular-nums ${item.tone}`}>
                {item.value}
              </div>
              <div className="text-[11px] text-[#52607a] whitespace-nowrap dark:text-slate-400">
                {item.label}
              </div>
            </div>
          ))}
        </div>

        {/* Mobile Horizontal Nav Strip */}
        <nav
          aria-label="Enterprise console sections"
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#dce3f2] bg-[#eef2fa] px-3 py-1.5 lg:hidden dark:border-[#1d2d57] dark:bg-[#070f24]"
        >
          {allNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-gradient-to-r from-[#eef2ff] to-[#eff6ff] text-[#141b3a] shadow-2xs ring-1 ring-[#c7d4f8] dark:from-[#16254f] dark:to-[#132859] dark:text-slate-100 dark:ring-indigo-400/45'
                    : 'text-[#52607a] hover:bg-white/80 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#111e42] dark:hover:text-white'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    isActive
                      ? 'text-[#3730a3] dark:text-indigo-300'
                      : item.alert
                        ? 'text-[#b45309] dark:text-amber-400'
                        : 'text-[#7c89a3] dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span>{item.shortLabel}</span>
                {item.count !== undefined && (
                  <span className="font-mono text-[10px] text-[#64738e] tabular-nums dark:text-slate-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Main Split Layout: Desktop Left Rail + Scrollable Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside
            aria-label="Enterprise console navigation"
            className="omni-surface-sidebar hidden w-52 shrink-0 overflow-y-auto border-r border-[#dce3f2] p-3 lg:block dark:border-[#1d2d57]"
          >
            <div className="space-y-4">
              {navSections.map((group) => (
                <div key={group.section}>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.09em] text-[#64738e] dark:text-slate-400">
                    {group.section}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTab(item.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-all ${
                            isActive
                              ? 'bg-gradient-to-r from-[#eef2ff] to-[#eff6ff] text-[#141b3a] shadow-[0_2px_8px_-5px_rgba(79,70,229,0.28)] ring-1 ring-[#c7d4f8] dark:from-[#16254f] dark:to-[#132859] dark:text-white dark:ring-indigo-400/45'
                              : 'text-[#2b364f] hover:bg-white/85 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#111e42] dark:hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isActive
                                  ? 'text-[#3730a3] dark:text-indigo-300'
                                  : item.alert
                                    ? 'text-[#b45309] dark:text-amber-400'
                                    : 'text-[#7c89a3] dark:text-slate-500'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.count !== undefined && (
                            <span
                              className={`shrink-0 font-mono text-[10px] tabular-nums ${
                                item.alert
                                  ? 'font-semibold text-[#b45309] dark:text-amber-300'
                                  : 'text-[#64738e] dark:text-slate-400'
                              }`}
                            >
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Tab Body (explicit readable light canvas for dense data tables & SVG charts) */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-[#f8faff] p-4 text-[#141b3a] sm:p-5 dark:bg-slate-50">
          <ErrorBoundary key={`tab_${activeTab}`} variant="section" sectionName={`Console · ${activeTab}`}>
          {activeTab === 'tasks' && (
            <div className="space-y-4">
              {/* Objective Launcher */}
              <form
                onSubmit={handleLaunchObjective}
                className="flex flex-col gap-2 rounded-xl border border-[#dce3f2] bg-white p-3 shadow-[0_4px_16px_-12px_rgba(20,27,58,0.16)] sm:flex-row sm:items-center"
              >
                <input
                  type="text"
                  value={objectiveInput}
                  onChange={(e) => setObjectiveInput(e.target.value)}
                  disabled={isBusy}
                  aria-label="New autonomous objective"
                  placeholder="Enter a high-level objective to queue immediately on the background server worker..."
                  className="flex-1 rounded-lg border border-[#cfd8ec] bg-[#fbfcff] px-3 py-2 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isBusy || !objectiveInput.trim()}
                  className="omni-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#e4e9f5] disabled:text-[#8b98b2] disabled:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Run Background Task</span>
                </button>
              </form>

              {/* Enterprise Workflow Playbooks */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.07em] text-slate-500">
                    Enterprise Workflow Playbooks
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    One-click multi-step autonomous templates
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
                  {ENTERPRISE_WORKFLOW_PLAYBOOKS.map((pb) => (
                    <div
                      key={pb.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono text-slate-500">
                          <span className="font-semibold uppercase text-[#1d4ed8]">{pb.category}</span>
                          <span>
                            {pb.estimatedSteps} steps
                            {pb.requiresApprovalGate ? ' · Approval Gate' : ''}
                          </span>
                        </div>
                        <div className="mt-1 font-semibold leading-snug text-slate-900">
                          {pb.title}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                          {pb.summary}
                        </p>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <span className="text-[10px] text-slate-400">
                          {pb.requiresApprovalGate ? 'Pauses before changes' : 'Read & export'}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy || currentUserRole === 'viewer'}
                          onClick={() => onRunObjective(pb.objectivePrompt)}
                          title={
                            currentUserRole === 'viewer'
                              ? 'Viewer role cannot execute autonomous workflows'
                              : `Launch ${pb.title}`
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#2563eb]/40 bg-[#eef5fe] px-2.5 py-1 text-[11px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#dcebfb] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Launch</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Status Filter */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'paused', label: 'Paused' },
                    { id: 'scheduled', label: 'Scheduled' },
                    { id: 'running', label: 'Running' },
                    { id: 'awaiting_approval', label: 'Waiting for Approval' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'failed', label: 'Failed' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`rounded-md border px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                      statusFilter === f.id
                        ? 'border-[#2563eb] bg-[#eef5fe] text-[#1d4ed8]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
                  <p className="text-sm font-medium text-slate-800">
                    No autonomous tasks match this filter yet.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Launch an objective above, schedule a recurring automation, or use Autonomous mode in chat.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Left Task List */}
                  <div className="space-y-2 lg:col-span-5">
                    {filteredTasks.map((t) => {
                      const isSelected = selectedTask?.id === t.id;
                      const doneSteps = t.steps.filter((s) => s.status === 'completed').length;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedTaskId(t.id)}
                          className={`w-full rounded-xl border p-3 text-left transition-colors ${
                            isSelected
                              ? 'border-[#2563eb] bg-[#eef5fe]/60'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1.5">
                              {renderStatusBadge(t.status)}
                              {t.triggerSource === 'scheduled' && (
                                <span className="font-mono text-[10px] text-slate-500">
                                  · Scheduled Job
                                </span>
                              )}
                              {t.triggerSource === 'recovery' && (
                                <span className="font-mono text-[10px] text-amber-700">
                                  · Recovered
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              {formatDateTime(t.completedAt ?? t.scheduledFor ?? t.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-semibold text-slate-900">
                            {t.objective}
                          </p>
                          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                            <span>
                              {doneSteps}/{t.steps.length} steps
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{t.outputs.length} outputs</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Selected Task Detail */}
                  <div className="lg:col-span-7">
                    {selectedTask && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              {renderStatusBadge(selectedTask.status)}
                              {isAdmin && selectedTask.modelId && (
                                <>
                                  {' · '}
                                  <span className="font-mono">{selectedTask.modelId}</span>
                                </>
                              )}
                            </div>
                            <h3 className="mt-1 text-sm font-semibold text-slate-900">
                              {selectedTask.objective}
                            </h3>
                            <p className="mt-1 text-xs text-slate-600">
                              {selectedTask.planRationale}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500">
                              <span>Created: {formatDateTime(selectedTask.createdAt)}</span>
                              {selectedTask.scheduledFor && (
                                <span>Scheduled: {formatDateTime(selectedTask.scheduledFor)}</span>
                              )}
                              {selectedTask.startedAt && (
                                <span>Started: {formatDateTime(selectedTask.startedAt)}</span>
                              )}
                              {selectedTask.completedAt && (
                                <span>Completed: {formatDateTime(selectedTask.completedAt)}</span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTaskId(selectedTask.id);
                                setActiveTab('flowchart');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-[#2563eb] hover:bg-[#eef5fe] hover:text-[#1d4ed8]"
                            >
                              <GitBranch className="h-3 w-3" aria-hidden="true" />
                              <span>Flow Chart</span>
                            </button>
                            {(selectedTask.status === 'paused' ||
                              selectedTask.status === 'failed' ||
                              selectedTask.status === 'cancelled') && (
                              <button
                                type="button"
                                onClick={() => onResumeTask(selectedTask.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#2563eb] bg-[#eef5fe] px-2.5 py-1 text-xs font-medium text-[#1d4ed8] hover:bg-[#dcebfb]"
                              >
                                <Play className="h-3 w-3" aria-hidden="true" />
                                <span>Resume</span>
                              </button>
                            )}
                            {onPauseTask &&
                              (selectedTask.status === 'running' ||
                                selectedTask.status === 'planning' ||
                                selectedTask.status === 'pending') && (
                                <button
                                  type="button"
                                  onClick={() => onPauseTask(selectedTask.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                >
                                  <Pause className="h-3 w-3" aria-hidden="true" />
                                  <span>Pause</span>
                                </button>
                              )}
                            {(selectedTask.status === 'running' ||
                              selectedTask.status === 'planning' ||
                              selectedTask.status === 'pending' ||
                              selectedTask.status === 'paused' ||
                              selectedTask.status === 'awaiting_approval') && (
                              <button
                                type="button"
                                onClick={() => onCancelTask(selectedTask.id)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                            )}
                            {confirmDeleteTaskId === selectedTask.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteTask(selectedTask.id);
                                    setConfirmDeleteTaskId(null);
                                  }}
                                  className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTaskId(null)}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                                >
                                  Keep
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTaskId(selectedTask.id)}
                                aria-label="Delete task"
                                className="rounded-md border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Steps */}
                        <div>
                          <h4 className="mb-2 text-xs font-semibold text-slate-800">
                            Execution Pipeline ({selectedTask.steps.length} steps)
                          </h4>
                          {selectedTask.steps.length === 0 ? (
                            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
                              {selectedTask.status === 'scheduled'
                                ? 'Steps will be planned and executed automatically at the scheduled time.'
                                : 'Planning workflow steps...'}
                            </p>
                          ) : (
                            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                              {selectedTask.steps.map((step) => {
                                const agent = getAgentProfile(step.agentId);
                                return (
                                  <div key={step.id} className="p-2.5 text-xs">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 min-w-0">
                                        {step.status === 'completed' ? (
                                          <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-700 shrink-0" />
                                        ) : step.status === 'running' ? (
                                          <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-[#1d4ed8] shrink-0" />
                                        ) : step.status === 'awaiting_approval' ? (
                                          <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-700 shrink-0" />
                                        ) : step.status === 'failed' || step.status === 'rejected' ? (
                                          <XCircle className="mt-0.5 h-4 w-4 text-red-700 shrink-0" />
                                        ) : (
                                          <span className="mt-1 h-3 w-3 rounded-full border border-slate-300 shrink-0" />
                                        )}
                                        <div className="min-w-0">
                                          <div className="font-medium text-slate-900">{step.title}</div>
                                          <div className="text-[11px] text-slate-500">
                                            {agent.name} ·{' '}
                                            <span className="font-mono">{step.toolName}</span>
                                          </div>
                                        </div>
                                      </div>
                                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                        {step.status}
                                      </span>
                                    </div>

                                    {step.status === 'awaiting_approval' && (
                                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                                        <p className="font-medium text-amber-950">
                                          {step.approvalReason || 'Approval required before execution.'}
                                        </p>
                                        <div className="mt-2 flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onApproveStep(selectedTask.id, step.id, 'approved')
                                            }
                                            className="rounded-md bg-[#2563eb] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1d4ed8]"
                                          >
                                            Approve & Execute
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onApproveStep(selectedTask.id, step.id, 'rejected')
                                            }
                                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                          >
                                            Reject
                                          </button>
                                        </div>
                                      </div>
                                    )}

                                    {step.error && (
                                      <p className="mt-1 pl-6 text-[11px] text-red-700">{step.error}</p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Execution Logs */}
                        {selectedTask.executionLogs && selectedTask.executionLogs.length > 0 && (
                          <div>
                            <h4 className="mb-1.5 text-xs font-semibold text-slate-800">
                              Timestamped Execution Logs
                            </h4>
                            <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/70">
                              {selectedTask.executionLogs.map((log) => (
                                <div key={log.id} className="px-3 py-1.5 text-[11px]">
                                  <span className="font-mono text-slate-400 tabular-nums">
                                    {formatDateTime(log.timestamp)}
                                  </span>{' '}
                                  <span
                                    className={`font-semibold uppercase ${
                                      log.level === 'error'
                                        ? 'text-red-700'
                                        : log.level === 'warn'
                                          ? 'text-amber-700'
                                          : log.level === 'success'
                                            ? 'text-emerald-700'
                                            : 'text-[#1d4ed8]'
                                    }`}
                                  >
                                    [{log.level}]
                                  </span>{' '}
                                  <span className="text-slate-700">{log.message}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Verification Report */}
                        {selectedTask.verification && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <ShieldCheck
                                className={`h-4 w-4 ${
                                  selectedTask.verification.passed
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                                }`}
                              />
                              <span>Verification Engine Results</span>
                            </div>
                            <ul className="mt-2 space-y-1">
                              {selectedTask.verification.checks.map((c) => (
                                <li key={c.id} className="flex items-start gap-2 text-slate-700">
                                  <span
                                    className={`font-semibold ${
                                      c.passed ? 'text-emerald-700' : 'text-red-700'
                                    }`}
                                  >
                                    {c.passed ? 'PASS' : 'FAIL'}
                                  </span>
                                  <span>
                                    <strong>{c.label}:</strong> {c.detail}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {onContinueTask &&
                          (selectedTask.status === 'completed' ||
                            selectedTask.status === 'paused' ||
                            selectedTask.status === 'failed' ||
                            selectedTask.status === 'cancelled') && (
                            <form
                              onSubmit={(e) => void handleContinueSelectedTask(e, selectedTask.id)}
                              className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center"
                            >
                              <input
                                type="text"
                                value={followUpObjective}
                                onChange={(e) => setFollowUpObjective(e.target.value)}
                                disabled={isContinuingTask}
                                aria-label="Continue selected autonomous workflow"
                                placeholder="Append a follow-up step or refinement to this workflow..."
                                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#4f46e5] focus:outline-none disabled:opacity-60"
                              />
                              <button
                                type="submit"
                                disabled={isContinuingTask || !followUpObjective.trim()}
                                className="omni-btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                {isContinuingTask ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>Continue</span>
                              </button>
                            </form>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'flowchart' && (
            <WorkflowFlowChart
              tasks={tasks}
              preferredTaskId={selectedTaskId}
              onSelectTask={(taskId) => setSelectedTaskId(taskId)}
              onApproveStep={onApproveStep}
              onResumeTask={onResumeTask}
              onRunObjective={onRunObjective}
              isBusy={isBusy}
            />
          )}

          {activeTab === 'schedules' && (
            <div className="space-y-5">
              {/* Server Background Worker Status */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${STATUS_TONE_STYLES.info.card}`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.info.iconTile}`}
                    aria-hidden="true"
                  >
                    <CalendarClock className="h-4 w-4" />
                  </span>
                  <div>
                    <span className={`font-semibold ${STATUS_TONE_STYLES.info.heading}`}>
                      Server Scheduler: {workerStatus?.running ? 'Running Continuously' : 'Active'}
                    </span>
                    <span className={`ml-1.5 ${STATUS_TONE_STYLES.info.body}`}>
                      · Tasks execute automatically even when browser is closed or signed out.
                    </span>
                  </div>
                </div>
                {nextScheduledTimestamp && (
                  <span className="font-mono text-[11px] font-medium text-[#1d4ed8] tabular-nums">
                    Next Run: {formatDateTime(nextScheduledTimestamp)}
                  </span>
                )}
              </div>

              {/* Create Schedule Form */}
              <form
                onSubmit={(e) => void handleCreateScheduleSubmit(e)}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Plus className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                  <span>Configure New Scheduled Automation</span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="sched-name"
                      className="mb-1 block text-[11px] font-medium text-slate-700"
                    >
                      Automation Name
                    </label>
                    <input
                      id="sched-name"
                      type="text"
                      value={schedName}
                      onChange={(e) => setSchedName(e.target.value)}
                      placeholder="e.g. Morning Workday Readiness Briefing"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="sched-freq"
                      className="mb-1 block text-[11px] font-medium text-slate-700"
                    >
                      Schedule Frequency
                    </label>
                    <select
                      id="sched-freq"
                      value={schedFrequency}
                      onChange={(e) => setSchedFrequency(e.target.value as ScheduleFrequency)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="one_time">One-time task</option>
                      <option value="daily">Daily recurring</option>
                      <option value="weekly">Weekly recurring</option>
                      <option value="monthly">Monthly recurring</option>
                      <option value="custom">Custom interval / cron</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    {schedFrequency === 'one_time' ? (
                      <>
                        <label
                          htmlFor="sched-once-mode"
                          className="mb-1 block text-[11px] font-medium text-slate-700"
                        >
                          Execution Timing
                        </label>
                        <select
                          id="sched-once-mode"
                          value={schedOneTimeMode}
                          onChange={(e) =>
                            setSchedOneTimeMode(e.target.value as '10s' | '60s' | 'custom')
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        >
                          <option value="10s">In 8 seconds (background)</option>
                          <option value="60s">In 1 minute</option>
                          <option value="custom">Specific date & time</option>
                        </select>
                      </>
                    ) : schedFrequency !== 'custom' ? (
                      <>
                        <label
                          htmlFor="sched-time"
                          className="mb-1 block text-[11px] font-medium text-slate-700"
                        >
                          Run Time (Local)
                        </label>
                        <input
                          id="sched-time"
                          type="time"
                          value={schedTimeOfDay}
                          onChange={(e) => setSchedTimeOfDay(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      </>
                    ) : (
                      <>
                        <label
                          htmlFor="sched-custom-type"
                          className="mb-1 block text-[11px] font-medium text-slate-700"
                        >
                          Custom Mode
                        </label>
                        <select
                          id="sched-custom-type"
                          value={schedCustomType}
                          onChange={(e) =>
                            setSchedCustomType(e.target.value as 'interval' | 'cron')
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        >
                          <option value="interval">Every N minutes</option>
                          <option value="cron">5-field cron expression</option>
                        </select>
                      </>
                    )}
                  </div>
                </div>

                {schedFrequency === 'one_time' && schedOneTimeMode === 'custom' && (
                  <div>
                    <label
                      htmlFor="sched-datetime"
                      className="mb-1 block text-[11px] font-medium text-slate-700"
                    >
                      Run Date & Time
                    </label>
                    <input
                      id="sched-datetime"
                      type="datetime-local"
                      value={schedRunAtLocal}
                      onChange={(e) => setSchedRunAtLocal(e.target.value)}
                      className="w-full max-w-xs rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                )}

                {schedFrequency === 'weekly' && (
                  <div>
                    <span className="mb-1 block text-[11px] font-medium text-slate-700">
                      Weekdays
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((day) => {
                        const selected = schedDaysOfWeek.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            onClick={() =>
                              setSchedDaysOfWeek((prev) =>
                                prev.includes(day.value)
                                  ? prev.filter((v) => v !== day.value)
                                  : [...prev, day.value].sort()
                              )
                            }
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                              selected
                                ? 'border-[#2563eb] bg-[#eef5fe] text-[#1d4ed8]'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {schedFrequency === 'monthly' && (
                  <div>
                    <label
                      htmlFor="sched-dom"
                      className="mb-1 block text-[11px] font-medium text-slate-700"
                    >
                      Day of Month (1–31)
                    </label>
                    <input
                      id="sched-dom"
                      type="number"
                      min={1}
                      max={31}
                      value={schedDayOfMonth}
                      onChange={(e) => setSchedDayOfMonth(Number(e.target.value) || 1)}
                      className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                )}

                {schedFrequency === 'custom' && (
                  <div>
                    {schedCustomType === 'interval' ? (
                      <>
                        <label
                          htmlFor="sched-interval"
                          className="mb-1 block text-[11px] font-medium text-slate-700"
                        >
                          Interval (Minutes)
                        </label>
                        <input
                          id="sched-interval"
                          type="number"
                          min={1}
                          max={43200}
                          value={schedIntervalMinutes}
                          onChange={(e) => setSchedIntervalMinutes(Number(e.target.value) || 1)}
                          className="w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </>
                    ) : (
                      <>
                        <label
                          htmlFor="sched-cron"
                          className="mb-1 block text-[11px] font-medium text-slate-700"
                        >
                          Cron Expression (min hour day month weekday)
                        </label>
                        <input
                          id="sched-cron"
                          type="text"
                          value={schedCronExpr}
                          onChange={(e) => setSchedCronExpr(e.target.value)}
                          placeholder="*/15 * * * *"
                          className="w-60 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                        />
                      </>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="sched-objective"
                    className="mb-1 block text-[11px] font-medium text-slate-700"
                  >
                    Autonomous Objective
                  </label>
                  <textarea
                    id="sched-objective"
                    rows={2}
                    value={schedObjective}
                    onChange={(e) => setSchedObjective(e.target.value)}
                    placeholder="Describe what agents should analyze, verify, and generate (workspace documents & notes are snapshotted automatically)..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                {schedError && (
                  <p role="alert" className="text-xs text-red-700">
                    {schedError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingSchedule}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                  >
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isSavingSchedule ? 'Scheduling...' : 'Create Scheduled Automation'}</span>
                  </button>
                </div>
              </form>

              {/* Schedule List */}
              {schedules.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                  No scheduled automations configured yet. Create a one-time or recurring schedule above.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {schedules.map((sched) => (
                    <div
                      key={sched.id}
                      className="flex flex-wrap items-start justify-between gap-3 p-4 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{sched.name}</span>
                          <span
                            className={`font-medium ${
                              sched.enabled ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            · {sched.enabled ? 'Active' : 'Paused/Completed'}
                          </span>
                          <span className="font-mono text-[11px] text-[#1d4ed8]">
                            · {describeScheduleRecurrence(sched)}
                          </span>
                        </div>
                        <p className="text-slate-600">{sched.objective}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500">
                          <span>
                            Next: {sched.nextRunAt ? formatDateTime(sched.nextRunAt) : 'None'}
                          </span>
                          <span>
                            Last Run: {sched.lastRunAt ? formatDateTime(sched.lastRunAt) : 'Never'}
                          </span>
                          <span>Runs: {sched.runCount}</span>
                          {sched.lastStatus && <span>Last Status: {sched.lastStatus}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onTriggerScheduleNow(sched.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#2563eb] bg-[#eef5fe] px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-[#dcebfb]"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Run Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleSchedule(sched.id, !sched.enabled)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {sched.enabled ? (
                            <>
                              <Pause className="h-3 w-3" aria-hidden="true" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" aria-hidden="true" />
                              <span>Enable</span>
                            </>
                          )}
                        </button>
                        {confirmDeleteScheduleId === sched.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteSchedule(sched.id);
                              setConfirmDeleteScheduleId(null);
                            }}
                            className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteScheduleId(sched.id)}
                            aria-label={`Delete schedule ${sched.name}`}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Bell className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                  <span>Background Execution & Finding Notifications</span>
                </div>
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void onMarkAllNotificationsRead()}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                  No notifications yet. Completions, failures, missing resources, approval gates, and key findings appear here.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`flex flex-wrap items-start justify-between gap-3 p-3.5 text-xs ${
                        n.read ? 'bg-white' : 'bg-[#eef5fe]/55'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className="mt-0.5">{renderNotificationIcon(n.type)}</div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            {!n.read && (
                              <span className="font-mono text-[10px] font-semibold text-[#1d4ed8]">
                                NEW
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-slate-400">
                              <Clock className="inline h-3 w-3 mr-0.5" aria-hidden="true" />
                              {formatDateTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-700">{n.message}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {n.taskId && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTaskId(n.taskId!);
                              setActiveTab('tasks');
                              if (!n.read) void onMarkNotificationRead(n.id);
                            }}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-slate-50"
                          >
                            View Task
                          </button>
                        )}
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => void onMarkNotificationRead(n.id)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Mark Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteNotification(n.id)}
                          aria-label={`Delete notification ${n.title}`}
                          className="rounded-md border border-slate-200 p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'outputs' && (
            <div>
              {allOutputs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
                  <p className="text-sm font-medium text-slate-800">
                    No generated Word, Excel, PowerPoint, or Summary files yet.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Run or schedule an objective to generate verified deliverables.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">File</th>
                        <th className="px-3 py-2.5 font-semibold">Format</th>
                        <th className="px-3 py-2.5 font-semibold">Size</th>
                        <th className="px-3 py-2.5 font-semibold">Verification</th>
                        <th className="px-3 py-2.5 font-semibold">Objective</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allOutputs.map(({ artifact, taskObjective }) => (
                        <tr key={artifact.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2 font-medium text-slate-900">
                              {renderOutputIcon(artifact.format)}
                              <span>{artifact.fileName}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono uppercase text-slate-600">
                            {artifact.format}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                            {formatFileSize(artifact.sizeBytes)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`font-medium ${
                                artifact.verified ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {artifact.verified ? 'Verified' : 'Failed'}
                            </span>
                          </td>
                          <td className="max-w-xs truncate px-3 py-2.5 text-slate-600">
                            {taskObjective}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {hasActiveProject && onAttachOutputToProject && (
                                <button
                                  type="button"
                                  onClick={() => onAttachOutputToProject(artifact)}
                                  title={`Attach to ${activeProjectName ?? 'active project'}`}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-[#2563eb] hover:text-[#1d4ed8]"
                                >
                                  <FolderPlus className="h-3 w-3" aria-hidden="true" />
                                  <span>Project</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onSaveOutputToCloud(artifact)}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                                  artifact.savedToCloud || savedCloudArtifactIds?.has(artifact.id)
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb] hover:text-[#1d4ed8]'
                                }`}
                              >
                                <CloudUpload className="h-3 w-3" aria-hidden="true" />
                                <span>
                                  {artifact.savedToCloud || savedCloudArtifactIds?.has(artifact.id)
                                    ? 'Saved'
                                    : 'Save Cloud'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDownloadOutput(artifact)}
                                className="inline-flex items-center gap-1 rounded bg-[#2563eb] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1d4ed8]"
                              >
                                <Download className="h-3 w-3" aria-hidden="true" />
                                <span>Download</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1d4ed8]" aria-hidden="true" />
                <span>Loading panel...</span>
              </div>
            }
          >
          {activeTab === 'knowledge' && <KnowledgeRagPanel userRole={currentUserRole} />}

          {activeTab === 'deliverables' && <DeliverablesStudioPanel userRole={currentUserRole} />}

          {activeTab === 'agents' && (
            <MultiAgentHubPanel
              executionAgents={agents}
              agentPerformance={agentPerformance}
              toolUsage={toolUsage}
              routingCounts={systemDiagnostics?.phase2?.specialistRouting ?? []}
            />
          )}

          {activeTab === 'evaluation' && <AiEvaluationPanel userRole={currentUserRole} />}
          </Suspense>

          {activeTab === 'memory' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => void handleAddMemory(e)}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Database className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
                  <span>Add Persistent Preference, Fact, or Context</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <select
                    aria-label="Memory category"
                    value={memoryCategory}
                    onChange={(e) =>
                      setMemoryCategory(e.target.value as MemoryEntry['category'])
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 sm:col-span-3"
                  >
                    <option value="preference">Preference</option>
                    <option value="context">Context</option>
                    <option value="fact">Verified Fact</option>
                    <option value="task_history">Task History</option>
                  </select>
                  <input
                    type="text"
                    value={memoryKey}
                    onChange={(e) => setMemoryKey(e.target.value)}
                    placeholder="Key (e.g. Executive report format)"
                    aria-label="Memory key"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={memoryValue}
                    onChange={(e) => setMemoryValue(e.target.value)}
                    placeholder="Value (e.g. Include financial table and risk matrix)"
                    aria-label="Memory value"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-5"
                  />
                </div>
                {memoryError && <p className="text-xs text-red-700">{memoryError}</p>}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingMemory || !memoryKey.trim() || !memoryValue.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1d4ed8] disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Memory</span>
                  </button>
                </div>
              </form>

              {memories.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No persistent memories recorded yet. Preferences and completed task histories are saved here automatically.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {memories.map((mem) => (
                    <div
                      key={mem.id}
                      className="flex items-start justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{mem.key}</span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-[#1d4ed8]">
                            {mem.category}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatDateTime(mem.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-700">{mem.value}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteMemory(mem.id)}
                        aria-label={`Delete memory ${mem.key}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1d4ed8]" aria-hidden="true" />
                <span>Loading panel...</span>
              </div>
            }
          >
          {activeTab === 'admin_analytics' && isAdmin && (
            <AdminAnalyticsPanel
              currentUserEmail={currentUserEmail}
              onUsersChanged={onRefresh}
            />
          )}

          {activeTab === 'audit' && (
            <SecurityGovernancePanel
              userRole={currentUserRole}
              auditLogs={auditLogs}
              isSuperAdmin={isSuperAdmin}
              isAssumingRole={isAssumingRole}
              onRoleContextChanged={onRoleContextChanged}
            />
          )}

          {activeTab === 'quality' && <QualityReadinessPanel userRole={currentUserRole} />}

          {activeTab === 'health' && isAdmin && (
            <SystemHealthPanel
              diagnostics={systemDiagnostics}
              loading={isLoadingDiagnostics}
              error={diagnosticsError}
              onRefresh={() => onRefreshDiagnostics?.()}
            />
          )}

          {activeTab === 'ecosystem' && <IntegrationsDocsPanel userRole={currentUserRole} />}
          </Suspense>
          </ErrorBoundary>
          </div>
        </div>
      </div>
    </div>
  );
}
