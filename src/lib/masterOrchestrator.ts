import { performance } from 'node:perf_hooks';
import { SPECIALIZED_AGENTS } from './autonomous.ts';
import {
  buildSpecialistSystemInstruction,
  ENTERPRISE_SPECIALIST_AGENTS,
  getEnterpriseSpecialist,
  getFallbackSpecialistCandidates,
  type AgentRoutingDecision,
  type EnterpriseSpecialistId,
  type EnterpriseSpecialistSpec,
} from './multiAgentRouter.ts';
import {
  buildOrchestrationPlan,
  compressIntermediateOutput,
  isTransientOrchestrationError,
  OrchestrationCoordinator,
  orchestrationMonitor,
  type AgentNodeHandlerResult,
  type ExecutionLevelNumber,
  type OrchestrationConfig,
  type OrchestrationPlan,
  type SynthesizedResponse,
} from './orchestrationEngine.ts';
import type { RagQueryResult } from './ragEngine.ts';

export type AgentCircuitState = 'closed' | 'open' | 'half_open';

export interface AgentHealthSnapshot {
  agentId: string;
  agentName: string;
  category: 'specialist' | 'autonomous';
  circuitState: AgentCircuitState;
  consecutiveFailures: number;
  failureThreshold: number;
  cooldownMs: number;
  activeConcurrent: number;
  maxConcurrent: number;
  queuedWaiters: number;
  totalSuccesses: number;
  totalFailures: number;
  totalReassigned: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastErrorReason: string | null;
}

export interface AgentHealthRegistryOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  maxConcurrentPerAgent?: number;
  slotWaitTimeoutMs?: number;
}

interface InternalAgentHealthState {
  agentId: string;
  agentName: string;
  category: 'specialist' | 'autonomous';
  circuitState: AgentCircuitState;
  consecutiveFailures: number;
  openedAt: number | null;
  activeConcurrent: number;
  maxConcurrent: number;
  waiters: Array<{
    resolve: (release: () => void) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    onAbort?: () => void;
    signal?: AbortSignal;
  }>;
  totalSuccesses: number;
  totalFailures: number;
  totalReassigned: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastErrorReason: string | null;
}

export class AgentHealthRegistry {
  private readonly states = new Map<string, InternalAgentHealthState>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly maxConcurrentPerAgent: number;
  private readonly slotWaitTimeoutMs: number;

  constructor(options?: AgentHealthRegistryOptions) {
    this.failureThreshold = Math.max(1, options?.failureThreshold ?? 3);
    this.cooldownMs = Math.max(250, options?.cooldownMs ?? 30_000);
    this.maxConcurrentPerAgent = Math.max(1, options?.maxConcurrentPerAgent ?? 4);
    this.slotWaitTimeoutMs = Math.max(100, options?.slotWaitTimeoutMs ?? 15_000);

    for (const spec of ENTERPRISE_SPECIALIST_AGENTS) {
      this.ensureState(spec.id, spec.name, 'specialist');
    }
    for (const auto of SPECIALIZED_AGENTS) {
      this.ensureState(auto.id, auto.name, 'autonomous');
    }
  }

  private ensureState(
    agentId: string,
    agentName?: string,
    category: 'specialist' | 'autonomous' = 'specialist'
  ): InternalAgentHealthState {
    let existing = this.states.get(agentId);
    if (!existing) {
      const spec = getEnterpriseSpecialist(agentId);
      const auto = SPECIALIZED_AGENTS.find((a) => a.id === agentId);
      existing = {
        agentId,
        agentName: agentName ?? spec?.name ?? auto?.name ?? agentId,
        category: spec ? 'specialist' : auto ? 'autonomous' : category,
        circuitState: 'closed',
        consecutiveFailures: 0,
        openedAt: null,
        activeConcurrent: 0,
        maxConcurrent: this.maxConcurrentPerAgent,
        waiters: [],
        totalSuccesses: 0,
        totalFailures: 0,
        totalReassigned: 0,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastErrorReason: null,
      };
      this.states.set(agentId, existing);
    }
    return existing;
  }

  isCircuitAvailable(agentId: string, nowMs = Date.now()): {
    allowed: boolean;
    state: AgentCircuitState;
    retryAfterMs: number;
  } {
    const st = this.ensureState(agentId);
    if (st.circuitState === 'closed') {
      return { allowed: true, state: 'closed', retryAfterMs: 0 };
    }
    if (st.circuitState === 'open') {
      const elapsed = st.openedAt === null ? this.cooldownMs : Math.max(0, nowMs - st.openedAt);
      if (elapsed >= this.cooldownMs) {
        st.circuitState = 'half_open';
        return { allowed: true, state: 'half_open', retryAfterMs: 0 };
      }
      return {
        allowed: false,
        state: 'open',
        retryAfterMs: Math.max(1, this.cooldownMs - elapsed),
      };
    }
    return { allowed: true, state: 'half_open', retryAfterMs: 0 };
  }

  async acquireSlot(agentId: string, signal?: AbortSignal): Promise<() => void> {
    const st = this.ensureState(agentId);
    if (signal?.aborted) {
      throw Object.assign(new Error(`Execution aborted while waiting for ${st.agentName}`), {
        name: 'AbortError',
      });
    }

    const createRelease = (): (() => void) => {
      let released = false;
      return () => {
        if (released) return;
        released = true;
        st.activeConcurrent = Math.max(0, st.activeConcurrent - 1);
        const nextWaiter = st.waiters.shift();
        if (nextWaiter) {
          clearTimeout(nextWaiter.timer);
          if (nextWaiter.onAbort && nextWaiter.signal) {
            nextWaiter.signal.removeEventListener('abort', nextWaiter.onAbort);
          }
          st.activeConcurrent += 1;
          nextWaiter.resolve(createRelease());
        }
      };
    };

    if (st.activeConcurrent < st.maxConcurrent) {
      st.activeConcurrent += 1;
      return createRelease();
    }

    return new Promise<() => void>((resolve, reject) => {
      const waiter: InternalAgentHealthState['waiters'][number] = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const idx = st.waiters.indexOf(waiter);
          if (idx >= 0) st.waiters.splice(idx, 1);
          if (waiter.onAbort && signal) {
            signal.removeEventListener('abort', waiter.onAbort);
          }
          reject(
            Object.assign(
              new Error(`Specialist "${st.agentName}" concurrency queue saturated (${st.maxConcurrent} active).`),
              { status: 503, code: 'AGENT_CONCURRENCY_LIMIT', retryable: true }
            )
          );
        }, this.slotWaitTimeoutMs),
        signal,
      };

      if (signal) {
        waiter.onAbort = () => {
          clearTimeout(waiter.timer);
          const idx = st.waiters.indexOf(waiter);
          if (idx >= 0) st.waiters.splice(idx, 1);
          reject(
            Object.assign(new Error(`Execution aborted while waiting for ${st.agentName}`), {
              name: 'AbortError',
            })
          );
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }

      st.waiters.push(waiter);
    });
  }

  recordSuccess(agentId: string): void {
    const st = this.ensureState(agentId);
    st.circuitState = 'closed';
    st.consecutiveFailures = 0;
    st.openedAt = null;
    st.totalSuccesses += 1;
    st.lastSuccessAt = new Date().toISOString();
    st.lastErrorReason = null;
  }

  recordFailure(agentId: string, reason: string, countsTowardBreaker = true): void {
    const st = this.ensureState(agentId);
    st.totalFailures += 1;
    st.lastFailureAt = new Date().toISOString();
    st.lastErrorReason = reason.slice(0, 240);

    if (!countsTowardBreaker) return;

    const wasHalfOpen = st.circuitState === 'half_open';
    st.consecutiveFailures += 1;
    if (wasHalfOpen || st.consecutiveFailures >= this.failureThreshold) {
      st.circuitState = 'open';
      st.openedAt = Date.now();
    }
  }

  recordReassignment(agentId: string): void {
    const st = this.ensureState(agentId);
    st.totalReassigned += 1;
  }

  forceOpenCircuit(agentId: string, reason = 'Marked unavailable by operator/health check'): void {
    const st = this.ensureState(agentId);
    st.circuitState = 'open';
    st.openedAt = Date.now();
    st.consecutiveFailures = Math.max(st.consecutiveFailures, this.failureThreshold);
    st.lastFailureAt = new Date().toISOString();
    st.lastErrorReason = reason.slice(0, 240);
  }

  resetAgent(agentId?: string): void {
    if (agentId) {
      const st = this.states.get(agentId);
      if (st) {
        st.circuitState = 'closed';
        st.consecutiveFailures = 0;
        st.openedAt = null;
        st.lastErrorReason = null;
      }
      return;
    }
    for (const st of this.states.values()) {
      st.circuitState = 'closed';
      st.consecutiveFailures = 0;
      st.openedAt = null;
      st.lastErrorReason = null;
    }
  }

  getSnapshot(agentId?: string): AgentHealthSnapshot[] {
    const items = agentId
      ? [this.ensureState(agentId)]
      : Array.from(this.states.values());
    return items.map((st) => ({
      agentId: st.agentId,
      agentName: st.agentName,
      category: st.category,
      circuitState: st.circuitState,
      consecutiveFailures: st.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
      activeConcurrent: st.activeConcurrent,
      maxConcurrent: st.maxConcurrent,
      queuedWaiters: st.waiters.length,
      totalSuccesses: st.totalSuccesses,
      totalFailures: st.totalFailures,
      totalReassigned: st.totalReassigned,
      lastSuccessAt: st.lastSuccessAt,
      lastFailureAt: st.lastFailureAt,
      lastErrorReason: st.lastErrorReason,
    }));
  }
}

export const sharedAgentHealthRegistry = new AgentHealthRegistry({
  failureThreshold: 3,
  cooldownMs: 30_000,
  maxConcurrentPerAgent: 4,
  slotWaitTimeoutMs: 15_000,
});

export interface AgentExecutionTraceEntry {
  nodeId: string;
  selectedAgentId: EnterpriseSpecialistId | string;
  executingAgentId: EnterpriseSpecialistId | string;
  agentName: string;
  role: 'primary' | 'collaborator' | 'fallback';
  delegatedBy: 'master_orchestrator';
  handoffFrom: string[];
  status: 'completed' | 'deduplicated' | 'reassigned' | 'failed' | 'timed_out' | 'skipped';
  durationMs: number;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  modelUsed?: string;
  fallbackUsed: boolean;
  detail?: string;
}

export interface AgentExecutionLogInput {
  requestId: string;
  conversationId?: string;
  ownerEmail?: string;
  tenantId?: string;
  executionLevel: ExecutionLevelNumber;
  orchestratorAgentId: string;
  selectedAgentId: string;
  executingAgentId: string;
  agentName: string;
  role: 'primary' | 'collaborator' | 'fallback';
  delegatedBy: string;
  handoffFrom: string[];
  status: 'completed' | 'deduplicated' | 'reassigned' | 'failed' | 'timed_out' | 'skipped';
  attempt: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  fallbackUsed: boolean;
  fallbackOrRecoveryDetail?: string;
  modelUsed?: string;
  timestamp: string;
}

export interface SpecialistExecutionCallInput {
  specialist: EnterpriseSpecialistSpec;
  role: 'primary' | 'collaborator' | 'fallback';
  systemInstruction: string;
  userPrompt: string;
  allowedTools: string[];
  focusScope: string;
  upstreamOutputs: Record<string, string>;
  maxInputTokens: number;
  maxOutputTokens: number;
  signal: AbortSignal;
  attempt: number;
  isSingleAgentFastPath: boolean;
}

export interface SpecialistExecutionCallOutput extends AgentNodeHandlerResult {
  modelUsed?: string;
  toolEventsCount?: number;
}

export interface OrchestratorSynthesisInput {
  synthesizedText: string;
  userPrompt: string;
  contributingAgents: string[];
  failedAgents: Array<{ agentName: string; reason: string }>;
  conflicts: SynthesizedResponse['conflictsDetected'];
  signal: AbortSignal;
}

export interface OrchestratorProgressEvent {
  stage: 'routing' | 'dispatching_wave' | 'agent_started' | 'agent_reassigned' | 'agent_completed' | 'synthesizing' | 'orchestrator_fallback';
  message: string;
  agentId?: string;
  agentName?: string;
  level?: ExecutionLevelNumber;
}

export interface MasterOrchestratorRequest {
  requestId: string;
  userScope: string;
  ownerEmail?: string;
  conversationId?: string;
  userPrompt: string;
  baseInstruction: string;
  routingDecision: AgentRoutingDecision;
  ragResult?: RagQueryResult | null;
  hasDocuments?: boolean;
  concise?: boolean;
  totalInputBudgetTokens?: number;
  totalOutputBudgetTokens?: number;
  source?: 'chat' | 'chat_stream' | 'coordinator';
  allowPeerFallback?: boolean;
  recordOrchestrationMonitor?: boolean;
  externalSignal?: AbortSignal;
  onProgress?: (event: OrchestratorProgressEvent) => void;
  executeSpecialistCall: (input: SpecialistExecutionCallInput) => Promise<SpecialistExecutionCallOutput>;
  synthesizeStreamCall?: (
    input: OrchestratorSynthesisInput
  ) => Promise<{ content: string; inputTokens?: number; outputTokens?: number; modelUsed?: string }>;
}

export interface MasterOrchestratorResult {
  plan: OrchestrationPlan;
  status: 'completed' | 'partial' | 'failed';
  finalText: string;
  trace: AgentExecutionTraceEntry[];
  executionLogs: AgentExecutionLogInput[];
  orchestratorFallbackUsed: boolean;
  orchestratorFallbackReason?: string;
  partialExecution: boolean;
  totalDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedTokensSaved: number;
  deduplicatedCount: number;
  totalRetries: number;
  apiFailures: number;
  modelUsed?: string;
  toolEventsCount: number;
}

function shouldCountFailureTowardCircuit(err: unknown): boolean {
  if (!err) return true;
  const anyErr = err as { name?: string; status?: number; code?: string; message?: string };
  if (anyErr.name === 'AbortError' && anyErr.code !== 'ETIMEDOUT') return false;
  if (anyErr.status === 400 || anyErr.status === 401 || anyErr.status === 403 || anyErr.status === 422) {
    return false;
  }
  const msg = String(anyErr.message || err).toLowerCase();
  if (/gemini_api_key|api_key_invalid|invalid\s+api\s+key|blocked\s+by\s+.*security|operation\s+cancelled/i.test(msg)) {
    return false;
  }
  return true;
}

function isPermanentConfigOrCancelError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { name?: string; status?: number; code?: string; message?: string };
  if (anyErr.name === 'AbortError' && anyErr.code !== 'ETIMEDOUT') return true;
  if (anyErr.status === 400 || anyErr.status === 401 || anyErr.status === 403) return true;
  const msg = String(anyErr.message || err).toLowerCase();
  return /gemini_api_key|api_key_invalid|invalid\s+api\s+key|prompt\s+injection|blocked\s+by/i.test(msg);
}

function formatRagContextForSpecialist(ragResult?: RagQueryResult | null): string {
  if (!ragResult) return '';
  if (!Array.isArray(ragResult.results) || ragResult.results.length === 0) {
    if (
      ragResult.lowConfidenceAbstention &&
      ragResult.totalDocumentsScanned > 0 &&
      ragResult.missingCoverageNotice
    ) {
      return `[RAG Grounding Notice]: ${ragResult.missingCoverageNotice}`;
    }
    return '';
  }
  const lines = ragResult.results
    .slice(0, 4)
    .map(
      (h, i) =>
        `[${h.referenceCode || i + 1}] ${h.documentTitle} (${h.platform} · ${Math.round(h.combinedScore * 100)}%): ${h.excerpt.slice(0, 650)}`
    );
  if (ragResult.lowConfidenceAbstention && ragResult.missingCoverageNotice) {
    lines.push(`[Confidence Caveat]: ${ragResult.missingCoverageNotice}`);
  }
  if (ragResult.outdatedWarnings.length > 0) {
    lines.push(`[Outdated Source Warning]: ${ragResult.outdatedWarnings[0]}`);
  }
  return lines.join('\n');
}

function formatUpstreamOutputsText(upstreamOutputs: Record<string, string>): string {
  const entries = Object.entries(upstreamOutputs);
  if (entries.length === 0) return '';
  return entries
    .map(([agentName, content]) => `#### Upstream Output from ${agentName}\n${content}`)
    .join('\n\n');
}

export class MasterOrchestratorEngine {
  private readonly healthRegistry: AgentHealthRegistry;
  private readonly coordinator: OrchestrationCoordinator;
  private readonly coordinatorConfig?: Partial<OrchestrationConfig>;

  constructor(options?: {
    healthRegistry?: AgentHealthRegistry;
    coordinatorConfig?: Partial<OrchestrationConfig>;
  }) {
    this.healthRegistry = options?.healthRegistry ?? sharedAgentHealthRegistry;
    this.coordinatorConfig = options?.coordinatorConfig;
    this.coordinator = new OrchestrationCoordinator(options?.coordinatorConfig);
  }

  getHealthRegistry(): AgentHealthRegistry {
    return this.healthRegistry;
  }

  getCoalescerStats() {
    return this.coordinator.getCoalescerStats();
  }

  private pickHealthyFallbackSpecialist(
    failedId: EnterpriseSpecialistId,
    excludeIds: Set<string>
  ): EnterpriseSpecialistSpec | null {
    const candidates = getFallbackSpecialistCandidates(failedId);
    for (const candidate of candidates) {
      if (excludeIds.has(candidate.id)) continue;
      if (this.healthRegistry.isCircuitAvailable(candidate.id).allowed) {
        return candidate;
      }
    }
    return null;
  }

  async orchestrate(req: MasterOrchestratorRequest): Promise<MasterOrchestratorResult> {
    const startedMs = performance.now();
    const recordMonitor = req.recordOrchestrationMonitor !== false;
    const allowPeerFallback = req.allowPeerFallback !== false;
    const ragContext = formatRagContextForSpecialist(req.ragResult);

    let plan: OrchestrationPlan;
    try {
      const totalIn = req.totalInputBudgetTokens ?? 6_000;
      const totalOut = req.totalOutputBudgetTokens ?? 2_048;
      if (!Number.isFinite(totalIn) || totalIn <= 0 || !Number.isFinite(totalOut) || totalOut <= 0) {
        throw new Error('Orchestration plan invalid: non-positive or non-finite token budget');
      }
      plan = buildOrchestrationPlan({
        prompt: req.userPrompt,
        decision: req.routingDecision,
        hasDocuments: req.hasDocuments,
        totalInputTokens: totalIn,
        totalOutputTokens: totalOut,
        config: this.coordinatorConfig,
      });
    } catch (planErr) {
      const reason = planErr instanceof Error ? planErr.message : 'Master orchestrator planning failure';
      return this.executeOrchestratorFailureFallback(req, reason, ragContext, startedMs, recordMonitor);
    }

    // LEVEL 1 — Single-specialist fast execution path (preserves low latency & streaming)
    if (plan.level === 1 && plan.nodes.length === 1) {
      return this.executeSingleSpecialistPath(
        req,
        plan,
        ragContext,
        startedMs,
        allowPeerFallback,
        recordMonitor,
        false
      );
    }

    // LEVEL 2 / LEVEL 3 — Multi-specialist DAG coordinated execution
    try {
      return await this.executeMultiSpecialistPath(
        req,
        plan,
        ragContext,
        startedMs,
        allowPeerFallback,
        recordMonitor
      );
    } catch (orchestratorErr) {
      const msg = orchestratorErr instanceof Error ? orchestratorErr.message : String(orchestratorErr);
      if (isPermanentConfigOrCancelError(orchestratorErr)) {
        throw orchestratorErr;
      }
      // Recover from unexpected coordinator/orchestration-layer panic via primary specialist fallback
      if (/governance\s+rejected|orchestration\s+panic|plan\s+invalid/i.test(msg)) {
        return this.executeOrchestratorFailureFallback(req, msg, ragContext, startedMs, recordMonitor);
      }
      throw orchestratorErr;
    }
  }

  private async executeSingleSpecialistPath(
    req: MasterOrchestratorRequest,
    plan: OrchestrationPlan,
    ragContext: string,
    startedMs: number,
    allowPeerFallback: boolean,
    recordMonitor: boolean,
    orchestratorFallbackUsed: boolean,
    orchestratorFallbackReason?: string
  ): Promise<MasterOrchestratorResult> {
    const node = plan.nodes[0];
    const primarySpec =
      getEnterpriseSpecialist(node.agentId) ?? req.routingDecision.primaryAgent;

    const excludeIds = new Set<string>([primarySpec.id]);
    let executingSpec = primarySpec;
    let role: 'primary' | 'fallback' = 'primary';
    let fallbackUsed = orchestratorFallbackUsed;
    let reassignedFromName: string | null = null;
    const trace: AgentExecutionTraceEntry[] = [];
    const logs: AgentExecutionLogInput[] = [];
    const timestamp = new Date().toISOString();

    const circuitCheck = this.healthRegistry.isCircuitAvailable(primarySpec.id);
    if (!circuitCheck.allowed) {
      const candidate = allowPeerFallback
        ? this.pickHealthyFallbackSpecialist(primarySpec.id, excludeIds)
        : null;
      if (!candidate) {
        const err = Object.assign(
          new Error(
            `Specialist "${primarySpec.name}" is temporarily unavailable (circuit breaker open; retry in ${Math.ceil(circuitCheck.retryAfterMs / 1000)}s).`
          ),
          { status: 503, code: 'CIRCUIT_OPEN', retryable: true }
        );
        trace.push({
          nodeId: node.nodeId,
          selectedAgentId: primarySpec.id,
          executingAgentId: primarySpec.id,
          agentName: primarySpec.name,
          role: 'primary',
          delegatedBy: 'master_orchestrator',
          handoffFrom: [],
          status: 'failed',
          durationMs: Math.round((performance.now() - startedMs) * 100) / 100,
          attempts: 0,
          inputTokens: 0,
          outputTokens: 0,
          fallbackUsed,
          detail: err.message,
        });
        logs.push(this.toLogEntry(req, plan, trace[0], timestamp, err.message));
        if (recordMonitor) {
          this.recordMonitor(req.source ?? 'chat', plan.level, 'failed', trace, 0, 1, 0, startedMs);
        }
        throw err;
      }

      this.healthRegistry.recordReassignment(primarySpec.id);
      reassignedFromName = primarySpec.name;
      executingSpec = candidate;
      excludeIds.add(candidate.id);
      role = 'fallback';
      fallbackUsed = true;
      req.onProgress?.({
        stage: 'agent_reassigned',
        message: `${primarySpec.shortName} circuit open; Master Orchestrator reassigning to ${candidate.shortName}...`,
        agentId: candidate.id,
        agentName: candidate.name,
        level: plan.level,
      });
      trace.push({
        nodeId: node.nodeId,
        selectedAgentId: primarySpec.id,
        executingAgentId: primarySpec.id,
        agentName: primarySpec.name,
        role: 'primary',
        delegatedBy: 'master_orchestrator',
        handoffFrom: [],
        status: 'reassigned',
        durationMs: 0,
        attempts: 0,
        inputTokens: 0,
        outputTokens: 0,
        fallbackUsed: true,
        detail: `Circuit breaker open; task reassigned to ${candidate.name}.`,
      });
      logs.push(this.toLogEntry(req, plan, trace[0], timestamp, trace[0].detail));
    }

    req.onProgress?.({
      stage: 'agent_started',
      message: `Master Orchestrator routing to ${executingSpec.name}...`,
      agentId: executingSpec.id,
      agentName: executingSpec.name,
      level: plan.level,
    });

    const invokeSpecialist = async (
      spec: EnterpriseSpecialistSpec,
      execRole: 'primary' | 'fallback',
      extraDetail?: string
    ) => {
      const nodeStart = performance.now();
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      req.externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
      const release = await this.healthRegistry.acquireSlot(spec.id, controller.signal);

      try {
        const systemInstruction = buildSpecialistSystemInstruction(spec, {
          baseInstruction: req.baseInstruction,
          role: execRole,
          focusScope: node.focusScope,
          ragContext,
          crossPlatformWarning: req.routingDecision.platformIsolationWarning,
          concise: req.concise,
        });
        const output = await req.executeSpecialistCall({
          specialist: spec,
          role: execRole,
          systemInstruction,
          userPrompt: req.userPrompt,
          allowedTools: spec.allowedTools,
          focusScope: node.focusScope,
          upstreamOutputs: {},
          maxInputTokens: node.maxInputTokens,
          maxOutputTokens: node.maxOutputTokens,
          signal: controller.signal,
          attempt: 1,
          isSingleAgentFastPath: true,
        });
        this.healthRegistry.recordSuccess(spec.id);
        const dur = Math.round((performance.now() - nodeStart) * 100) / 100;
        const inTok = output.inputTokens ?? Math.ceil((systemInstruction.length + req.userPrompt.length) / 4);
        const outTok = output.outputTokens ?? Math.ceil(output.content.length / 4);
        return {
          output,
          durationMs: dur,
          inputTokens: inTok,
          outputTokens: outTok,
          detail: extraDetail,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        this.healthRegistry.recordFailure(spec.id, reason, shouldCountFailureTowardCircuit(err));
        throw Object.assign(err instanceof Error ? err : new Error(reason), {
          _failedDurationMs: Math.round((performance.now() - nodeStart) * 100) / 100,
        });
      } finally {
        release();
        req.externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    };

    try {
      const execRes = await invokeSpecialist(
        executingSpec,
        role,
        reassignedFromName
          ? `Executed as fallback after ${reassignedFromName} unavailability.`
          : orchestratorFallbackReason
            ? `Orchestrator fallback: ${orchestratorFallbackReason}`
            : undefined
      );

      const finalTrace: AgentExecutionTraceEntry = {
        nodeId: role === 'fallback' ? `${node.nodeId}_fallback` : node.nodeId,
        selectedAgentId: primarySpec.id,
        executingAgentId: executingSpec.id,
        agentName: executingSpec.name,
        role,
        delegatedBy: 'master_orchestrator',
        handoffFrom: reassignedFromName ? [reassignedFromName] : [],
        status: 'completed',
        durationMs: execRes.durationMs,
        attempts: 1,
        inputTokens: execRes.inputTokens,
        outputTokens: execRes.outputTokens,
        modelUsed: execRes.output.modelUsed,
        fallbackUsed,
        detail: execRes.detail,
      };
      trace.push(finalTrace);
      logs.push(this.toLogEntry(req, plan, finalTrace, timestamp, execRes.detail));

      const totalDurationMs = Math.round((performance.now() - startedMs) * 100) / 100;
      const skippedTokensSaved = plan.skippedAgents.reduce((s, a) => s + a.estimatedTokensSaved, 0);

      if (recordMonitor) {
        this.recordMonitor(
          req.source ?? 'chat',
          plan.level,
          'completed',
          trace,
          0,
          0,
          skippedTokensSaved,
          startedMs
        );
      }

      req.onProgress?.({
        stage: 'agent_completed',
        message: `${executingSpec.name} completed.`,
        agentId: executingSpec.id,
        agentName: executingSpec.name,
        level: plan.level,
      });

      return {
        plan,
        status: 'completed',
        finalText: execRes.output.content,
        trace,
        executionLogs: logs,
        orchestratorFallbackUsed: fallbackUsed,
        orchestratorFallbackReason:
          orchestratorFallbackReason ??
          (reassignedFromName
            ? `Circuit breaker open for ${reassignedFromName}; reassigned to ${executingSpec.name}`
            : undefined),
        partialExecution: false,
        totalDurationMs,
        totalInputTokens: execRes.inputTokens,
        totalOutputTokens: execRes.outputTokens,
        estimatedTokensSaved: skippedTokensSaved,
        deduplicatedCount: 0,
        totalRetries: 0,
        apiFailures: 0,
        modelUsed: execRes.output.modelUsed,
        toolEventsCount: execRes.output.toolEventsCount ?? 0,
      };
    } catch (primaryErr) {
      const primaryReason = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      const primaryFailDur = (primaryErr as { _failedDurationMs?: number })._failedDurationMs ?? 0;

      const failedEntry: AgentExecutionTraceEntry = {
        nodeId: node.nodeId,
        selectedAgentId: primarySpec.id,
        executingAgentId: executingSpec.id,
        agentName: executingSpec.name,
        role,
        delegatedBy: 'master_orchestrator',
        handoffFrom: [],
        status: role === 'primary' && allowPeerFallback && !isPermanentConfigOrCancelError(primaryErr) ? 'reassigned' : 'failed',
        durationMs: primaryFailDur,
        attempts: 1,
        inputTokens: 0,
        outputTokens: 0,
        fallbackUsed,
        detail: primaryReason,
      };

      const canFallback =
        allowPeerFallback &&
        role === 'primary' &&
        !isPermanentConfigOrCancelError(primaryErr);
      const peer = canFallback
        ? this.pickHealthyFallbackSpecialist(primarySpec.id, excludeIds)
        : null;

      if (!peer) {
        failedEntry.status = 'failed';
        trace.push(failedEntry);
        logs.push(this.toLogEntry(req, plan, failedEntry, timestamp, primaryReason));
        if (recordMonitor) {
          this.recordMonitor(req.source ?? 'chat', plan.level, 'failed', trace, 0, 1, 0, startedMs);
        }
        throw primaryErr;
      }

      this.healthRegistry.recordReassignment(primarySpec.id);
      req.onProgress?.({
        stage: 'agent_reassigned',
        message: `${primarySpec.shortName} failed (${primaryReason.slice(0, 60)}); reassigning to ${peer.shortName}...`,
        agentId: peer.id,
        agentName: peer.name,
        level: plan.level,
      });

      trace.push(failedEntry);
      logs.push(this.toLogEntry(req, plan, failedEntry, timestamp, `Failed and reassigned: ${primaryReason}`));

      try {
        const peerRes = await invokeSpecialist(
          peer,
          'fallback',
          `Fallback execution after ${primarySpec.name} failure: ${primaryReason.slice(0, 120)}`
        );
        const peerTrace: AgentExecutionTraceEntry = {
          nodeId: `${node.nodeId}_fallback`,
          selectedAgentId: primarySpec.id,
          executingAgentId: peer.id,
          agentName: peer.name,
          role: 'fallback',
          delegatedBy: 'master_orchestrator',
          handoffFrom: [primarySpec.name],
          status: 'completed',
          durationMs: peerRes.durationMs,
          attempts: 1,
          inputTokens: peerRes.inputTokens,
          outputTokens: peerRes.outputTokens,
          modelUsed: peerRes.output.modelUsed,
          fallbackUsed: true,
          detail: peerRes.detail,
        };
        trace.push(peerTrace);
        logs.push(this.toLogEntry(req, plan, peerTrace, timestamp, peerRes.detail));

        if (recordMonitor) {
          this.recordMonitor(req.source ?? 'chat', plan.level, 'completed', trace, 1, 1, 0, startedMs);
        }

        return {
          plan,
          status: 'completed',
          finalText: peerRes.output.content,
          trace,
          executionLogs: logs,
          orchestratorFallbackUsed: true,
          orchestratorFallbackReason: `Reassigned from ${primarySpec.name} to ${peer.name} after error`,
          partialExecution: false,
          totalDurationMs: Math.round((performance.now() - startedMs) * 100) / 100,
          totalInputTokens: peerRes.inputTokens,
          totalOutputTokens: peerRes.outputTokens,
          estimatedTokensSaved: 0,
          deduplicatedCount: 0,
          totalRetries: 1,
          apiFailures: 1,
          modelUsed: peerRes.output.modelUsed,
          toolEventsCount: peerRes.output.toolEventsCount ?? 0,
        };
      } catch (peerErr) {
        const peerReason = peerErr instanceof Error ? peerErr.message : String(peerErr);
        const peerFailTrace: AgentExecutionTraceEntry = {
          nodeId: `${node.nodeId}_fallback`,
          selectedAgentId: primarySpec.id,
          executingAgentId: peer.id,
          agentName: peer.name,
          role: 'fallback',
          delegatedBy: 'master_orchestrator',
          handoffFrom: [primarySpec.name],
          status: 'failed',
          durationMs: (peerErr as { _failedDurationMs?: number })._failedDurationMs ?? 0,
          attempts: 1,
          inputTokens: 0,
          outputTokens: 0,
          fallbackUsed: true,
          detail: peerReason,
        };
        trace.push(peerFailTrace);
        logs.push(this.toLogEntry(req, plan, peerFailTrace, timestamp, peerReason));
        if (recordMonitor) {
          this.recordMonitor(req.source ?? 'chat', plan.level, 'failed', trace, 1, 2, 0, startedMs);
        }
        throw peerErr;
      }
    }
  }

  private async executeMultiSpecialistPath(
    req: MasterOrchestratorRequest,
    plan: OrchestrationPlan,
    ragContext: string,
    startedMs: number,
    allowPeerFallback: boolean,
    recordMonitor: boolean
  ): Promise<MasterOrchestratorResult> {
    const planAgentIds = new Set(plan.nodes.map((n) => n.agentId));
    const nodeMeta = new Map<
      string,
      {
        selectedAgentId: string;
        executingAgentId: string;
        agentName: string;
        role: 'primary' | 'collaborator' | 'fallback';
        fallbackUsed: boolean;
        handoffFrom: string[];
        modelUsed?: string;
        toolEventsCount: number;
        detail?: string;
        preReassignedEntry?: AgentExecutionTraceEntry;
      }
    >();

    const nodeById = new Map(plan.nodes.map((n) => [n.nodeId, n]));
    const modeLabel = plan.level === 3 ? 'Level 3 Sequential' : 'Level 2 Parallel';

    req.onProgress?.({
      stage: 'dispatching_wave',
      message: `Master Orchestrator coordinating ${plan.nodes.length} specialists (${modeLabel})...`,
      level: plan.level,
    });

    const execResult = await this.coordinator.executePlan({
      plan,
      userScope: req.userScope,
      promptFingerprint: req.requestId,
      externalSignal: req.externalSignal,
      recordTelemetry: false,
      handler: async (ctx) => {
        const requestedSpec = getEnterpriseSpecialist(ctx.node.agentId);
        if (!requestedSpec) {
          throw Object.assign(new Error(`Unknown specialist "${ctx.node.agentId}".`), {
            status: 400,
            retryable: false,
          });
        }

        const parentNames = ctx.node.dependsOn
          .map((depId) => nodeById.get(depId)?.agentName)
          .filter((v): v is string => Boolean(v));

        let executingSpec = requestedSpec;
        let execRole: 'primary' | 'collaborator' | 'fallback' = ctx.node.role;
        let fallbackUsed = false;
        let preReassignedEntry: AgentExecutionTraceEntry | undefined;

        const circuit = this.healthRegistry.isCircuitAvailable(requestedSpec.id);
        if (!circuit.allowed) {
          const exclude = new Set(planAgentIds);
          const peer = allowPeerFallback
            ? this.pickHealthyFallbackSpecialist(requestedSpec.id, exclude)
            : null;
          if (!peer) {
            throw Object.assign(
              new Error(
                `Specialist "${requestedSpec.name}" circuit breaker open (retry in ${Math.ceil(circuit.retryAfterMs / 1000)}s).`
              ),
              { status: 503, code: 'CIRCUIT_OPEN', retryable: false }
            );
          }
          planAgentIds.add(peer.id);
          this.healthRegistry.recordReassignment(requestedSpec.id);
          executingSpec = peer;
          execRole = 'fallback';
          fallbackUsed = true;
          preReassignedEntry = {
            nodeId: `${ctx.node.nodeId}_orig`,
            selectedAgentId: requestedSpec.id,
            executingAgentId: requestedSpec.id,
            agentName: requestedSpec.name,
            role: ctx.node.role,
            delegatedBy: 'master_orchestrator',
            handoffFrom: parentNames,
            status: 'reassigned',
            durationMs: 0,
            attempts: 0,
            inputTokens: 0,
            outputTokens: 0,
            fallbackUsed: true,
            detail: `Circuit breaker open; reassigned to ${peer.name}.`,
          };
          req.onProgress?.({
            stage: 'agent_reassigned',
            message: `${requestedSpec.shortName} unavailable; reassigning node to ${peer.shortName}...`,
            agentId: peer.id,
            agentName: peer.name,
            level: plan.level,
          });
        }

        const runNodeSpecialist = async (
          spec: EnterpriseSpecialistSpec,
          roleForCall: 'primary' | 'collaborator' | 'fallback',
          detail?: string
        ): Promise<SpecialistExecutionCallOutput> => {
          req.onProgress?.({
            stage: 'agent_started',
            message: `Executing ${spec.name}...`,
            agentId: spec.id,
            agentName: spec.name,
            level: plan.level,
          });
          const release = await this.healthRegistry.acquireSlot(spec.id, ctx.signal);
          try {
            const upstreamText = formatUpstreamOutputsText(ctx.upstreamOutputs);
            const systemInstruction = buildSpecialistSystemInstruction(spec, {
              baseInstruction: req.baseInstruction,
              role: roleForCall,
              focusScope: ctx.node.focusScope,
              upstreamContext: upstreamText || undefined,
              ragContext,
              crossPlatformWarning: req.routingDecision.platformIsolationWarning,
              concise: req.concise,
            });
            const out = await req.executeSpecialistCall({
              specialist: spec,
              role: roleForCall,
              systemInstruction,
              userPrompt: req.userPrompt,
              allowedTools: spec.allowedTools,
              focusScope: ctx.node.focusScope,
              upstreamOutputs: ctx.upstreamOutputs,
              maxInputTokens: ctx.node.maxInputTokens,
              maxOutputTokens: ctx.node.maxOutputTokens,
              signal: ctx.signal,
              attempt: ctx.attempt,
              isSingleAgentFastPath: false,
            });
            this.healthRegistry.recordSuccess(spec.id);
            nodeMeta.set(ctx.node.nodeId, {
              selectedAgentId: requestedSpec.id,
              executingAgentId: spec.id,
              agentName: spec.name,
              role: roleForCall,
              fallbackUsed: fallbackUsed || roleForCall === 'fallback',
              handoffFrom: parentNames,
              modelUsed: out.modelUsed,
              toolEventsCount: out.toolEventsCount ?? 0,
              detail,
              preReassignedEntry,
            });
            req.onProgress?.({
              stage: 'agent_completed',
              message: `${spec.shortName} completed.`,
              agentId: spec.id,
              agentName: spec.name,
              level: plan.level,
            });
            return out;
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            this.healthRegistry.recordFailure(spec.id, errMsg, shouldCountFailureTowardCircuit(err));
            throw err;
          } finally {
            release();
          }
        };

        try {
          return await runNodeSpecialist(
            executingSpec,
            execRole,
            preReassignedEntry ? `Fallback for ${requestedSpec.name}` : undefined
          );
        } catch (nodeErr) {
          const maxAttempts = Math.max(1, ctx.node.maxRetries + 1);
          const willRetryInCoordinator =
            ctx.attempt < maxAttempts &&
            isTransientOrchestrationError(nodeErr) &&
            !ctx.signal.aborted;
          if (
            !willRetryInCoordinator &&
            allowPeerFallback &&
            execRole !== 'fallback' &&
            !isPermanentConfigOrCancelError(nodeErr)
          ) {
            const exclude = new Set(planAgentIds);
            const peer = this.pickHealthyFallbackSpecialist(requestedSpec.id, exclude);
            if (peer) {
              planAgentIds.add(peer.id);
              this.healthRegistry.recordReassignment(requestedSpec.id);
              const reason = nodeErr instanceof Error ? nodeErr.message : String(nodeErr);
              preReassignedEntry = {
                nodeId: `${ctx.node.nodeId}_orig`,
                selectedAgentId: requestedSpec.id,
                executingAgentId: requestedSpec.id,
                agentName: requestedSpec.name,
                role: ctx.node.role,
                delegatedBy: 'master_orchestrator',
                handoffFrom: parentNames,
                status: 'reassigned',
                durationMs: 0,
                attempts: ctx.attempt,
                inputTokens: 0,
                outputTokens: 0,
                fallbackUsed: true,
                detail: `Failed (${reason.slice(0, 120)}); reassigned to ${peer.name}.`,
              };
              req.onProgress?.({
                stage: 'agent_reassigned',
                message: `${requestedSpec.shortName} failed; Master Orchestrator reassigning to ${peer.shortName}...`,
                agentId: peer.id,
                agentName: peer.name,
                level: plan.level,
              });
              return await runNodeSpecialist(
                peer,
                'fallback',
                `Reassigned after ${requestedSpec.name} failure`
              );
            }
          }
          throw nodeErr;
        }
      },
    });

    const timestamp = new Date().toISOString();
    const trace: AgentExecutionTraceEntry[] = [];
    const logs: AgentExecutionLogInput[] = [];
    let toolEventsCount = 0;

    for (const out of execResult.outputs) {
      const meta = nodeMeta.get(out.nodeId);
      const node = nodeById.get(out.nodeId);
      const parentNames = (node?.dependsOn ?? [])
        .map((depId) => nodeById.get(depId)?.agentName)
        .filter((v): v is string => Boolean(v));

      if (meta?.preReassignedEntry) {
        trace.push(meta.preReassignedEntry);
        logs.push(
          this.toLogEntry(
            req,
            plan,
            meta.preReassignedEntry,
            timestamp,
            meta.preReassignedEntry.detail
          )
        );
      }

      const status: AgentExecutionTraceEntry['status'] =
        out.status === 'cancelled' || out.status === 'pending' || out.status === 'running'
          ? 'failed'
          : out.status;
      const entry: AgentExecutionTraceEntry = {
        nodeId: out.nodeId,
        selectedAgentId: meta?.selectedAgentId ?? out.agentId,
        executingAgentId: meta?.executingAgentId ?? out.agentId,
        agentName: meta?.agentName ?? out.agentName,
        role: meta?.role ?? node?.role ?? 'collaborator',
        delegatedBy: 'master_orchestrator',
        handoffFrom: meta?.handoffFrom ?? parentNames,
        status,
        durationMs: out.durationMs,
        attempts: out.attempts,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        modelUsed: meta?.modelUsed,
        fallbackUsed: meta?.fallbackUsed ?? false,
        detail: out.errorMessage ?? meta?.detail,
      };
      toolEventsCount += meta?.toolEventsCount ?? 0;
      trace.push(entry);
      logs.push(this.toLogEntry(req, plan, entry, timestamp, entry.detail));
    }

    if (execResult.status === 'failed' || execResult.status === 'cancelled') {
      if (recordMonitor) {
        this.recordMonitor(
          req.source ?? 'chat',
          plan.level,
          'failed',
          trace,
          execResult.totalRetries,
          execResult.apiFailures,
          execResult.estimatedTokensSaved,
          startedMs
        );
      }
      const firstErr =
        execResult.synthesized.failedAgents[0]?.reason ??
        'All specialist executions failed.';
      throw Object.assign(new Error(firstErr), { status: 503, code: 'MULTI_AGENT_FAILED' });
    }

    let finalText = execResult.synthesized.text;
    let totalInputTokens = execResult.totalInputTokens;
    let totalOutputTokens = execResult.totalOutputTokens;
    let primaryModelUsed = trace.find((t) => t.modelUsed)?.modelUsed;

    const completedCount = execResult.outputs.filter(
      (o) => o.status === 'completed' || o.status === 'deduplicated'
    ).length;

    if (completedCount >= 2 && req.synthesizeStreamCall && !req.externalSignal?.aborted) {
      req.onProgress?.({
        stage: 'synthesizing',
        message: `Master Orchestrator synthesizing ${completedCount} specialist outputs...`,
        level: plan.level,
      });
      try {
        const synthController = new AbortController();
        const onExtAbort = () => synthController.abort();
        req.externalSignal?.addEventListener('abort', onExtAbort, { once: true });
        try {
          const synthOut = await req.synthesizeStreamCall({
            synthesizedText: compressIntermediateOutput(execResult.synthesized.text, 12_000).text,
            userPrompt: req.userPrompt,
            contributingAgents: execResult.synthesized.contributingAgents,
            failedAgents: execResult.synthesized.failedAgents,
            conflicts: execResult.synthesized.conflictsDetected,
            signal: synthController.signal,
          });
          if (synthOut.content && synthOut.content.trim().length > 0) {
            finalText = synthOut.content.trim();
            // Ensure partial-execution disclosure is never dropped by narrative polish
            if (
              execResult.synthesized.partialResult &&
              !/scope\s+limitations|unavailable\s+for\s+this\s+pass/i.test(finalText)
            ) {
              const limitLines = execResult.synthesized.failedAgents.map(
                (f) => `- **${f.agentName}**: ${f.reason}`
              );
              finalText += `\n\n### Scope Limitations\nSome specialist checks did not complete in this pass:\n${limitLines.join('\n')}`;
            }
          }
          totalInputTokens += synthOut.inputTokens ?? 0;
          totalOutputTokens += synthOut.outputTokens ?? 0;
          primaryModelUsed = synthOut.modelUsed ?? primaryModelUsed;
        } finally {
          req.externalSignal?.removeEventListener('abort', onExtAbort);
        }
      } catch {
        // Synthesis polish failure degrades safely to deterministic synthesizeAgentOutputs() text
      }
    }

    const totalDurationMs = Math.round((performance.now() - startedMs) * 100) / 100;
    const status: MasterOrchestratorResult['status'] =
      execResult.status === 'partial' ? 'partial' : 'completed';

    if (recordMonitor) {
      this.recordMonitor(
        req.source ?? 'chat',
        plan.level,
        status,
        trace,
        execResult.totalRetries,
        execResult.apiFailures,
        execResult.estimatedTokensSaved,
        startedMs
      );
    }

    return {
      plan,
      status,
      finalText,
      trace,
      executionLogs: logs,
      orchestratorFallbackUsed: trace.some((t) => t.fallbackUsed),
      orchestratorFallbackReason: trace.find((t) => t.fallbackUsed)?.detail,
      partialExecution: status === 'partial',
      totalDurationMs,
      totalInputTokens,
      totalOutputTokens,
      estimatedTokensSaved: execResult.estimatedTokensSaved,
      deduplicatedCount: execResult.deduplicatedCount,
      totalRetries: execResult.totalRetries,
      apiFailures: execResult.apiFailures,
      modelUsed: primaryModelUsed,
      toolEventsCount,
    };
  }

  private async executeOrchestratorFailureFallback(
    req: MasterOrchestratorRequest,
    reason: string,
    ragContext: string,
    startedMs: number,
    recordMonitor: boolean
  ): Promise<MasterOrchestratorResult> {
    req.onProgress?.({
      stage: 'orchestrator_fallback',
      message: `Master Orchestrator fallback engaged (${reason.slice(0, 60)}); delegating safely to ${req.routingDecision.primaryAgent.shortName}...`,
      agentId: req.routingDecision.primaryAgent.id,
      agentName: req.routingDecision.primaryAgent.name,
      level: 1,
    });

    const primary = req.routingDecision.primaryAgent;
    const fallbackPlan: OrchestrationPlan = {
      planId: `fb_${req.requestId.slice(0, 8)}`,
      level: 1,
      category: 'single_agent',
      categoryLabel: 'Level 1 · Orchestrator Fallback',
      rationale: `Orchestrator fallback engaged due to planning/coordination error: ${reason}`,
      nodes: [
        {
          nodeId: `node_0_${primary.id}`,
          agentId: primary.id,
          agentName: primary.name,
          role: 'primary',
          responsibilityKey: `fallback:${primary.id}`,
          focusScope: `Handle request directly via ${primary.shortName} under orchestrator recovery.`,
          isolationRule: primary.isolationRule,
          dependsOn: [],
          maxInputTokens: req.totalInputBudgetTokens ?? 6_000,
          maxOutputTokens: req.totalOutputBudgetTokens ?? 2_048,
          timeoutMs: 30_000,
          maxRetries: 1,
          depth: 1,
          authorizedBy: 'orchestrator',
        },
      ],
      waves: [[`node_0_${primary.id}`]],
      skippedAgents: [],
      maxConcurrency: 1,
      overallDeadlineMs: 45_000,
      totalTokenBudget: (req.totalInputBudgetTokens ?? 6_000) + (req.totalOutputBudgetTokens ?? 2_048),
      maxDepth: 1,
      governanceValidated: true,
    };

    return this.executeSingleSpecialistPath(
      req,
      fallbackPlan,
      ragContext,
      startedMs,
      req.allowPeerFallback !== false,
      recordMonitor,
      true,
      reason
    );
  }

  private toLogEntry(
    req: MasterOrchestratorRequest,
    plan: OrchestrationPlan,
    entry: AgentExecutionTraceEntry,
    timestamp: string,
    detail?: string
  ): AgentExecutionLogInput {
    return {
      requestId: req.requestId,
      conversationId: req.conversationId,
      ownerEmail: req.ownerEmail,
      executionLevel: plan.level,
      orchestratorAgentId: 'master_orchestrator',
      selectedAgentId: entry.selectedAgentId,
      executingAgentId: entry.executingAgentId,
      agentName: entry.agentName,
      role: entry.role,
      delegatedBy: entry.delegatedBy,
      handoffFrom: entry.handoffFrom,
      status: entry.status,
      attempt: entry.attempts,
      durationMs: entry.durationMs,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      fallbackUsed: entry.fallbackUsed,
      fallbackOrRecoveryDetail: detail,
      modelUsed: entry.modelUsed,
      timestamp,
    };
  }

  private recordMonitor(
    source: 'chat' | 'chat_stream' | 'coordinator',
    level: ExecutionLevelNumber,
    status: 'completed' | 'partial' | 'failed',
    trace: AgentExecutionTraceEntry[],
    retries: number,
    apiFailures: number,
    tokensSaved: number,
    startedMs: number
  ): void {
    const totalDurationMs = Math.round((performance.now() - startedMs) * 100) / 100;
    const totalIn = trace.reduce((s, t) => s + t.inputTokens, 0);
    const totalOut = trace.reduce((s, t) => s + t.outputTokens, 0);
    const activeEntries = trace.filter((t) => t.status !== 'reassigned' && t.status !== 'skipped');
    orchestrationMonitor.recordRun({
      source,
      level,
      status,
      agentsActivated: Math.max(1, activeEntries.length),
      agentsSkipped: trace.filter((t) => t.status === 'skipped').length,
      totalDurationMs,
      initialResponseMs: activeEntries[0]?.durationMs ?? totalDurationMs,
      apiResponseMs: totalDurationMs,
      retries,
      apiFailures,
      deduplicatedCalls: trace.filter((t) => t.status === 'deduplicated').length,
      inputTokens: totalIn,
      outputTokens: totalOut,
      tokensSaved,
      agentDurations: activeEntries.map((t) => ({
        agentId: t.executingAgentId,
        agentName: t.agentName,
        durationMs: t.durationMs,
        ok: t.status === 'completed' || t.status === 'deduplicated',
        retries: Math.max(0, t.attempts - 1),
        tokens: t.inputTokens + t.outputTokens,
      })),
    });
  }
}
