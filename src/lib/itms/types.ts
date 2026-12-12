import type { Content } from '@google/genai';
import type { ThinkingDepthName } from '../intelligenceEngine.ts';
import type { EnterpriseSpecialistSpec } from '../multiAgentRouter.ts';
import type { ChatSourceCitation, RagQueryResult } from '../ragEngine.ts';

/**
 * Automatic internal execution mode selected by ITMS request classification.
 * Users never have to pick a mode manually.
 */
export type ExecutionMode = 'economy' | 'balanced' | 'advanced';

/**
 * Explicit user length preference extracted from the prompt (overrides normal mode brevity/verbosity).
 */
export type DetailPreference = 'auto' | 'concise' | 'detailed';

/**
 * Progressive context compaction stages applied automatically when budget is tight.
 */
export type CompactionStage = 'none' | 'light' | 'moderate' | 'aggressive' | 'emergency';

/**
 * Identifies the execution surface making an LLM call for internal monitoring.
 */
export type ItmsRequestSource =
  | 'chat'
  | 'chat_stream'
  | 'deliverable'
  | 'autonomous_planner'
  | 'autonomous_step'
  | 'autonomous_summary';

/**
 * Provider-agnostic model profile describing context window, output caps, and thinking support.
 * New providers/models can be registered via registerModelProfile() without redesigning ITMS.
 */
export interface ModelProfile {
  id: string;
  provider: string;
  displayName: string;
  /** Maximum total context window (input + output where shared) in tokens */
  contextWindowTokens: number;
  /** Maximum input token cap allowed by API */
  maxInputTokens: number;
  /** Maximum output tokens allowed by API (includes thinking tokens when thinkingSharesOutputBudget is true) */
  maxOutputTokens: number;
  /** Supported thinking depth levels (empty array for non-thinking models) */
  supportedThinkingLevels: ThinkingDepthName[];
  /** Whether reasoning/thinking tokens count against maxOutputTokens on this model */
  thinkingSharesOutputBudget: boolean;
  /** Safety reserve kept free inside context window to account for tokenizer variance & tool overhead */
  safetyMarginRatio: number;
  /** Minimum output tokens always reserved for a complete, non-truncated final answer */
  minReservedOutputTokens: number;
  /** Whether to emit maxOutputTokens directly to the provider API (false when thinking shares output per SDK guidance) */
  enforceApiMaxOutputTokens: boolean;
}

/**
 * Pluggable token estimator adapter so provider-native tokenizers can be swapped in cleanly.
 */
export interface TokenEstimator {
  readonly name: string;
  estimateTextTokens(text: string): number;
  estimateInlineDataTokens(mimeType: string | undefined, approxBytes: number): number;
  estimateContentTurnTokens(turn: Content): number;
  estimateContentsTokens(contents: Content[]): number;
}

export interface RequestClassificationSignals {
  promptChars: number;
  promptTokens: number;
  wordCount: number;
  questionCount: number;
  messageCount: number;
  hasDocuments: boolean;
  hasCodeBlockOrSnippet: boolean;
  hasErrorOrLogSnippet: boolean;
  detectedPlatformsCount: number;
  isCrossPlatform: boolean;
  isGreetingOrAck: boolean;
  isSimpleDefinitionOrMath: boolean;
  isDeliverableRequest: boolean;
  isSpecialistRole: boolean;
  collaboratingAgentCount: number;
  explicitWordTarget?: number;
}

export interface RequestClassification {
  mode: ExecutionMode;
  modeLabel: string;
  detailPreference: DetailPreference;
  explicitWordTarget?: number;
  confidence: number;
  recommendedThinkingLevel: ThinkingDepthName;
  shouldRetrieveRag: boolean;
  ragChunkLimit: number;
  ragMinScore: number;
  needsMultiAgent: boolean;
  maxCollaboratingAgents: number;
  reasons: string[];
  signals: RequestClassificationSignals;
}

export interface AgentTokenAllocation {
  agentId: string;
  agentName: string;
  role: 'primary' | 'collaborator' | 'orchestrator_step';
  inputTokenBudget: number;
  outputTokenBudget: number;
  thinkingTokenBudget: number;
  totalTokenBudget: number;
  weight: number;
  focusScope: string;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  status: 'allocated' | 'active' | 'completed' | 'skipped';
}

export interface SkippedAgentRecord {
  agentId: string;
  agentName: string;
  reason: string;
  estimatedTokensSaved: number;
}

export interface MultiAgentBudgetPlan {
  primaryAgent: EnterpriseSpecialistSpec;
  activeCollaborators: EnterpriseSpecialistSpec[];
  skippedCollaborators: SkippedAgentRecord[];
  allocations: AgentTokenAllocation[];
  totalAllocatedInputTokens: number;
  totalAllocatedOutputTokens: number;
  totalAllocatedThinkingTokens: number;
  orchestratorDirective: string;
  preventedDuplicateAnalysis: boolean;
}

export interface SystemInstructionOptimizationResult {
  instruction: string;
  compactFallbackInstruction: string;
  baselineTokens: number;
  optimizedTokens: number;
  tokensSaved: number;
  deduplicatedClausesCount: number;
  includedPlatformSections: string[];
  tierUsed: ExecutionMode | 'emergency';
}

export interface ContextOptimizationResult {
  contents: Content[];
  originalTurnCount: number;
  retainedTurnCount: number;
  removedRedundantTurns: number;
  compactedTurnCount: number;
  preservedCriticalConstraintsCount: number;
  criticalContextSummary: string | null;
  baselineTokens: number;
  optimizedTokens: number;
  tokensSaved: number;
  compactionStage: CompactionStage;
  droppedCriticalContext: boolean;
  activeTurnCompacted: boolean;
  warnings: string[];
}

export interface RagBudgetResult {
  formattedPromptBlock: string;
  citations: ChatSourceCitation[];
  originalChunkCount: number;
  retainedChunkCount: number;
  deduplicatedChunkCount: number;
  baselineTokens: number;
  optimizedTokens: number;
  tokensSaved: number;
  skippedForEfficiency: boolean;
  skipReason?: string;
}

export interface TokenBudgetAllocation {
  modelId: string;
  provider: string;
  contextWindowTokens: number;
  usableInputWindowTokens: number;
  safetyReserveTokens: number;
  reservedOutputTokens: number;
  targetOutputTokens: number;
  targetThinkingTokens: number;
  /** Optional API maxOutputTokens (only set when safe for the model profile) */
  apiMaxOutputTokens?: number;
  systemBudgetTokens: number;
  ragBudgetTokens: number;
  historyBudgetTokens: number;
  activePromptBudgetTokens: number;
  estimatedSystemTokens: number;
  estimatedRagTokens: number;
  estimatedHistoryTokens: number;
  estimatedActivePromptTokens: number;
  estimatedTotalInputTokens: number;
  baselineTotalInputTokens: number;
  estimatedInputTokensSaved: number;
  estimatedInputSavingsPct: number;
  remainingInputHeadroomTokens: number;
  utilizationRatio: number;
  compactionStage: CompactionStage;
  budgetInsufficient: boolean;
  userNotice: string | null;
}

export interface PreparedChatExecution {
  requestId: string;
  modelProfile: ModelProfile;
  classification: RequestClassification;
  budget: TokenBudgetAllocation;
  system: SystemInstructionOptimizationResult;
  context: ContextOptimizationResult;
  rag: RagBudgetResult;
  multiAgent: MultiAgentBudgetPlan;
  responseDirective: string;
  /** Final system instruction ready to send to the model */
  systemInstruction: string;
  /** Compact safe fallback instruction for retry/emergency recovery */
  compactSystemInstruction: string;
  /** Final normalized & optimized conversation contents */
  contents: Content[];
  /** Preserved & budgeted source citations */
  sourceCitations: ChatSourceCitation[];
  /** Optional explicit user-facing notice when genuine capacity limits prevented full context inclusion */
  userNotice: string | null;
}

export interface PreparedSinglePromptExecution {
  requestId: string;
  modelProfile: ModelProfile;
  mode: ExecutionMode;
  recommendedThinkingLevel: ThinkingDepthName;
  systemInstruction: string;
  prompt: string;
  baselineInputTokens: number;
  estimatedInputTokens: number;
  estimatedInputTokensSaved: number;
  targetOutputTokens: number;
  apiMaxOutputTokens?: number;
  compactionStage: CompactionStage;
  budgetInsufficient: boolean;
  userNotice: string | null;
  agentId: string;
  agentName: string;
}

/**
 * Normalized provider usage extracted directly from model API responses.
 */
export interface ProviderTokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  cachedInputTokens?: number;
  finishReason?: string;
  rawReported: boolean;
}

export type ItmsExecutionStatus = 'completed' | 'degraded' | 'failed' | 'recovered';

export type TokenExceptionType =
  | 'threshold_violation'
  | 'consumption_spike'
  | 'allocation_failed'
  | 'context_overflow';

export interface TokenExceptionRecord {
  id: string;
  timestamp: string;
  type: TokenExceptionType;
  severity: 'warning' | 'critical';
  requestId: string;
  sessionId?: string;
  orchestrationId?: string;
  agentId: string;
  model: string;
  observedTokens: number;
  thresholdTokens: number;
  message: string;
}

export interface TokenTrendBucket {
  /** YYYY-MM-DD for daily buckets, or YYYY-Www (ISO week start YYYY-MM-DD) for weekly buckets */
  bucket: string;
  label: string;
  requests: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  actualTotalTokens: number;
  estimatedInputTokens: number;
  inputTokensSaved: number;
  exceptionsCount: number;
}

export interface SessionUsageSummary {
  sessionId: string;
  requests: number;
  actualTotalTokens: number;
  estimatedInputTokens: number;
  inputTokensSaved: number;
  lastUpdatedAt: string;
}

export interface OrchestrationUsageSummary {
  orchestrationId: string;
  taskId?: string;
  requests: number;
  actualTotalTokens: number;
  estimatedInputTokens: number;
  inputTokensSaved: number;
  agentsInvolved: string[];
  lastUpdatedAt: string;
}

export interface TokenOperationLogEntry {
  id: string;
  timestamp: string;
  requestId: string;
  sessionId?: string;
  orchestrationId?: string;
  taskId?: string;
  agentId: string;
  agentName: string;
  modelId: string;
  mode: ExecutionMode;
  usageSource: 'provider_actual' | 'estimated_only';
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  tokensSaved: number;
  optimizationAction: string;
  executionStatus: ItmsExecutionStatus;
}

export interface TokenUsageRecord {
  id: string;
  requestId: string;
  timestamp: string;
  source: ItmsRequestSource;
  sessionId?: string;
  orchestrationId?: string;
  taskId?: string;
  model: string;
  provider: string;
  mode: ExecutionMode;
  detailPreference: DetailPreference;
  primaryAgentId: string;
  primaryAgentName: string;
  collaboratingAgentIds: string[];
  skippedAgentCount: number;
  /** Whether actual token numbers came from the provider API response */
  usageSource: 'provider_actual' | 'estimated_only';
  /** Pre-flight unoptimized baseline input estimate (for savings validation) */
  baselineInputTokens: number;
  /** Pre-flight ITMS-optimized input estimate */
  estimatedInputTokens: number;
  /** Pre-flight output target budget */
  allocatedOutputTokens: number;
  /** Actual provider-reported input tokens (null if provider did not return usage) */
  actualInputTokens: number | null;
  /** Actual provider-reported visible candidate output tokens (null if unavailable) */
  actualOutputTokens: number | null;
  /** Actual provider-reported thinking/reasoning tokens (0 or null if unavailable) */
  actualThinkingTokens: number | null;
  /** Actual provider-reported total tokens (null if unavailable) */
  actualTotalTokens: number | null;
  /** Estimated input tokens saved compared to unoptimized baseline */
  inputTokensSaved: number;
  inputSavingsPct: number;
  /** Output allocation efficiency (actual output / allocated output, clamped for display) */
  allocationEfficiencyPct: number | null;
  /** Estimation accuracy comparing estimated input vs provider-reported input */
  estimationAccuracyPct: number | null;
  compactionStage: CompactionStage;
  removedRedundantTurns: number;
  ragChunksUsed: number;
  ragSkippedForEfficiency: boolean;
  fallbackTriggered: boolean;
  tokenLimitRecovered: boolean;
  incompleteResponseDetected: boolean;
  optimizationAction: string;
  executionStatus: ItmsExecutionStatus;
  finishReason?: string;
  rounds: number;
}

export interface AgentUsageSummary {
  agentId: string;
  agentName: string;
  requests: number;
  providerReportedRequests: number;
  totalAllocatedTokens: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  actualTotalTokens: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  inputTokensSaved: number;
  skippedAsRedundantCount: number;
  avgAllocationEfficiencyPct: number | null;
}

export interface ModelUsageSummary {
  model: string;
  provider: string;
  contextWindowTokens: number;
  requests: number;
  providerReportedRequests: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  actualTotalTokens: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  inputTokensSaved: number;
}

export interface ItmsTelemetrySnapshot {
  generatedAt: string;
  totals: {
    totalRequests: number;
    providerReportedRequests: number;
    estimatedOnlyRequests: number;
    /** Provider-reported actual consumption (never conflated with estimates) */
    actualInputTokens: number;
    actualOutputTokens: number;
    actualThinkingTokens: number;
    actualTotalTokens: number;
    /** Pre-flight estimates across all requests */
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    estimatedTotalTokens: number;
    /** Combined baseline comparison */
    baselineInputTokens: number;
    inputTokensSaved: number;
    avgInputSavingsPct: number;
    /** Average tokens per request (uses provider actual when reported, else estimated total) */
    avgTokensPerRequest: number;
    /** Average tokens per tracked orchestration/task (null if none recorded yet) */
    avgTokensPerTask: number | null;
    /** Input-to-output token ratio (e.g., 2.4 means 2.4 input tokens per 1 output token; null if output is 0) */
    inputOutputRatio: number | null;
    /** Percentage of requests where ITMS actively saved/optimized context or system tokens */
    contextOptimizationRatePct: number;
    /** Percentage of reserved budget utilized across provider-reported requests */
    budgetUtilizationPct: number | null;
    /** Average allocation efficiency on provider-reported requests */
    avgAllocationEfficiencyPct: number | null;
    /** Average pre-flight estimation accuracy vs provider-reported input */
    avgEstimationAccuracyPct: number | null;
    /** Active configured single-request token exception threshold */
    exceptionThresholdTokens: number;
    /** Count of tracked user sessions and task orchestrations */
    trackedSessionsCount: number;
    trackedOrchestrationsCount: number;
  };
  modes: Record<
    ExecutionMode,
    {
      requests: number;
      actualTotalTokens: number;
      estimatedInputTokens: number;
      inputTokensSaved: number;
      avgSavingsPct: number;
    }
  >;
  optimizationEvents: {
    compactionsApplied: number;
    redundantTurnsRemoved: number;
    redundantAgentsSkipped: number;
    ragSkippedForEfficiency: number;
    detailOverridesHonored: number;
    conciseOverridesHonored: number;
    tokenLimitRecoveries: number;
    incompleteResponsesDetected: number;
    insufficientBudgetNotices: number;
    contextOptimizedRequests: number;
  };
  trends: {
    daily: TokenTrendBucket[];
    weekly: TokenTrendBucket[];
  };
  exceptions: {
    totalCount: number;
    thresholdViolations: number;
    consumptionSpikes: number;
    allocationFailures: number;
    contextOverflows: number;
    recent: TokenExceptionRecord[];
  };
  byModel: ModelUsageSummary[];
  byAgent: AgentUsageSummary[];
  bySession: SessionUsageSummary[];
  byOrchestration: OrchestrationUsageSummary[];
  recentRequests: TokenUsageRecord[];
  operationLogs: TokenOperationLogEntry[];
  registeredModels: Array<{
    id: string;
    provider: string;
    displayName: string;
    contextWindowTokens: number;
    maxOutputTokens: number;
    thinkingSharesOutputBudget: boolean;
  }>;
}

export interface PersistedItmsState {
  version: 1;
  savedAt: string;
  totals: {
    totalRequests: number;
    providerReportedRequests: number;
    estimatedOnlyRequests: number;
    actualInputTokens: number;
    actualOutputTokens: number;
    actualThinkingTokens: number;
    actualTotalTokens: number;
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    baselineInputTokens: number;
    inputTokensSaved: number;
    allocationEfficiencySum: number;
    allocationEfficiencyCount: number;
    estimationAccuracySum: number;
    estimationAccuracyCount: number;
    budgetAllocatedTotal: number;
    budgetConsumedTotal: number;
    contextOptimizedRequests: number;
    seq: number;
  };
  modeStats: Record<
    ExecutionMode,
    {
      requests: number;
      actualTotalTokens: number;
      estimatedInputTokens: number;
      baselineInputTokens: number;
      inputTokensSaved: number;
    }
  >;
  optimizationEvents: {
    compactionsApplied: number;
    redundantTurnsRemoved: number;
    redundantAgentsSkipped: number;
    ragSkippedForEfficiency: number;
    detailOverridesHonored: number;
    conciseOverridesHonored: number;
    tokenLimitRecoveries: number;
    incompleteResponsesDetected: number;
    insufficientBudgetNotices: number;
  };
  exceptionCounts: {
    totalCount: number;
    thresholdViolations: number;
    consumptionSpikes: number;
    allocationFailures: number;
    contextOverflows: number;
  };
  byModel: ModelUsageSummary[];
  byAgent: Array<AgentUsageSummary & { efficiencySum: number; efficiencyCount: number }>;
  bySession: SessionUsageSummary[];
  byOrchestration: OrchestrationUsageSummary[];
  dailyBuckets: TokenTrendBucket[];
  weeklyBuckets: TokenTrendBucket[];
  recentExceptions: TokenExceptionRecord[];
  recentRequests: TokenUsageRecord[];
}

export interface RagQueryInputAdapter {
  ragResult?: RagQueryResult | null;
}
