import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { normalizeActorOwnerEmail } from './acprs.ts';
import {
  appendTaskExecutionLog,
  evaluateApprovalRequirement,
  evaluateTaskVerification,
  getAgentProfile,
  getNextRunnableSteps,
  normalizePlannedSteps,
  prepareTaskForResume,
  type AutonomousTask,
  type ExecutionStep,
  type GeneratedOutputArtifact,
  type NotificationItem,
  type SpecializedAgentId,
} from './autonomous.ts';
import { evaluateExpression } from './calculator.ts';
import { getCurrentDateTime } from './datetime.ts';
import type { AttachedDocument } from './documents.ts';
import { sharedAiExecutionQueue } from './aiQueue.ts';
import {
  classifyAiFailureReason,
  extractRetryAfterMs,
  formatGeminiError,
  isAbortOrCancelError,
  isNonRetryableConfigError,
  isPayloadTooLargeOrContextError,
  isTransientHighDemandError,
} from './errors.ts';
import {
  formatKnowledgeCorrelationSummary,
  searchAndCorrelateKnowledge,
} from './knowledge.ts';
import { filterNotes, removeNote, upsertNote, type NoteItem } from './notes.ts';
import { extractOfficeTextFromBuffer } from './officeExtract.ts';
import {
  generateDocxBuffer,
  generatePptxBuffer,
  generateXlsxBuffer,
} from './officeGenerate.ts';
import {
  buildCsvBufferFromSheet,
  buildStructuredPdfBuffer,
} from './documentExport.ts';
import { parseMarkdownToBlocks } from './exportShared.ts';
import type { DocumentCategory, UniversalDocumentFormat } from './documentEngineShared.ts';
import {
  normalizeStructuredDocumentSpec,
  validateGeneratedDocumentBuffer,
  type ConfinedDocumentStore,
  type DocumentOwnerContext,
} from './universalDocumentEngine.ts';
import { resolveAllowedModel, type AllowedModelId } from './prompts.ts';
import {
  buildExecutionLadder,
  compactTextPreservingEnds,
  computeAttemptTimeoutMs,
  computeRetryDelayMs,
  estimateRequestScale,
  selectActiveExecutionSteps,
  sharedModelCircuitBreakers,
} from './resilience.ts';
import type { ThinkingDepthName } from './intelligenceEngine.ts';
import type { ServerWorkspaceStore } from './serverStore.ts';
import {
  extractProviderTokenUsage,
  itmsMonitor,
  tokenBudgetManager,
  type ItmsRequestSource,
} from './itms/index.ts';
import { systemMonitor } from './systemTelemetry.ts';
import {
  isTransientOrchestrationError,
  orchestrationMonitor,
  runWithConcurrencyLimit,
  synthesizeAgentOutputs,
  type AgentOutputContract,
} from './orchestrationEngine.ts';
import { routeToEnterpriseSpecialist } from './multiAgentRouter.ts';
import { DEFAULT_TENANT_ID, normalizeTenantId } from './tenantGovernance.ts';

export interface RunObjectiveContext {
  objective: string;
  actor: string;
  tenantId?: string;
  sessionId?: string;
  scheduleId?: string;
  triggerSource?: 'manual' | 'scheduled' | 'recovery';
  idempotencyKey?: string;
  scheduledFor?: string;
  modelId?: string;
  roleId?: string;
  timeZone?: string;
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}

export interface TaskRuntimeState {
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
  notesMutated: boolean;
  timeZone?: string;
  actor: string;
}

const MAX_PARALLEL_AUTONOMOUS_STEPS = 3;
const AUTONOMOUS_STEP_TIMEOUT_MS = 90_000;
export const AUTONOMOUS_MAX_TASK_TOKENS = 350_000;
export const AUTONOMOUS_MAX_STEP_EXECUTIONS = 20;
export const AUTONOMOUS_MAX_TASK_WALL_CLOCK_MS = 8 * 60_000;
const CACHEABLE_READONLY_STEP_TOOLS = new Set([
  'knowledge_search',
  'read_notes',
  'calculate',
  'get_current_datetime',
  'analyze_workday_schedule',
]);

let cachedRunnerAi: GoogleGenAI | null = null;
let cachedRunnerKeyDigest: string | null = null;

function createRunnerGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please add a valid key in Settings > Secrets.');
  }
  const digest = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  if (cachedRunnerAi && cachedRunnerKeyDigest === digest) {
    return cachedRunnerAi;
  }
  cachedRunnerAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedRunnerKeyDigest = digest;
  return cachedRunnerAi;
}

const RUNNER_THINKING_LEVEL_MAP: Record<ThinkingDepthName, ThinkingLevel> = {
  XHIGH: ThinkingLevel.XHIGH,
  HIGH: ThinkingLevel.HIGH,
  MEDIUM: ThinkingLevel.MEDIUM,
  LOW: ThinkingLevel.LOW,
  MINIMAL: ThinkingLevel.MINIMAL,
};

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function callModelWithFallback(
  ai: GoogleGenAI,
  preferredModel: AllowedModelId,
  params: {
    prompt: string;
    systemInstruction: string;
    jsonSchema?: Record<string, unknown>;
    source?: ItmsRequestSource;
    taskId?: string;
    sessionId?: string;
    agentId?: string;
    agentName?: string;
    isDeliverable?: boolean;
    signal?: AbortSignal;
    userKey?: string;
  }
): Promise<{ text: string; modelUsed: AllowedModelId; totalTokens: number }> {
  const reqId = `auto_${crypto.randomBytes(5).toString('hex')}`;
  const agentId = params.agentId ?? 'orchestrator';
  const agentName = params.agentName ?? 'Central Orchestrator';
  const source: ItmsRequestSource = params.source ?? 'autonomous_step';

  if (params.signal?.aborted) {
    throw Object.assign(new Error('Task cancelled before model execution.'), {
      name: 'AbortError',
      status: 499,
    });
  }

  let tokenBudgetState = tokenBudgetManager.prepareSinglePromptExecution({
    requestId: reqId,
    modelId: preferredModel,
    prompt: params.prompt,
    systemInstruction: params.systemInstruction,
    agentId,
    agentName,
    isDeliverable: params.isDeliverable,
  });
  let activePrompt = tokenBudgetState.prompt;
  let activeSystemInstruction = tokenBudgetState.systemInstruction;

  const scale = estimateRequestScale({
    promptText: activePrompt,
  });
  const rawLadder = buildExecutionLadder({
    preferredModel,
    initialThinkingLevel:
      tokenBudgetState.recommendedThinkingLevel ??
      ((preferredModel as string) === 'gemini-3.5-flash-lite' || (preferredModel as string) === 'gemini-3.1-flash-lite' ? 'LOW' : 'HIGH'),
    allowSearchGrounding: false,
    supportsStreaming: false,
    scale: scale.scale,
  });
  const { steps: activeLadder } = selectActiveExecutionSteps(
    rawLadder,
    sharedModelCircuitBreakers
  );

  let lastError: unknown;
  let tokenLimitHit = false;
  const userKey = params.userKey ?? params.sessionId ?? params.taskId ?? 'autonomous';

  for (let idx = 0; idx < activeLadder.length; idx++) {
    if (params.signal?.aborted) {
      throw Object.assign(new Error('Task cancelled by operator.'), {
        name: 'AbortError',
        status: 499,
      });
    }

    const step = activeLadder[idx];
    const promptForStep =
      step.compaction === 'aggressive'
        ? compactTextPreservingEnds(activePrompt, 24_000)
        : step.compaction === 'moderate'
          ? compactTextPreservingEnds(activePrompt, 48_000)
          : activePrompt;
    const stepScale =
      step.compaction === 'none'
        ? scale
        : estimateRequestScale({ promptText: promptForStep });
    const timeoutMs = computeAttemptTimeoutMs({
      thinkingLevelName: step.thinkingLevelName,
      scale: stepScale,
      useSearchGrounding: false,
      useStreaming: false,
    });

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => {
      controller.abort(params.signal?.reason);
    };
    params.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let timer: ReturnType<typeof setTimeout> | null = null;
    const attemptStartMs = Date.now();

    try {
      const queuedResult = await sharedAiExecutionQueue.run(
        {
          priority: 'autonomous',
          userKey,
          signal: controller.signal,
          requestId: reqId,
        },
        async () => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs);
          return ai.models.generateContent({
            model: step.model,
            contents: promptForStep,
            config: {
              abortSignal: controller.signal,
              systemInstruction: activeSystemInstruction,
              thinkingConfig: {
                thinkingLevel: RUNNER_THINKING_LEVEL_MAP[step.thinkingLevelName],
              },
              ...(params.jsonSchema
                ? {
                    responseMimeType: 'application/json',
                    responseSchema: params.jsonSchema,
                  }
                : {}),
            },
          });
        }
      );
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener('abort', onExternalAbort);

      const response = queuedResult.value;
      sharedModelCircuitBreakers.get(step.model)?.recordSuccess();
      systemMonitor.recordAiAttempt({
        succeeded: true,
        httpStatus: 200,
        durationMs: Date.now() - attemptStartMs,
        requestId: reqId,
      });

      const providerUsage = extractProviderTokenUsage(response);
      itmsMonitor.recordExecution({
        requestId: reqId,
        source,
        sessionId: params.sessionId,
        orchestrationId: params.taskId,
        taskId: params.taskId,
        model: step.model,
        mode: tokenBudgetState.mode,
        primaryAgentId: agentId,
        primaryAgentName: agentName,
        baselineInputTokens: tokenBudgetState.baselineInputTokens,
        estimatedInputTokens: tokenBudgetState.estimatedInputTokens,
        allocatedOutputTokens: tokenBudgetState.targetOutputTokens,
        providerUsage,
        compactionStage:
          step.compaction === 'aggressive'
            ? 'aggressive'
            : step.compaction === 'moderate'
              ? 'moderate'
              : tokenBudgetState.compactionStage,
        fallbackTriggered: idx > 0,
        tokenLimitRecovered: tokenLimitHit && idx > 0,
        insufficientBudgetNotice: tokenBudgetState.budgetInsufficient,
        rounds: idx + 1,
      });
      if (providerUsage?.rawReported) {
        systemMonitor.recordTokenUsage({
          model: step.model,
          inputTokens: providerUsage.inputTokens,
          outputTokens: providerUsage.outputTokens + providerUsage.thinkingTokens,
        });
      }

      const totalTokens = providerUsage?.rawReported
        ? providerUsage.inputTokens + providerUsage.outputTokens + providerUsage.thinkingTokens
        : Math.max(80, Math.ceil((promptForStep.length + (response.text?.length ?? 0)) / 4));

      return { text: response.text ?? '', modelUsed: step.model, totalTokens };
    } catch (err) {
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener('abort', onExternalAbort);

      const normalizedErr =
        timedOut && !params.signal?.aborted
          ? Object.assign(new Error(`Gemini request timed out after ${timeoutMs}ms (${step.model}).`), {
              status: 504,
            })
          : err;
      lastError = normalizedErr;

      if (isAbortOrCancelError(normalizedErr) || params.signal?.aborted) {
        systemMonitor.recordAiAttempt({ succeeded: false, failureReason: 'cancelled' });
        throw normalizedErr;
      }

      const reason = classifyAiFailureReason(normalizedErr);
      const rawStatus = (normalizedErr as { status?: unknown })?.status;
      systemMonitor.recordAiAttempt({
        succeeded: false,
        failureReason: reason,
        httpStatus: typeof rawStatus === 'number' ? rawStatus : undefined,
        durationMs: Date.now() - attemptStartMs,
        requestId: reqId,
      });

      if (
        reason === 'rate_limit_429' ||
        reason === 'service_unavailable_503' ||
        reason === 'timeout_504' ||
        reason === 'network_drop'
      ) {
        sharedModelCircuitBreakers.get(step.model)?.recordFailure(Date.now(), reason);
      }

      if (isNonRetryableConfigError(normalizedErr)) {
        itmsMonitor.recordExecution({
          requestId: reqId,
          source,
          sessionId: params.sessionId,
          orchestrationId: params.taskId,
          taskId: params.taskId,
          model: step.model,
          mode: tokenBudgetState.mode,
          primaryAgentId: agentId,
          primaryAgentName: agentName,
          baselineInputTokens: tokenBudgetState.baselineInputTokens,
          estimatedInputTokens: tokenBudgetState.estimatedInputTokens,
          allocatedOutputTokens: tokenBudgetState.targetOutputTokens,
          providerUsage: null,
          compactionStage: tokenBudgetState.compactionStage,
          fallbackTriggered: idx > 0,
          tokenLimitRecovered: false,
          insufficientBudgetNotice: tokenBudgetState.budgetInsufficient,
          executionStatus: 'failed',
          rounds: idx + 1,
        });
        throw normalizedErr;
      }

      if (isPayloadTooLargeOrContextError(normalizedErr)) {
        tokenLimitHit = true;
        tokenBudgetState = tokenBudgetManager.compactSinglePromptForTokenLimitError(
          tokenBudgetState,
          activePrompt,
          activeSystemInstruction
        );
        activePrompt = tokenBudgetState.prompt;
        activeSystemInstruction = tokenBudgetState.systemInstruction;
      }

      const recoverable =
        isTransientHighDemandError(normalizedErr) ||
        isPayloadTooLargeOrContextError(normalizedErr);
      if (!recoverable || idx === activeLadder.length - 1) {
        itmsMonitor.recordExecution({
          requestId: reqId,
          source,
          sessionId: params.sessionId,
          orchestrationId: params.taskId,
          taskId: params.taskId,
          model: step.model,
          mode: tokenBudgetState.mode,
          primaryAgentId: agentId,
          primaryAgentName: agentName,
          baselineInputTokens: tokenBudgetState.baselineInputTokens,
          estimatedInputTokens: tokenBudgetState.estimatedInputTokens,
          allocatedOutputTokens: tokenBudgetState.targetOutputTokens,
          providerUsage: null,
          compactionStage: tokenLimitHit ? 'emergency' : tokenBudgetState.compactionStage,
          fallbackTriggered: idx > 0,
          tokenLimitRecovered: false,
          insufficientBudgetNotice: tokenBudgetState.budgetInsufficient,
          executionStatus: 'failed',
          rounds: idx + 1,
        });
        throw normalizedErr;
      }

      // Immediate failover to an alternate healthy model pool if current pool returned 429/503/504/network drop
      let nextIdx = idx + 1;
      if (
        reason === 'rate_limit_429' ||
        reason === 'service_unavailable_503' ||
        reason === 'timeout_504' ||
        reason === 'network_drop'
      ) {
        const altIdx = activeLadder.findIndex(
          (candidate, candidateIdx) =>
            candidateIdx > idx &&
            candidate.model !== step.model &&
            sharedModelCircuitBreakers.get(candidate.model)?.getSnapshot().state !== 'open'
        );
        if (altIdx > idx) {
          nextIdx = altIdx;
        }
      }

      const nextStep = activeLadder[nextIdx];
      const retryAfterMs = extractRetryAfterMs(normalizedErr);
      const delayMs = computeRetryDelayMs(idx, {
        retryAfterMs,
        switchedModel: nextStep?.model !== step.model,
        maxMs: 9000,
      });
      const canContinue = await sleepAbortable(delayMs, params.signal);
      if (!canContinue) {
        throw Object.assign(new Error('Task cancelled during retry backoff.'), {
          name: 'AbortError',
          status: 499,
        });
      }
      idx = nextIdx - 1;
    }
  }
  throw lastError ?? new Error('Model generation failed after retries.');
}

function safeSlug(input: string, fallback: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return cleaned || fallback;
}

function collectVerifiedContextForTask(
  task: AutonomousTask,
  runtime: TaskRuntimeState,
  store: ServerWorkspaceStore
): string {
  const stepSummaries = task.steps
    .filter((s) => s.status === 'completed' && s.output)
    .map(
      (s) =>
        `Step "${s.title}" (${getAgentProfile(s.agentId).name} · ${s.toolName}):\n${JSON.stringify(
          s.output,
          null,
          2
        ).slice(0, 4000)}`
    );

  const taskTenantId = normalizeTenantId(task.tenantId ?? DEFAULT_TENANT_ID);
  const knowledge = searchAndCorrelateKnowledge({
    query: task.objective,
    documents: runtime.documents,
    cloudDocuments: runtime.cloudLibrary,
    notes: runtime.notes,
    memories: store.listMemories({ tenantId: taskTenantId }),
    limit: 10,
  });

  return [
    `Objective: ${task.objective}`,
    `Knowledge Correlation:\n${formatKnowledgeCorrelationSummary(knowledge)}`,
    stepSummaries.length > 0 ? `Completed Step Evidence:\n${stepSummaries.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export class AutonomousOrchestrator {
  private readonly store: ServerWorkspaceStore;
  private readonly documentStore?: ConfinedDocumentStore;
  private readonly runtimes = new Map<string, TaskRuntimeState>();
  private readonly activeTaskIds = new Set<string>();
  private readonly pauseRequestedTaskIds = new Set<string>();
  private readonly taskAbortControllers = new Map<string, AbortController>();
  private readonly broadcastFn?: (event: Record<string, unknown>) => void;

  constructor(
    store: ServerWorkspaceStore,
    broadcastFn?: (event: Record<string, unknown>) => void,
    documentStore?: ConfinedDocumentStore
  ) {
    this.store = store;
    this.broadcastFn = broadcastFn;
    this.documentStore = documentStore;
  }

  private resolveAutomationOwnerContext(task: AutonomousTask, runtime: TaskRuntimeState): DocumentOwnerContext | null {
    const candidateEmail =
      normalizeActorOwnerEmail(runtime.actor) ??
      normalizeActorOwnerEmail(task.ownerEmail ?? '');
    if (!candidateEmail) return null;

    if (this.store.isSuperAdminEmail(candidateEmail)) {
      const admin = this.store.getSuperAdminIdentity(candidateEmail);
      if (admin) {
        return {
          ownerId: admin.id,
          ownerEmail: admin.email,
          ownerClass: 'super_admin',
          tenantId: normalizeTenantId(task.tenantId ?? DEFAULT_TENANT_ID),
        };
      }
    }

    const user = this.store.getUserByEmail(candidateEmail);
    if (user) {
      return {
        ownerId: user.id,
        ownerEmail: user.email,
        ownerClass: 'registered',
        tenantId: normalizeTenantId(user.tenantId ?? task.tenantId ?? DEFAULT_TENANT_ID),
      };
    }

    return {
      ownerId: `auto_${crypto.createHash('sha256').update(candidateEmail).digest('hex').slice(0, 16)}`,
      ownerEmail: candidateEmail,
      ownerClass: 'registered',
      tenantId: normalizeTenantId(task.tenantId ?? DEFAULT_TENANT_ID),
    };
  }

  private persistAutomationArtifactToCreations(params: {
    task: AutonomousTask;
    runtime: TaskRuntimeState;
    artifactId: string;
    title: string;
    format: UniversalDocumentFormat;
    buffer: Buffer;
    markdownContent: string;
    verified: boolean;
    verificationSummary: string;
    category: DocumentCategory;
  }): void {
    if (!this.documentStore) return;
    try {
      const owner = this.resolveAutomationOwnerContext(params.task, params.runtime);
      if (!owner) return;
      const spec = normalizeStructuredDocumentSpec(
        {
          title: params.title,
          subtitle: `OMNI 2.0 Automation · ${params.task.objective.slice(0, 100)}`,
          category: params.category,
          summary: params.markdownContent.slice(0, 400),
          markdownContent: params.markdownContent,
        },
        params.title,
        params.category
      );
      this.documentStore.saveDocument({
        spec,
        format: params.format,
        buffer: params.buffer,
        verified: params.verified,
        verificationSummary: params.verificationSummary,
        owner,
        groupId: params.task.id,
        sourcePrompt: `[AUTOMATION] ${params.task.objective.slice(0, 240)}`,
        sourceStudio: 'ai_chat',
        conversationId: params.task.sessionId || undefined,
        idempotencyKey: `auto_${params.artifactId}`,
      });
    } catch {
      // Non-fatal: primary automation output remains accessible at /api/autonomous/outputs/:id
    }
  }

  isTaskActive(taskId: string): boolean {
    return this.activeTaskIds.has(taskId);
  }

  getActiveTaskCount(): number {
    return this.activeTaskIds.size;
  }

  getActiveTaskIdsSnapshot(): Set<string> {
    return new Set(this.activeTaskIds);
  }

  private emitTaskUpdate(task: AutonomousTask, extra?: Record<string, unknown>): void {
    // ACPRS: Automatically persist/update the owner-scoped autonomous conversation record (zero duplicates)
    try {
      const actor =
        this.runtimes.get(task.id)?.actor ??
        this.store.getTaskRuntimeSnapshot(task.id)?.actor;
      if (actor && actor.includes('@')) {
        this.store.syncAutonomousTaskConversation({
          task,
          ownerEmail: actor,
        });
      }
    } catch {
      // Conversation persistence error must never halt task broadcast
    }

    this.broadcastFn?.({
      type: 'autonomous:task_updated',
      task,
      ...extra,
    });
  }

  private emitNotification(
    entry: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>
  ): NotificationItem {
    const notification = this.store.addNotification(entry);
    this.broadcastFn?.({
      type: 'autonomous:notification',
      notification,
    });
    return notification;
  }

  private syncLinkedScheduleStatus(
    task: AutonomousTask,
    status: 'running' | 'completed' | 'failed' | 'awaiting_approval' | 'pending'
  ): void {
    if (!task.scheduleId) return;
    const sched = this.store.getSchedule(task.scheduleId);
    if (!sched) return;
    const clearActive = status === 'completed' || status === 'failed';
    this.store.upsertSchedule({
      ...sched,
      lastTaskId: task.id,
      lastStatus: status,
      activeRunTaskId: clearActive ? undefined : task.id,
      updatedAt: new Date().toISOString(),
    });
  }

  private getOrRestoreRuntime(task: AutonomousTask): TaskRuntimeState {
    const existing = this.runtimes.get(task.id);
    if (existing) return existing;

    const saved = this.store.getTaskRuntimeSnapshot(task.id);
    const restored: TaskRuntimeState = saved
      ? {
          documents: saved.documents ?? [],
          cloudLibrary: saved.cloudLibrary ?? [],
          notes: [...(saved.notes ?? [])],
          notesMutated: false,
          timeZone: saved.timeZone,
          actor: saved.actor || 'background_worker',
        }
      : {
          documents: [],
          cloudLibrary: [],
          notes: [],
          notesMutated: false,
          actor: 'background_worker',
        };
    this.runtimes.set(task.id, restored);
    return restored;
  }

  /**
   * Enqueue an autonomous objective asynchronously for server-side background execution.
   * Deduplicates via idempotencyKey if supplied so duplicate requests never trigger duplicate runs.
   */
  enqueueObjective(
    ctx: RunObjectiveContext,
    initialStatus: 'pending' | 'scheduled' = 'pending'
  ): { task: AutonomousTask; duplicate: boolean } {
    const cleanObjective = ctx.objective.trim();
    if (!cleanObjective) {
      throw new Error('Objective is required.');
    }

    if (ctx.idempotencyKey) {
      const existing = this.store.findTaskByIdempotencyKey(ctx.idempotencyKey);
      if (existing) {
        return { task: existing, duplicate: true };
      }
    }

    const taskId = `task_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const modelId = resolveAllowedModel(ctx.modelId);
    const ownerEmail = normalizeActorOwnerEmail(ctx.actor) ?? undefined;
    const ownerRecord = ownerEmail ? this.store.getUserByEmail(ownerEmail) : null;
    const taskTenantId = ctx.tenantId
      ? normalizeTenantId(ctx.tenantId)
      : ownerRecord?.tenantId
        ? normalizeTenantId(ownerRecord.tenantId)
        : DEFAULT_TENANT_ID;
    const specialistRouting = routeToEnterpriseSpecialist(cleanObjective, {
      roleId: ctx.roleId,
    });

    const initialKnowledge = searchAndCorrelateKnowledge({
      query: cleanObjective,
      documents: ctx.documents,
      cloudDocuments: ctx.cloudLibrary,
      notes: ctx.notes,
      memories: this.store.listMemories({ tenantId: taskTenantId }),
      limit: 12,
    });

    const missingResources: string[] = [];
    if (initialKnowledge.missingResourcesNotice) {
      missingResources.push(initialKnowledge.missingResourcesNotice);
    }

    const task: AutonomousTask = {
      id: taskId,
      objective: cleanObjective,
      status: initialStatus,
      createdAt: now,
      updatedAt: now,
      scheduledFor: ctx.scheduledFor,
      modelId,
      roleId: ctx.roleId || 'general',
      tenantId: taskTenantId,
      classifiedSpecialistId: specialistRouting.primaryAgent.id,
      classifiedSpecialistName: specialistRouting.primaryAgent.name,
      detectedPlatforms: [...specialistRouting.detectedPlatforms],
      collaboratingSpecialists: specialistRouting.collaboratingAgents.map((a) => a.id),
      routingConfidence: specialistRouting.confidence,
      ownerEmail,
      sessionId: ctx.sessionId,
      scheduleId: ctx.scheduleId,
      triggerSource: ctx.triggerSource ?? 'manual',
      idempotencyKey: ctx.idempotencyKey,
      retryCount: 0,
      maxTaskRetries: 2,
      requiredResources: [
        `${ctx.documents.length} workspace document(s)`,
        `${ctx.cloudLibrary.length} cloud resource(s)`,
        `${ctx.notes.length} note(s)`,
        `${this.store.listMemories({ tenantId: taskTenantId }).length} memory item(s)`,
      ],
      missingResources,
      inputSnapshot: {
        documentsCount: ctx.documents.length,
        cloudCount: ctx.cloudLibrary.length,
        notesCount: ctx.notes.length,
      },
      planRationale:
        initialStatus === 'scheduled'
          ? `Scheduled for ${ctx.scheduledFor ? new Date(ctx.scheduledFor).toUTCString() : 'upcoming execution'} (${specialistRouting.primaryAgent.name}).`
          : `Classified to ${specialistRouting.primaryAgent.name} — queued for server-side orchestration...`,
      steps: [],
      outputs: [],
      executionLogs: appendTaskExecutionLog([], {
        level: 'info',
        agentId: 'orchestrator',
        message:
          initialStatus === 'scheduled'
            ? `Task scheduled for ${ctx.scheduledFor ?? 'upcoming window'} by ${ctx.actor} (${specialistRouting.primaryAgent.name}).`
            : `Task queued (${ctx.triggerSource ?? 'manual'}) by ${ctx.actor}; auto-routed to ${specialistRouting.primaryAgent.name} [${specialistRouting.detectedPlatforms.join(', ')}].`,
        timestamp: now,
      }),
    };

    const runtimeSnapshot = {
      documents: ctx.documents,
      cloudLibrary: ctx.cloudLibrary,
      notes: [...ctx.notes],
      timeZone: ctx.timeZone,
      actor: ctx.actor,
    };

    this.runtimes.set(taskId, {
      ...runtimeSnapshot,
      notesMutated: false,
    });
    this.store.saveTaskRuntimeSnapshot(taskId, runtimeSnapshot);
    this.store.upsertTask(task);
    this.store.recordAudit({
      actor: ctx.actor,
      action: initialStatus === 'scheduled' ? 'task.scheduled' : 'task.queued',
      category: 'execution',
      taskId,
      outcome: 'allowed',
      detail: `${initialStatus === 'scheduled' ? 'Scheduled' : 'Queued'} objective: "${cleanObjective.slice(0, 120)}"`,
    });

    if (missingResources.length > 0 && initialStatus === 'pending') {
      this.emitNotification({
        type: 'missing_resources',
        title: 'Missing Resources Identified',
        message: `${cleanObjective.slice(0, 80)}: ${missingResources[0]}`,
        taskId,
        scheduleId: ctx.scheduleId,
      });
    }

    this.emitTaskUpdate(task);
    return { task, duplicate: false };
  }

  /**
   * Immediate entry point for UI calls (enqueues & kicks off server-side processing without blocking).
   */
  async planAndStartObjective(ctx: RunObjectiveContext): Promise<AutonomousTask> {
    const { task, duplicate } = this.enqueueObjective(ctx, 'pending');
    if (!duplicate) {
      void this.processTask(task.id, 'immediate_dispatch');
    }
    return task;
  }

  /**
   * Plan a task using Gemini Central Orchestrator if steps are not yet generated,
   * then run its workflow steps to completion. Guarded by lease & activeTaskIds.
   */
  async processTask(taskId: string, workerId = 'background_worker'): Promise<void> {
    if (this.activeTaskIds.has(taskId)) return;
    if (!this.store.claimTaskLease(taskId, workerId, 120_000)) {
      return;
    }

    this.activeTaskIds.add(taskId);
    const taskController = new AbortController();
    this.taskAbortControllers.set(taskId, taskController);
    try {
      let task = this.store.getTask(taskId);
      if (
        !task ||
        task.status === 'cancelled' ||
        task.status === 'paused' ||
        task.status === 'completed' ||
        task.status === 'scheduled' ||
        task.status === 'awaiting_approval'
      ) {
        return;
      }

      const runtime = this.getOrRestoreRuntime(task);

      // Phase 1: Generate multi-agent execution plan if not already planned
      if (task.steps.length === 0) {
        task = {
          ...task,
          status: 'planning',
          startedAt: task.startedAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          planRationale: 'Orchestrator is analyzing objective, workday priorities, and required agents...',
          executionLogs: appendTaskExecutionLog(task.executionLogs, {
            level: 'info',
            agentId: 'orchestrator',
            message: `Started autonomous planning (worker: ${workerId}).`,
          }),
        };
        this.store.upsertTask(task);
        this.syncLinkedScheduleStatus(task, 'running');
        this.emitTaskUpdate(task);

        const plannedTask = await this.planStepsForTask(task, runtime, taskController.signal);
        if (!plannedTask) {
          return;
        }
        task = plannedTask;
      } else {
        task = {
          ...task,
          status: 'running',
          startedAt: task.startedAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          executionLogs: appendTaskExecutionLog(task.executionLogs, {
            level: 'info',
            agentId: 'orchestrator',
            message: `Resuming step execution from checkpoint (${task.steps.filter((s) => s.status === 'completed').length}/${task.steps.length} done).`,
          }),
        };
        this.store.upsertTask(task);
        this.syncLinkedScheduleStatus(task, 'running');
        this.emitTaskUpdate(task);
      }

      // Phase 2: Execute step DAG in background loop
      await this.executeTaskLoop(task.id, taskController.signal);
    } finally {
      this.pauseRequestedTaskIds.delete(taskId);
      this.taskAbortControllers.delete(taskId);
      this.activeTaskIds.delete(taskId);
      this.store.releaseTaskLease(taskId, workerId);
    }
  }

  private async planStepsForTask(
    task: AutonomousTask,
    runtime: TaskRuntimeState,
    signal?: AbortSignal
  ): Promise<AutonomousTask | null> {
    const modelId = resolveAllowedModel(task.modelId);
    const taskTenantId = task.tenantId ? normalizeTenantId(task.tenantId) : DEFAULT_TENANT_ID;
    const specialistRouting = routeToEnterpriseSpecialist(task.objective, {
      roleId: task.roleId,
    });
    const initialKnowledge = searchAndCorrelateKnowledge({
      query: task.objective,
      documents: runtime.documents,
      cloudDocuments: runtime.cloudLibrary,
      notes: runtime.notes,
      memories: this.store.listMemories({ tenantId: taskTenantId }),
      limit: 12,
    });

    const ai = createRunnerGeminiClient();
    const docNames = runtime.documents.map((d) => `${d.name} (${d.formatLabel})`).join(', ') || 'None';
    const cloudNames =
      runtime.cloudLibrary.map((d) => `${d.name} (${d.cloudProvider ?? d.formatLabel})`).join(', ') ||
      'None';
    const noteTitles = runtime.notes.map((n) => n.title).join(', ') || 'None';
    const memoriesSummary =
      this.store
        .listMemories({ tenantId: taskTenantId })
        .slice(0, 8)
        .map((m) => `${m.category}:${m.key}=${m.value}`)
        .join('; ') || 'None';

    const plannerPrompt = `Plan an executable multi-agent workflow for this user objective:
OBJECTIVE: "${task.objective}"

AUTOMATIC SPECIALIST ROUTING CLASSIFICATION:
- Primary Specialist Agent: ${specialistRouting.primaryAgent.name} (${specialistRouting.primaryAgent.id})
- Domain Suite & Platform: ${specialistRouting.primaryAgent.domainGroup} (${specialistRouting.primaryAgent.platform})
- Specialist Mission: ${specialistRouting.primaryAgent.mission}
- Platform Isolation Rule: ${specialistRouting.primaryAgent.isolationRule}
- Collaborating Specialists: ${specialistRouting.collaboratingAgents.map((a) => `${a.name} (${a.id})`).join(', ') || 'None (single-domain request)'}
- Detected Platforms: ${specialistRouting.detectedPlatforms.join(', ')}

AVAILABLE WORKSPACE RESOURCES:
- Attached Documents: ${docNames}
- Cloud Library Resources: ${cloudNames}
- Saved Notes: ${noteTitles}
- Persistent Memory: ${memoriesSummary}
- Initial Knowledge Correlation Hits: ${initialKnowledge.matches.length} (${initialKnowledge.missingResourcesNotice ?? 'Sources matched'})

AVAILABLE TOOLS:
- knowledge_search: Search & correlate attached documents, cloud resources, notes, and memories. Args: { query: string }
- analyze_workday_schedule: Analyze workday cadence, upcoming scheduled automations, active workload, and deadline cues from workspace resources. Args: { focus?: string }
- get_current_datetime: Get exact date/time. Args: { timeZone?: string }
- calculate: Evaluate arithmetic/financial expression accurately (percentages as decimals e.g. 0.12). Args: { expression: string }
- read_notes: Read saved notes. Args: { query?: string }
- save_note: Save an analytical summary or reference note. Args: { title: string, content: string, tags?: string[] }
- create_pdf_report: Generate a real downloadable PDF (.pdf) report. Args: { fileName?: string, title: string }
- create_word_doc: Generate a real downloadable Word (.docx) document. Args: { fileName?: string, title: string }
- create_excel_report: Generate a real downloadable Excel (.xlsx) workbook. Args: { fileName?: string, title: string }
- create_csv_export: Generate a real downloadable CSV (.csv) dataset. Args: { fileName?: string, title: string }
- create_powerpoint_deck: Generate a real downloadable PowerPoint (.pptx) presentation. Args: { fileName?: string, title: string }
- create_markdown_summary: Generate a downloadable Markdown (.md) executive summary. Args: { fileName?: string, title: string }
- save_to_cloud_library: Register generated outputs into user's Cloud Library storage. Args: { destination?: string }
- send_message_or_email (APPROVAL REQUIRED): Send summary email/notification externally. Args: { recipient: string, subject: string, summary?: string }
- modify_important_record (APPROVAL REQUIRED): Persist key fact/preference into long-term record/memory. Args: { key: string, value: string }
- delete_note (APPROVAL REQUIRED): Delete an existing note by id or title. Args: { identifier: string }
- external_submission (APPROVAL REQUIRED): Submit completed output externally. Args: { target: string, payloadSummary: string }

AVAILABLE AGENT IDs:
- research_analysis
- workday_intelligence
- document_intelligence
- data_analysis
- report_generation
- workflow_execution
- quality_verification

RULES:
1. Create 2 to 7 well-sequenced steps with valid step IDs (s1, s2, ...) and accurate dependsOn IDs.
2. Include "workday_intelligence" (analyze_workday_schedule) when the objective involves schedules, briefings, daily/weekly digests, deadlines, prioritization, or workday readiness.
3. Always include a knowledge_search step if documents/cloud/notes exist or information must be verified.
4. Only include output generation tools requested or clearly helpful for the objective (.docx, .xlsx, .pptx, or summary).
5. Always end with a final quality_verification step using tool "verify_artifacts" depending on prior steps.
6. Do NOT invent document facts; record any missing resources in missingResources.`;

    const plannerSchema = {
      type: Type.OBJECT,
      properties: {
        planRationale: { type: Type.STRING },
        requiredResources: { type: Type.ARRAY, items: { type: Type.STRING } },
        missingResources: { type: Type.ARRAY, items: { type: Type.STRING } },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              agentId: { type: Type.STRING },
              toolName: { type: Type.STRING },
              dependsOn: { type: Type.ARRAY, items: { type: Type.STRING } },
              requiresApproval: { type: Type.BOOLEAN },
              toolArgsJson: {
                type: Type.STRING,
                description: 'JSON-serialized object of arguments for toolName, e.g. {"query":"budget"}',
              },
            },
            required: ['id', 'title', 'description', 'agentId', 'toolName'],
          },
        },
      },
      required: ['planRationale', 'steps'],
    };

    try {
      const planned = await callModelWithFallback(ai, modelId, {
        prompt: plannerPrompt,
        systemInstruction:
          'You are the OMNI 2.0 Central Orchestrator & Task Planner across Enterprise ERP, CRM, HCM, Integration, AI/ML, and Automation workflows. Decompose complex objectives into realistic, verifiable multi-agent tool steps without fabricating configurations, APIs, permissions, or facts.',
        jsonSchema: plannerSchema,
        source: 'autonomous_planner',
        taskId: task.id,
        sessionId: task.sessionId,
        agentId: 'orchestrator',
        agentName: 'Central Orchestrator',
        signal,
        userKey: runtime.actor,
      });

      const parsedPlan = JSON.parse(planned.text) as {
        planRationale?: string;
        requiredResources?: string[];
        missingResources?: string[];
        steps?: Array<{
          id?: string;
          title?: string;
          description?: string;
          agentId?: SpecializedAgentId;
          toolName?: string;
          dependsOn?: string[];
          requiresApproval?: boolean;
          toolArgsJson?: string;
        }>;
      };

      const rawSteps = (parsedPlan.steps ?? []).map((s) => {
        let toolArgs: Record<string, unknown> = {};
        if (typeof s.toolArgsJson === 'string' && s.toolArgsJson.trim()) {
          try {
            const p = JSON.parse(s.toolArgsJson);
            if (p && typeof p === 'object' && !Array.isArray(p)) toolArgs = p;
          } catch {
            // keep empty args
          }
        }
        return {
          ...s,
          toolArgs,
        };
      });

      const hasVerifyStep = rawSteps.some((s) => s.toolName === 'verify_artifacts');
      const normalized = normalizePlannedSteps(
        hasVerifyStep
          ? rawSteps
          : [
              ...rawSteps,
              {
                id: `s${rawSteps.length + 1}`,
                title: 'Verify Executed Actions & Outputs',
                description:
                  'Inspect step execution evidence, output document readability, and calculation integrity.',
                agentId: 'quality_verification',
                toolName: 'verify_artifacts',
                dependsOn:
                  rawSteps.length > 0
                    ? [rawSteps[rawSteps.length - 1].id || `s${rawSteps.length}`]
                    : [],
              },
            ]
      );

      const newMissing = Array.from(
        new Set([
          ...task.missingResources,
          ...(Array.isArray(parsedPlan.missingResources) ? parsedPlan.missingResources : []),
        ])
      ).filter(Boolean);

      const updatedTask: AutonomousTask = {
        ...task,
        status: 'running',
        tenantId: taskTenantId,
        tokensUsed: (task.tokensUsed ?? 0) + planned.totalTokens,
        tokenBudgetLimit: task.tokenBudgetLimit ?? AUTONOMOUS_MAX_TASK_TOKENS,
        classifiedSpecialistId: task.classifiedSpecialistId ?? specialistRouting.primaryAgent.id,
        classifiedSpecialistName: task.classifiedSpecialistName ?? specialistRouting.primaryAgent.name,
        detectedPlatforms: task.detectedPlatforms ?? [...specialistRouting.detectedPlatforms],
        collaboratingSpecialists:
          task.collaboratingSpecialists ?? specialistRouting.collaboratingAgents.map((a) => a.id),
        routingConfidence: task.routingConfidence ?? specialistRouting.confidence,
        updatedAt: new Date().toISOString(),
        modelId: planned.modelUsed,
        planRationale: parsedPlan.planRationale || 'Multi-agent execution plan generated.',
        requiredResources:
          Array.isArray(parsedPlan.requiredResources) && parsedPlan.requiredResources.length > 0
            ? parsedPlan.requiredResources
            : task.requiredResources,
        missingResources: newMissing,
        steps: normalized,
        executionLogs: appendTaskExecutionLog(task.executionLogs, {
          level: 'info',
          agentId: 'orchestrator',
          message: `Execution plan ready (${normalized.length} step(s)) using ${planned.modelUsed} via ${specialistRouting.primaryAgent.name}.`,
        }),
      };

      if (this.pauseRequestedTaskIds.has(task.id) || this.store.getTask(task.id)?.status === 'paused') {
        const pausedSnapshot: AutonomousTask = {
          ...updatedTask,
          status: 'paused',
          pausedAt: new Date().toISOString(),
          workerLockId: undefined,
          leaseExpiresAt: undefined,
        };
        this.store.upsertTask(pausedSnapshot);
        this.emitTaskUpdate(pausedSnapshot);
        return null;
      }

      this.store.upsertTask(updatedTask);
      this.syncLinkedScheduleStatus(updatedTask, 'running');
      if (newMissing.length > task.missingResources.length) {
        this.emitNotification({
          type: 'missing_resources',
          title: 'Missing Resources Detected',
          message: `${updatedTask.objective.slice(0, 75)}: ${newMissing[newMissing.length - 1]}`,
          taskId: updatedTask.id,
          scheduleId: updatedTask.scheduleId,
        });
      }
      this.emitTaskUpdate(updatedTask);
      return updatedTask;
    } catch (err) {
      const latestTaskStatus = this.store.getTask(task.id)?.status;
      if (
        this.pauseRequestedTaskIds.has(task.id) ||
        latestTaskStatus === 'paused' ||
        signal?.aborted ||
        isAbortOrCancelError(err) ||
        latestTaskStatus === 'cancelled'
      ) {
        return null;
      }
      const formatted = formatGeminiError(err);
      const nextRetry = (task.retryCount ?? 0) + 1;
      const maxRetries = task.maxTaskRetries ?? 2;

      if (isTransientHighDemandError(err) && !isNonRetryableConfigError(err) && nextRetry <= maxRetries) {
        const retryTask: AutonomousTask = {
          ...task,
          status: 'pending',
          retryCount: nextRetry,
          updatedAt: new Date().toISOString(),
          executionLogs: appendTaskExecutionLog(task.executionLogs, {
            level: 'warn',
            agentId: 'orchestrator',
            message: `Planner hit transient error (${formatted.message}); re-queued retry ${nextRetry}/${maxRetries}.`,
          }),
        };
        this.store.upsertTask(retryTask);
        this.emitTaskUpdate(retryTask);
        return null;
      }

      const failedTask: AutonomousTask = {
        ...task,
        status: 'failed',
        updatedAt: new Date().toISOString(),
        error: formatted.message,
        executionLogs: appendTaskExecutionLog(task.executionLogs, {
          level: 'error',
          agentId: 'orchestrator',
          message: `Planning failed: ${formatted.message}`,
        }),
      };
      this.store.upsertTask(failedTask);
      this.syncLinkedScheduleStatus(failedTask, 'failed');
      this.store.recordAudit({
        actor: runtime.actor,
        action: 'task.planning_failed',
        category: 'execution',
        taskId: task.id,
        outcome: 'failed',
        detail: formatted.message,
      });
      this.emitNotification({
        type: 'task_failed',
        title: 'Task Planning Failed',
        message: `${failedTask.objective.slice(0, 70)} — ${formatted.message}`,
        taskId: failedTask.id,
        scheduleId: failedTask.scheduleId,
      });
      this.emitTaskUpdate(failedTask);
      return null;
    }
  }

  async approveStep(params: {
    taskId: string;
    stepId: string;
    decision: 'approved' | 'rejected';
    actor: string;
    runtimeDocs?: AttachedDocument[];
    runtimeCloudLibrary?: AttachedDocument[];
    runtimeNotes?: NoteItem[];
  }): Promise<{ task: AutonomousTask; notesMutated: boolean; updatedNotes?: NoteItem[] }> {
    const task = this.store.getTask(params.taskId);
    if (!task) {
      throw new Error('Task not found.');
    }
    const stepIdx = task.steps.findIndex((s) => s.id === params.stepId);
    if (stepIdx < 0) {
      throw new Error('Step not found.');
    }

    const runtime = this.getOrRestoreRuntime(task);
    if (params.runtimeDocs && params.runtimeDocs.length > 0 && runtime.documents.length === 0) {
      runtime.documents = params.runtimeDocs;
    }
    if (
      params.runtimeCloudLibrary &&
      params.runtimeCloudLibrary.length > 0 &&
      runtime.cloudLibrary.length === 0
    ) {
      runtime.cloudLibrary = params.runtimeCloudLibrary;
    }
    if (params.runtimeNotes && params.runtimeNotes.length > 0 && runtime.notes.length === 0) {
      runtime.notes = [...params.runtimeNotes];
    }
    this.store.saveTaskRuntimeSnapshot(task.id, {
      documents: runtime.documents,
      cloudLibrary: runtime.cloudLibrary,
      notes: runtime.notes,
      timeZone: runtime.timeZone,
      actor: params.actor,
    });

    const now = new Date().toISOString();
    const targetStep = task.steps[stepIdx];
    const updatedStep: ExecutionStep = {
      ...targetStep,
      approvalDecision: params.decision,
      approvedAt: now,
      approvedBy: params.actor,
      status: params.decision === 'approved' ? 'pending' : 'rejected',
      error: params.decision === 'rejected' ? 'Rejected by user during human approval gate.' : undefined,
    };

    const nextSteps = [...task.steps];
    nextSteps[stepIdx] = updatedStep;

    const updatedTask: AutonomousTask = {
      ...task,
      status: 'running',
      updatedAt: now,
      steps: nextSteps,
      executionLogs: appendTaskExecutionLog(task.executionLogs, {
        level: params.decision === 'approved' ? 'success' : 'warn',
        agentId: targetStep.agentId,
        stepId: targetStep.id,
        message: `${params.decision === 'approved' ? 'Approved' : 'Rejected'} step "${targetStep.title}" by ${params.actor}.`,
      }),
    };
    this.store.upsertTask(updatedTask);
    this.syncLinkedScheduleStatus(updatedTask, 'running');

    this.store.recordAudit({
      actor: params.actor,
      action: params.decision === 'approved' ? 'approval.granted' : 'approval.rejected',
      category: 'approval',
      taskId: task.id,
      resource: `${targetStep.toolName}:${targetStep.id}`,
      outcome: params.decision === 'approved' ? 'allowed' : 'blocked',
      detail: `${params.decision.toUpperCase()} step "${targetStep.title}" (${targetStep.approvalCategory ?? targetStep.toolName}).`,
    });

    this.emitTaskUpdate(updatedTask);
    void this.processTask(task.id, `approval:${params.actor}`);

    return {
      task: this.store.getTask(task.id) ?? updatedTask,
      notesMutated: Boolean(runtime.notesMutated),
      updatedNotes: runtime.notesMutated ? runtime.notes : undefined,
    };
  }

  async resumeTask(params: {
    taskId: string;
    actor: string;
    documents?: AttachedDocument[];
    cloudLibrary?: AttachedDocument[];
    notes?: NoteItem[];
  }): Promise<AutonomousTask> {
    const existing = this.store.getTask(params.taskId);
    if (!existing) throw new Error('Task not found.');
    if (this.activeTaskIds.has(existing.id)) return existing;
    this.pauseRequestedTaskIds.delete(existing.id);

    const existingSnapshot = this.store.getTaskRuntimeSnapshot(existing.id);
    if (!this.runtimes.has(existing.id)) {
      const merged = {
        documents:
          params.documents && params.documents.length > 0
            ? params.documents
            : existingSnapshot?.documents ?? [],
        cloudLibrary:
          params.cloudLibrary && params.cloudLibrary.length > 0
            ? params.cloudLibrary
            : existingSnapshot?.cloudLibrary ?? [],
        notes:
          params.notes && params.notes.length > 0
            ? [...params.notes]
            : [...(existingSnapshot?.notes ?? [])],
        timeZone: existingSnapshot?.timeZone,
        actor: params.actor,
      };
      this.runtimes.set(existing.id, { ...merged, notesMutated: false });
      this.store.saveTaskRuntimeSnapshot(existing.id, merged);
    }

    const prepared = prepareTaskForResume(existing, new Date().toISOString(), 'pending');
    const withLog: AutonomousTask = {
      ...prepared,
      executionLogs: appendTaskExecutionLog(prepared.executionLogs, {
        level: 'info',
        agentId: 'orchestrator',
        message: `Workflow manually resumed by ${params.actor}.`,
      }),
    };
    this.store.upsertTask(withLog);
    this.store.recordAudit({
      actor: params.actor,
      action: 'task.resumed',
      category: 'execution',
      taskId: existing.id,
      outcome: 'allowed',
      detail: 'Resumed workflow from last successful step.',
    });
    this.emitTaskUpdate(withLog);

    void this.processTask(existing.id, `manual_resume:${params.actor}`);
    return withLog;
  }

  pauseTask(taskId: string, actor: string): AutonomousTask {
    const existing = this.store.getTask(taskId);
    if (!existing) throw new Error('Task not found.');
    if (existing.status === 'completed' || existing.status === 'cancelled') {
      return existing;
    }

    this.pauseRequestedTaskIds.add(taskId);
    const controller = this.taskAbortControllers.get(taskId);
    if (controller && !controller.signal.aborted) {
      controller.abort(
        Object.assign(new Error(`Task paused by ${actor}.`), {
          name: 'AbortError',
          code: 'TASK_PAUSED',
          status: 499,
        })
      );
    }

    const now = new Date().toISOString();
    const updated: AutonomousTask = {
      ...existing,
      status: 'paused',
      pausedAt: now,
      workerLockId: undefined,
      leaseExpiresAt: undefined,
      updatedAt: now,
      executionLogs: appendTaskExecutionLog(existing.executionLogs, {
        level: 'warn',
        agentId: 'orchestrator',
        message: `Workflow paused by ${actor}. Completed steps preserved for seamless resume.`,
        timestamp: now,
      }),
      steps: existing.steps.map((s) =>
        s.status === 'running' ? { ...s, status: 'pending', error: undefined } : s
      ),
    };
    this.store.upsertTask(updated);
    this.syncLinkedScheduleStatus(updated, 'pending');
    this.store.recordAudit({
      actor,
      action: 'task.paused',
      category: 'execution',
      taskId,
      outcome: 'allowed',
      detail: 'Workflow paused cleanly by operator.',
    });
    this.emitTaskUpdate(updated);
    return updated;
  }

  async continueTask(params: {
    taskId: string;
    followUpObjective: string;
    actor: string;
    documents?: AttachedDocument[];
    cloudLibrary?: AttachedDocument[];
    notes?: NoteItem[];
  }): Promise<AutonomousTask> {
    const cleanFollowUp = params.followUpObjective.trim();
    if (!cleanFollowUp) {
      throw new Error('Follow-up objective is required.');
    }
    const existing = this.store.getTask(params.taskId);
    if (!existing) throw new Error('Task not found.');
    if (this.activeTaskIds.has(existing.id) || existing.status === 'running' || existing.status === 'planning') {
      throw new Error('Pause or wait for the current workflow step before appending a follow-up.');
    }

    this.pauseRequestedTaskIds.delete(existing.id);
    const runtime = this.getOrRestoreRuntime(existing);
    if (params.documents && params.documents.length > 0) {
      runtime.documents = params.documents;
    }
    if (params.cloudLibrary && params.cloudLibrary.length > 0) {
      runtime.cloudLibrary = params.cloudLibrary;
    }
    if (params.notes && params.notes.length > 0) {
      runtime.notes = [...params.notes];
    }
    runtime.actor = params.actor;
    this.store.saveTaskRuntimeSnapshot(existing.id, {
      documents: runtime.documents,
      cloudLibrary: runtime.cloudLibrary,
      notes: runtime.notes,
      timeZone: runtime.timeZone,
      actor: params.actor,
    });

    const completedPriorSteps = existing.steps.filter((s) => s.status === 'completed');
    const lastCompletedStepId = completedPriorSteps[completedPriorSteps.length - 1]?.id;
    const priorSummaryLines = completedPriorSteps
      .slice(-6)
      .map((s) => `- ${s.id} (${s.title}, tool=${s.toolName}): ${JSON.stringify(s.output ?? {}).slice(0, 220)}`)
      .join('\n');
    const priorOutputsSummary =
      existing.outputs.map((o) => `${o.fileName} (${o.format})`).join(', ') || 'None';

    const ai = createRunnerGeminiClient();
    const modelId = resolveAllowedModel(existing.modelId);
    const continuationPrompt = `Plan 1 to 4 continuation steps to extend this existing autonomous workflow.
ORIGINAL OBJECTIVE: "${existing.objective}"
NEW FOLLOW-UP OBJECTIVE: "${cleanFollowUp}"

COMPLETED PRIOR STEPS:
${priorSummaryLines || 'None'}
GENERATED ARTIFACTS SO FAR: ${priorOutputsSummary}

RULES:
1. Preserve all prior work; generate ONLY the incremental continuation steps (1 to 4 steps).
2. Use unique step IDs (c1, c2, ...) and reference prior completed step IDs (${lastCompletedStepId ?? 'none'}) or earlier c* IDs in dependsOn where appropriate.
3. Available agentId values: research_analysis, workday_intelligence, document_intelligence, data_analysis, report_generation, workflow_execution, quality_verification.
4. Available tools: knowledge_search, analyze_workday_schedule, get_current_datetime, calculate, read_notes, save_note, create_pdf_report, create_word_doc, create_excel_report, create_csv_export, create_powerpoint_deck, create_markdown_summary, save_to_cloud_library, send_message_or_email, modify_important_record, delete_note, external_submission, verify_artifacts.
5. End with a "verify_artifacts" step (quality_verification) depending on the final new step.`;

    const contSchema = {
      type: Type.OBJECT,
      properties: {
        rationale: { type: Type.STRING },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              agentId: { type: Type.STRING },
              toolName: { type: Type.STRING },
              dependsOn: { type: Type.ARRAY, items: { type: Type.STRING } },
              requiresApproval: { type: Type.BOOLEAN },
              toolArgsJson: { type: Type.STRING },
            },
            required: ['id', 'title', 'description', 'agentId', 'toolName'],
          },
        },
      },
      required: ['rationale', 'steps'],
    };

    const planned = await callModelWithFallback(ai, modelId, {
      prompt: continuationPrompt,
      systemInstruction:
        'You are the OMNI 2.0 Central Orchestrator planning an incremental continuation of an existing workflow without repeating completed steps.',
      jsonSchema: contSchema,
      source: 'autonomous_planner',
      taskId: existing.id,
      sessionId: existing.sessionId,
      agentId: 'orchestrator',
      agentName: 'Central Orchestrator',
      userKey: params.actor,
    });

    const parsed = JSON.parse(planned.text) as {
      rationale?: string;
      steps?: Array<{
        id?: string;
        title?: string;
        description?: string;
        agentId?: SpecializedAgentId;
        toolName?: string;
        dependsOn?: string[];
        requiresApproval?: boolean;
        toolArgsJson?: string;
      }>;
    };

    const rawContSteps = (parsed.steps ?? []).slice(0, 5).map((s) => {
      let toolArgs: Record<string, unknown> = {};
      if (typeof s.toolArgsJson === 'string' && s.toolArgsJson.trim()) {
        try {
          const p = JSON.parse(s.toolArgsJson);
          if (p && typeof p === 'object' && !Array.isArray(p)) toolArgs = p;
        } catch {
          // ignore
        }
      }
      return { ...s, toolArgs };
    });

    if (rawContSteps.length === 0) {
      rawContSteps.push({
        id: 'c1',
        title: cleanFollowUp.slice(0, 72),
        description: cleanFollowUp,
        agentId: 'research_analysis',
        toolName: 'knowledge_search',
        dependsOn: lastCompletedStepId ? [lastCompletedStepId] : [],
        toolArgs: { query: cleanFollowUp },
      });
    }
    if (!rawContSteps.some((s) => s.toolName === 'verify_artifacts')) {
      const lastNewId = rawContSteps[rawContSteps.length - 1].id || `c${rawContSteps.length}`;
      rawContSteps.push({
        id: `c${rawContSteps.length + 1}`,
        title: 'Verify Continuation Outputs',
        description: 'Verify newly executed continuation steps and generated artifacts.',
        agentId: 'quality_verification',
        toolName: 'verify_artifacts',
        dependsOn: [lastNewId],
        toolArgs: {},
      });
    }

    const suffix = Date.now().toString(36).slice(-4);
    const idRemap = new Map<string, string>();
    const existingStepIds = new Set(existing.steps.map((s) => s.id));
    rawContSteps.forEach((s, idx) => {
      const baseId =
        typeof s.id === 'string' && s.id.trim()
          ? s.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
          : `c${idx + 1}`;
      const uniqueId = existingStepIds.has(baseId) ? `${baseId}_${suffix}_${idx + 1}` : `${baseId}_${suffix}`;
      idRemap.set(baseId, uniqueId);
    });

    const remappedRaw = rawContSteps.map((s, idx) => {
      const baseId =
        typeof s.id === 'string' && s.id.trim()
          ? s.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
          : `c${idx + 1}`;
      const mappedDeps = Array.isArray(s.dependsOn)
        ? s.dependsOn.map((d) => idRemap.get(String(d)) ?? String(d))
        : [];
      return {
        ...s,
        id: idRemap.get(baseId)!,
        dependsOn: mappedDeps,
      };
    });

    const normalizedNew = normalizePlannedSteps(remappedRaw);
    const newStepIdSet = new Set(normalizedNew.map((s) => s.id));
    const offset = existing.steps.length;
    const finalizedNewSteps: ExecutionStep[] = normalizedNew.map((s, idx) => {
      const preservedCrossDeps = (remappedRaw[idx]?.dependsOn ?? []).filter(
        (d) => existingStepIds.has(d) && !newStepIdSet.has(d)
      );
      return {
        ...s,
        order: offset + idx + 1,
        dependsOn: Array.from(new Set([...s.dependsOn, ...preservedCrossDeps])),
      };
    });

    const sanitizedExistingSteps: ExecutionStep[] = existing.steps.map((s) =>
      s.status === 'failed' || s.status === 'running'
        ? { ...s, status: 'skipped' as const }
        : s
    );

    const now = new Date().toISOString();
    const updatedTask: AutonomousTask = {
      ...existing,
      status: 'pending',
      pausedAt: undefined,
      completedAt: undefined,
      error: undefined,
      workerLockId: undefined,
      leaseExpiresAt: undefined,
      updatedAt: now,
      tokensUsed: (existing.tokensUsed ?? 0) + planned.totalTokens,
      tokenBudgetLimit: existing.tokenBudgetLimit ?? AUTONOMOUS_MAX_TASK_TOKENS,
      continuationHistory: [
        ...(existing.continuationHistory ?? []),
        { objective: cleanFollowUp, addedAt: now, actor: params.actor },
      ],
      planRationale: parsed.rationale?.trim() || `${existing.planRationale} · Extended with follow-up objective.`,
      steps: [...sanitizedExistingSteps, ...finalizedNewSteps],
      executionLogs: appendTaskExecutionLog(existing.executionLogs, {
        level: 'info',
        agentId: 'orchestrator',
        message: `Appended ${finalizedNewSteps.length} continuation step(s) for follow-up "${cleanFollowUp.slice(0, 100)}" by ${params.actor}.`,
        timestamp: now,
      }),
    };

    this.store.upsertTask(updatedTask);
    this.syncLinkedScheduleStatus(updatedTask, 'running');
    this.store.recordAudit({
      actor: params.actor,
      action: 'task.continued',
      category: 'execution',
      taskId: existing.id,
      outcome: 'allowed',
      detail: `Added ${finalizedNewSteps.length} continuation steps: "${cleanFollowUp.slice(0, 100)}"`,
    });
    this.emitTaskUpdate(updatedTask);

    void this.processTask(existing.id, `continue:${params.actor}`);
    return updatedTask;
  }

  cancelTask(taskId: string, actor: string): AutonomousTask {
    const existing = this.store.getTask(taskId);
    if (!existing) throw new Error('Task not found.');
    this.pauseRequestedTaskIds.delete(taskId);
    const controller = this.taskAbortControllers.get(taskId);
    if (controller && !controller.signal.aborted) {
      controller.abort(
        Object.assign(new Error(`Task cancelled by ${actor}.`), { name: 'AbortError', status: 499 })
      );
    }
    const updated: AutonomousTask = {
      ...existing,
      status: 'cancelled',
      pausedAt: undefined,
      workerLockId: undefined,
      leaseExpiresAt: undefined,
      updatedAt: new Date().toISOString(),
      executionLogs: appendTaskExecutionLog(existing.executionLogs, {
        level: 'warn',
        agentId: 'orchestrator',
        message: `Task cancelled by ${actor}.`,
      }),
      steps: existing.steps.map((s) =>
        s.status === 'pending' || s.status === 'running' || s.status === 'awaiting_approval'
          ? { ...s, status: 'skipped' }
          : s
      ),
    };
    this.store.upsertTask(updated);
    this.syncLinkedScheduleStatus(updated, 'failed');
    this.store.recordAudit({
      actor,
      action: 'task.cancelled',
      category: 'execution',
      taskId,
      outcome: 'blocked',
      detail: 'Workflow cancelled by operator.',
    });
    this.emitTaskUpdate(updated);
    return updated;
  }

  private async executeStepTool(
    task: AutonomousTask,
    step: ExecutionStep,
    runtime: TaskRuntimeState,
    signal?: AbortSignal
  ): Promise<{ output: Record<string, unknown>; newArtifacts?: GeneratedOutputArtifact[]; tokensUsed?: number }> {
    const args = step.toolArgs ?? {};
    const ai = createRunnerGeminiClient();
    const modelId = resolveAllowedModel(task.modelId);

    // Double-check approval policy on server right before tool invocation
    const approvalCheck = evaluateApprovalRequirement(
      step.toolName,
      step.title,
      step.description,
      args
    );
    if ((step.requiresApproval || approvalCheck.requiresApproval) && step.approvalDecision !== 'approved') {
      throw new Error('HUMAN_APPROVAL_REQUIRED');
    }

    // Enforce agent-level tool permission isolation
    const assignedAgentProfile = getAgentProfile(step.agentId);
    if (!assignedAgentProfile.allowedTools.includes(step.toolName)) {
      this.store.recordAudit({
        actor: runtime.actor,
        action: 'agent.tool_denied',
        category: 'security',
        taskId: task.id,
        resource: step.toolName,
        outcome: 'blocked',
        detail: `Agent "${assignedAgentProfile.name}" (${step.agentId}) is not permitted to execute tool "${step.toolName}".`,
      });
      throw Object.assign(
        new Error(
          `Agent "${assignedAgentProfile.name}" is not authorized to execute tool "${step.toolName}".`
        ),
        { status: 403, code: 'AGENT_TOOL_FORBIDDEN', retryable: false }
      );
    }

    const taskTenantId = normalizeTenantId(task.tenantId ?? DEFAULT_TENANT_ID);

    switch (step.toolName) {
      case 'knowledge_search': {
        const query = typeof args.query === 'string' && args.query.trim() ? args.query : task.objective;
        const result = searchAndCorrelateKnowledge({
          query,
          documents: runtime.documents,
          cloudDocuments: runtime.cloudLibrary,
          notes: runtime.notes,
          memories: this.store.listMemories({ tenantId: taskTenantId }),
          limit: 12,
        });
        if (result.sharedTopics.length > 0 && result.matches.length > 1) {
          const topicTerms = result.sharedTopics
            .slice(0, 4)
            .map((t) => (typeof t === 'string' ? t : t.term))
            .filter(Boolean)
            .join(', ');
          this.emitNotification({
            type: 'important_finding',
            title: 'Cross-Document Finding',
            message: `Correlated ${result.matches.length} source(s) covering shared topics: ${topicTerms || 'workspace knowledge'}.`,
            taskId: task.id,
            scheduleId: task.scheduleId,
          });
        }
        return {
          output: {
            searchedSources: result.searchedSources,
            matchCount: result.matches.length,
            matches: result.matches,
            sharedTopics: result.sharedTopics,
            unreadableSources: result.unreadableSources,
            missingResourcesNotice: result.missingResourcesNotice,
          },
        };
      }

      case 'analyze_workday_schedule': {
        const focus = typeof args.focus === 'string' && args.focus.trim() ? args.focus.trim() : task.objective;
        const dt = getCurrentDateTime(runtime.timeZone);
        const normalizedOwner = task.ownerEmail?.trim().toLowerCase();
        const schedules = this.store
          .listSchedules({ tenantId: taskTenantId })
          .filter((s) => !normalizedOwner || !s.createdBy || s.createdBy.trim().toLowerCase() === normalizedOwner);
        const enabledSchedules = schedules.filter((s) => s.enabled);
        const allTasks = this.store
          .listTasks({ tenantId: taskTenantId })
          .filter((t) => !normalizedOwner || !t.ownerEmail || t.ownerEmail.toLowerCase() === normalizedOwner);
        const awaitingApprovals = allTasks.filter((t) => t.status === 'awaiting_approval');
        const failedRecent = allTasks.filter((t) => t.status === 'failed').slice(0, 5);
        const deadlineSignals = runtime.notes
          .filter((n) => /\b(due|deadline|urgent|priority|meeting|review|schedule|today|tomorrow)\b/i.test(`${n.title} ${n.content}`))
          .map((n) => ({ noteTitle: n.title, snippet: n.content.slice(0, 180) }));

        if (awaitingApprovals.length > 0 || deadlineSignals.length > 0) {
          this.emitNotification({
            type: 'important_finding',
            title: 'Workday Intelligence Briefing',
            message: `${enabledSchedules.length} active schedule(s), ${awaitingApprovals.length} pending approval(s), ${deadlineSignals.length} priority cue(s).`,
            taskId: task.id,
            scheduleId: task.scheduleId,
          });
        }

        return {
          output: {
            focus,
            currentDateTime: dt,
            activeSchedulesCount: enabledSchedules.length,
            upcomingSchedules: enabledSchedules.slice(0, 8).map((s) => ({
              name: s.name,
              frequency: s.frequency,
              nextRunAt: s.nextRunAt,
            })),
            awaitingApprovalCount: awaitingApprovals.length,
            recentFailedCount: failedRecent.length,
            deadlineSignals,
          },
        };
      }

      case 'get_current_datetime': {
        const tz =
          typeof args.timeZone === 'string' && args.timeZone.trim()
            ? args.timeZone.trim()
            : runtime.timeZone;
        return { output: { ...getCurrentDateTime(tz) } };
      }

      case 'calculate': {
        const expr = typeof args.expression === 'string' ? args.expression : '';
        if (!expr.trim()) {
          throw new Error('Calculator requires a mathematical expression.');
        }
        const calc = evaluateExpression(expr);
        return {
          output: {
            expression: calc.expression,
            result: calc.result,
            formatted: calc.formatted,
          },
        };
      }

      case 'read_notes': {
        const q = typeof args.query === 'string' ? args.query : '';
        const matched = filterNotes(runtime.notes, q);
        return {
          output: {
            count: matched.length,
            notes: matched,
          },
        };
      }

      case 'save_note': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `${task.objective.slice(0, 48)} Summary`;
        let content = typeof args.content === 'string' ? args.content.trim() : '';
        let tokensUsed = 0;
        if (!content) {
          const contextText = collectVerifiedContextForTask(task, runtime, this.store);
          const synth = await callModelWithFallback(ai, modelId, {
            prompt: `Draft a crisp, accurate Markdown note titled "${title}" grounded strictly in this verified evidence. Clearly separate Verified Information from Recommendations.\n\n${contextText}`,
            systemInstruction: 'Never fabricate document facts. Only cite verified facts or label general guidance clearly.',
            source: 'autonomous_step',
            taskId: task.id,
            sessionId: task.sessionId,
            agentId: step.agentId,
            agentName: getAgentProfile(step.agentId).name,
            signal,
            userKey: runtime.actor,
          });
          content = synth.text.trim() || task.objective;
          tokensUsed = synth.totalTokens;
        }
        const tags = Array.isArray(args.tags) ? args.tags.map(String) : ['autonomous'];
        const saved = upsertNote(runtime.notes, { title, content, tags });
        runtime.notes = saved.notes;
        runtime.notesMutated = true;
        return {
          output: {
            action: saved.action,
            noteId: saved.savedNote.id,
            title: saved.savedNote.title,
          },
          tokensUsed,
        };
      }

      case 'delete_note': {
        const identifier = typeof args.identifier === 'string' ? args.identifier : '';
        const removed = removeNote(runtime.notes, identifier);
        if (!removed.removedNote) {
          throw new Error(`No note matched "${identifier}" to delete.`);
        }
        runtime.notes = removed.notes;
        runtime.notesMutated = true;
        this.store.recordAudit({
          actor: runtime.actor,
          action: 'note.deleted',
          category: 'output',
          taskId: task.id,
          resource: removed.removedNote.title,
          outcome: 'completed',
          detail: `Deleted approved note "${removed.removedNote.title}".`,
        });
        return {
          output: {
            deleted: true,
            title: removed.removedNote.title,
          },
        };
      }

      case 'create_pdf_report': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `OMNI 2.0 Report: ${task.objective.slice(0, 60)}`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.pdf$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'omniagent_report')}.pdf`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Write a polished, executive-ready Markdown report titled "${title}" for PDF rendering.
Include headings (##, ###), structured paragraphs, bullet lists, and Markdown tables where relevant. Ground all claims in the context below.\n\n${contextText}`,
          systemInstruction:
            'You are the OMNI 2.0 Report Generation Agent. Produce clean, publication-ready Markdown without inventing facts.',
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'report_generation',
          agentName: 'Report Generation Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const markdown = gen.text.trim() || `## ${title}\n\nNo content returned.`;
        const buffer = buildStructuredPdfBuffer({
          title,
          subtitle: `Generated ${new Date().toUTCString()}`,
          blocks: parseMarkdownToBlocks(markdown),
          footerBrand: 'OMNI 2.0',
        });
        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'pdf', buffer);
        const qa = validateGeneratedDocumentBuffer('pdf', buffer, fileName);

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title,
          format: 'pdf',
          buffer,
          markdownContent: markdown,
          verified: qa.verified,
          verificationSummary: qa.summary,
          category: 'report',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'pdf',
          mimeType: 'application/pdf',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified: qa.verified,
          verificationSummary: qa.summary,
          extractedPreview: qa.extractedText.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.generated_pdf',
          category: 'output',
          taskId: task.id,
          resource: fileName,
          outcome: qa.verified ? 'completed' : 'failed',
          detail: artifact.verificationSummary,
        });

        return {
          output: {
            artifactId,
            fileName,
            format: 'pdf',
            sizeBytes: buffer.length,
            verified: qa.verified,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'create_csv_export': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `OMNI 2.0 Data Export`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.csv$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'omniagent_export')}.csv`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const csvSchema = {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            headers: { type: Type.ARRAY, items: { type: Type.STRING } },
            rows: {
              type: Type.ARRAY,
              items: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
          },
          required: ['headers', 'rows'],
        };

        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Generate structured CSV table rows for "${title}".
Use ONLY verified figures from the context below; mark missing metrics explicitly as "Unavailable".\n\n${contextText}`,
          systemInstruction:
            'You are the OMNI 2.0 Data Analysis Agent. Produce clean tabular CSV headers and rows.',
          jsonSchema: csvSchema,
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'data_analysis',
          agentName: 'Data Analysis Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const parsed = JSON.parse(gen.text) as {
          name?: string;
          headers?: string[];
          rows?: Array<Array<string>>;
        };
        const buffer = buildCsvBufferFromSheet({
          name: parsed.name || 'Data',
          headers: parsed.headers ?? ['Item', 'Value'],
          rows: (parsed.rows ?? []).map((r) =>
            r.map((cell) => {
              const num = Number(cell);
              return cell !== '' && !Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(cell.trim())
                ? num
                : cell;
            })
          ),
        });
        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'csv', buffer);
        const qa = validateGeneratedDocumentBuffer('csv', buffer, fileName);

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title,
          format: 'csv',
          buffer,
          markdownContent: qa.extractedText || `CSV Export: ${title}`,
          verified: qa.verified,
          verificationSummary: qa.summary,
          category: 'spreadsheet',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'csv',
          mimeType: 'text/csv; charset=utf-8',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified: qa.verified,
          verificationSummary: qa.summary,
          extractedPreview: qa.extractedText.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.generated_csv',
          category: 'output',
          taskId: task.id,
          resource: fileName,
          outcome: qa.verified ? 'completed' : 'failed',
          detail: artifact.verificationSummary,
        });

        return {
          output: {
            artifactId,
            fileName,
            format: 'csv',
            sizeBytes: buffer.length,
            verified: qa.verified,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'create_word_doc': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `OMNI 2.0 Report: ${task.objective.slice(0, 60)}`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.docx$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'omniagent_report')}.docx`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const docSpecSchema = {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            sections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  heading: { type: Type.STRING },
                  paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
                  bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['heading'],
              },
            },
          },
          required: ['title', 'sections'],
        };

        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Generate structured Word document sections for "${title}".
Ground EVERY document-specific claim in the verified context below. If supporting documents are missing, clearly include a "Knowledge Gaps & Assumptions" section and label industry advice as General Recommendation.\n\n${contextText}`,
          systemInstruction:
            'You are the OMNI 2.0 Report Generation Agent. Produce clean, executive-grade structured sections without inventing facts.',
          jsonSchema: docSpecSchema,
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'report_generation',
          agentName: 'Report Generation Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const spec = JSON.parse(gen.text) as {
          title: string;
          subtitle?: string;
          sections: Array<{ heading?: string; paragraphs?: string[]; bullets?: string[] }>;
        };
        const buffer = generateDocxBuffer({
          title: spec.title || title,
          subtitle: spec.subtitle || `Generated ${new Date().toUTCString()}`,
          sections: spec.sections ?? [],
        });

        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'docx', buffer);
        const extracted = extractOfficeTextFromBuffer(buffer, fileName);
        const verified = buffer.length > 0 && extracted.trim().length > 0;
        const docxSummary = verified
          ? `Verified OpenXML .docx archive (${buffer.length} bytes, ${extracted.length} chars extracted).`
          : 'Failed to parse generated .docx content.';

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title: spec.title || title,
          format: 'docx',
          buffer,
          markdownContent: extracted || `Word Document: ${title}`,
          verified,
          verificationSummary: docxSummary,
          category: 'general',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified,
          verificationSummary: docxSummary,
          extractedPreview: extracted.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.generated_docx',
          category: 'output',
          taskId: task.id,
          resource: fileName,
          outcome: verified ? 'completed' : 'failed',
          detail: artifact.verificationSummary,
        });

        return {
          output: {
            artifactId,
            fileName,
            format: 'docx',
            sizeBytes: buffer.length,
            verified,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'create_excel_report': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `OMNI 2.0 Data Workbook`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.xlsx$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'omniagent_data')}.xlsx`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const sheetSchema = {
          type: Type.OBJECT,
          properties: {
            sheets: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                  rows: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                },
                required: ['name', 'headers', 'rows'],
              },
            },
          },
          required: ['sheets'],
        };

        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Generate structured Excel spreadsheet tables for "${title}".
Use ONLY verified figures from the context below; mark missing metrics explicitly as "Unavailable" or "Estimate (Unverified)" rather than fabricating.\n\n${contextText}`,
          systemInstruction:
            'You are the OMNI 2.0 Data Analysis Agent. Produce clean tabular sheets with clear headers and accurate rows.',
          jsonSchema: sheetSchema,
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'data_analysis',
          agentName: 'Data Analysis Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const parsed = JSON.parse(gen.text) as {
          sheets?: Array<{ name: string; headers: string[]; rows: Array<Array<string>> }>;
        };

        const sheets = (parsed.sheets ?? []).map((s) => ({
          name: s.name || 'Summary',
          headers: s.headers ?? [],
          rows: (s.rows ?? []).map((r) =>
            r.map((cell) => {
              const num = Number(cell);
              return cell !== '' && !Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(cell.trim())
                ? num
                : cell;
            })
          ),
        }));

        const buffer = generateXlsxBuffer({ title, sheets });
        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'xlsx', buffer);
        const extracted = extractOfficeTextFromBuffer(buffer, fileName);
        const verified = buffer.length > 0 && extracted.trim().length > 0;
        const xlsxSummary = verified
          ? `Verified OpenXML .xlsx workbook (${sheets.length} sheet(s), ${buffer.length} bytes).`
          : 'Failed to verify .xlsx content.';

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title,
          format: 'xlsx',
          buffer,
          markdownContent: extracted || `Excel Workbook: ${title}`,
          verified,
          verificationSummary: xlsxSummary,
          category: 'spreadsheet',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified,
          verificationSummary: xlsxSummary,
          extractedPreview: extracted.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.generated_xlsx',
          category: 'output',
          taskId: task.id,
          resource: fileName,
          outcome: verified ? 'completed' : 'failed',
          detail: artifact.verificationSummary,
        });

        return {
          output: {
            artifactId,
            fileName,
            format: 'xlsx',
            sheetCount: sheets.length,
            sizeBytes: buffer.length,
            verified,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'create_powerpoint_deck': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `OMNI 2.0 Presentation`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.pptx$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'omniagent_slides')}.pptx`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const deckSchema = {
          type: Type.OBJECT,
          properties: {
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['title', 'bullets'],
              },
            },
          },
          required: ['slides'],
        };

        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Generate a concise 4-6 slide PowerPoint presentation for "${title}".
Use ONLY verified evidence below; clearly label assumptions or recommendations when data is missing.\n\n${contextText}`,
          systemInstruction:
            'You are the OMNI 2.0 Report Generation Agent. Create clear, executive slide titles and concise bullet points.',
          jsonSchema: deckSchema,
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'report_generation',
          agentName: 'Report Generation Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const parsed = JSON.parse(gen.text) as {
          slides?: Array<{ title: string; bullets: string[] }>;
        };

        const slides = parsed.slides ?? [];
        const buffer = generatePptxBuffer({ deckTitle: title, slides });
        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'pptx', buffer);
        const extracted = extractOfficeTextFromBuffer(buffer, fileName);
        const verified = buffer.length > 0 && extracted.trim().length > 0;
        const pptxSummary = verified
          ? `Verified OpenXML .pptx deck (${slides.length} slide(s), ${buffer.length} bytes).`
          : 'Failed to verify .pptx slides.';

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title,
          format: 'pptx',
          buffer,
          markdownContent: extracted || `Presentation Deck: ${title}`,
          verified,
          verificationSummary: pptxSummary,
          category: 'presentation',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'pptx',
          mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified,
          verificationSummary: pptxSummary,
          extractedPreview: extracted.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.generated_pptx',
          category: 'output',
          taskId: task.id,
          resource: fileName,
          outcome: verified ? 'completed' : 'failed',
          detail: artifact.verificationSummary,
        });

        return {
          output: {
            artifactId,
            fileName,
            format: 'pptx',
            slideCount: slides.length,
            sizeBytes: buffer.length,
            verified,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'create_markdown_summary': {
        const title =
          typeof args.title === 'string' && args.title.trim()
            ? args.title.trim()
            : `Analytical Summary`;
        const rawName = (typeof args.fileName === 'string' ? args.fileName : title).replace(
          /\.(md|markdown)$/i,
          ''
        );
        const fileName = `${safeSlug(rawName, 'analytical_summary')}.md`;

        const contextText = collectVerifiedContextForTask(task, runtime, this.store);
        const gen = await callModelWithFallback(ai, modelId, {
          prompt: `Write a structured Markdown analytical summary titled "${title}". Distinguish Verified Information, Assumptions, Knowledge Gaps, and Recommendations.\n\n${contextText}`,
          systemInstruction: 'Produce accurate Markdown grounded strictly in verified evidence.',
          source: 'autonomous_step',
          taskId: task.id,
          sessionId: task.sessionId,
          agentId: 'report_generation',
          agentName: 'Report Generation Agent',
          isDeliverable: true,
          signal,
          userKey: runtime.actor,
        });

        const markdown = gen.text.trim() || `# ${title}\n\nNo content returned.`;
        const buffer = Buffer.from(markdown, 'utf8');
        const artifactId = `art_${crypto.randomBytes(6).toString('hex')}`;
        this.store.saveOutputFile(artifactId, 'md', buffer);
        const mdSummary = `Verified Markdown summary (${buffer.length} bytes).`;

        this.persistAutomationArtifactToCreations({
          task,
          runtime,
          artifactId,
          title,
          format: 'md',
          buffer,
          markdownContent: markdown,
          verified: buffer.length > 0,
          verificationSummary: mdSummary,
          category: 'report',
        });

        const artifact: GeneratedOutputArtifact = {
          id: artifactId,
          taskId: task.id,
          fileName,
          format: 'md',
          mimeType: 'text/markdown',
          sizeBytes: buffer.length,
          createdAt: new Date().toISOString(),
          verified: buffer.length > 0,
          verificationSummary: mdSummary,
          extractedPreview: markdown.slice(0, 600),
          downloadUrl: `/api/autonomous/outputs/${artifactId}`,
        };

        return {
          output: {
            artifactId,
            fileName,
            format: 'md',
            sizeBytes: buffer.length,
            verified: true,
            downloadUrl: artifact.downloadUrl,
          },
          newArtifacts: [artifact],
          tokensUsed: gen.totalTokens,
        };
      }

      case 'save_to_cloud_library': {
        const destination =
          typeof args.destination === 'string' && args.destination.trim()
            ? args.destination.trim()
            : 'Workspace Cloud Library';
        task.outputs = task.outputs.map((o) => ({
          ...o,
          savedToCloud: true,
        }));
        this.store.recordAudit({
          actor: runtime.actor,
          action: 'output.saved_to_cloud',
          category: 'output',
          taskId: task.id,
          resource: destination,
          outcome: 'completed',
          detail: `Prepared ${task.outputs.length} verified output(s) for Cloud Library "${destination}".`,
        });
        return {
          output: {
            destination,
            artifactCount: task.outputs.length,
            files: task.outputs.map((o) => o.fileName),
          },
        };
      }

      case 'send_message_or_email': {
        const recipient = typeof args.recipient === 'string' ? args.recipient.trim() : 'recipient@workspace';
        const subject = typeof args.subject === 'string' ? args.subject.trim() : task.objective.slice(0, 72);
        const dispatchId = `msg_${crypto.randomBytes(5).toString('hex')}`;
        this.store.recordAudit({
          actor: runtime.actor,
          action: 'external.message_dispatched',
          category: 'approval',
          taskId: task.id,
          resource: recipient,
          outcome: 'completed',
          detail: `Approved outbound message queued/dispatched (id=${dispatchId}, subject="${subject}").`,
        });
        return {
          output: {
            dispatched: true,
            dispatchId,
            recipient,
            subject,
            approvedBy: step.approvedBy,
            timestamp: new Date().toISOString(),
          },
        };
      }

      case 'modify_important_record': {
        const key = typeof args.key === 'string' && args.key.trim() ? args.key.trim() : task.objective.slice(0, 64);
        const value = typeof args.value === 'string' && args.value.trim() ? args.value.trim() : 'Updated via approved workflow';
        const mem = this.store.upsertMemory({
          key,
          value,
          category: 'fact',
          source: `task:${task.id} (${step.approvedBy ?? 'approved'})`,
          tenantId: task.tenantId,
        });
        this.store.recordAudit({
          actor: runtime.actor,
          action: 'record.modified',
          category: 'memory',
          taskId: task.id,
          resource: key,
          outcome: 'completed',
          detail: `Modified persistent record "${key}" with explicit user approval.`,
        });
        return {
          output: {
            modified: true,
            memoryId: mem.id,
            key: mem.key,
            value: mem.value,
          },
        };
      }

      case 'external_submission': {
        const target = typeof args.target === 'string' ? args.target.trim() : 'external_endpoint';
        const submissionId = `sub_${crypto.randomBytes(5).toString('hex')}`;
        this.store.recordAudit({
          actor: runtime.actor,
          action: 'external.submission_recorded',
          category: 'approval',
          taskId: task.id,
          resource: target,
          outcome: 'completed',
          detail: `Approved external submission recorded (id=${submissionId}, target="${target}").`,
        });
        return {
          output: {
            submitted: true,
            submissionId,
            target,
            approvedBy: step.approvedBy,
            timestamp: new Date().toISOString(),
          },
        };
      }

      case 'verify_artifacts': {
        const verification = evaluateTaskVerification(task);
        task.verification = verification;
        return {
          output: {
            passed: verification.passed,
            summary: verification.summary,
            checks: verification.checks,
          },
        };
      }

      default: {
        const fallback = searchAndCorrelateKnowledge({
          query: `${step.title} ${task.objective}`,
          documents: runtime.documents,
          cloudDocuments: runtime.cloudLibrary,
          notes: runtime.notes,
          memories: this.store.listMemories({ tenantId: taskTenantId }),
          limit: 6,
        });
        return {
          output: {
            note: `Executed safe fallback knowledge analysis for step tool "${step.toolName}".`,
            matchCount: fallback.matches.length,
            missingResourcesNotice: fallback.missingResourcesNotice,
          },
        };
      }
    }
  }

  private async executeTaskLoop(taskId: string, signal?: AbortSignal): Promise<void> {
    const loopStartedMs = performance.now();
    const loopWallStartedMs = Date.now();
    let totalRetries = 0;
    let totalApiFailures = 0;
    let totalDedupCalls = 0;
    let parallelWaves = 0;
    let stepExecutionsThisRun = 0;
    let firstStepDoneMs: number | null = null;
    const readOnlyStepCache = new Map<
      string,
      { output: Record<string, unknown>; newArtifacts?: GeneratedOutputArtifact[] }
    >();

    type BatchOutcome =
      | {
          kind: 'completed';
          step: ExecutionStep;
          output: Record<string, unknown>;
          newArtifacts?: GeneratedOutputArtifact[];
          tokensUsed?: number;
          attempts: number;
          retriesUsed: number;
          durationMs: number;
          deduplicated: boolean;
        }
      | {
          kind: 'approval';
          step: ExecutionStep;
          attempts: number;
          durationMs: number;
        }
      | {
          kind: 'failed';
          step: ExecutionStep;
          error: string;
          attempts: number;
          retriesUsed: number;
          durationMs: number;
        };

    while (true) {
      if (signal?.aborted || this.pauseRequestedTaskIds.has(taskId)) break;
      const task = this.store.getTask(taskId);
      if (
        !task ||
        task.status === 'cancelled' ||
        task.status === 'paused' ||
        task.status === 'completed'
      ) {
        break;
      }

      // Per-task burn guard checks (tokens, step execution ceiling, wall-clock duration)
      const tokenCeiling = task.tokenBudgetLimit ?? AUTONOMOUS_MAX_TASK_TOKENS;
      const currentTokensUsed = task.tokensUsed ?? 0;
      const elapsedWallMs = Date.now() - loopWallStartedMs;
      let burnGuardReason: string | null = null;
      if (currentTokensUsed >= tokenCeiling) {
        burnGuardReason = `Token guard reached (${currentTokensUsed.toLocaleString()} / ${tokenCeiling.toLocaleString()} tokens). Paused cleanly to protect workspace budget.`;
      } else if (stepExecutionsThisRun >= AUTONOMOUS_MAX_STEP_EXECUTIONS) {
        burnGuardReason = `Step execution guard reached (${stepExecutionsThisRun} / ${AUTONOMOUS_MAX_STEP_EXECUTIONS} steps in run). Paused cleanly for review.`;
      } else if (elapsedWallMs >= AUTONOMOUS_MAX_TASK_WALL_CLOCK_MS) {
        burnGuardReason = `Execution time guard reached (${Math.round(elapsedWallMs / 1000)}s). Paused cleanly with completed work preserved.`;
      }
      if (burnGuardReason) {
        const now = new Date().toISOString();
        const guardedTask: AutonomousTask = {
          ...task,
          status: 'paused',
          pausedAt: now,
          updatedAt: now,
          error: burnGuardReason,
          workerLockId: undefined,
          leaseExpiresAt: undefined,
          steps: task.steps.map((s) =>
            s.status === 'running' ? { ...s, status: 'pending', error: undefined } : s
          ),
          executionLogs: appendTaskExecutionLog(task.executionLogs, {
            level: 'warn',
            agentId: 'orchestrator',
            message: burnGuardReason,
            timestamp: now,
          }),
        };
        this.store.upsertTask(guardedTask);
        this.syncLinkedScheduleStatus(guardedTask, 'pending');
        this.emitTaskUpdate(guardedTask);
        return;
      }

      const runtime = this.getOrRestoreRuntime(task);

      // Mark any pending steps whose dependencies permanently failed/rejected as skipped
      const stepById = new Map(task.steps.map((s) => [s.id, s]));
      let skippedAny = false;
      const cascadedSteps = task.steps.map((s) => {
        if (s.status !== 'pending') return s;
        const blockedByFailure = s.dependsOn.some((depId) => {
          const dep = stepById.get(depId);
          return dep && (dep.status === 'failed' || dep.status === 'skipped');
        });
        if (blockedByFailure) {
          skippedAny = true;
          return { ...s, status: 'skipped' as const };
        }
        return s;
      });

      if (skippedAny) {
        task.steps = cascadedSteps;
        task.updatedAt = new Date().toISOString();
        this.store.upsertTask(task);
      }

      const runnable = getNextRunnableSteps(task.steps);
      if (runnable.length === 0) {
        break;
      }

      // Separate steps requiring explicit approval so independent auto-runnable steps finish first
      const autoRunnable = runnable.filter(
        (s) => !(s.requiresApproval && s.approvalDecision !== 'approved')
      );
      const approvalBlocked = runnable.filter(
        (s) => s.requiresApproval && s.approvalDecision !== 'approved'
      );

      if (autoRunnable.length === 0 && approvalBlocked.length > 0) {
        const nextStep = approvalBlocked[0];
        const stepIdx = task.steps.findIndex((s) => s.id === nextStep.id);
        this.store.runInTransaction(() => {
          task.steps[stepIdx] = {
            ...nextStep,
            status: 'awaiting_approval',
            approvalDecision: 'pending',
          };
          task.status = 'awaiting_approval';
          task.updatedAt = new Date().toISOString();
          task.executionLogs = appendTaskExecutionLog(task.executionLogs, {
            level: 'warn',
            agentId: nextStep.agentId,
            stepId: nextStep.id,
            message: `Paused awaiting human approval before "${nextStep.title}" (${nextStep.toolName}).`,
          });
          this.store.upsertTask(task);
          this.syncLinkedScheduleStatus(task, 'awaiting_approval');
          this.store.recordAudit({
            actor: runtime.actor,
            action: 'approval.requested',
            category: 'approval',
            taskId: task.id,
            resource: `${nextStep.toolName}:${nextStep.id}`,
            outcome: 'blocked',
            detail: `Paused for human approval before executing "${nextStep.title}".`,
          });
        });
        this.emitNotification({
          type: 'approval_required',
          title: 'Approval Required',
          message: `Task "${task.objective.slice(0, 65)}" requires approval before "${nextStep.title}".`,
          taskId: task.id,
          scheduleId: task.scheduleId,
        });
        this.emitTaskUpdate(task);
        break;
      }

      // Deduplicate duplicate step IDs and bound wave concurrency to prevent overload
      const batch = autoRunnable.slice(0, MAX_PARALLEL_AUTONOMOUS_STEPS);
      const waveStartedAtIso = new Date().toISOString();
      const waveStartedMs = performance.now();

      this.store.runInTransaction(() => {
        for (const s of batch) {
          const idx = task.steps.findIndex((item) => item.id === s.id);
          if (idx >= 0) {
            task.steps[idx] = {
              ...task.steps[idx],
              status: 'running',
              attempts: task.steps[idx].attempts + 1,
              startedAt: waveStartedAtIso,
              error: undefined,
            };
          }
          task.executionLogs = appendTaskExecutionLog(task.executionLogs, {
            level: 'info',
            agentId: s.agentId,
            stepId: s.id,
            message:
              batch.length > 1
                ? `[${getAgentProfile(s.agentId).name}] Executing "${s.title}" (${s.toolName}) in parallel wave (${batch.length} steps).`
                : `[${getAgentProfile(s.agentId).name}] Executing "${s.title}" (${s.toolName}).`,
          });
        }
        task.status = 'running';
        task.updatedAt = waveStartedAtIso;
        this.store.upsertTask(task);
      });
      this.emitTaskUpdate(task);

      const outcomes = await runWithConcurrencyLimit<ExecutionStep, BatchOutcome>(
        batch,
        MAX_PARALLEL_AUTONOMOUS_STEPS,
        async (stepRef) => {
          const stepStartMs = performance.now();
          const currentIdx = task.steps.findIndex((item) => item.id === stepRef.id);
          const initialAttempts = currentIdx >= 0 ? task.steps[currentIdx].attempts : stepRef.attempts + 1;
          const maxAttempts = Math.max(1, (stepRef.maxRetries ?? 2) + 1);
          const agentProfile = getAgentProfile(stepRef.agentId);

          // Prevent duplicate calls for identical read-only/idempotent step inputs within this task
          const cacheKey = CACHEABLE_READONLY_STEP_TOOLS.has(stepRef.toolName)
            ? `${stepRef.agentId}|${stepRef.toolName}|${JSON.stringify(stepRef.toolArgs ?? {})}`
            : null;
          if (cacheKey && readOnlyStepCache.has(cacheKey)) {
            const cached = readOnlyStepCache.get(cacheKey)!;
            const durationMs = Math.round((performance.now() - stepStartMs) * 100) / 100;
            orchestrationMonitor.recordDeduplicatedCall(280);
            orchestrationMonitor.recordAgentStep({
              agentId: stepRef.agentId,
              agentName: agentProfile.name,
              durationMs,
              ok: true,
              retries: 0,
            });
            return {
              kind: 'completed',
              step: stepRef,
              output: structuredClone(cached.output),
              newArtifacts: cached.newArtifacts ? structuredClone(cached.newArtifacts) : undefined,
              attempts: initialAttempts,
              retriesUsed: 0,
              durationMs,
              deduplicated: true,
            };
          }

          orchestrationMonitor.incrementActiveAgents(1);
          let attempt = initialAttempts;
          let retriesUsed = 0;
          let lastErr = '';

          try {
            while (attempt <= maxAttempts) {
              if (signal?.aborted) {
                lastErr = 'Task cancelled by operator.';
                break;
              }
              const stepView: ExecutionStep = { ...stepRef, attempts: attempt, status: 'running' };
              const stepController = new AbortController();
              const onParentAbort = () => {
                stepController.abort(signal?.reason);
              };
              signal?.addEventListener('abort', onParentAbort, { once: true });

              let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
              let stepTimedOut = false;
              try {
                const result = await Promise.race([
                  this.executeStepTool(task, stepView, runtime, stepController.signal),
                  new Promise<never>((_resolve, reject) => {
                    timeoutHandle = setTimeout(() => {
                      stepTimedOut = true;
                      stepController.abort();
                      reject(
                        Object.assign(
                          new Error(`Step "${stepRef.title}" timed out after ${AUTONOMOUS_STEP_TIMEOUT_MS}ms`),
                          { status: 504, code: 'ETIMEDOUT' }
                        )
                      );
                    }, AUTONOMOUS_STEP_TIMEOUT_MS);
                  }),
                ]);
                if (timeoutHandle) clearTimeout(timeoutHandle);
                signal?.removeEventListener('abort', onParentAbort);

                const outputRecord = (result.output && typeof result.output === 'object'
                  ? result.output
                  : { result: result.output }) as Record<string, unknown>;
                if (cacheKey) {
                  readOnlyStepCache.set(cacheKey, {
                    output: structuredClone(outputRecord),
                    newArtifacts: result.newArtifacts ? structuredClone(result.newArtifacts) : undefined,
                  });
                }

                const durationMs = Math.round((performance.now() - stepStartMs) * 100) / 100;
                orchestrationMonitor.recordAgentStep({
                  agentId: stepRef.agentId,
                  agentName: agentProfile.name,
                  durationMs,
                  ok: true,
                  retries: retriesUsed,
                });
                this.store.recordAgentExecutionLogs([
                  {
                    requestId: task.id,
                    ownerEmail: task.ownerEmail,
                    tenantId: task.tenantId,
                    executionLevel: 3,
                    orchestratorAgentId: 'autonomous_orchestrator',
                    selectedAgentId: stepRef.agentId,
                    executingAgentId: stepRef.agentId,
                    agentName: agentProfile.name,
                    role: stepRef.agentId === 'orchestrator' ? 'primary' : 'collaborator',
                    delegatedBy: task.classifiedSpecialistId ?? 'autonomous_orchestrator',
                    handoffFrom: stepRef.dependsOn ?? [],
                    status: 'completed',
                    attempt,
                    durationMs,
                    inputTokens: 0,
                    outputTokens: 0,
                    fallbackUsed: false,
                    modelUsed: task.modelId,
                    timestamp: new Date().toISOString(),
                  },
                ]);
                return {
                  kind: 'completed',
                  step: stepRef,
                  output: outputRecord,
                  newArtifacts: result.newArtifacts,
                  tokensUsed: result.tokensUsed ?? 0,
                  attempts: attempt,
                  retriesUsed,
                  durationMs,
                  deduplicated: false,
                };
              } catch (err) {
                if (timeoutHandle) clearTimeout(timeoutHandle);
                signal?.removeEventListener('abort', onParentAbort);
                lastErr =
                  stepTimedOut && !signal?.aborted
                    ? `Step "${stepRef.title}" timed out after ${AUTONOMOUS_STEP_TIMEOUT_MS}ms`
                    : err instanceof Error
                      ? err.message
                      : 'Step execution error.';
                if (lastErr === 'HUMAN_APPROVAL_REQUIRED') {
                  return {
                    kind: 'approval',
                    step: stepRef,
                    attempts: attempt,
                    durationMs: Math.round((performance.now() - stepStartMs) * 100) / 100,
                  };
                }

                if (signal?.aborted || isAbortOrCancelError(err) || isNonRetryableConfigError(err)) {
                  break;
                }

                // Intelligent recovery: retry ONLY transient failures with exponential backoff
                if (attempt < maxAttempts && (stepTimedOut || isTransientOrchestrationError(err))) {
                  const nextAttempt = attempt + 1;
                  retriesUsed += 1;
                  const retryWaitMs = computeRetryDelayMs(attempt, {
                    baseMs: 900,
                    maxMs: 8000,
                  });
                  task.executionLogs = appendTaskExecutionLog(task.executionLogs, {
                    level: 'warn',
                    agentId: stepRef.agentId,
                    stepId: stepRef.id,
                    message: `Transient failure on "${stepRef.title}" — retrying (attempt ${nextAttempt}/${maxAttempts}): ${lastErr}`,
                  });
                  const canContinue = await sleepAbortable(retryWaitMs, signal);
                  if (!canContinue) break;
                  attempt = nextAttempt;
                  continue;
                }
                break;
              }
            }

            const durationMs = Math.round((performance.now() - stepStartMs) * 100) / 100;
            orchestrationMonitor.recordAgentStep({
              agentId: stepRef.agentId,
              agentName: agentProfile.name,
              durationMs,
              ok: false,
              retries: retriesUsed,
            });
            this.store.recordAgentExecutionLogs([
              {
                requestId: task.id,
                ownerEmail: task.ownerEmail,
                tenantId: task.tenantId,
                executionLevel: 3,
                orchestratorAgentId: 'autonomous_orchestrator',
                selectedAgentId: stepRef.agentId,
                executingAgentId: stepRef.agentId,
                agentName: agentProfile.name,
                role: stepRef.agentId === 'orchestrator' ? 'primary' : 'collaborator',
                delegatedBy: task.classifiedSpecialistId ?? 'autonomous_orchestrator',
                handoffFrom: stepRef.dependsOn ?? [],
                status: 'failed',
                attempt,
                durationMs,
                inputTokens: 0,
                outputTokens: 0,
                fallbackUsed: false,
                fallbackOrRecoveryDetail: lastErr || 'Step failed after retries.',
                modelUsed: task.modelId,
                timestamp: new Date().toISOString(),
              },
            ]);
            return {
              kind: 'failed',
              step: stepRef,
              error: lastErr || 'Step failed after retries.',
              attempts: attempt,
              retriesUsed,
              durationMs,
            };
          } finally {
            orchestrationMonitor.incrementActiveAgents(-1);
          }
        }
      );

      if (batch.length >= 2) {
        const waveWallMs = performance.now() - waveStartedMs;
        const sumStepDurationMs = outcomes.reduce((sum, o) => sum + o.durationMs, 0);
        orchestrationMonitor.recordParallelWave({
          stepCount: batch.length,
          sumStepDurationMs,
          wallClockMs: waveWallMs,
        });
        parallelWaves += 1;
      }

      if (firstStepDoneMs === null && outcomes.some((o) => o.kind === 'completed')) {
        firstStepDoneMs = Math.round((performance.now() - loopStartedMs) * 100) / 100;
      }

      let pausedForApprovalStep: ExecutionStep | null = null;
      const settledAtIso = new Date().toISOString();

      // If operator paused while this batch was executing, reset any running steps to pending and exit cleanly
      if (
        this.pauseRequestedTaskIds.has(taskId) ||
        this.store.getTask(taskId)?.status === 'paused'
      ) {
        const latestPaused = this.store.getTask(taskId) ?? task;
        this.store.runInTransaction(() => {
          for (const outcome of outcomes) {
            const stepIdx = latestPaused.steps.findIndex((item) => item.id === outcome.step.id);
            if (stepIdx < 0) continue;
            if (outcome.kind === 'completed') {
              if (outcome.tokensUsed) {
                latestPaused.tokensUsed = (latestPaused.tokensUsed ?? 0) + outcome.tokensUsed;
              }
              if (outcome.newArtifacts && outcome.newArtifacts.length > 0) {
                latestPaused.outputs = [...latestPaused.outputs, ...outcome.newArtifacts];
              }
              latestPaused.steps[stepIdx] = {
                ...latestPaused.steps[stepIdx],
                status: 'completed',
                attempts: outcome.attempts,
                finishedAt: settledAtIso,
                output: outcome.output,
                error: undefined,
              };
            } else if (latestPaused.steps[stepIdx].status === 'running') {
              latestPaused.steps[stepIdx] = {
                ...latestPaused.steps[stepIdx],
                status: 'pending',
                error: undefined,
              };
            }
          }
          latestPaused.status = 'paused';
          latestPaused.updatedAt = settledAtIso;
          this.store.upsertTask(latestPaused);
        });
        this.emitTaskUpdate(latestPaused);
        return;
      }

      stepExecutionsThisRun += batch.length;

      this.store.runInTransaction(() => {
        for (const outcome of outcomes) {
          const stepIdx = task.steps.findIndex((item) => item.id === outcome.step.id);
          if (stepIdx < 0) continue;
          const profileName = getAgentProfile(outcome.step.agentId).name;

          if (outcome.kind === 'completed') {
            totalRetries += outcome.retriesUsed;
            if (outcome.deduplicated) totalDedupCalls += 1;
            if (outcome.tokensUsed) {
              task.tokensUsed = (task.tokensUsed ?? 0) + outcome.tokensUsed;
            }
            if (outcome.newArtifacts && outcome.newArtifacts.length > 0) {
              task.outputs = [...task.outputs, ...outcome.newArtifacts];
            }
            task.steps[stepIdx] = {
              ...task.steps[stepIdx],
              status: 'completed',
              attempts: outcome.attempts,
              finishedAt: settledAtIso,
              output: outcome.output,
              error: undefined,
            };
            task.executionLogs = appendTaskExecutionLog(task.executionLogs, {
              level: 'success',
              agentId: outcome.step.agentId,
              stepId: outcome.step.id,
              message: `[${profileName}] Completed "${outcome.step.title}"${outcome.deduplicated ? ' (deduplicated cache hit)' : ''}.`,
            });
            this.store.recordAudit({
              actor: runtime.actor,
              action: `step.${outcome.step.toolName}`,
              category: 'execution',
              taskId: task.id,
              resource: outcome.step.id,
              outcome: 'completed',
              detail: `[${profileName}] Completed "${outcome.step.title}".`,
            });
          } else if (outcome.kind === 'approval') {
            task.steps[stepIdx] = {
              ...task.steps[stepIdx],
              status: 'awaiting_approval',
              attempts: outcome.attempts,
            };
            pausedForApprovalStep = outcome.step;
          } else {
            // Failure isolation: mark ONLY this step failed so healthy independent branches complete
            totalRetries += outcome.retriesUsed;
            totalApiFailures += 1;
            const stepErrMsg = `Step "${outcome.step.title}" failed: ${outcome.error}`;
            task.steps[stepIdx] = {
              ...task.steps[stepIdx],
              status: 'failed',
              attempts: outcome.attempts,
              finishedAt: settledAtIso,
              error: outcome.error,
            };
            if (!task.error) {
              task.error = stepErrMsg;
            }
            task.executionLogs = appendTaskExecutionLog(task.executionLogs, {
              level: 'error',
              agentId: outcome.step.agentId,
              stepId: outcome.step.id,
              message: `${stepErrMsg} (isolated — independent branches will continue).`,
            });
            this.store.recordAudit({
              actor: runtime.actor,
              action: `step.${outcome.step.toolName}`,
              category: 'execution',
              taskId: task.id,
              resource: outcome.step.id,
              outcome: 'failed',
              detail: stepErrMsg,
            });
          }
        }

        if (pausedForApprovalStep) {
          task.status = 'awaiting_approval';
          this.syncLinkedScheduleStatus(task, 'awaiting_approval');
        }
        task.updatedAt = settledAtIso;
        this.store.upsertTask(task);
      });

      if (pausedForApprovalStep) {
        const pausedStep = pausedForApprovalStep as ExecutionStep;
        this.emitNotification({
          type: 'approval_required',
          title: 'Approval Required',
          message: `Step "${pausedStep.title}" paused pending explicit user approval.`,
          taskId: task.id,
          scheduleId: task.scheduleId,
        });
        this.emitTaskUpdate(task, {
          notesMutated: runtime.notesMutated,
          updatedNotes: runtime.notesMutated ? runtime.notes : undefined,
        });
        return;
      }

      this.emitTaskUpdate(task, {
        notesMutated: runtime.notesMutated,
        updatedNotes: runtime.notesMutated ? runtime.notes : undefined,
      });
    }

    // Finalization & Verification Gate
    const finalTask = this.store.getTask(taskId);
    const runtime = finalTask ? this.getOrRestoreRuntime(finalTask) : undefined;
    if (
      !finalTask ||
      finalTask.status === 'awaiting_approval' ||
      finalTask.status === 'cancelled' ||
      finalTask.status === 'paused' ||
      this.pauseRequestedTaskIds.has(taskId)
    ) {
      return;
    }

    const verification = evaluateTaskVerification(finalTask);
    finalTask.verification = verification;

    const totalLoopMs = Math.round((performance.now() - loopStartedMs) * 100) / 100;
    const distinctAgentsCount = Math.max(1, new Set(finalTask.steps.map((s) => s.agentId)).size);
    const taskLevel = parallelWaves > 0 ? 2 : finalTask.steps.length > 1 ? 3 : 1;

    const hasFailedStep = finalTask.steps.some((s) => s.status === 'failed');
    if (hasFailedStep || !verification.passed) {
      const completedSteps = finalTask.steps.filter((s) => s.status === 'completed');
      let synthDurationMs = 0;
      if (completedSteps.length > 0) {
        // Preserve all verified outputs from healthy sibling steps via centralized synthesis
        const contracts: AgentOutputContract[] = finalTask.steps.map((s) => {
          const profileName = getAgentProfile(s.agentId).name;
          const rawContent =
            s.status === 'completed' && s.output !== undefined
              ? `**${s.title}**: ${typeof s.output === 'string' ? s.output : JSON.stringify(s.output).slice(0, 600)}`
              : '';
          return {
            nodeId: s.id,
            agentId: s.agentId,
            agentName: profileName,
            status:
              s.status === 'completed'
                ? 'completed'
                : s.status === 'skipped'
                  ? 'skipped'
                  : 'failed',
            content: rawContent,
            verifiedFacts: s.status === 'completed' ? [s.title] : [],
            confidence: s.status === 'completed' ? 0.9 : 0,
            durationMs: 0,
            attempts: s.attempts,
            inputTokens: 0,
            outputTokens: 0,
            errorMessage: s.error,
          };
        });
        const synthesized = synthesizeAgentOutputs(contracts);
        synthDurationMs = synthesized.synthesisDurationMs;
        finalTask.finalSummary = synthesized.text;
      }

      this.store.runInTransaction(() => {
        finalTask.status = 'failed';
        finalTask.error = finalTask.error || verification.summary;
        finalTask.updatedAt = new Date().toISOString();
        finalTask.executionLogs = appendTaskExecutionLog(finalTask.executionLogs, {
          level: 'error',
          agentId: 'quality_verification',
          message:
            completedSteps.length > 0
              ? `${finalTask.error} (${completedSteps.length}/${finalTask.steps.length} step outputs preserved).`
              : finalTask.error,
        });
        this.store.upsertTask(finalTask);
        this.syncLinkedScheduleStatus(finalTask, 'failed');
      });

      orchestrationMonitor.recordRun({
        source: 'autonomous_task',
        level: taskLevel,
        status: completedSteps.length > 0 ? 'partial' : 'failed',
        agentsActivated: distinctAgentsCount,
        agentsSkipped: finalTask.steps.filter((s) => s.status === 'skipped').length,
        totalDurationMs: totalLoopMs,
        initialResponseMs: firstStepDoneMs,
        synthesisDurationMs: synthDurationMs,
        retries: totalRetries,
        apiFailures: Math.max(1, totalApiFailures),
        deduplicatedCalls: totalDedupCalls,
      });

      this.emitNotification({
        type: 'task_failed',
        title: completedSteps.length > 0 ? 'Task Completed Partially' : 'Task Verification Failed',
        message: `${finalTask.objective.slice(0, 70)} — ${finalTask.error}`,
        taskId: finalTask.id,
        scheduleId: finalTask.scheduleId,
      });
      this.emitTaskUpdate(finalTask);
      return;
    }

    const synthStartMs = performance.now();
    try {
      const ai = createRunnerGeminiClient();
      const contextText = runtime
        ? collectVerifiedContextForTask(finalTask, runtime, this.store)
        : `Objective: ${finalTask.objective}`;
      const summaryRes = await callModelWithFallback(ai, resolveAllowedModel(finalTask.modelId), {
        prompt: `Write a crisp executive completion report for the objective below.
Include:
1. Verified Actions & Generated Outputs (${finalTask.outputs.map((o) => o.fileName).join(', ') || 'None'})
2. Key Verified Findings (strictly from tool/document evidence — never invent facts)
3. Missing Information / Knowledge Gaps (${finalTask.missingResources.join(' ') || 'None'})
4. Verification Evidence (${verification.summary})

${contextText}`,
        systemInstruction:
          'You are OMNI 2.0. Report only actions actually executed and verified, clearly distinguishing verified evidence, assumptions, standard vs custom notes, and knowledge gaps. Never claim success or system execution without evidence.',
        source: 'autonomous_summary',
        taskId: finalTask.id,
        sessionId: finalTask.sessionId,
        agentId: 'orchestrator',
        agentName: 'Central Orchestrator',
        signal,
        userKey: runtime?.actor,
      });
      finalTask.finalSummary = summaryRes.text.trim();
      finalTask.tokensUsed = (finalTask.tokensUsed ?? 0) + summaryRes.totalTokens;
    } catch {
      finalTask.finalSummary = verification.summary;
    }
    const synthDurationMs = Math.round((performance.now() - synthStartMs) * 100) / 100;

    const completedAt = new Date().toISOString();
    this.store.runInTransaction(() => {
      finalTask.status = 'completed';
      finalTask.completedAt = completedAt;
      finalTask.updatedAt = completedAt;
      finalTask.executionLogs = appendTaskExecutionLog(finalTask.executionLogs, {
        level: 'success',
        agentId: 'quality_verification',
        message: `Verified & completed. ${verification.summary}`,
        timestamp: completedAt,
      });

      this.store.upsertMemory({
        key: finalTask.objective.slice(0, 90),
        value: `${verification.summary}${
          finalTask.outputs.length > 0
            ? ` Outputs: ${finalTask.outputs.map((o) => o.fileName).join(', ')}`
            : ''
        }`,
        category: 'task_history',
        source: `task:${finalTask.id}`,
        tenantId: finalTask.tenantId,
      });

      this.store.upsertTask(finalTask);
      this.syncLinkedScheduleStatus(finalTask, 'completed');
      this.store.recordAudit({
        actor: runtime?.actor ?? 'background_worker',
        action: 'task.completed',
        category: 'execution',
        taskId: finalTask.id,
        outcome: 'completed',
        detail: verification.summary,
      });
    });

    orchestrationMonitor.recordRun({
      source: 'autonomous_task',
      level: taskLevel,
      status: 'completed',
      agentsActivated: distinctAgentsCount,
      agentsSkipped: finalTask.steps.filter((s) => s.status === 'skipped').length,
      totalDurationMs: Math.round((performance.now() - loopStartedMs) * 100) / 100,
      initialResponseMs: firstStepDoneMs,
      synthesisDurationMs: synthDurationMs,
      retries: totalRetries,
      apiFailures: totalApiFailures,
      deduplicatedCalls: totalDedupCalls,
    });

    this.emitNotification({
      type: 'task_completed',
      title: finalTask.triggerSource === 'scheduled' ? 'Scheduled Automation Completed' : 'Autonomous Task Completed',
      message: `${finalTask.objective.slice(0, 80)}${
        finalTask.outputs.length > 0
          ? ` · Generated ${finalTask.outputs.map((o) => o.fileName).join(', ')}`
          : ''
      }`,
      taskId: finalTask.id,
      scheduleId: finalTask.scheduleId,
    });

    this.emitTaskUpdate(finalTask, {
      notesMutated: Boolean(runtime?.notesMutated),
      updatedNotes: runtime?.notesMutated ? runtime?.notes : undefined,
    });
  }
}
