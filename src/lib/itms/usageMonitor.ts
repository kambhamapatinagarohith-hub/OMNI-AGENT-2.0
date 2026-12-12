import { listModelProfiles, getModelProfile } from './modelRegistry.ts';
import type {
  AgentUsageSummary,
  CompactionStage,
  DetailPreference,
  ExecutionMode,
  ItmsExecutionStatus,
  ItmsRequestSource,
  ItmsTelemetrySnapshot,
  ModelUsageSummary,
  OrchestrationUsageSummary,
  PersistedItmsState,
  ProviderTokenUsage,
  SessionUsageSummary,
  TokenExceptionRecord,
  TokenExceptionType,
  TokenOperationLogEntry,
  TokenTrendBucket,
  TokenUsageRecord,
} from './types.ts';

const MAX_RECENT_REQUESTS = 160;
const MAX_RECENT_EXCEPTIONS = 80;
const MAX_TRACKED_AGENTS = 64;
const MAX_TRACKED_MODELS = 32;
const MAX_TRACKED_SESSIONS = 120;
const MAX_TRACKED_ORCHESTRATIONS = 120;
const DAILY_TREND_DAYS = 14;
const WEEKLY_TREND_WEEKS = 8;
const DEFAULT_EXCEPTION_THRESHOLD_TOKENS = 25_000;
const SPIKE_MULTIPLIER = 2.5;
const SPIKE_MIN_PRIOR_SAMPLES = 5;
const SPIKE_MIN_ABSOLUTE_TOKENS = 4_000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function sanitizeLabel(input: unknown, maxLen = 72): string {
  const s = typeof input === 'string' ? input : String(input ?? '');
  return s.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function toUtcDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfUtcDayMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function startOfUtcWeekMs(ms: number): number {
  const d = new Date(ms);
  const diffToMon = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon);
}

function formatShortDayLabel(dayKey: string): string {
  const parsed = Date.parse(`${dayKey}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return dayKey;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(parsed));
}

function resolveDefaultThreshold(): number {
  const raw = typeof process !== 'undefined' ? process.env?.ITMS_TOKEN_EXCEPTION_THRESHOLD : undefined;
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 1_000 && parsed <= 2_000_000) {
    return Math.round(parsed);
  }
  return DEFAULT_EXCEPTION_THRESHOLD_TOKENS;
}

function summarizeOptimizationAction(input: {
  compactionStage: CompactionStage;
  removedRedundantTurns: number;
  skippedAgentCount: number;
  ragSkippedForEfficiency: boolean;
  saved: number;
  tokenLimitRecovered: boolean;
  detailPreference: DetailPreference;
  customAction?: string;
}): string {
  if (input.customAction && input.customAction.trim()) {
    return sanitizeLabel(input.customAction, 120);
  }
  const parts: string[] = [];
  if (input.tokenLimitRecovered) parts.push('token-limit recovery');
  if (input.compactionStage !== 'none') parts.push(`compaction:${input.compactionStage}`);
  if (input.removedRedundantTurns > 0) parts.push(`pruned ${input.removedRedundantTurns} turn(s)`);
  if (input.skippedAgentCount > 0) parts.push(`skipped ${input.skippedAgentCount} agent(s)`);
  if (input.ragSkippedForEfficiency) parts.push('skipped RAG');
  if (input.detailPreference !== 'auto') parts.push(`override:${input.detailPreference}`);
  if (parts.length === 0) {
    return input.saved > 0 ? 'selective prompt trim' : 'standard allocation';
  }
  return parts.join(', ').slice(0, 120);
}

export interface RecordItmsExecutionInput {
  requestId: string;
  source: ItmsRequestSource;
  sessionId?: string;
  orchestrationId?: string;
  taskId?: string;
  model: string;
  mode: ExecutionMode;
  detailPreference?: DetailPreference;
  primaryAgentId: string;
  primaryAgentName: string;
  /** Optional collaborating agent allocations so token consumption is attributed per agent */
  agentShares?: Array<{
    agentId: string;
    agentName: string;
    weight: number;
    allocatedTokens: number;
  }>;
  skippedAgents?: Array<{
    agentId: string;
    agentName: string;
  }>;
  baselineInputTokens: number;
  estimatedInputTokens: number;
  allocatedOutputTokens: number;
  /** Summed provider-reported actual usage across rounds (null/undefined if unavailable) */
  providerUsage?: ProviderTokenUsage | null;
  compactionStage?: CompactionStage;
  removedRedundantTurns?: number;
  ragChunksUsed?: number;
  ragSkippedForEfficiency?: boolean;
  fallbackTriggered?: boolean;
  tokenLimitRecovered?: boolean;
  incompleteResponseDetected?: boolean;
  insufficientBudgetNotice?: boolean;
  optimizationAction?: string;
  executionStatus?: ItmsExecutionStatus;
  rounds?: number;
  /** Optional deterministic ISO timestamp (used in tests/replay) */
  timestampIso?: string;
}

/**
 * Internal ITMS Token Usage Monitor & Traceability Engine.
 *
 * Strictly separates provider-reported actual consumption (`usageSource: 'provider_actual'`)
 * from pre-flight estimates (`usageSource: 'estimated_only'`) — never passes estimates off
 * as actual provider token counts. Stores zero raw user prompt text or PII.
 */
export class TokenUsageMonitor {
  private readonly recentRequests: TokenUsageRecord[] = [];
  private readonly recentExceptions: TokenExceptionRecord[] = [];
  private readonly byModel = new Map<string, ModelUsageSummary>();
  private readonly byAgent = new Map<
    string,
    AgentUsageSummary & { efficiencySum: number; efficiencyCount: number }
  >();
  private readonly bySession = new Map<string, SessionUsageSummary>();
  private readonly byOrchestration = new Map<string, OrchestrationUsageSummary>();
  private readonly dailyBuckets = new Map<string, TokenTrendBucket>();
  private readonly weeklyBuckets = new Map<string, TokenTrendBucket>();

  private exceptionThresholdTokens: number;
  private onChangeListener: ((state: PersistedItmsState) => void) | null = null;

  private totalRequests = 0;
  private providerReportedRequests = 0;
  private estimatedOnlyRequests = 0;

  private actualInputTokens = 0;
  private actualOutputTokens = 0;
  private actualThinkingTokens = 0;
  private actualTotalTokens = 0;

  private estimatedInputTokens = 0;
  private estimatedOutputTokens = 0;
  private baselineInputTokens = 0;
  private inputTokensSaved = 0;

  private allocationEfficiencySum = 0;
  private allocationEfficiencyCount = 0;
  private estimationAccuracySum = 0;
  private estimationAccuracyCount = 0;
  private budgetAllocatedTotal = 0;
  private budgetConsumedTotal = 0;
  private contextOptimizedRequests = 0;

  private readonly modeStats: Record<
    ExecutionMode,
    {
      requests: number;
      actualTotalTokens: number;
      estimatedInputTokens: number;
      baselineInputTokens: number;
      inputTokensSaved: number;
    }
  > = {
    economy: { requests: 0, actualTotalTokens: 0, estimatedInputTokens: 0, baselineInputTokens: 0, inputTokensSaved: 0 },
    balanced: { requests: 0, actualTotalTokens: 0, estimatedInputTokens: 0, baselineInputTokens: 0, inputTokensSaved: 0 },
    advanced: { requests: 0, actualTotalTokens: 0, estimatedInputTokens: 0, baselineInputTokens: 0, inputTokensSaved: 0 },
  };

  private compactionsApplied = 0;
  private redundantTurnsRemoved = 0;
  private redundantAgentsSkipped = 0;
  private ragSkippedForEfficiency = 0;
  private detailOverridesHonored = 0;
  private conciseOverridesHonored = 0;
  private tokenLimitRecoveries = 0;
  private incompleteResponsesDetected = 0;
  private insufficientBudgetNotices = 0;

  private exceptionTotalCount = 0;
  private thresholdViolations = 0;
  private consumptionSpikes = 0;
  private allocationFailures = 0;
  private contextOverflows = 0;

  private seq = 0;

  constructor(options?: { exceptionThresholdTokens?: number }) {
    this.exceptionThresholdTokens =
      options?.exceptionThresholdTokens && options.exceptionThresholdTokens >= 500
        ? Math.round(options.exceptionThresholdTokens)
        : resolveDefaultThreshold();
  }

  setExceptionThresholdTokens(tokens: number): void {
    if (Number.isFinite(tokens) && tokens >= 500 && tokens <= 2_000_000) {
      this.exceptionThresholdTokens = Math.round(tokens);
    }
  }

  setOnChangeListener(listener: ((state: PersistedItmsState) => void) | null): void {
    this.onChangeListener = listener;
  }

  private pushException(entry: Omit<TokenExceptionRecord, 'id'>): void {
    this.seq += 1;
    const record: TokenExceptionRecord = {
      ...entry,
      id: `tex_${Date.now().toString(36)}_${this.seq}`,
    };
    this.exceptionTotalCount += 1;
    if (entry.type === 'threshold_violation') this.thresholdViolations += 1;
    else if (entry.type === 'consumption_spike') this.consumptionSpikes += 1;
    else if (entry.type === 'allocation_failed') this.allocationFailures += 1;
    else if (entry.type === 'context_overflow') this.contextOverflows += 1;

    this.recentExceptions.push(record);
    if (this.recentExceptions.length > MAX_RECENT_EXCEPTIONS) {
      this.recentExceptions.splice(0, this.recentExceptions.length - MAX_RECENT_EXCEPTIONS);
    }
  }

  private pruneOldestMapEntry<T extends { lastUpdatedAt: string }>(
    map: Map<string, T>,
    maxSize: number
  ): void {
    if (map.size <= maxSize) return;
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, v] of map.entries()) {
      const ts = Date.parse(v.lastUpdatedAt) || 0;
      if (ts < oldestTs) {
        oldestTs = ts;
        oldestKey = k;
      }
    }
    if (oldestKey) map.delete(oldestKey);
  }

  private updateTrendBucket(
    map: Map<string, TokenTrendBucket>,
    bucketKey: string,
    label: string,
    delta: {
      actualIn: number;
      actualOut: number;
      actualThink: number;
      actualTotal: number;
      estIn: number;
      saved: number;
      exceptions: number;
    },
    maxBuckets: number
  ): void {
    const existing = map.get(bucketKey) ?? {
      bucket: bucketKey,
      label,
      requests: 0,
      actualInputTokens: 0,
      actualOutputTokens: 0,
      actualThinkingTokens: 0,
      actualTotalTokens: 0,
      estimatedInputTokens: 0,
      inputTokensSaved: 0,
      exceptionsCount: 0,
    };
    existing.requests += 1;
    existing.actualInputTokens += delta.actualIn;
    existing.actualOutputTokens += delta.actualOut;
    existing.actualThinkingTokens += delta.actualThink;
    existing.actualTotalTokens += delta.actualTotal;
    existing.estimatedInputTokens += delta.estIn;
    existing.inputTokensSaved += delta.saved;
    existing.exceptionsCount += delta.exceptions;
    map.set(bucketKey, existing);

    if (map.size > maxBuckets) {
      const sortedKeys = [...map.keys()].sort();
      while (map.size > maxBuckets && sortedKeys.length > 0) {
        const drop = sortedKeys.shift();
        if (drop) map.delete(drop);
      }
    }
  }

  recordExecution(input: RecordItmsExecutionInput): TokenUsageRecord {
    const model = sanitizeLabel(input.model, 64) || 'unknown';
    const profile = getModelProfile(model);
    const primaryAgentId = sanitizeLabel(input.primaryAgentId, 64) || 'general';
    const primaryAgentName = sanitizeLabel(input.primaryAgentName, 96) || primaryAgentId;
    const sessionId = input.sessionId ? sanitizeLabel(input.sessionId, 80) : undefined;
    const orchestrationId = input.orchestrationId
      ? sanitizeLabel(input.orchestrationId, 80)
      : input.taskId
        ? sanitizeLabel(input.taskId, 80)
        : undefined;
    const taskId = input.taskId ? sanitizeLabel(input.taskId, 80) : undefined;
    const mode: ExecutionMode =
      input.mode === 'economy' || input.mode === 'advanced' ? input.mode : 'balanced';
    const detailPreference: DetailPreference =
      input.detailPreference === 'detailed' || input.detailPreference === 'concise'
        ? input.detailPreference
        : 'auto';
    const compactionStage: CompactionStage = input.compactionStage ?? 'none';

    const parsedTs = input.timestampIso ? Date.parse(input.timestampIso) : NaN;
    const nowMs = Number.isFinite(parsedTs) ? parsedTs : Date.now();
    const timestamp = new Date(nowMs).toISOString();

    const baselineIn = Math.max(0, Math.round(Number(input.baselineInputTokens) || 0));
    const estIn = Math.max(0, Math.round(Number(input.estimatedInputTokens) || 0));
    const allocOut = Math.max(1, Math.round(Number(input.allocatedOutputTokens) || 0));

    const hasActual = Boolean(input.providerUsage && input.providerUsage.rawReported);
    const actualIn = hasActual ? Math.max(0, Math.round(input.providerUsage!.inputTokens)) : null;
    const actualOut = hasActual ? Math.max(0, Math.round(input.providerUsage!.outputTokens)) : null;
    const actualThink = hasActual
      ? Math.max(0, Math.round(input.providerUsage!.thinkingTokens))
      : null;
    const actualTotal = hasActual
      ? Math.max(0, Math.round(input.providerUsage!.totalTokens))
      : null;

    const observedTotalTokens = actualTotal !== null ? actualTotal : estIn + allocOut;

    // Evaluate rolling average BEFORE adding current request so spike detection is honest
    const priorSamples = this.providerReportedRequests >= SPIKE_MIN_PRIOR_SAMPLES
      ? this.providerReportedRequests
      : this.totalRequests;
    const priorAvgTokens =
      this.providerReportedRequests >= SPIKE_MIN_PRIOR_SAMPLES
        ? this.actualTotalTokens / this.providerReportedRequests
        : this.totalRequests > 0
          ? (this.estimatedInputTokens + this.estimatedOutputTokens) / this.totalRequests
          : 0;

    const saved = Math.max(0, baselineIn - estIn);
    const savingsPct = baselineIn > 0 ? Math.round((saved / baselineIn) * 1000) / 10 : 0;

    let allocationEfficiencyPct: number | null = null;
    if (hasActual && actualOut !== null && allocOut > 0) {
      allocationEfficiencyPct = Math.min(200, Math.round((actualOut / allocOut) * 1000) / 10);
      this.allocationEfficiencySum += Math.min(100, allocationEfficiencyPct);
      this.allocationEfficiencyCount += 1;
    }

    if (hasActual && actualTotal !== null) {
      this.budgetAllocatedTotal += estIn + allocOut;
      this.budgetConsumedTotal += actualTotal;
    }

    let estimationAccuracyPct: number | null = null;
    if (hasActual && actualIn !== null && actualIn > 0 && estIn > 0) {
      const errRatio = Math.abs(actualIn - estIn) / actualIn;
      estimationAccuracyPct = Math.max(0, Math.round((1 - Math.min(1, errRatio)) * 1000) / 10);
      this.estimationAccuracySum += estimationAccuracyPct;
      this.estimationAccuracyCount += 1;
    }

    this.totalRequests += 1;
    if (hasActual) {
      this.providerReportedRequests += 1;
      this.actualInputTokens += actualIn ?? 0;
      this.actualOutputTokens += actualOut ?? 0;
      this.actualThinkingTokens += actualThink ?? 0;
      this.actualTotalTokens += actualTotal ?? 0;
    } else {
      this.estimatedOnlyRequests += 1;
    }

    this.estimatedInputTokens += estIn;
    this.estimatedOutputTokens += allocOut;
    this.baselineInputTokens += baselineIn;
    this.inputTokensSaved += saved;

    const mStat = this.modeStats[mode];
    mStat.requests += 1;
    mStat.estimatedInputTokens += estIn;
    mStat.baselineInputTokens += baselineIn;
    mStat.inputTokensSaved += saved;
    if (actualTotal !== null) {
      mStat.actualTotalTokens += actualTotal;
    }

    const removedTurns = Math.max(0, Math.round(Number(input.removedRedundantTurns) || 0));
    const skippedList = Array.isArray(input.skippedAgents) ? input.skippedAgents : [];
    const wasOptimized =
      saved > 0 ||
      compactionStage !== 'none' ||
      removedTurns > 0 ||
      skippedList.length > 0 ||
      Boolean(input.ragSkippedForEfficiency);
    if (wasOptimized) this.contextOptimizedRequests += 1;
    if (compactionStage !== 'none') this.compactionsApplied += 1;
    this.redundantTurnsRemoved += removedTurns;
    this.redundantAgentsSkipped += skippedList.length;
    if (input.ragSkippedForEfficiency) this.ragSkippedForEfficiency += 1;
    if (detailPreference === 'detailed') this.detailOverridesHonored += 1;
    if (detailPreference === 'concise') this.conciseOverridesHonored += 1;
    if (input.tokenLimitRecovered) this.tokenLimitRecoveries += 1;
    if (input.incompleteResponseDetected) this.incompleteResponsesDetected += 1;
    if (input.insufficientBudgetNotice) this.insufficientBudgetNotices += 1;

    const requestId = sanitizeLabel(input.requestId, 64) || `req_${this.seq + 1}`;
    const executionStatus: ItmsExecutionStatus =
      input.executionStatus ??
      (input.tokenLimitRecovered
        ? 'recovered'
        : input.incompleteResponseDetected || input.fallbackTriggered || input.insufficientBudgetNotice
          ? 'degraded'
          : 'completed');

    // Automated Exception Monitoring (real observed anomalies only)
    let exceptionsThisRequest = 0;
    const recordExc = (
      type: TokenExceptionType,
      severity: 'warning' | 'critical',
      thresholdTokens: number,
      message: string
    ) => {
      exceptionsThisRequest += 1;
      this.pushException({
        timestamp,
        type,
        severity,
        requestId,
        sessionId,
        orchestrationId,
        agentId: primaryAgentId,
        model,
        observedTokens: observedTotalTokens,
        thresholdTokens,
        message,
      });
    };

    if (observedTotalTokens > this.exceptionThresholdTokens) {
      recordExc(
        'threshold_violation',
        observedTotalTokens > this.exceptionThresholdTokens * 1.5 ? 'critical' : 'warning',
        this.exceptionThresholdTokens,
        `Request consumed ${observedTotalTokens.toLocaleString('en-US')} tokens (threshold ${this.exceptionThresholdTokens.toLocaleString('en-US')}).`
      );
    }

    if (
      priorSamples >= SPIKE_MIN_PRIOR_SAMPLES &&
      priorAvgTokens > 0 &&
      observedTotalTokens >= SPIKE_MIN_ABSOLUTE_TOKENS &&
      observedTotalTokens > priorAvgTokens * SPIKE_MULTIPLIER
    ) {
      const spikeLimit = Math.round(priorAvgTokens * SPIKE_MULTIPLIER);
      recordExc(
        'consumption_spike',
        observedTotalTokens > priorAvgTokens * 4 ? 'critical' : 'warning',
        spikeLimit,
        `Consumption spike: ${observedTotalTokens.toLocaleString('en-US')} tokens exceeded ${SPIKE_MULTIPLIER}x rolling average (${Math.round(priorAvgTokens).toLocaleString('en-US')}).`
      );
    }

    if (input.insufficientBudgetNotice) {
      recordExc(
        'allocation_failed',
        'warning',
        profile.contextWindowTokens,
        `Context budget insufficient for full prompt on ${model}; emergency trimming applied.`
      );
    }

    if (input.tokenLimitRecovered || (executionStatus === 'failed' && compactionStage === 'emergency')) {
      recordExc(
        'context_overflow',
        executionStatus === 'failed' ? 'critical' : 'warning',
        profile.contextWindowTokens,
        input.tokenLimitRecovered
          ? `Provider token-limit overflow intercepted and recovered via compacted retry.`
          : `Context overflow failure on ${model}.`
      );
    }

    // Update model-wise summary (bounded map)
    if (this.byModel.has(model) || this.byModel.size < MAX_TRACKED_MODELS) {
      const mRow = this.byModel.get(model) ?? {
        model,
        provider: profile.provider,
        contextWindowTokens: profile.contextWindowTokens,
        requests: 0,
        providerReportedRequests: 0,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        actualThinkingTokens: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        inputTokensSaved: 0,
      };
      mRow.requests += 1;
      mRow.estimatedInputTokens += estIn;
      mRow.estimatedOutputTokens += allocOut;
      mRow.inputTokensSaved += saved;
      if (hasActual) {
        mRow.providerReportedRequests += 1;
        mRow.actualInputTokens += actualIn ?? 0;
        mRow.actualOutputTokens += actualOut ?? 0;
        mRow.actualThinkingTokens += actualThink ?? 0;
        mRow.actualTotalTokens += actualTotal ?? 0;
      }
      this.byModel.set(model, mRow);
    }

    // Update agent-wise summary across primary + collaborating shares
    const shares =
      Array.isArray(input.agentShares) && input.agentShares.length > 0
        ? input.agentShares
        : [
            {
              agentId: primaryAgentId,
              agentName: primaryAgentName,
              weight: 1,
              allocatedTokens: estIn + allocOut,
            },
          ];

    const totalWeight = shares.reduce((s, a) => s + Math.max(0.01, a.weight), 0) || 1;
    for (const share of shares) {
      const aId = sanitizeLabel(share.agentId, 64) || primaryAgentId;
      const aName = sanitizeLabel(share.agentName, 96) || aId;
      if (!this.byAgent.has(aId) && this.byAgent.size >= MAX_TRACKED_AGENTS) continue;
      const w = Math.max(0.01, share.weight) / totalWeight;
      const row = this.byAgent.get(aId) ?? {
        agentId: aId,
        agentName: aName,
        requests: 0,
        providerReportedRequests: 0,
        totalAllocatedTokens: 0,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        actualThinkingTokens: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        inputTokensSaved: 0,
        skippedAsRedundantCount: 0,
        avgAllocationEfficiencyPct: null,
        efficiencySum: 0,
        efficiencyCount: 0,
      };
      row.requests += 1;
      row.totalAllocatedTokens += Math.max(0, Math.round(share.allocatedTokens || 0));
      row.estimatedInputTokens += Math.round(estIn * w);
      row.estimatedOutputTokens += Math.round(allocOut * w);
      row.inputTokensSaved += Math.round(saved * w);
      if (hasActual) {
        row.providerReportedRequests += 1;
        row.actualInputTokens += Math.round((actualIn ?? 0) * w);
        row.actualOutputTokens += Math.round((actualOut ?? 0) * w);
        row.actualThinkingTokens += Math.round((actualThink ?? 0) * w);
        row.actualTotalTokens += Math.round((actualTotal ?? 0) * w);
        if (allocationEfficiencyPct !== null) {
          row.efficiencySum += Math.min(100, allocationEfficiencyPct);
          row.efficiencyCount += 1;
          row.avgAllocationEfficiencyPct =
            Math.round((row.efficiencySum / row.efficiencyCount) * 10) / 10;
        }
      }
      this.byAgent.set(aId, row);
    }

    // Track skipped redundant collaborators on agent stats
    for (const skipped of skippedList) {
      const sId = sanitizeLabel(skipped.agentId, 64);
      if (!sId) continue;
      if (!this.byAgent.has(sId) && this.byAgent.size >= MAX_TRACKED_AGENTS) continue;
      const row = this.byAgent.get(sId) ?? {
        agentId: sId,
        agentName: sanitizeLabel(skipped.agentName, 96) || sId,
        requests: 0,
        providerReportedRequests: 0,
        totalAllocatedTokens: 0,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        actualThinkingTokens: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        inputTokensSaved: 0,
        skippedAsRedundantCount: 0,
        avgAllocationEfficiencyPct: null,
        efficiencySum: 0,
        efficiencyCount: 0,
      };
      row.skippedAsRedundantCount += 1;
      this.byAgent.set(sId, row);
    }

    // Update per-session rollup
    if (sessionId) {
      const sRow = this.bySession.get(sessionId) ?? {
        sessionId,
        requests: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        inputTokensSaved: 0,
        lastUpdatedAt: timestamp,
      };
      sRow.requests += 1;
      sRow.actualTotalTokens += actualTotal ?? 0;
      sRow.estimatedInputTokens += estIn;
      sRow.inputTokensSaved += saved;
      sRow.lastUpdatedAt = timestamp;
      this.bySession.set(sessionId, sRow);
      this.pruneOldestMapEntry(this.bySession, MAX_TRACKED_SESSIONS);
    }

    // Update per-orchestration / task rollup
    const collaboratingAgentIds = shares
      .map((s) => sanitizeLabel(s.agentId, 64))
      .filter((id) => id && id !== primaryAgentId);

    if (orchestrationId) {
      const oRow = this.byOrchestration.get(orchestrationId) ?? {
        orchestrationId,
        taskId,
        requests: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        inputTokensSaved: 0,
        agentsInvolved: [],
        lastUpdatedAt: timestamp,
      };
      oRow.requests += 1;
      oRow.actualTotalTokens += actualTotal ?? 0;
      oRow.estimatedInputTokens += estIn;
      oRow.inputTokensSaved += saved;
      if (taskId && !oRow.taskId) oRow.taskId = taskId;
      for (const aId of [primaryAgentId, ...collaboratingAgentIds]) {
        if (aId && !oRow.agentsInvolved.includes(aId) && oRow.agentsInvolved.length < 12) {
          oRow.agentsInvolved.push(aId);
        }
      }
      oRow.lastUpdatedAt = timestamp;
      this.byOrchestration.set(orchestrationId, oRow);
      this.pruneOldestMapEntry(this.byOrchestration, MAX_TRACKED_ORCHESTRATIONS);
    }

    // Update daily & weekly trend buckets
    const dayKey = toUtcDayKey(nowMs);
    const weekKey = toUtcDayKey(startOfUtcWeekMs(nowMs));
    const trendDelta = {
      actualIn: actualIn ?? 0,
      actualOut: actualOut ?? 0,
      actualThink: actualThink ?? 0,
      actualTotal: actualTotal ?? 0,
      estIn,
      saved,
      exceptions: exceptionsThisRequest,
    };
    this.updateTrendBucket(
      this.dailyBuckets,
      dayKey,
      formatShortDayLabel(dayKey),
      trendDelta,
      DAILY_TREND_DAYS * 2
    );
    this.updateTrendBucket(
      this.weeklyBuckets,
      weekKey,
      formatShortDayLabel(weekKey),
      trendDelta,
      WEEKLY_TREND_WEEKS * 2
    );

    const optimizationAction = summarizeOptimizationAction({
      compactionStage,
      removedRedundantTurns: removedTurns,
      skippedAgentCount: skippedList.length,
      ragSkippedForEfficiency: Boolean(input.ragSkippedForEfficiency),
      saved,
      tokenLimitRecovered: Boolean(input.tokenLimitRecovered),
      detailPreference,
      customAction: input.optimizationAction,
    });

    this.seq += 1;
    const record: TokenUsageRecord = {
      id: `tok_${nowMs.toString(36)}_${this.seq}`,
      requestId,
      timestamp,
      source: input.source,
      ...(sessionId ? { sessionId } : {}),
      ...(orchestrationId ? { orchestrationId } : {}),
      ...(taskId ? { taskId } : {}),
      model,
      provider: profile.provider,
      mode,
      detailPreference,
      primaryAgentId,
      primaryAgentName,
      collaboratingAgentIds,
      skippedAgentCount: skippedList.length,
      usageSource: hasActual ? 'provider_actual' : 'estimated_only',
      baselineInputTokens: baselineIn,
      estimatedInputTokens: estIn,
      allocatedOutputTokens: allocOut,
      actualInputTokens: actualIn,
      actualOutputTokens: actualOut,
      actualThinkingTokens: actualThink,
      actualTotalTokens: actualTotal,
      inputTokensSaved: saved,
      inputSavingsPct: savingsPct,
      allocationEfficiencyPct,
      estimationAccuracyPct,
      compactionStage,
      removedRedundantTurns: removedTurns,
      ragChunksUsed: Math.max(0, Math.round(Number(input.ragChunksUsed) || 0)),
      ragSkippedForEfficiency: Boolean(input.ragSkippedForEfficiency),
      fallbackTriggered: Boolean(input.fallbackTriggered),
      tokenLimitRecovered: Boolean(input.tokenLimitRecovered),
      incompleteResponseDetected: Boolean(input.incompleteResponseDetected),
      optimizationAction,
      executionStatus,
      finishReason: input.providerUsage?.finishReason,
      rounds: Math.max(1, Math.round(Number(input.rounds) || 1)),
    };

    this.recentRequests.push(record);
    if (this.recentRequests.length > MAX_RECENT_REQUESTS) {
      this.recentRequests.splice(0, this.recentRequests.length - MAX_RECENT_REQUESTS);
    }

    if (this.onChangeListener) {
      try {
        this.onChangeListener(this.exportPersistedState());
      } catch {
        // Persistence hooks must never break live inference monitoring
      }
    }

    return record;
  }

  private buildContiguousDailyTrends(nowMs: number): TokenTrendBucket[] {
    const todayStart = startOfUtcDayMs(nowMs);
    const out: TokenTrendBucket[] = [];
    for (let i = DAILY_TREND_DAYS - 1; i >= 0; i -= 1) {
      const key = toUtcDayKey(todayStart - i * MS_PER_DAY);
      const found = this.dailyBuckets.get(key);
      out.push(
        found
          ? { ...found }
          : {
              bucket: key,
              label: formatShortDayLabel(key),
              requests: 0,
              actualInputTokens: 0,
              actualOutputTokens: 0,
              actualThinkingTokens: 0,
              actualTotalTokens: 0,
              estimatedInputTokens: 0,
              inputTokensSaved: 0,
              exceptionsCount: 0,
            }
      );
    }
    return out;
  }

  private buildContiguousWeeklyTrends(nowMs: number): TokenTrendBucket[] {
    const weekStart = startOfUtcWeekMs(nowMs);
    const out: TokenTrendBucket[] = [];
    for (let w = WEEKLY_TREND_WEEKS - 1; w >= 0; w -= 1) {
      const key = toUtcDayKey(weekStart - w * 7 * MS_PER_DAY);
      const found = this.weeklyBuckets.get(key);
      out.push(
        found
          ? { ...found }
          : {
              bucket: key,
              label: formatShortDayLabel(key),
              requests: 0,
              actualInputTokens: 0,
              actualOutputTokens: 0,
              actualThinkingTokens: 0,
              actualTotalTokens: 0,
              estimatedInputTokens: 0,
              inputTokensSaved: 0,
              exceptionsCount: 0,
            }
      );
    }
    return out;
  }

  getSnapshot(recentLimit = 30, nowMs = Date.now()): ItmsTelemetrySnapshot {
    const safeLimit = Math.max(1, Math.min(MAX_RECENT_REQUESTS, Math.round(recentLimit)));
    const avgInputSavingsPct =
      this.baselineInputTokens > 0
        ? Math.round((this.inputTokensSaved / this.baselineInputTokens) * 1000) / 10
        : 0;

    const avgAllocationEfficiencyPct =
      this.allocationEfficiencyCount > 0
        ? Math.round((this.allocationEfficiencySum / this.allocationEfficiencyCount) * 10) / 10
        : null;

    const avgEstimationAccuracyPct =
      this.estimationAccuracyCount > 0
        ? Math.round((this.estimationAccuracySum / this.estimationAccuracyCount) * 10) / 10
        : null;

    const avgTokensPerRequest =
      this.providerReportedRequests > 0
        ? Math.round(this.actualTotalTokens / this.providerReportedRequests)
        : this.totalRequests > 0
          ? Math.round((this.estimatedInputTokens + this.estimatedOutputTokens) / this.totalRequests)
          : 0;

    const orchValues = [...this.byOrchestration.values()];
    const avgTokensPerTask =
      orchValues.length > 0
        ? Math.round(
            orchValues.reduce(
              (sum, o) => sum + (o.actualTotalTokens > 0 ? o.actualTotalTokens : o.estimatedInputTokens),
              0
            ) / orchValues.length
          )
        : null;

    const effectiveIn = this.providerReportedRequests > 0 ? this.actualInputTokens : this.estimatedInputTokens;
    const effectiveOut =
      this.providerReportedRequests > 0
        ? this.actualOutputTokens + this.actualThinkingTokens
        : this.estimatedOutputTokens;
    const inputOutputRatio =
      effectiveOut > 0 ? Math.round((effectiveIn / effectiveOut) * 100) / 100 : null;

    const contextOptimizationRatePct =
      this.totalRequests > 0
        ? Math.round((this.contextOptimizedRequests / this.totalRequests) * 1000) / 10
        : 0;

    const budgetUtilizationPct =
      this.budgetAllocatedTotal > 0
        ? Math.min(300, Math.round((this.budgetConsumedTotal / this.budgetAllocatedTotal) * 1000) / 10)
        : null;

    const formatMode = (m: ExecutionMode) => {
      const s = this.modeStats[m];
      return {
        requests: s.requests,
        actualTotalTokens: s.actualTotalTokens,
        estimatedInputTokens: s.estimatedInputTokens,
        inputTokensSaved: s.inputTokensSaved,
        avgSavingsPct:
          s.baselineInputTokens > 0
            ? Math.round((s.inputTokensSaved / s.baselineInputTokens) * 1000) / 10
            : 0,
      };
    };

    const byModel = [...this.byModel.values()].sort(
      (a, b) =>
        b.actualTotalTokens + b.estimatedInputTokens - (a.actualTotalTokens + a.estimatedInputTokens)
    );

    const byAgent: AgentUsageSummary[] = [...this.byAgent.values()]
      .map(({ efficiencySum: _es, efficiencyCount: _ec, ...rest }) => ({ ...rest }))
      .sort(
        (a, b) =>
          b.actualTotalTokens +
          b.estimatedInputTokens -
          (a.actualTotalTokens + a.estimatedInputTokens)
      );

    const bySession = [...this.bySession.values()]
      .sort((a, b) => Date.parse(b.lastUpdatedAt) - Date.parse(a.lastUpdatedAt))
      .slice(0, 25);

    const byOrchestration = orchValues
      .sort((a, b) => Date.parse(b.lastUpdatedAt) - Date.parse(a.lastUpdatedAt))
      .slice(0, 25);

    const reversedRecent = [...this.recentRequests].reverse().slice(0, safeLimit);
    const operationLogs: TokenOperationLogEntry[] = reversedRecent.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      requestId: r.requestId,
      ...(r.sessionId ? { sessionId: r.sessionId } : {}),
      ...(r.orchestrationId ? { orchestrationId: r.orchestrationId } : {}),
      ...(r.taskId ? { taskId: r.taskId } : {}),
      agentId: r.primaryAgentId,
      agentName: r.primaryAgentName,
      modelId: r.model,
      mode: r.mode,
      usageSource: r.usageSource,
      inputTokens: r.actualInputTokens ?? r.estimatedInputTokens,
      outputTokens: r.actualOutputTokens ?? r.allocatedOutputTokens,
      thinkingTokens: r.actualThinkingTokens ?? 0,
      totalTokens: r.actualTotalTokens ?? r.estimatedInputTokens + r.allocatedOutputTokens,
      tokensSaved: r.inputTokensSaved,
      optimizationAction: r.optimizationAction,
      executionStatus: r.executionStatus,
    }));

    return {
      generatedAt: new Date(nowMs).toISOString(),
      totals: {
        totalRequests: this.totalRequests,
        providerReportedRequests: this.providerReportedRequests,
        estimatedOnlyRequests: this.estimatedOnlyRequests,
        actualInputTokens: this.actualInputTokens,
        actualOutputTokens: this.actualOutputTokens,
        actualThinkingTokens: this.actualThinkingTokens,
        actualTotalTokens: this.actualTotalTokens,
        estimatedInputTokens: this.estimatedInputTokens,
        estimatedOutputTokens: this.estimatedOutputTokens,
        estimatedTotalTokens: this.estimatedInputTokens + this.estimatedOutputTokens,
        baselineInputTokens: this.baselineInputTokens,
        inputTokensSaved: this.inputTokensSaved,
        avgInputSavingsPct,
        avgTokensPerRequest,
        avgTokensPerTask,
        inputOutputRatio,
        contextOptimizationRatePct,
        budgetUtilizationPct,
        avgAllocationEfficiencyPct,
        avgEstimationAccuracyPct,
        exceptionThresholdTokens: this.exceptionThresholdTokens,
        trackedSessionsCount: this.bySession.size,
        trackedOrchestrationsCount: this.byOrchestration.size,
      },
      modes: {
        economy: formatMode('economy'),
        balanced: formatMode('balanced'),
        advanced: formatMode('advanced'),
      },
      optimizationEvents: {
        compactionsApplied: this.compactionsApplied,
        redundantTurnsRemoved: this.redundantTurnsRemoved,
        redundantAgentsSkipped: this.redundantAgentsSkipped,
        ragSkippedForEfficiency: this.ragSkippedForEfficiency,
        detailOverridesHonored: this.detailOverridesHonored,
        conciseOverridesHonored: this.conciseOverridesHonored,
        tokenLimitRecoveries: this.tokenLimitRecoveries,
        incompleteResponsesDetected: this.incompleteResponsesDetected,
        insufficientBudgetNotices: this.insufficientBudgetNotices,
        contextOptimizedRequests: this.contextOptimizedRequests,
      },
      trends: {
        daily: this.buildContiguousDailyTrends(nowMs),
        weekly: this.buildContiguousWeeklyTrends(nowMs),
      },
      exceptions: {
        totalCount: this.exceptionTotalCount,
        thresholdViolations: this.thresholdViolations,
        consumptionSpikes: this.consumptionSpikes,
        allocationFailures: this.allocationFailures,
        contextOverflows: this.contextOverflows,
        recent: [...this.recentExceptions].reverse().slice(0, 30),
      },
      byModel,
      byAgent,
      bySession,
      byOrchestration,
      recentRequests: reversedRecent,
      operationLogs,
      registeredModels: listModelProfiles().map((p) => ({
        id: p.id,
        provider: p.provider,
        displayName: p.displayName,
        contextWindowTokens: p.contextWindowTokens,
        maxOutputTokens: p.maxOutputTokens,
        thinkingSharesOutputBudget: p.thinkingSharesOutputBudget,
      })),
    };
  }

  exportPersistedState(): PersistedItmsState {
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      totals: {
        totalRequests: this.totalRequests,
        providerReportedRequests: this.providerReportedRequests,
        estimatedOnlyRequests: this.estimatedOnlyRequests,
        actualInputTokens: this.actualInputTokens,
        actualOutputTokens: this.actualOutputTokens,
        actualThinkingTokens: this.actualThinkingTokens,
        actualTotalTokens: this.actualTotalTokens,
        estimatedInputTokens: this.estimatedInputTokens,
        estimatedOutputTokens: this.estimatedOutputTokens,
        baselineInputTokens: this.baselineInputTokens,
        inputTokensSaved: this.inputTokensSaved,
        allocationEfficiencySum: this.allocationEfficiencySum,
        allocationEfficiencyCount: this.allocationEfficiencyCount,
        estimationAccuracySum: this.estimationAccuracySum,
        estimationAccuracyCount: this.estimationAccuracyCount,
        budgetAllocatedTotal: this.budgetAllocatedTotal,
        budgetConsumedTotal: this.budgetConsumedTotal,
        contextOptimizedRequests: this.contextOptimizedRequests,
        seq: this.seq,
      },
      modeStats: {
        economy: { ...this.modeStats.economy },
        balanced: { ...this.modeStats.balanced },
        advanced: { ...this.modeStats.advanced },
      },
      optimizationEvents: {
        compactionsApplied: this.compactionsApplied,
        redundantTurnsRemoved: this.redundantTurnsRemoved,
        redundantAgentsSkipped: this.redundantAgentsSkipped,
        ragSkippedForEfficiency: this.ragSkippedForEfficiency,
        detailOverridesHonored: this.detailOverridesHonored,
        conciseOverridesHonored: this.conciseOverridesHonored,
        tokenLimitRecoveries: this.tokenLimitRecoveries,
        incompleteResponsesDetected: this.incompleteResponsesDetected,
        insufficientBudgetNotices: this.insufficientBudgetNotices,
      },
      exceptionCounts: {
        totalCount: this.exceptionTotalCount,
        thresholdViolations: this.thresholdViolations,
        consumptionSpikes: this.consumptionSpikes,
        allocationFailures: this.allocationFailures,
        contextOverflows: this.contextOverflows,
      },
      byModel: [...this.byModel.values()].map((m) => ({ ...m })),
      byAgent: [...this.byAgent.values()].map((a) => ({ ...a })),
      bySession: [...this.bySession.values()].map((s) => ({ ...s })),
      byOrchestration: [...this.byOrchestration.values()].map((o) => ({
        ...o,
        agentsInvolved: [...o.agentsInvolved],
      })),
      dailyBuckets: [...this.dailyBuckets.values()].map((b) => ({ ...b })),
      weeklyBuckets: [...this.weeklyBuckets.values()].map((b) => ({ ...b })),
      recentExceptions: this.recentExceptions.slice(-MAX_RECENT_EXCEPTIONS),
      recentRequests: this.recentRequests.slice(-MAX_RECENT_REQUESTS),
    };
  }

  hydratePersistedState(snapshot: PersistedItmsState | null | undefined): void {
    if (!snapshot || typeof snapshot !== 'object' || snapshot.version !== 1) return;
    this.reset();
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);

    const t = snapshot.totals;
    if (t && typeof t === 'object') {
      this.totalRequests = Math.round(num(t.totalRequests));
      this.providerReportedRequests = Math.round(num(t.providerReportedRequests));
      this.estimatedOnlyRequests = Math.round(num(t.estimatedOnlyRequests));
      this.actualInputTokens = Math.round(num(t.actualInputTokens));
      this.actualOutputTokens = Math.round(num(t.actualOutputTokens));
      this.actualThinkingTokens = Math.round(num(t.actualThinkingTokens));
      this.actualTotalTokens = Math.round(num(t.actualTotalTokens));
      this.estimatedInputTokens = Math.round(num(t.estimatedInputTokens));
      this.estimatedOutputTokens = Math.round(num(t.estimatedOutputTokens));
      this.baselineInputTokens = Math.round(num(t.baselineInputTokens));
      this.inputTokensSaved = Math.round(num(t.inputTokensSaved));
      this.allocationEfficiencySum = num(t.allocationEfficiencySum);
      this.allocationEfficiencyCount = Math.round(num(t.allocationEfficiencyCount));
      this.estimationAccuracySum = num(t.estimationAccuracySum);
      this.estimationAccuracyCount = Math.round(num(t.estimationAccuracyCount));
      this.budgetAllocatedTotal = Math.round(num(t.budgetAllocatedTotal));
      this.budgetConsumedTotal = Math.round(num(t.budgetConsumedTotal));
      this.contextOptimizedRequests = Math.round(num(t.contextOptimizedRequests));
      this.seq = Math.round(num(t.seq));
    }

    if (snapshot.modeStats && typeof snapshot.modeStats === 'object') {
      for (const m of ['economy', 'balanced', 'advanced'] as const) {
        const ms = snapshot.modeStats[m];
        if (ms) {
          this.modeStats[m] = {
            requests: Math.round(num(ms.requests)),
            actualTotalTokens: Math.round(num(ms.actualTotalTokens)),
            estimatedInputTokens: Math.round(num(ms.estimatedInputTokens)),
            baselineInputTokens: Math.round(num(ms.baselineInputTokens)),
            inputTokensSaved: Math.round(num(ms.inputTokensSaved)),
          };
        }
      }
    }

    const oe = snapshot.optimizationEvents;
    if (oe && typeof oe === 'object') {
      this.compactionsApplied = Math.round(num(oe.compactionsApplied));
      this.redundantTurnsRemoved = Math.round(num(oe.redundantTurnsRemoved));
      this.redundantAgentsSkipped = Math.round(num(oe.redundantAgentsSkipped));
      this.ragSkippedForEfficiency = Math.round(num(oe.ragSkippedForEfficiency));
      this.detailOverridesHonored = Math.round(num(oe.detailOverridesHonored));
      this.conciseOverridesHonored = Math.round(num(oe.conciseOverridesHonored));
      this.tokenLimitRecoveries = Math.round(num(oe.tokenLimitRecoveries));
      this.incompleteResponsesDetected = Math.round(num(oe.incompleteResponsesDetected));
      this.insufficientBudgetNotices = Math.round(num(oe.insufficientBudgetNotices));
    }

    const ec = snapshot.exceptionCounts;
    if (ec && typeof ec === 'object') {
      this.exceptionTotalCount = Math.round(num(ec.totalCount));
      this.thresholdViolations = Math.round(num(ec.thresholdViolations));
      this.consumptionSpikes = Math.round(num(ec.consumptionSpikes));
      this.allocationFailures = Math.round(num(ec.allocationFailures));
      this.contextOverflows = Math.round(num(ec.contextOverflows));
    }

    if (Array.isArray(snapshot.byModel)) {
      for (const row of snapshot.byModel.slice(0, MAX_TRACKED_MODELS)) {
        if (row?.model) this.byModel.set(row.model, { ...row });
      }
    }
    if (Array.isArray(snapshot.byAgent)) {
      for (const row of snapshot.byAgent.slice(0, MAX_TRACKED_AGENTS)) {
        if (row?.agentId) this.byAgent.set(row.agentId, { ...row });
      }
    }
    if (Array.isArray(snapshot.bySession)) {
      for (const row of snapshot.bySession.slice(0, MAX_TRACKED_SESSIONS)) {
        if (row?.sessionId) this.bySession.set(row.sessionId, { ...row });
      }
    }
    if (Array.isArray(snapshot.byOrchestration)) {
      for (const row of snapshot.byOrchestration.slice(0, MAX_TRACKED_ORCHESTRATIONS)) {
        if (row?.orchestrationId) {
          this.byOrchestration.set(row.orchestrationId, {
            ...row,
            agentsInvolved: Array.isArray(row.agentsInvolved) ? [...row.agentsInvolved] : [],
          });
        }
      }
    }
    if (Array.isArray(snapshot.dailyBuckets)) {
      for (const b of snapshot.dailyBuckets.slice(-(DAILY_TREND_DAYS * 2))) {
        if (b?.bucket) this.dailyBuckets.set(b.bucket, { ...b });
      }
    }
    if (Array.isArray(snapshot.weeklyBuckets)) {
      for (const b of snapshot.weeklyBuckets.slice(-(WEEKLY_TREND_WEEKS * 2))) {
        if (b?.bucket) this.weeklyBuckets.set(b.bucket, { ...b });
      }
    }
    if (Array.isArray(snapshot.recentExceptions)) {
      this.recentExceptions.push(...snapshot.recentExceptions.slice(-MAX_RECENT_EXCEPTIONS));
    }
    if (Array.isArray(snapshot.recentRequests)) {
      this.recentRequests.push(...snapshot.recentRequests.slice(-MAX_RECENT_REQUESTS));
    }
  }

  reset(): void {
    this.recentRequests.length = 0;
    this.recentExceptions.length = 0;
    this.byModel.clear();
    this.byAgent.clear();
    this.bySession.clear();
    this.byOrchestration.clear();
    this.dailyBuckets.clear();
    this.weeklyBuckets.clear();
    this.totalRequests = 0;
    this.providerReportedRequests = 0;
    this.estimatedOnlyRequests = 0;
    this.actualInputTokens = 0;
    this.actualOutputTokens = 0;
    this.actualThinkingTokens = 0;
    this.actualTotalTokens = 0;
    this.estimatedInputTokens = 0;
    this.estimatedOutputTokens = 0;
    this.baselineInputTokens = 0;
    this.inputTokensSaved = 0;
    this.allocationEfficiencySum = 0;
    this.allocationEfficiencyCount = 0;
    this.estimationAccuracySum = 0;
    this.estimationAccuracyCount = 0;
    this.budgetAllocatedTotal = 0;
    this.budgetConsumedTotal = 0;
    this.contextOptimizedRequests = 0;
    for (const key of ['economy', 'balanced', 'advanced'] as const) {
      this.modeStats[key] = {
        requests: 0,
        actualTotalTokens: 0,
        estimatedInputTokens: 0,
        baselineInputTokens: 0,
        inputTokensSaved: 0,
      };
    }
    this.compactionsApplied = 0;
    this.redundantTurnsRemoved = 0;
    this.redundantAgentsSkipped = 0;
    this.ragSkippedForEfficiency = 0;
    this.detailOverridesHonored = 0;
    this.conciseOverridesHonored = 0;
    this.tokenLimitRecoveries = 0;
    this.incompleteResponsesDetected = 0;
    this.insufficientBudgetNotices = 0;
    this.exceptionTotalCount = 0;
    this.thresholdViolations = 0;
    this.consumptionSpikes = 0;
    this.allocationFailures = 0;
    this.contextOverflows = 0;
    this.seq = 0;
  }
}

/**
 * Helper to accumulate provider-reported token usage across multi-round tool calls
 * without overwriting earlier rounds or inventing counts when absent.
 */
export function mergeProviderUsage(
  acc: ProviderTokenUsage | null,
  next: ProviderTokenUsage | null
): ProviderTokenUsage | null {
  if (!next) return acc;
  if (!acc) return { ...next };
  return {
    inputTokens: acc.inputTokens + next.inputTokens,
    outputTokens: acc.outputTokens + next.outputTokens,
    thinkingTokens: acc.thinkingTokens + next.thinkingTokens,
    totalTokens: acc.totalTokens + next.totalTokens,
    cachedInputTokens:
      acc.cachedInputTokens !== undefined || next.cachedInputTokens !== undefined
        ? (acc.cachedInputTokens ?? 0) + (next.cachedInputTokens ?? 0)
        : undefined,
    finishReason: next.finishReason ?? acc.finishReason,
    rawReported: acc.rawReported || next.rawReported,
  };
}

export const itmsMonitor = new TokenUsageMonitor();
