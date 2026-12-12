import {
  getAgentProfile,
  type AutonomousTask,
  type ExecutionStep,
  type SpecializedAgentId,
} from './autonomous';
import {
  makeAutonomousConversationId,
  type ConversationAgentActivity,
  type PersistedConversationRecord,
} from './acprs';
import type { ChatSession, ChatSessionAgentActivity } from './sessions';

export type AutomationActivityStatus =
  | 'completed'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'failed'
  | 'interrupted'
  | 'cancelled'
  | 'pending'
  | 'scheduled';

export type AutomationActivityFilter = 'all' | 'active' | 'completed' | 'attention';

export interface AutomationActivityStep {
  id: string;
  order: number;
  title: string;
  agentName: string;
  status: string;
  statusLabel: string;
  outcome?: string;
  error?: string;
  durationMs?: number;
}

export interface AutomationActivityRecord {
  id: string;
  taskId?: string;
  sessionId?: string;
  conversationTitle?: string;
  title: string;
  status: AutomationActivityStatus;
  statusLabel: string;
  triggerLabel?: string;
  executedAt: string;
  startedAt?: string;
  completedAt?: string;
  dateLabel: string;
  timeLabel: string;
  timestampLabel: string;
  durationMs: number | null;
  durationLabel: string;
  oneLineSummary: string;
  fullSummary: string;
  steps: AutomationActivityStep[];
  completedStepsCount: number;
  totalStepsCount: number;
  errors: string[];
  warnings: string[];
  recoveryNote?: string;
  outputsCount: number;
  needsDetailHydration: boolean;
  canResume: boolean;
}

export const DEFAULT_RECENT_ACTIVITY_LIMIT = 8;

const STATUS_LABEL_MAP: Record<AutomationActivityStatus, string> = {
  completed: 'Completed',
  running: 'Running',
  paused: 'Paused',
  awaiting_approval: 'Needs Approval',
  failed: 'Failed',
  interrupted: 'Interrupted',
  cancelled: 'Cancelled',
  pending: 'Queued',
  scheduled: 'Scheduled',
};

const STEP_STATUS_LABEL_MAP: Record<string, string> = {
  completed: 'Completed',
  running: 'Running',
  awaiting_approval: 'Awaiting approval',
  failed: 'Failed',
  rejected: 'Rejected',
  skipped: 'Skipped',
  pending: 'Queued',
};

export function stripMarkdownToPlainText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/```[\s\S]*?```/g, (block) =>
      block
        .replace(/^```[a-zA-Z0-9_-]*\n?/, '')
        .replace(/```$/, '')
        .trim()
    )
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toSingleLine(text: string, maxChars = 112): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

export function formatAutomationDuration(
  durationMs: number | null,
  status?: AutomationActivityStatus
): string {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) {
    return status === 'running' ? 'In progress' : '—';
  }
  const rounded = Math.round(durationMs);
  if (rounded < 1000) {
    const label = `${Math.max(1, rounded)}ms`;
    return status === 'running' ? `${label} elapsed` : label;
  }
  const totalSec = rounded / 1000;
  if (totalSec < 60) {
    const label = totalSec < 10 ? `${totalSec.toFixed(1)}s` : `${Math.round(totalSec)}s`;
    return status === 'running' ? `${label} elapsed` : label;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  if (mins < 60) {
    const label = secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    return status === 'running' ? `${label} elapsed` : label;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  const label = remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  return status === 'running' ? `${label} elapsed` : label;
}

export function formatAutomationTimestamp(
  iso: string,
  nowMs = Date.now()
): { dateLabel: string; timeLabel: string; timestampLabel: string } {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return { dateLabel: 'Recent', timeLabel: '', timestampLabel: 'Recent' };
  }
  const date = new Date(parsed);
  const currentYear = new Date(nowMs).getFullYear();
  const sameYear = date.getFullYear() === currentYear;

  const dateLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);

  const timeLabel = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);

  return {
    dateLabel,
    timeLabel,
    timestampLabel: `${dateLabel} · ${timeLabel}`,
  };
}

function summarizeRawStepOutput(output?: Record<string, unknown>): string | undefined {
  if (!output || typeof output !== 'object') return undefined;
  const candidate =
    typeof output.summary === 'string'
      ? output.summary
      : typeof output.message === 'string'
        ? output.message
        : typeof output.fileName === 'string'
          ? `Generated ${output.fileName}`
          : typeof output.formatted === 'string'
            ? `Result: ${output.formatted}`
            : undefined;
  return candidate ? toSingleLine(stripMarkdownToPlainText(candidate), 180) : undefined;
}

function resolveAgentDisplayName(agentId: string): string {
  try {
    const profile = getAgentProfile(agentId as SpecializedAgentId);
    if (profile?.name) return profile.name;
  } catch {
    // Fallback below
  }
  return agentId
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function mapTaskSteps(steps: ExecutionStep[]): AutomationActivityStep[] {
  return [...steps]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s, idx) => {
      const startMs = s.startedAt ? Date.parse(s.startedAt) : Number.NaN;
      const endMs = s.finishedAt ? Date.parse(s.finishedAt) : Number.NaN;
      const durationMs =
        Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
          ? endMs - startMs
          : undefined;
      return {
        id: s.id,
        order: s.order || idx + 1,
        title: s.title,
        agentName: resolveAgentDisplayName(s.agentId),
        status: s.status,
        statusLabel: STEP_STATUS_LABEL_MAP[s.status] ?? s.status.replace(/_/g, ' '),
        outcome: summarizeRawStepOutput(s.output),
        error: s.error ? stripMarkdownToPlainText(s.error) : undefined,
        ...(durationMs !== undefined ? { durationMs } : {}),
      };
    });
}

function mapSessionAgentActivities(
  activities: Array<ChatSessionAgentActivity | ConversationAgentActivity>
): AutomationActivityStep[] {
  return [...activities]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((a, idx) => ({
      id: a.stepId || `step_${idx + 1}`,
      order: a.order || idx + 1,
      title: a.title,
      agentName: resolveAgentDisplayName(a.agentId),
      status: a.status,
      statusLabel: STEP_STATUS_LABEL_MAP[a.status] ?? a.status.replace(/_/g, ' '),
      outcome: a.summary ? toSingleLine(stripMarkdownToPlainText(a.summary), 180) : undefined,
      error: a.error ? stripMarkdownToPlainText(a.error) : undefined,
    }));
}

function resolveStatus(
  task?: AutonomousTask,
  session?: ChatSession
): AutomationActivityStatus {
  const sessionState = session?.executionState;
  if (sessionState === 'interrupted') {
    return 'interrupted';
  }
  if (task) {
    if (task.status === 'planning') return 'running';
    if (
      task.triggerSource === 'recovery' &&
      (task.status === 'failed' || task.status === 'cancelled') &&
      session?.recoveredFromRestart
    ) {
      return 'interrupted';
    }
    return task.status;
  }
  switch (sessionState) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'awaiting_approval':
      return 'awaiting_approval';
    case 'running':
      return 'running';
    default:
      return session?.diagnosticError ? 'failed' : 'completed';
  }
}

function computeDurationMs(params: {
  status: AutomationActivityStatus;
  task?: AutonomousTask;
  session?: ChatSession;
  nowMs: number;
}): number | null {
  const { status, task, session, nowMs } = params;
  const stepStarts = (task?.steps ?? [])
    .map((s) => (s.startedAt ? Date.parse(s.startedAt) : Number.NaN))
    .filter((ms) => Number.isFinite(ms));
  const stepEnds = (task?.steps ?? [])
    .map((s) => (s.finishedAt ? Date.parse(s.finishedAt) : Number.NaN))
    .filter((ms) => Number.isFinite(ms));

  const startMsCandidates = [
    task?.startedAt ? Date.parse(task.startedAt) : Number.NaN,
    ...stepStarts,
    task?.createdAt ? Date.parse(task.createdAt) : Number.NaN,
    session?.createdAt ? Date.parse(session.createdAt) : Number.NaN,
  ].filter((ms) => Number.isFinite(ms));

  if (startMsCandidates.length === 0) return null;
  const earliestStart =
    task?.startedAt && Number.isFinite(Date.parse(task.startedAt))
      ? Date.parse(task.startedAt)
      : stepStarts.length > 0
        ? Math.min(...stepStarts)
        : startMsCandidates[0];

  if (status === 'running') {
    return Math.max(0, nowMs - earliestStart);
  }

  const endMsCandidates = [
    task?.completedAt ? Date.parse(task.completedAt) : Number.NaN,
    session?.completedAt ? Date.parse(session.completedAt) : Number.NaN,
    stepEnds.length > 0 ? Math.max(...stepEnds) : Number.NaN,
    task?.updatedAt ? Date.parse(task.updatedAt) : Number.NaN,
    session?.updatedAt ? Date.parse(session.updatedAt) : Number.NaN,
  ].filter((ms) => Number.isFinite(ms));

  if (endMsCandidates.length === 0) return null;
  const endMs = endMsCandidates[0];
  if (endMs < earliestStart) return null;
  if (status === 'scheduled' && endMs === earliestStart) return null;
  return endMs - earliestStart;
}

function dedupeStrings(values: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const clean = val ? stripMarkdownToPlainText(val) : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function extractAssistantSummaryFromSession(session?: ChatSession): string {
  if (!session || !Array.isArray(session.messages)) return '';
  const assistantMsgs = session.messages.filter(
    (m) => m.role === 'assistant' && !m.isError && m.text.trim().length > 0
  );
  const last = assistantMsgs[assistantMsgs.length - 1];
  if (!last) return '';
  const plain = stripMarkdownToPlainText(last.text);
  // Trim appended Agent Execution Log / Generated Artifacts boilerplate if full summary precedes it
  const logHeadingIdx = plain.search(/\n+Agent Execution Log\n/i);
  const trimmed = logHeadingIdx > 0 ? plain.slice(0, logHeadingIdx).trim() : plain;
  return trimmed;
}

function buildOneLineAndFullSummary(params: {
  status: AutomationActivityStatus;
  task?: AutonomousTask;
  session?: ChatSession;
  steps: AutomationActivityStep[];
  errors: string[];
  warnings: string[];
  recoveryNote?: string;
  outputsCount: number;
}): { oneLineSummary: string; fullSummary: string } {
  const { status, task, session, steps, errors, warnings, recoveryNote, outputsCount } = params;
  const taskSummary = task?.finalSummary ? stripMarkdownToPlainText(task.finalSummary) : '';
  const sessionSummary = extractAssistantSummaryFromSession(session);
  const rationale = task?.planRationale ? stripMarkdownToPlainText(task.planRationale) : '';
  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const totalCount = steps.length;

  let fullSummary = taskSummary || sessionSummary || '';
  if (!fullSummary) {
    if (status === 'failed') {
      const failedStep = steps.find((s) => s.status === 'failed' || Boolean(s.error));
      fullSummary = failedStep
        ? `Execution stopped at step ${failedStep.order} of ${totalCount || failedStep.order} (${failedStep.title}).`
        : `Execution failed (${completedCount}/${totalCount || 1} steps completed).`;
    } else if (status === 'paused') {
      fullSummary = `Execution paused with ${completedCount}/${totalCount || 1} steps saved and ready to resume.`;
    } else if (status === 'interrupted') {
      fullSummary =
        recoveryNote ||
        `Execution paused before completion (${completedCount}/${totalCount || 1} steps saved).`;
    } else if (status === 'awaiting_approval') {
      const waiting = steps.find((s) => s.status === 'awaiting_approval');
      fullSummary = waiting
        ? `Paused awaiting operator approval before "${waiting.title}".`
        : 'Paused awaiting operator approval.';
    } else if (status === 'running') {
      const active = steps.find((s) => s.status === 'running');
      fullSummary = active
        ? `Executing step ${active.order} of ${totalCount || active.order}: ${active.title}.`
        : rationale || 'Running automated workflow steps.';
    } else if (status === 'scheduled') {
      fullSummary = rationale || 'Scheduled for automated execution.';
    } else if (status === 'cancelled') {
      fullSummary = 'Automation run was cancelled before completion.';
    } else if (totalCount > 0) {
      fullSummary = `Completed ${completedCount} of ${totalCount} workflow step${
        totalCount === 1 ? '' : 's'
      }${outputsCount > 0 ? ` and produced ${outputsCount} deliverable${outputsCount === 1 ? '' : 's'}` : ''}.`;
    } else {
      fullSummary = rationale || 'Automation run recorded.';
    }
  }

  let oneLineCandidate = '';
  if (status === 'running') {
    const active = steps.find((s) => s.status === 'running');
    oneLineCandidate = active
      ? `Running step ${active.order}/${totalCount || active.order}: ${active.title}`
      : `In progress (${completedCount}/${totalCount} steps complete)`;
  } else if (status === 'paused') {
    oneLineCandidate = `Paused · ${completedCount}/${totalCount || 1} steps completed`;
  } else if (status === 'awaiting_approval') {
    const waiting = steps.find((s) => s.status === 'awaiting_approval');
    oneLineCandidate = waiting
      ? `Awaiting approval: ${waiting.title}`
      : 'Awaiting human approval to proceed';
  } else if (status === 'failed') {
    oneLineCandidate =
      errors[0] || `Execution failed (${completedCount}/${totalCount || 1} steps complete)`;
  } else if (status === 'interrupted') {
    oneLineCandidate =
      totalCount > 0
        ? `Interrupted before completion · ${completedCount}/${totalCount} steps preserved`
        : errors[0] || 'Interrupted and recovered safely';
  } else {
    const firstSentence =
      fullSummary
        .split('\n')
        .map((line) => line.replace(/^•\s*/, '').trim())
        .find((line) => line.length > 0) ?? '';
    oneLineCandidate =
      firstSentence ||
      warnings[0] ||
      `Completed ${completedCount}/${totalCount || 1} steps`;
  }

  return {
    oneLineSummary: toSingleLine(oneLineCandidate, 118),
    fullSummary: fullSummary.trim(),
  };
}

function isAutomationSession(session: ChatSession): boolean {
  if (session.conversationType === 'autonomous') return true;
  if (Boolean(session.linkedTaskId)) return true;
  if (session.id.startsWith('conv_auto_')) return true;
  return Array.isArray(session.messages) && session.messages.some((m) => Boolean(m.autonomousTaskId));
}

function composeSingleRecord(params: {
  id: string;
  task?: AutonomousTask;
  session?: ChatSession;
  nowMs: number;
}): AutomationActivityRecord {
  const { id, task, session, nowMs } = params;
  const status = resolveStatus(task, session);
  const statusLabel = STATUS_LABEL_MAP[status];

  const rawTitle =
    task?.objective?.trim() ||
    session?.title?.trim() ||
    'Autonomous Workflow';
  const title = rawTitle.replace(/\s+/g, ' ');

  const executedAt =
    task?.completedAt ??
    session?.completedAt ??
    task?.updatedAt ??
    session?.updatedAt ??
    task?.createdAt ??
    session?.createdAt ??
    new Date(nowMs).toISOString();

  const startedAt = task?.startedAt ?? task?.createdAt ?? session?.createdAt;
  const completedAt = task?.completedAt ?? session?.completedAt;
  const { dateLabel, timeLabel, timestampLabel } = formatAutomationTimestamp(executedAt, nowMs);

  const steps: AutomationActivityStep[] =
    task && Array.isArray(task.steps) && task.steps.length > 0
      ? mapTaskSteps(task.steps)
      : session?.agentActivities && session.agentActivities.length > 0
        ? mapSessionAgentActivities(session.agentActivities)
        : [];

  const completedStepsCount = steps.filter((s) => s.status === 'completed').length;
  const totalStepsCount = steps.length;

  const failedStepErrors = steps
    .filter((s) => Boolean(s.error))
    .map((s) => ({
      stepError: stripMarkdownToPlainText(s.error ?? '').toLowerCase(),
      labeled: `${s.title}: ${s.error}`,
    }));

  const stepErrorSet = new Set(failedStepErrors.map((item) => item.stepError).filter(Boolean));
  const rawTaskErr =
    status === 'failed' && task?.error ? stripMarkdownToPlainText(task.error) : undefined;
  const rawSessionErr =
    status === 'failed' && session?.diagnosticError
      ? stripMarkdownToPlainText(session.diagnosticError)
      : undefined;

  const errors = dedupeStrings([
    rawTaskErr && !stepErrorSet.has(rawTaskErr.toLowerCase()) ? rawTaskErr : undefined,
    rawSessionErr && !stepErrorSet.has(rawSessionErr.toLowerCase()) ? rawSessionErr : undefined,
    ...failedStepErrors.map((item) => item.labeled),
  ]);

  const skippedCount = steps.filter((s) => s.status === 'skipped').length;
  const warnings = dedupeStrings([
    ...(task?.missingResources ?? []),
    skippedCount > 0
      ? `${skippedCount} downstream step${skippedCount === 1 ? ' was' : 's were'} skipped due to an earlier failure.`
      : undefined,
    status === 'cancelled' && task?.error ? task.error : undefined,
  ]);

  const isRecovered =
    status === 'interrupted' ||
    Boolean(session?.recoveredFromRestart) ||
    task?.triggerSource === 'recovery';

  const recoveryNote = isRecovered
    ? session?.diagnosticError && status === 'interrupted'
      ? stripMarkdownToPlainText(session.diagnosticError)
      : 'Execution was interrupted before completion. Saved steps, logs, and linked chat context were preserved.'
    : undefined;

  const outputsCount = Math.max(task?.outputs?.length ?? 0, session?.artifacts?.length ?? 0);
  const durationMs = computeDurationMs({ status, task, session, nowMs });
  const durationLabel = formatAutomationDuration(durationMs, status);

  const { oneLineSummary, fullSummary } = buildOneLineAndFullSummary({
    status,
    task,
    session,
    steps,
    errors,
    warnings,
    recoveryNote,
    outputsCount,
  });

  const triggerLabel =
    task?.triggerSource === 'scheduled'
      ? 'Scheduled'
      : isRecovered
        ? 'Recovered'
        : undefined;

  const sessionId = session?.id ?? task?.sessionId;
  const conversationTitle = session?.title || (sessionId ? title : undefined);

  const needsDetailHydration = Boolean(
    sessionId &&
      steps.length === 0 &&
      (!session || session.messages.length === 0)
  );

  return {
    id,
    ...(task?.id ? { taskId: task.id } : session?.linkedTaskId ? { taskId: session.linkedTaskId } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(conversationTitle ? { conversationTitle } : {}),
    title,
    status,
    statusLabel,
    ...(triggerLabel ? { triggerLabel } : {}),
    executedAt,
    ...(startedAt ? { startedAt } : {}),
    ...(completedAt ? { completedAt } : {}),
    dateLabel,
    timeLabel,
    timestampLabel,
    durationMs,
    durationLabel,
    oneLineSummary,
    fullSummary,
    steps,
    completedStepsCount,
    totalStepsCount,
    errors,
    warnings,
    ...(recoveryNote ? { recoveryNote } : {}),
    outputsCount,
    needsDetailHydration,
    canResume: Boolean(
      (task?.id || session?.linkedTaskId) &&
        (status === 'failed' ||
          status === 'cancelled' ||
          status === 'interrupted' ||
          status === 'paused') &&
        task
    ),
  };
}

/**
 * Merges live dashboard `AutonomousTask[]` and persisted automation `ChatSession[]`
 * into a single deduplicated, chronological list (newest first).
 * Zero duplicate execution records are emitted even when both a task record and
 * its linked conversation record exist simultaneously.
 */
export function buildAutomationActivityRecords(params: {
  tasks?: AutonomousTask[];
  sessions?: ChatSession[];
  nowMs?: number;
}): AutomationActivityRecord[] {
  const tasks = params.tasks ?? [];
  const sessions = params.sessions ?? [];
  const nowMs = params.nowMs ?? Date.now();

  const sessionById = new Map<string, ChatSession>();
  const sessionByTaskId = new Map<string, ChatSession>();

  for (const s of sessions) {
    if (!s?.id) continue;
    sessionById.set(s.id, s);
    if (s.linkedTaskId) {
      sessionByTaskId.set(s.linkedTaskId, s);
    }
    if (s.id.startsWith('conv_auto_')) {
      const derivedTaskId = s.id.slice('conv_auto_'.length);
      if (derivedTaskId && !sessionByTaskId.has(derivedTaskId)) {
        sessionByTaskId.set(derivedTaskId, s);
      }
    }
    for (const msg of s.messages ?? []) {
      if (msg.autonomousTaskId && !sessionByTaskId.has(msg.autonomousTaskId)) {
        sessionByTaskId.set(msg.autonomousTaskId, s);
      }
    }
  }

  const matchedSessionIds = new Set<string>();
  const seenTaskIds = new Set<string>();
  const records: AutomationActivityRecord[] = [];

  for (const task of tasks) {
    if (!task?.id || seenTaskIds.has(task.id)) continue;
    seenTaskIds.add(task.id);

    const linkedSession =
      sessionByTaskId.get(task.id) ??
      sessionById.get(makeAutonomousConversationId(task.id)) ??
      (task.sessionId ? sessionById.get(task.sessionId) : undefined);

    if (linkedSession) {
      matchedSessionIds.add(linkedSession.id);
    }

    records.push(
      composeSingleRecord({
        id: `task:${task.id}`,
        task,
        session: linkedSession,
        nowMs,
      })
    );
  }

  for (const session of sessions) {
    if (!session?.id || matchedSessionIds.has(session.id)) continue;
    if (!isAutomationSession(session)) continue;
    if (session.linkedTaskId && seenTaskIds.has(session.linkedTaskId)) continue;
    if (session.linkedTaskId) seenTaskIds.add(session.linkedTaskId);

    records.push(
      composeSingleRecord({
        id: session.linkedTaskId ? `task:${session.linkedTaskId}` : `session:${session.id}`,
        session,
        nowMs,
      })
    );
  }

  return records.sort((a, b) => {
    const aMs = Date.parse(a.executedAt) || 0;
    const bMs = Date.parse(b.executedAt) || 0;
    return bMs - aMs;
  });
}

export function mergeHydratedConversationIntoRecord(
  record: AutomationActivityRecord,
  conv: PersistedConversationRecord,
  nowMs = Date.now()
): AutomationActivityRecord {
  const hydratedSession: ChatSession = {
    id: conv.id,
    title: conv.title,
    messages: conv.messages,
    pinned: conv.pinned,
    projectId: conv.projectId,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    conversationType: conv.conversationType,
    linkedTaskId: conv.linkedTaskId,
    executionState: conv.executionState,
    agentActivities: conv.agentActivities,
    artifacts: conv.artifacts,
    diagnosticError: conv.diagnosticError,
    completedAt: conv.completedAt,
    recoveredFromRestart: conv.recoveredFromRestart,
  };

  const hydratedSteps =
    record.steps.length > 0
      ? record.steps
      : conv.agentActivities?.length
        ? mapSessionAgentActivities(conv.agentActivities)
        : [];

  const sessionSummary = extractAssistantSummaryFromSession(hydratedSession);
  const fullSummary =
    record.fullSummary.length >= sessionSummary.length
      ? record.fullSummary
      : sessionSummary;

  const hydratedStepErrorSet = new Set(
    hydratedSteps
      .map((s) => (s.error ? stripMarkdownToPlainText(s.error).toLowerCase() : ''))
      .filter(Boolean)
  );
  const rawConvErr =
    conv.executionState === 'failed' && conv.diagnosticError
      ? stripMarkdownToPlainText(conv.diagnosticError)
      : undefined;

  const extraErrors = dedupeStrings([
    ...record.errors,
    rawConvErr && !hydratedStepErrorSet.has(rawConvErr.toLowerCase()) ? rawConvErr : undefined,
    ...hydratedSteps.filter((s) => Boolean(s.error)).map((s) => `${s.title}: ${s.error}`),
  ]);

  const recoveryNote =
    record.recoveryNote ??
    (conv.executionState === 'interrupted' || conv.recoveredFromRestart
      ? conv.diagnosticError ||
        'Execution was interrupted before completion. Saved steps, logs, and linked chat context were preserved.'
      : undefined);

  const completedStepsCount = hydratedSteps.filter((s) => s.status === 'completed').length;
  const totalStepsCount = hydratedSteps.length;
  const outputsCount = Math.max(record.outputsCount, conv.artifacts?.length ?? 0);

  let durationMs = record.durationMs;
  if (durationMs === null) {
    durationMs = computeDurationMs({
      status: record.status,
      session: hydratedSession,
      nowMs,
    });
  }

  return {
    ...record,
    sessionId: record.sessionId ?? conv.id,
    conversationTitle: conv.title || record.conversationTitle,
    fullSummary: fullSummary || record.fullSummary,
    steps: hydratedSteps,
    completedStepsCount,
    totalStepsCount,
    errors: extraErrors,
    ...(recoveryNote ? { recoveryNote } : {}),
    outputsCount,
    durationMs,
    durationLabel: formatAutomationDuration(durationMs, record.status),
    needsDetailHydration: false,
  };
}

export function filterAutomationActivity(
  records: AutomationActivityRecord[],
  filter: AutomationActivityFilter
): AutomationActivityRecord[] {
  if (filter === 'all') return records;
  if (filter === 'active') {
    return records.filter(
      (r) => r.status === 'running' || r.status === 'pending' || r.status === 'scheduled'
    );
  }
  if (filter === 'completed') {
    return records.filter((r) => r.status === 'completed');
  }
  return records.filter(
    (r) =>
      r.status === 'failed' ||
      r.status === 'paused' ||
      r.status === 'interrupted' ||
      r.status === 'awaiting_approval' ||
      r.status === 'cancelled'
  );
}

export function countAutomationByFilter(
  records: AutomationActivityRecord[]
): Record<AutomationActivityFilter, number> {
  const counts: Record<AutomationActivityFilter, number> = {
    all: records.length,
    active: 0,
    completed: 0,
    attention: 0,
  };
  for (const r of records) {
    if (r.status === 'running' || r.status === 'pending' || r.status === 'scheduled') {
      counts.active += 1;
    } else if (r.status === 'completed') {
      counts.completed += 1;
    } else {
      counts.attention += 1;
    }
  }
  return counts;
}
