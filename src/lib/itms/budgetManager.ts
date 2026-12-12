import type { Content } from '@google/genai';
import type { ThinkingMode } from '../intelligenceEngine.ts';
import type { AgentRoutingDecision } from '../multiAgentRouter.ts';
import type { KnowledgePlatform, RagQueryResult } from '../ragEngine.ts';
import { classifyRequestForItms } from './classifier.ts';
import {
  buildAdaptiveResponseDirective,
  buildAdaptiveSystemInstruction,
  compactTextAtSentenceBoundary,
  optimizeConversationContext,
  optimizeRagContextForBudget,
} from './contextOptimizer.ts';
import { defaultTokenEstimator, getModelProfile } from './modelRegistry.ts';
import { planMultiAgentBudgets } from './multiAgentControl.ts';
import type {
  CompactionStage,
  DetailPreference,
  ExecutionMode,
  ModelProfile,
  PreparedChatExecution,
  PreparedSinglePromptExecution,
  TokenBudgetAllocation,
  TokenEstimator,
} from './types.ts';

const COMPACTION_PROGRESSION: CompactionStage[] = [
  'none',
  'light',
  'moderate',
  'aggressive',
  'emergency',
];

function computeTargetOutputAndThinking(params: {
  mode: ExecutionMode;
  detailPreference: DetailPreference;
  explicitWordTarget?: number;
  profile: ModelProfile;
  isDeliverable?: boolean;
  isCrossPlatform?: boolean;
}): {
  targetOutputTokens: number;
  targetThinkingTokens: number;
  reservedOutputTokens: number;
  apiMaxOutputTokens?: number;
} {
  const { mode, detailPreference, profile } = params;

  let baseOutput =
    mode === 'economy' ? 420 : mode === 'balanced' ? 1_600 : 4_200;
  let baseThinking =
    profile.supportedThinkingLevels.length === 0
      ? 0
      : mode === 'economy'
        ? 256
        : mode === 'balanced'
          ? 1_200
          : 3_600;

  if (params.isDeliverable) {
    baseOutput = Math.max(baseOutput, 4_800);
  }
  if (params.isCrossPlatform) {
    baseOutput = Math.max(baseOutput, 3_600);
    if (baseThinking > 0) baseThinking = Math.max(baseThinking, 2_800);
  }

  // Honor explicit user length preference overrides (subject to model API ceilings)
  if (detailPreference === 'detailed') {
    if (typeof params.explicitWordTarget === 'number') {
      // ~1.45 tokens per word + 20% formatting margin so we never truncate mid-sentence
      baseOutput = Math.max(baseOutput, Math.ceil(params.explicitWordTarget * 1.45 * 1.2));
    } else {
      baseOutput = Math.max(baseOutput * 2.2, 4_500);
    }
    if (baseThinking > 0) {
      baseThinking = Math.max(baseThinking, 2_400);
    }
  } else if (detailPreference === 'concise') {
    if (typeof params.explicitWordTarget === 'number') {
      baseOutput = Math.max(180, Math.ceil(params.explicitWordTarget * 1.5 * 1.25));
    } else {
      baseOutput = Math.min(baseOutput, 520);
    }
    if (baseThinking > 0) {
      baseThinking = Math.min(baseThinking, 512);
    }
  }

  // Respect small context windows dynamically (never reserve > 38% of total window for output)
  const windowOutputCap = Math.max(
    profile.minReservedOutputTokens,
    Math.floor(profile.contextWindowTokens * 0.35)
  );
  const hardOutputCap = Math.min(profile.maxOutputTokens, windowOutputCap);

  const targetOutputTokens = Math.max(
    Math.min(profile.minReservedOutputTokens, hardOutputCap),
    Math.min(Math.round(baseOutput), hardOutputCap)
  );

  const targetThinkingTokens = profile.thinkingSharesOutputBudget
    ? Math.min(Math.round(baseThinking), Math.max(0, hardOutputCap - targetOutputTokens))
    : Math.min(Math.round(baseThinking), Math.floor(profile.contextWindowTokens * 0.12));

  const reservedOutputTokens = Math.min(
    hardOutputCap,
    Math.max(
      Math.min(profile.minReservedOutputTokens, hardOutputCap),
      targetOutputTokens + (profile.thinkingSharesOutputBudget ? targetThinkingTokens : 0)
    )
  );

  // Only emit hard API maxOutputTokens for non-thinking / opted-in model profiles,
  // with generous 35% safety cushion so responses never clip mid-sentence.
  const apiMaxOutputTokens = profile.enforceApiMaxOutputTokens
    ? Math.min(
        profile.maxOutputTokens,
        Math.max(profile.minReservedOutputTokens, Math.round(reservedOutputTokens * 1.35))
      )
    : undefined;

  return {
    targetOutputTokens,
    targetThinkingTokens,
    reservedOutputTokens,
    apiMaxOutputTokens,
  };
}

export interface PrepareChatExecutionInput {
  requestId: string;
  modelId: string;
  modelProfileOverride?: Partial<ModelProfile>;
  contents: Content[];
  latestPrompt: string;
  roleId?: string;
  thinkingMode?: ThinkingMode;
  hasDocuments?: boolean;
  detectedDomainDirective?: string;
  detectedPlatforms?: KnowledgePlatform[];
  isIntegrationFocused?: boolean;
  specialistDecision: AgentRoutingDecision;
  ragResult?: RagQueryResult | null;
  forceMinimumStage?: CompactionStage;
  estimator?: TokenEstimator;
}

export interface PrepareSinglePromptInput {
  requestId: string;
  modelId: string;
  modelProfileOverride?: Partial<ModelProfile>;
  prompt: string;
  systemInstruction: string;
  agentId: string;
  agentName: string;
  modeOverride?: ExecutionMode;
  isDeliverable?: boolean;
  /** Optional explicit budget cap allocated by MultiAgentBudgetLedger */
  allocatedInputBudgetTokens?: number;
  allocatedOutputBudgetTokens?: number;
  forceMinimumStage?: CompactionStage;
  estimator?: TokenEstimator;
}

export class TokenBudgetManager {
  private readonly defaultEstimator: TokenEstimator;

  constructor(estimator: TokenEstimator = defaultTokenEstimator) {
    this.defaultEstimator = estimator;
  }

  /**
   * Centralized pre-flight execution planner for chat & streaming requests.
   * Coordinates request classification, multi-agent allocation, RAG budgeting,
   * system prompt tiering & deduplication, conversation history optimization,
   * and progressive compaction if the estimated input approaches the model window.
   */
  prepareChatExecution(input: PrepareChatExecutionInput): PreparedChatExecution {
    const estimator = input.estimator ?? this.defaultEstimator;
    const profile = getModelProfile(input.modelId, input.modelProfileOverride);

    const classification = classifyRequestForItms({
      prompt: input.latestPrompt,
      modelProfile: profile,
      roleId: input.roleId,
      thinkingMode: input.thinkingMode,
      messageCount: input.contents.length,
      hasDocuments: input.hasDocuments,
      specialistDecision: input.specialistDecision,
      estimator,
    });

    const outputPlan = computeTargetOutputAndThinking({
      mode: classification.mode,
      detailPreference: classification.detailPreference,
      explicitWordTarget: classification.explicitWordTarget,
      profile,
      isDeliverable: classification.signals.isDeliverableRequest,
      isCrossPlatform: input.specialistDecision.isCrossPlatform,
    });

    const safetyReserveTokens = Math.max(
      128,
      Math.round(profile.contextWindowTokens * profile.safetyMarginRatio)
    );
    const usableInputWindowTokens = Math.max(
      512,
      Math.min(
        profile.maxInputTokens - safetyReserveTokens,
        profile.contextWindowTokens - outputPlan.reservedOutputTokens - safetyReserveTokens
      )
    );

    const detectedPlatforms: KnowledgePlatform[] = Array.from(
      new Set([
        ...(input.detectedPlatforms ?? []),
        ...(input.specialistDecision.detectedPlatforms ?? []),
      ])
    );

    // Multi-agent independent budget allocation (also removes unnecessary collaborators)
    const multiAgent = planMultiAgentBudgets({
      decision: input.specialistDecision,
      classification,
      totalInputBudgetTokens: usableInputWindowTokens,
      totalOutputBudgetTokens: outputPlan.targetOutputTokens,
      totalThinkingBudgetTokens: outputPlan.targetThinkingTokens,
    });

    // Unoptimized baseline input directive for exact savings calculation
    const baselineRawDirective = [
      input.detectedDomainDirective,
      input.specialistDecision.orchestratorDirective,
    ]
      .filter(Boolean)
      .join('\n\n');

    const startIdx = input.forceMinimumStage
      ? Math.max(0, COMPACTION_PROGRESSION.indexOf(input.forceMinimumStage))
      : 0;

    let bestResult: PreparedChatExecution | null = null;

    for (let sIdx = startIdx; sIdx < COMPACTION_PROGRESSION.length; sIdx++) {
      const stage = COMPACTION_PROGRESSION[sIdx];
      const isEmergency = stage === 'emergency';
      const isTight = stage === 'aggressive' || stage === 'emergency';

      // Dynamic sub-budget allocation scaled cleanly to usable input window
      const ragShareRatio =
        stage === 'none'
          ? classification.mode === 'economy'
            ? 0.08
            : classification.mode === 'balanced'
              ? 0.14
              : 0.18
          : stage === 'light'
            ? 0.12
            : stage === 'moderate'
              ? 0.1
              : stage === 'aggressive'
                ? 0.07
                : 0.04;

      const ragBudgetTokens = Math.min(
        classification.mode === 'advanced' ? 4_500 : classification.mode === 'balanced' ? 2_400 : 800,
        Math.max(0, Math.floor(usableInputWindowTokens * ragShareRatio))
      );

      const rag = optimizeRagContextForBudget({
        ragResult: input.ragResult,
        classification,
        ragTokenBudget: ragBudgetTokens,
        estimator,
      });

      const responseDirective = buildAdaptiveResponseDirective({
        mode: classification.mode,
        detailPreference: classification.detailPreference,
        targetOutputTokens: outputPlan.targetOutputTokens,
        explicitWordTarget: classification.explicitWordTarget,
        budgetTight: isTight,
        prompt: input.latestPrompt,
        hasDocuments: input.hasDocuments,
        messageCount: input.contents.length,
        isCrossPlatform: input.specialistDecision.isCrossPlatform,
      });

      // First estimate system prompt tokens (before pinning any dropped critical constraints)
      const prelimSystem = buildAdaptiveSystemInstruction({
        roleId: input.roleId,
        mode: classification.mode,
        detectedPlatforms,
        isIntegrationFocused: input.isIntegrationFocused,
        domainDirective: input.detectedDomainDirective,
        multiAgentDirective: isEmergency ? undefined : multiAgent.orchestratorDirective,
        ragPromptBlock: rag.formattedPromptBlock,
        responseDirective,
        forceEmergencyCompact: isEmergency,
        estimator,
        baselineRawDirective,
      });

      const systemBudgetTokens = Math.max(
        180,
        Math.min(prelimSystem.optimizedTokens + 180, Math.floor(usableInputWindowTokens * 0.45))
      );

      const remainingForConversation = Math.max(
        256,
        usableInputWindowTokens - prelimSystem.optimizedTokens - 96
      );

      // Always protect the active latest prompt first!
      const rawActiveTurn = input.contents[input.contents.length - 1];
      const rawActiveTokens = rawActiveTurn
        ? estimator.estimateContentTurnTokens(rawActiveTurn)
        : estimator.estimateTextTokens(input.latestPrompt);

      const activePromptBudgetTokens = Math.max(
        192,
        Math.min(
          Math.max(rawActiveTokens + 16, Math.floor(remainingForConversation * 0.45)),
          Math.floor(remainingForConversation * (stage === 'none' ? 0.8 : 0.86))
        )
      );

      const historyBudgetTokens = Math.max(
        0,
        remainingForConversation - Math.min(rawActiveTokens, activePromptBudgetTokens)
      );

      const context = optimizeConversationContext({
        contents: input.contents,
        currentPrompt: input.latestPrompt,
        mode: classification.mode,
        historyTokenBudget: historyBudgetTokens,
        activePromptTokenBudget: activePromptBudgetTokens,
        compactionStage: stage,
        estimator,
      });

      // Rebuild final system instruction including any salvaged user preferences/task constraints
      const finalSystem = buildAdaptiveSystemInstruction({
        roleId: input.roleId,
        mode: classification.mode,
        detectedPlatforms,
        isIntegrationFocused: input.isIntegrationFocused,
        domainDirective: input.detectedDomainDirective,
        multiAgentDirective: isEmergency ? undefined : multiAgent.orchestratorDirective,
        ragPromptBlock: rag.formattedPromptBlock,
        responseDirective,
        criticalContextSummary: context.criticalContextSummary,
        forceEmergencyCompact: isEmergency,
        estimator,
        baselineRawDirective,
      });

      // Note: ragPromptBlock is embedded inside finalSystem.instruction, so do NOT double-count it
      const estimatedRagTokens = rag.optimizedTokens;
      const estimatedSystemOnlyTokens = Math.max(
        0,
        finalSystem.optimizedTokens - estimatedRagTokens
      );
      const finalActiveTurn = context.contents[context.contents.length - 1];
      const estimatedActivePromptTokens = finalActiveTurn
        ? estimator.estimateContentTurnTokens(finalActiveTurn)
        : 0;
      const estimatedHistoryTokens = Math.max(
        0,
        context.optimizedTokens - estimatedActivePromptTokens
      );

      const estimatedTotalInputTokens = finalSystem.optimizedTokens + context.optimizedTokens;
      const baselineTotalInputTokens =
        finalSystem.baselineTokens + rag.baselineTokens + context.baselineTokens;
      const estimatedInputTokensSaved = Math.max(
        0,
        baselineTotalInputTokens - estimatedTotalInputTokens
      );
      const estimatedInputSavingsPct =
        baselineTotalInputTokens > 0
          ? Math.round((estimatedInputTokensSaved / baselineTotalInputTokens) * 1000) / 10
          : 0;

      const remainingInputHeadroomTokens = usableInputWindowTokens - estimatedTotalInputTokens;
      const utilizationRatio =
        usableInputWindowTokens > 0
          ? Math.round((estimatedTotalInputTokens / usableInputWindowTokens) * 1000) / 1000
          : 1;

      const fits = estimatedTotalInputTokens <= usableInputWindowTokens;
      const budgetInsufficient = !fits || context.activeTurnCompacted || context.droppedCriticalContext;

      // Only emit a user-facing notice when capacity genuinely prevented including full active prompt/context
      let userNotice: string | null = null;
      if (!fits) {
        userNotice = `Context budget notice: This request (~${estimatedTotalInputTokens.toLocaleString()} estimated input tokens) approaches the ${profile.displayName} processing window (${profile.contextWindowTokens.toLocaleString()} tokens). Older turns were compacted while preserving key requirements; for maximum depth, break large inputs into smaller follow-up prompts.`;
      } else if (context.activeTurnCompacted) {
        userNotice = `Context budget notice: Because your current input exceeded the ${profile.displayName} safe input limit (${usableInputWindowTokens.toLocaleString()} tokens), middle sections were safely compacted while keeping your key opening and closing details.`;
      } else if (
        classification.detailPreference === 'detailed' &&
        typeof classification.explicitWordTarget === 'number' &&
        classification.explicitWordTarget * 1.45 > profile.maxOutputTokens
      ) {
        userNotice = `Output limit notice: Requested length (~${classification.explicitWordTarget.toLocaleString()} words) exceeds the single-turn output cap for ${profile.displayName}. I will cover as much complete detail as possible without cutting off mid-sentence—ask to continue for remaining sections.`;
      }

      const budget: TokenBudgetAllocation = {
        modelId: profile.id,
        provider: profile.provider,
        contextWindowTokens: profile.contextWindowTokens,
        usableInputWindowTokens,
        safetyReserveTokens,
        reservedOutputTokens: outputPlan.reservedOutputTokens,
        targetOutputTokens: outputPlan.targetOutputTokens,
        targetThinkingTokens: outputPlan.targetThinkingTokens,
        apiMaxOutputTokens: outputPlan.apiMaxOutputTokens,
        systemBudgetTokens,
        ragBudgetTokens,
        historyBudgetTokens,
        activePromptBudgetTokens,
        estimatedSystemTokens: estimatedSystemOnlyTokens,
        estimatedRagTokens,
        estimatedHistoryTokens,
        estimatedActivePromptTokens,
        estimatedTotalInputTokens,
        baselineTotalInputTokens,
        estimatedInputTokensSaved,
        estimatedInputSavingsPct,
        remainingInputHeadroomTokens,
        utilizationRatio,
        compactionStage: stage,
        budgetInsufficient,
        userNotice,
      };

      // Record estimated allocation shares on the multi-agent plan
      for (const alloc of multiAgent.allocations) {
        alloc.estimatedInputTokens = Math.round(estimatedTotalInputTokens * alloc.weight);
        alloc.estimatedOutputTokens = Math.round(outputPlan.targetOutputTokens * alloc.weight);
      }

      bestResult = {
        requestId: input.requestId,
        modelProfile: profile,
        classification,
        budget,
        system: finalSystem,
        context,
        rag,
        multiAgent,
        responseDirective,
        systemInstruction: finalSystem.instruction,
        compactSystemInstruction: finalSystem.compactFallbackInstruction,
        contents: context.contents,
        sourceCitations: rag.citations,
        userNotice,
      };

      if (fits) {
        break;
      }
    }

    return bestResult!;
  }

  /**
   * Centralized pre-flight execution planner for single-prompt calls
   * (Autonomous Orchestrator steps, planner, summary, and Deliverables Studio drafting).
   */
  prepareSinglePromptExecution(input: PrepareSinglePromptInput): PreparedSinglePromptExecution {
    const estimator = input.estimator ?? this.defaultEstimator;
    const profile = getModelProfile(input.modelId, input.modelProfileOverride);

    const classification = classifyRequestForItms({
      prompt: input.prompt.slice(0, 4_000),
      modelProfile: profile,
      estimator,
    });
    const mode: ExecutionMode = input.modeOverride ?? classification.mode;

    const outputPlan = computeTargetOutputAndThinking({
      mode,
      detailPreference: input.isDeliverable ? 'detailed' : classification.detailPreference,
      profile,
      isDeliverable: input.isDeliverable,
    });

    const targetOutputTokens = input.allocatedOutputBudgetTokens
      ? Math.max(
          Math.min(profile.minReservedOutputTokens, input.allocatedOutputBudgetTokens),
          Math.min(profile.maxOutputTokens, Math.round(input.allocatedOutputBudgetTokens))
        )
      : outputPlan.targetOutputTokens;

    const safetyReserveTokens = Math.max(
      128,
      Math.round(profile.contextWindowTokens * profile.safetyMarginRatio)
    );
    const modelInputCeiling = Math.max(
      512,
      Math.min(
        profile.maxInputTokens - safetyReserveTokens,
        profile.contextWindowTokens - outputPlan.reservedOutputTokens - safetyReserveTokens
      )
    );
    const effectiveInputBudget = input.allocatedInputBudgetTokens
      ? Math.max(512, Math.min(modelInputCeiling, Math.round(input.allocatedInputBudgetTokens)))
      : modelInputCeiling;

    const cleanSystem = (input.systemInstruction || '').replace(/\n{3,}/g, '\n\n').trim();
    const cleanPrompt = (input.prompt || '').replace(/\n{3,}/g, '\n\n').trim();
    const baselineInputTokens =
      estimator.estimateTextTokens(input.systemInstruction || '') +
      estimator.estimateTextTokens(input.prompt || '');

    const startStage = input.forceMinimumStage ?? 'none';
    const stageRatios: Record<CompactionStage, number> = {
      none: 1.0,
      light: 0.78,
      moderate: 0.56,
      aggressive: 0.36,
      emergency: 0.22,
    };

    const sysTokens = estimator.estimateTextTokens(cleanSystem);
    let workingPrompt = cleanPrompt;
    let appliedStage: CompactionStage = startStage;

    const startCap = Math.max(
      256,
      Math.floor(effectiveInputBudget * stageRatios[startStage]) - sysTokens - 24
    );
    if (estimator.estimateTextTokens(workingPrompt) > startCap) {
      workingPrompt = compactTextAtSentenceBoundary(workingPrompt, startCap, estimator);
      if (appliedStage === 'none') {
        const ratio = startCap / Math.max(1, estimator.estimateTextTokens(cleanPrompt));
        appliedStage =
          ratio < 0.28
            ? 'emergency'
            : ratio < 0.48
              ? 'aggressive'
              : ratio < 0.72
                ? 'moderate'
                : 'light';
      }
    }

    const estimatedInputTokens = sysTokens + estimator.estimateTextTokens(workingPrompt);
    const estimatedInputTokensSaved = Math.max(0, baselineInputTokens - estimatedInputTokens);
    const budgetInsufficient = estimatedInputTokens > modelInputCeiling;

    return {
      requestId: input.requestId,
      modelProfile: profile,
      mode,
      recommendedThinkingLevel: classification.recommendedThinkingLevel,
      systemInstruction: cleanSystem,
      prompt: workingPrompt,
      baselineInputTokens,
      estimatedInputTokens,
      estimatedInputTokensSaved,
      targetOutputTokens,
      apiMaxOutputTokens: outputPlan.apiMaxOutputTokens,
      compactionStage: appliedStage,
      budgetInsufficient,
      userNotice: budgetInsufficient
        ? `Input compacted for ${profile.displayName} context window (${profile.contextWindowTokens.toLocaleString()} tokens).`
        : null,
      agentId: input.agentId,
      agentName: input.agentName,
    };
  }

  /**
   * Reactive recovery when a provider returns a token-limit / context-length error (e.g. HTTP 413
   * or "exceeds the maximum number of tokens"). Escalates compaction stage immediately instead
   * of resending the oversized payload unchanged.
   */
  compactForTokenLimitError(
    previous: PreparedChatExecution,
    rawInput: Omit<PrepareChatExecutionInput, 'forceMinimumStage' | 'modelProfileOverride'> & {
      retryAttempt?: number;
    }
  ): PreparedChatExecution {
    const prevIdx = COMPACTION_PROGRESSION.indexOf(previous.budget.compactionStage);
    const nextIdx = Math.min(
      COMPACTION_PROGRESSION.length - 1,
      Math.max(prevIdx + 1, 2) // Jump at least to 'moderate' immediately on real token-limit error
    );
    const nextStage = COMPACTION_PROGRESSION[nextIdx];

    // Shrink virtual usable window relative to previous estimated input to guarantee meaningful reduction
    const shrinkFactor =
      nextStage === 'moderate' ? 0.62 : nextStage === 'aggressive' ? 0.42 : 0.25;
    const tightenedWindow = Math.max(
      2_048,
      Math.min(
        previous.modelProfile.contextWindowTokens,
        Math.round(
          Math.max(previous.budget.estimatedTotalInputTokens, 4_096) * shrinkFactor +
            previous.budget.reservedOutputTokens +
            512
        )
      )
    );

    const recovered = this.prepareChatExecution({
      ...rawInput,
      modelProfileOverride: {
        contextWindowTokens: tightenedWindow,
        maxInputTokens: tightenedWindow,
      },
      forceMinimumStage: nextStage,
    });

    const notice =
      recovered.userNotice ??
      `Context budget adjusted automatically (${nextStage} compaction) to recover from a model token-limit constraint while preserving your active request and key preferences.`;

    return {
      ...recovered,
      userNotice: notice,
      budget: {
        ...recovered.budget,
        userNotice: notice,
      },
    };
  }

  /**
   * Reactive recovery for single-prompt calls (Autonomous Orchestrator steps, summaries, deliverables)
   * when an upstream provider rejects a prompt for context/token-limit overflow.
   */
  compactSinglePromptForTokenLimitError(
    previous: PreparedSinglePromptExecution,
    rawPrompt: string,
    rawSystemInstruction: string
  ): PreparedSinglePromptExecution {
    const prevIdx = COMPACTION_PROGRESSION.indexOf(previous.compactionStage);
    const nextIdx = Math.min(
      COMPACTION_PROGRESSION.length - 1,
      Math.max(prevIdx + 1, 2)
    );
    const nextStage = COMPACTION_PROGRESSION[nextIdx];
    const shrinkFactor =
      nextStage === 'moderate' ? 0.6 : nextStage === 'aggressive' ? 0.38 : 0.22;
    const tightenedInputBudget = Math.max(
      768,
      Math.round(Math.max(previous.estimatedInputTokens, 3_072) * shrinkFactor)
    );

    const recovered = this.prepareSinglePromptExecution({
      requestId: previous.requestId,
      modelId: previous.modelProfile.id,
      prompt: rawPrompt,
      systemInstruction: rawSystemInstruction,
      modeOverride: previous.mode,
      allocatedInputBudgetTokens: tightenedInputBudget,
      allocatedOutputBudgetTokens: previous.targetOutputTokens,
      forceMinimumStage: nextStage,
      agentId: previous.agentId,
      agentName: previous.agentName,
    });

    return {
      ...recovered,
      userNotice:
        recovered.userNotice ??
        `Autonomous prompt compacted (${nextStage}) to fit model context limits.`,
    };
  }
}

export const tokenBudgetManager = new TokenBudgetManager();
