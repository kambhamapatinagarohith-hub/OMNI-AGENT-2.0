export type SpecializedAgentId =
  | 'orchestrator'
  | 'research_analysis'
  | 'workday_intelligence'
  | 'document_intelligence'
  | 'data_analysis'
  | 'report_generation'
  | 'workflow_execution'
  | 'quality_verification';

export interface SpecializedAgentProfile {
  id: SpecializedAgentId;
  name: string;
  specialty: string;
  allowedTools: string[];
}

export const SPECIALIZED_AGENTS: SpecializedAgentProfile[] = [
  {
    id: 'orchestrator',
    name: 'Central Orchestrator',
    specialty: 'Objective decomposition, dependency routing, and cross-agent synthesis',
    allowedTools: ['knowledge_search', 'get_current_datetime'],
  },
  {
    id: 'research_analysis',
    name: 'Research & Analysis Agent',
    specialty: 'Evidence gathering, comparative evaluation, and identifying missing data',
    allowedTools: ['knowledge_search', 'read_notes', 'get_current_datetime'],
  },
  {
    id: 'workday_intelligence',
    name: 'Workday Intelligence Agent',
    specialty: 'Schedule cadence, deadline readiness, capacity allocation, and operational priorities',
    allowedTools: ['analyze_workday_schedule', 'get_current_datetime', 'knowledge_search', 'read_notes'],
  },
  {
    id: 'document_intelligence',
    name: 'Document Intelligence Agent',
    specialty: 'Multi-document correlation across uploads, cloud files, and notes',
    allowedTools: ['knowledge_search', 'read_notes'],
  },
  {
    id: 'data_analysis',
    name: 'Data Analysis Agent',
    specialty: 'Exact calculations, tabular normalization, and Excel workbook metrics',
    allowedTools: ['calculate', 'knowledge_search', 'create_excel_report'],
  },
  {
    id: 'report_generation',
    name: 'Report Generation Agent',
    specialty: 'Automated creation of PDF, Word (.docx), Excel (.xlsx), CSV, PowerPoint (.pptx), and summaries',
    allowedTools: [
      'create_pdf_report',
      'create_word_doc',
      'create_excel_report',
      'create_csv_export',
      'create_powerpoint_deck',
      'create_markdown_summary',
      'save_note',
    ],
  },
  {
    id: 'workflow_execution',
    name: 'Workflow Execution Agent',
    specialty: 'Cloud saves, record updates, external submissions, and approval-gated actions',
    allowedTools: [
      'save_to_cloud_library',
      'save_note',
      'delete_note',
      'send_message_or_email',
      'modify_important_record',
      'external_submission',
    ],
  },
  {
    id: 'quality_verification',
    name: 'Quality Verification Agent',
    specialty: 'Verification of executed steps, generated OpenXML files, and calculation integrity',
    allowedTools: ['verify_artifacts', 'calculate'],
  },
];

export type StepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'awaiting_approval'
  | 'rejected'
  | 'skipped';

export type TaskStatus =
  | 'planning'
  | 'pending'
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ApprovalActionType =
  | 'send_email_or_message'
  | 'delete_file_or_record'
  | 'modify_important_record'
  | 'external_submission'
  | 'irreversible_action';

export interface ExecutionStep {
  id: string;
  order: number;
  title: string;
  description: string;
  agentId: SpecializedAgentId;
  toolName: string;
  toolArgs: Record<string, unknown>;
  dependsOn: string[];
  requiresApproval: boolean;
  approvalCategory?: ApprovalActionType;
  approvalReason?: string;
  approvalDecision?: 'pending' | 'approved' | 'rejected';
  approvedAt?: string;
  approvedBy?: string;
  status: StepStatus;
  attempts: number;
  maxRetries: number;
  startedAt?: string;
  finishedAt?: string;
  output?: Record<string, unknown>;
  error?: string;
}

export interface GeneratedOutputArtifact {
  id: string;
  taskId: string;
  fileName: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'md';
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  verified: boolean;
  verificationSummary: string;
  extractedPreview: string;
  savedToCloud?: boolean;
  downloadUrl: string;
}

export interface VerificationCheckRecord {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  checkedAt: string;
}

export interface VerificationSummary {
  passed: boolean;
  checkedAt: string;
  checks: VerificationCheckRecord[];
  summary: string;
}

export interface TaskExecutionLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  agentId?: SpecializedAgentId;
  stepId?: string;
  message: string;
}

export type NotificationType =
  | 'task_completed'
  | 'task_failed'
  | 'missing_resources'
  | 'approval_required'
  | 'important_finding';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  taskId?: string;
  scheduleId?: string;
  createdAt: string;
  read: boolean;
}

export interface AutonomousTask {
  id: string;
  objective: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  scheduledFor?: string;
  startedAt?: string;
  completedAt?: string;
  pausedAt?: string;
  tokensUsed?: number;
  tokenBudgetLimit?: number;
  continuationHistory?: Array<{
    objective: string;
    addedAt: string;
    actor: string;
  }>;
  modelId: string;
  roleId: string;
  tenantId?: string;
  classifiedSpecialistId?: string;
  classifiedSpecialistName?: string;
  detectedPlatforms?: string[];
  collaboratingSpecialists?: string[];
  routingConfidence?: number;
  ownerEmail?: string;
  sessionId?: string;
  scheduleId?: string;
  triggerSource?: 'manual' | 'scheduled' | 'recovery';
  idempotencyKey?: string;
  workerLockId?: string;
  leaseExpiresAt?: string;
  retryCount?: number;
  maxTaskRetries?: number;
  requiredResources: string[];
  missingResources: string[];
  inputSnapshot?: {
    documentsCount: number;
    cloudCount: number;
    notesCount: number;
  };
  planRationale: string;
  steps: ExecutionStep[];
  outputs: GeneratedOutputArtifact[];
  executionLogs?: TaskExecutionLogEntry[];
  verification?: VerificationSummary;
  finalSummary?: string;
  error?: string;
}

export interface MemoryEntry {
  id: string;
  tenantId?: string;
  key: string;
  value: string;
  category: 'preference' | 'context' | 'task_history' | 'fact';
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  originalIdentity?: string;
  originalRole?: string;
  activeRole?: string;
  isAssumedContext?: boolean;
  action: string;
  category: 'execution' | 'approval' | 'security' | 'memory' | 'output';
  taskId?: string;
  resource?: string;
  outcome: 'allowed' | 'blocked' | 'completed' | 'failed';
  detail: string;
  prevHash?: string;
  entryHash?: string;
}

export interface ToolUsageStat {
  toolName: string;
  totalCalls: number;
  succeeded: number;
  failed: number;
  awaitingApproval: number;
}

export interface AgentPerformanceStat {
  agentId: SpecializedAgentId;
  agentName: string;
  stepsCompleted: number;
  stepsFailed: number;
  stepsPending: number;
  successRate: number;
  avgDurationMs: number;
}

const APPROVAL_TOOL_MAP: Record<string, ApprovalActionType> = {
  delete_note: 'delete_file_or_record',
  delete_output: 'delete_file_or_record',
  delete_file: 'delete_file_or_record',
  send_message_or_email: 'send_email_or_message',
  send_email: 'send_email_or_message',
  modify_important_record: 'modify_important_record',
  external_submission: 'external_submission',
  submit_external: 'external_submission',
};

const SENSITIVE_TEXT_PATTERNS: Array<{ regex: RegExp; category: ApprovalActionType; reason: string }> = [
  {
    regex: /\b(send\s+(an?\s+)?(email|message|slack|notification)|email\s+to)\b/i,
    category: 'send_email_or_message',
    reason: 'Sending an email or external message requires human approval.',
  },
  {
    regex: /\b(delete|remove|purge|wipe)\s+(the\s+)?(file|note|record|document|output|artifact)\b/i,
    category: 'delete_file_or_record',
    reason: 'Deleting files or saved records requires human approval.',
  },
  {
    regex: /\b(submit|publish|post\s+externally|webhook|external\s+api)\b/i,
    category: 'external_submission',
    reason: 'Making an external submission requires human approval.',
  },
  {
    regex: /\b(modify|overwrite|update)\s+(important\s+)?(record|database|ledger|production)\b/i,
    category: 'modify_important_record',
    reason: 'Modifying important records requires human approval.',
  },
];

export function evaluateApprovalRequirement(
  toolName: string,
  title = '',
  description = '',
  args: Record<string, unknown> = {}
): {
  requiresApproval: boolean;
  category?: ApprovalActionType;
  reason?: string;
} {
  const normalizedTool = toolName.trim().toLowerCase();
  if (APPROVAL_TOOL_MAP[normalizedTool]) {
    const category = APPROVAL_TOOL_MAP[normalizedTool];
    return {
      requiresApproval: true,
      category,
      reason: `Tool "${toolName}" performs a protected action (${category.replace(/_/g, ' ')}).`,
    };
  }

  if (args.requiresApproval === true || args.irreversible === true) {
    return {
      requiresApproval: true,
      category: 'irreversible_action',
      reason: 'Marked as an irreversible or sensitive action.',
    };
  }

  // Only inspect title/description on action-oriented execution tools rather than read-only search/reporting tools
  if (
    normalizedTool === 'workflow_execution' ||
    normalizedTool === 'execute_action' ||
    normalizedTool === 'save_note'
  ) {
    const combined = `${title} ${description}`;
    for (const pattern of SENSITIVE_TEXT_PATTERNS) {
      if (pattern.regex.test(combined)) {
        return {
          requiresApproval: true,
          category: pattern.category,
          reason: pattern.reason,
        };
      }
    }
  }

  return { requiresApproval: false };
}

export function getAgentProfile(agentId: string): SpecializedAgentProfile {
  return (
    SPECIALIZED_AGENTS.find((a) => a.id === agentId) ??
    SPECIALIZED_AGENTS[SPECIALIZED_AGENTS.length - 2]
  );
}

export function normalizePlannedSteps(
  rawSteps: Array<Partial<ExecutionStep>>
): ExecutionStep[] {
  const validAgentIds = new Set<string>(SPECIALIZED_AGENTS.map((a) => a.id));
  const sanitized = rawSteps.slice(0, 12).map((raw, index) => {
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
        : `step_${index + 1}`;
    const toolName =
      typeof raw.toolName === 'string' && raw.toolName.trim()
        ? raw.toolName.trim()
        : 'knowledge_search';
    const title =
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : `Step ${index + 1}`;
    const description =
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim()
        : title;
    const toolArgs =
      raw.toolArgs && typeof raw.toolArgs === 'object' && !Array.isArray(raw.toolArgs)
        ? (raw.toolArgs as Record<string, unknown>)
        : {};
    const agentId: SpecializedAgentId =
      typeof raw.agentId === 'string' && validAgentIds.has(raw.agentId)
        ? (raw.agentId as SpecializedAgentId)
        : 'workflow_execution';

    const approvalCheck = evaluateApprovalRequirement(toolName, title, description, toolArgs);
    const requiresApproval = Boolean(raw.requiresApproval) || approvalCheck.requiresApproval;

    return {
      id,
      order: index + 1,
      title,
      description,
      agentId,
      toolName,
      toolArgs,
      dependsOn: Array.isArray(raw.dependsOn)
        ? raw.dependsOn.map(String).filter((dep) => dep && dep !== id)
        : [],
      requiresApproval,
      approvalCategory: raw.approvalCategory ?? approvalCheck.category,
      approvalReason: raw.approvalReason ?? approvalCheck.reason,
      approvalDecision: requiresApproval ? ('pending' as const) : undefined,
      status: 'pending' as const,
      attempts: 0,
      maxRetries:
        typeof raw.maxRetries === 'number' && raw.maxRetries >= 0 && raw.maxRetries <= 4
          ? raw.maxRetries
          : 2,
    };
  });

  // Ensure dependency IDs actually refer to earlier or existing steps (prevent cycles/orphans)
  const existingIds = new Set(sanitized.map((s) => s.id));
  return sanitized.map((step, idx) => {
    const priorIds = new Set(sanitized.slice(0, idx).map((s) => s.id));
    return {
      ...step,
      dependsOn: step.dependsOn.filter((dep) => existingIds.has(dep) && priorIds.has(dep)),
    };
  });
}

/**
 * Determine which pending steps have all dependencies satisfied.
 */
export function getNextRunnableSteps(steps: ExecutionStep[]): ExecutionStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  return steps.filter((step) => {
    if (step.status !== 'pending') return false;
    return step.dependsOn.every((depId) => {
      const dep = byId.get(depId);
      return dep && (dep.status === 'completed' || dep.status === 'skipped');
    });
  });
}

export function hasBlockedOrFailedDependencies(steps: ExecutionStep[]): boolean {
  return steps.some((s) => s.status === 'failed' || s.status === 'rejected');
}

export function appendTaskExecutionLog(
  logs: TaskExecutionLogEntry[] | undefined,
  entry: Omit<TaskExecutionLogEntry, 'id' | 'timestamp'> & { timestamp?: string }
): TaskExecutionLogEntry[] {
  const next: TaskExecutionLogEntry = {
    id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    level: entry.level,
    agentId: entry.agentId,
    stepId: entry.stepId,
    message: entry.message,
  };
  return [...(logs ?? []), next].slice(-120);
}

/**
 * Prepare a task to resume execution cleanly from the last successful step:
 * resets failed/running steps back to pending while keeping completed steps intact.
 */
export function prepareTaskForResume(
  task: AutonomousTask,
  nowIso = new Date().toISOString(),
  targetStatus: 'running' | 'pending' = 'running'
): AutonomousTask {
  const updatedSteps: ExecutionStep[] = task.steps.map((step) => {
    if (step.status === 'failed' || step.status === 'running') {
      return {
        ...step,
        status: 'pending',
        error: undefined,
      };
    }
    return step;
  });

  const hasAwaiting = updatedSteps.some((s) => s.status === 'awaiting_approval');
  return {
    ...task,
    status: hasAwaiting ? 'awaiting_approval' : targetStatus,
    pausedAt: undefined,
    error: undefined,
    workerLockId: undefined,
    leaseExpiresAt: undefined,
    updatedAt: nowIso,
    steps: updatedSteps,
  };
}

/**
 * Verify that requested actions actually completed and generated outputs have
 * passed structural content verification. Never returns passed=true without evidence.
 */
export function evaluateTaskVerification(
  task: AutonomousTask,
  nowIso = new Date().toISOString()
): VerificationSummary {
  const checks: VerificationCheckRecord[] = [];
  const executableSteps = task.steps.filter((s) => s.toolName !== 'verify_artifacts');
  const completedSteps = executableSteps.filter((s) => s.status === 'completed');
  const rejectedSteps = executableSteps.filter((s) => s.status === 'rejected');
  const failedSteps = executableSteps.filter((s) => s.status === 'failed');
  const incompleteSteps = executableSteps.filter(
    (s) => s.status === 'pending' || s.status === 'running' || s.status === 'awaiting_approval'
  );

  checks.push({
    id: 'check_steps_executed',
    label: 'Workflow step completion',
    passed:
      executableSteps.length > 0 &&
      failedSteps.length === 0 &&
      incompleteSteps.length === 0 &&
      completedSteps.length > 0,
    detail:
      failedSteps.length > 0
        ? `${failedSteps.length} step(s) failed.`
        : incompleteSteps.length > 0
          ? `${incompleteSteps.length} step(s) not yet finished.`
          : rejectedSteps.length > 0
            ? `${completedSteps.length} step(s) executed; ${rejectedSteps.length} gated action(s) safely skipped on user rejection.`
            : `All ${completedSteps.length}/${executableSteps.length} step(s) executed with recorded outputs.`,
    checkedAt: nowIso,
  });

  // Validate outputs if any report generation steps ran
  const outputTools = new Set([
    'create_pdf_report',
    'create_word_doc',
    'create_excel_report',
    'create_powerpoint_deck',
    'create_csv_export',
    'create_markdown_summary',
  ]);
  const expectedOutputsCount = completedSteps.filter((s) => outputTools.has(s.toolName)).length;

  if (expectedOutputsCount > 0 || task.outputs.length > 0) {
    const allVerified =
      task.outputs.length >= expectedOutputsCount &&
      task.outputs.every((o) => o.verified && o.sizeBytes > 0 && o.extractedPreview.trim().length > 0);

    checks.push({
      id: 'check_outputs_integrity',
      label: 'Generated document & report integrity',
      passed: allVerified,
      detail: allVerified
        ? `Verified ${task.outputs.length} output artifact(s) (${task.outputs.map((o) => `.${o.format}`).join(', ')}) with non-empty readable content.`
        : `Expected ${expectedOutputsCount} verified artifact(s); found ${task.outputs.filter((o) => o.verified).length} verified.`,
      checkedAt: nowIso,
    });
  }

  // Validate tool calculations if calculate ran
  const calcSteps = completedSteps.filter((s) => s.toolName === 'calculate');
  if (calcSteps.length > 0) {
    const validCalcs = calcSteps.every(
      (s) => s.output && typeof s.output.result === 'number' && Number.isFinite(s.output.result)
    );
    checks.push({
      id: 'check_calculations',
      label: 'Calculation accuracy & numeric validation',
      passed: validCalcs,
      detail: validCalcs
        ? `Validated ${calcSteps.length} numeric calculation result(s).`
        : 'One or more calculations failed numeric validation.',
      checkedAt: nowIso,
    });
  }

  // Validate human approval compliance
  const gatedSteps = task.steps.filter((s) => s.requiresApproval);
  if (gatedSteps.length > 0) {
    const allProperlyHandled = gatedSteps.every(
      (s) =>
        (s.status === 'completed' && s.approvalDecision === 'approved') ||
        (s.status === 'rejected' && s.approvalDecision === 'rejected') ||
        (s.status === 'skipped' && s.approvalDecision === 'rejected')
    );
    checks.push({
      id: 'check_approval_compliance',
      label: 'Human approval policy compliance',
      passed: allProperlyHandled,
      detail: allProperlyHandled
        ? `All ${gatedSteps.length} sensitive step(s) enforced explicit user approval before execution.`
        : 'One or more sensitive steps lack a recorded approval decision.',
      checkedAt: nowIso,
    });
  }

  const passed = checks.every((c) => c.passed);
  const summary = passed
    ? `Verification passed (${checks.length}/${checks.length} checks). Evidence confirmed for all executed actions.`
    : `Verification failed: ${checks
        .filter((c) => !c.passed)
        .map((c) => c.detail)
        .join(' ')}`;

  return {
    passed,
    checkedAt: nowIso,
    checks,
    summary,
  };
}

export interface TaskVerificationOutcome {
  status: 'passed' | 'failed';
  passedCount: number;
  failedCount: number;
  totalCount: number;
  checks: VerificationCheckRecord[];
  summary: string;
}

/**
 * Resolve the concise post-automation verification outcome shown once a workflow completes.
 * Returns null while an automation is still active or awaiting user approval.
 */
export function resolveTaskVerificationOutcome(
  task: AutonomousTask
): TaskVerificationOutcome | null {
  const isFinished =
    task.status === 'completed' ||
    task.status === 'failed' ||
    (task.status === 'cancelled' && Boolean(task.verification));

  if (!isFinished) {
    return null;
  }

  const hasFailedStep = task.steps.some((s) => s.status === 'failed');

  if (task.verification) {
    const checks = Array.isArray(task.verification.checks) ? task.verification.checks : [];
    const passedCount = checks.filter((c) => c.passed).length;
    const failedCount = checks.filter((c) => !c.passed).length;
    const allPassed =
      task.verification.passed &&
      failedCount === 0 &&
      !hasFailedStep &&
      task.status === 'completed';

    return {
      status: allPassed ? 'passed' : 'failed',
      passedCount,
      failedCount: allPassed ? 0 : Math.max(failedCount, hasFailedStep ? 1 : 0),
      totalCount: checks.length,
      checks,
      summary: task.verification.summary,
    };
  }

  const passedCount = task.steps.filter((s) => s.status === 'completed').length;
  const failedCount = task.steps.filter((s) => s.status === 'failed').length;
  const allPassed = task.status === 'completed' && failedCount === 0 && passedCount > 0;

  return {
    status: allPassed ? 'passed' : 'failed',
    passedCount,
    failedCount: allPassed ? 0 : Math.max(failedCount, task.status === 'failed' ? 1 : 0),
    totalCount: task.steps.length,
    checks: [],
    summary: task.error || '',
  };
}

export function computeDashboardMetrics(tasks: AutonomousTask[]): {
  counts: {
    total: number;
    active: number;
    pending: number;
    paused: number;
    scheduled: number;
    awaitingApproval: number;
    completed: number;
    failed: number;
  };
  toolUsage: ToolUsageStat[];
  agentPerformance: AgentPerformanceStat[];
} {
  const counts = {
    total: tasks.length,
    active: 0,
    pending: 0,
    paused: 0,
    scheduled: 0,
    awaitingApproval: 0,
    completed: 0,
    failed: 0,
  };

  const toolMap = new Map<string, ToolUsageStat>();
  const agentAccum = new Map<
    SpecializedAgentId,
    { completed: number; failed: number; pending: number; totalDurationMs: number; timedCount: number }
  >();

  for (const agent of SPECIALIZED_AGENTS) {
    agentAccum.set(agent.id, {
      completed: 0,
      failed: 0,
      pending: 0,
      totalDurationMs: 0,
      timedCount: 0,
    });
  }

  for (const task of tasks) {
    if (task.status === 'running' || task.status === 'planning') counts.active++;
    else if (task.status === 'scheduled') counts.scheduled++;
    else if (task.status === 'pending') counts.pending++;
    else if (task.status === 'paused') counts.paused++;
    else if (task.status === 'awaiting_approval') counts.awaitingApproval++;
    else if (task.status === 'completed') counts.completed++;
    else if (task.status === 'failed' || task.status === 'cancelled') counts.failed++;

    for (const step of task.steps) {
      if (!toolMap.has(step.toolName)) {
        toolMap.set(step.toolName, {
          toolName: step.toolName,
          totalCalls: 0,
          succeeded: 0,
          failed: 0,
          awaitingApproval: 0,
        });
      }
      const toolStat = toolMap.get(step.toolName)!;
      if (step.status !== 'pending') toolStat.totalCalls++;
      if (step.status === 'completed') toolStat.succeeded++;
      if (step.status === 'failed' || step.status === 'rejected') toolStat.failed++;
      if (step.status === 'awaiting_approval') toolStat.awaitingApproval++;

      const agentStat = agentAccum.get(step.agentId);
      if (agentStat) {
        if (step.status === 'completed') {
          agentStat.completed++;
          if (step.startedAt && step.finishedAt) {
            const diff = Date.parse(step.finishedAt) - Date.parse(step.startedAt);
            if (Number.isFinite(diff) && diff >= 0) {
              agentStat.totalDurationMs += diff;
              agentStat.timedCount++;
            }
          }
        } else if (step.status === 'failed' || step.status === 'rejected') {
          agentStat.failed++;
        } else {
          agentStat.pending++;
        }
      }
    }
  }

  const toolUsage = Array.from(toolMap.values()).sort((a, b) => b.totalCalls - a.totalCalls);
  const agentPerformance: AgentPerformanceStat[] = SPECIALIZED_AGENTS.map((agent) => {
    const acc = agentAccum.get(agent.id)!;
    const totalDone = acc.completed + acc.failed;
    return {
      agentId: agent.id,
      agentName: agent.name,
      stepsCompleted: acc.completed,
      stepsFailed: acc.failed,
      stepsPending: acc.pending,
      successRate: totalDone > 0 ? Math.round((acc.completed / totalDone) * 100) : 100,
      avgDurationMs:
        acc.timedCount > 0 ? Math.round(acc.totalDurationMs / acc.timedCount) : 0,
    };
  });

  return { counts, toolUsage, agentPerformance };
}
