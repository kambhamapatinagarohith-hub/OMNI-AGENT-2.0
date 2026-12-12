import type {
  AgentRoutingDecision,
  EnterpriseSpecialistSpec,
} from '../multiAgentRouter.ts';
import type {
  AgentTokenAllocation,
  MultiAgentBudgetPlan,
  RequestClassification,
  SkippedAgentRecord,
} from './types.ts';

export interface PlanMultiAgentBudgetsInput {
  decision: AgentRoutingDecision;
  classification: RequestClassification;
  totalInputBudgetTokens: number;
  totalOutputBudgetTokens: number;
  totalThinkingBudgetTokens: number;
}

/**
 * Estimates the directive + reasoning token overhead avoided when skipping
 * an unnecessary collaborating specialist agent.
 */
function estimateCollaboratorOverheadTokens(spec: EnterpriseSpecialistSpec): number {
  const directiveChars = spec.name.length + spec.isolationRule.length + spec.mission.length + 60;
  // Directive overhead + avoided redundant explanation paragraphs in output
  return Math.ceil(directiveChars / 3.8) + 140;
}

/**
 * Computes independent per-agent token budgets for multi-agent orchestration:
 * - Prevents unnecessary collaborating specialist execution in Economy mode
 *   or when a collaborator shares the exact same platform without distinct scope.
 * - Assigns strictly non-overlapping `focusScope` responsibilities so agents
 *   never repeat each other's analysis.
 * - Preserves existing specialist transparency indicators & strict vendor isolation rules.
 */
export function planMultiAgentBudgets(
  input: PlanMultiAgentBudgetsInput
): MultiAgentBudgetPlan {
  const { decision, classification } = input;
  const primary = decision.primaryAgent;
  const rawCollaborators = Array.isArray(decision.collaboratingAgents)
    ? decision.collaboratingAgents
    : [];

  const activeCollaborators: EnterpriseSpecialistSpec[] = [];
  const skippedCollaborators: SkippedAgentRecord[] = [];
  const seenAgentIds = new Set<string>([primary.id]);
  const seenResponsibilityKeys = new Set<string>([`primary:${primary.platform}:${primary.id}`]);

  const responsibilityKeyFor = (spec: EnterpriseSpecialistSpec): string => {
    if (spec.id === 'documentation_report_agent') return 'deliverable:documentation_structuring';
    if (spec.id === 'technical_troubleshooting_agent') return 'diagnostics:rca_troubleshooting';
    if (spec.id === 'coding_agent') return 'engineering:software_implementation';
    if (spec.id === 'data_analytics_agent') return 'analytics:bi_metrics';
    if (spec.id === 'ai_ml_research_agent') return 'ai:ml_rag_research';
    if (spec.id === 'general_knowledge_agent') return 'general:conversational_assistance';
    if (spec.platform !== primary.platform) return `vendor:${spec.platform}`;
    return `domain:${spec.platform}:${spec.id}`;
  };

  for (const preSkipped of decision.skippedCollaborators ?? []) {
    skippedCollaborators.push({
      agentId: preSkipped.agentId,
      agentName: preSkipped.agentName,
      reason: preSkipped.reason,
      estimatedTokensSaved: preSkipped.estimatedTokensSaved,
    });
  }

  for (const collab of rawCollaborators) {
    if (seenAgentIds.has(collab.id)) {
      skippedCollaborators.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: collab.id === primary.id ? 'Duplicate of primary specialist agent' : 'Duplicate collaborating agent assignment prevented',
        estimatedTokensSaved: estimateCollaboratorOverheadTokens(collab),
      });
      continue;
    }

    const respKey = responsibilityKeyFor(collab);
    if (seenResponsibilityKeys.has(respKey)) {
      skippedCollaborators.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: 'Duplicate responsibility already covered by another active agent',
        estimatedTokensSaved: estimateCollaboratorOverheadTokens(collab),
      });
      continue;
    }

    if (!classification.needsMultiAgent || classification.maxCollaboratingAgents === 0) {
      skippedCollaborators.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: `${classification.modeLabel} mode request handled accurately by primary specialist alone`,
        estimatedTokensSaved: estimateCollaboratorOverheadTokens(collab),
      });
      continue;
    }

    // In balanced (non-cross-platform) mode, avoid attaching same-vendor ERP sibling unless explicitly needed
    if (
      classification.mode === 'balanced' &&
      !decision.isCrossPlatform &&
      collab.platform === primary.platform &&
      collab.platform !== 'general' &&
      activeCollaborators.length >= 1
    ) {
      skippedCollaborators.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: 'Same-platform overlap already covered by primary specialist',
        estimatedTokensSaved: estimateCollaboratorOverheadTokens(collab),
      });
      continue;
    }

    if (activeCollaborators.length >= classification.maxCollaboratingAgents) {
      skippedCollaborators.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: `Capped at ${classification.maxCollaboratingAgents} collaborating specialist(s) for ${classification.modeLabel} mode`,
        estimatedTokensSaved: estimateCollaboratorOverheadTokens(collab),
      });
      continue;
    }

    seenAgentIds.add(collab.id);
    seenResponsibilityKeys.add(respKey);
    activeCollaborators.push(collab);
  }

  // Independent weight distribution (primary owns synthesis & core domain; collaborators own incremental deltas)
  const collabCount = activeCollaborators.length;
  const primaryWeight =
    collabCount === 0
      ? 1.0
      : collabCount === 1
        ? decision.isCrossPlatform
          ? 0.58
          : 0.68
        : decision.isCrossPlatform
          ? 0.46
          : 0.56;
  const perCollabWeight =
    collabCount > 0 ? Math.round(((1 - primaryWeight) / collabCount) * 1000) / 1000 : 0;

  const safeInput = Math.max(256, Math.round(input.totalInputBudgetTokens));
  const safeOutput = Math.max(256, Math.round(input.totalOutputBudgetTokens));
  const safeThinking = Math.max(0, Math.round(input.totalThinkingBudgetTokens));

  const primaryInput = Math.round(safeInput * primaryWeight);
  const primaryOutput = Math.round(safeOutput * primaryWeight);
  const primaryThinking = Math.round(safeThinking * primaryWeight);

  const allocations: AgentTokenAllocation[] = [
    {
      agentId: primary.id,
      agentName: primary.name,
      role: 'primary',
      inputTokenBudget: primaryInput,
      outputTokenBudget: primaryOutput,
      thinkingTokenBudget: primaryThinking,
      totalTokenBudget: primaryInput + primaryOutput + primaryThinking,
      weight: primaryWeight,
      focusScope:
        collabCount === 0
          ? `Own complete answer for ${primary.shortName}`
          : `Lead core solution & final synthesis for ${primary.shortName}; do not duplicate collaborator sub-sections`,
      actualInputTokens: 0,
      actualOutputTokens: 0,
      actualThinkingTokens: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      status: 'allocated',
    },
  ];

  let allocatedInput = primaryInput;
  let allocatedOutput = primaryOutput;
  let allocatedThinking = primaryThinking;

  activeCollaborators.forEach((collab, idx) => {
    const isLast = idx === activeCollaborators.length - 1;
    const cInput = isLast ? Math.max(128, safeInput - allocatedInput) : Math.round(safeInput * perCollabWeight);
    const cOutput = isLast ? Math.max(128, safeOutput - allocatedOutput) : Math.round(safeOutput * perCollabWeight);
    const cThinking = isLast ? Math.max(0, safeThinking - allocatedThinking) : Math.round(safeThinking * perCollabWeight);
    allocatedInput += cInput;
    allocatedOutput += cOutput;
    allocatedThinking += cThinking;

    const scope =
      collab.id === 'documentation_report_agent'
        ? 'Provide structured deliverable format/table layout & traceability only'
        : collab.id === 'technical_troubleshooting_agent'
          ? 'Contribute diagnostic checks, error-code forensics & preventive steps only'
          : collab.id === 'coding_agent'
            ? 'Provide clean code implementation, unit tests & technical code snippets only'
            : collab.id === 'data_analytics_agent'
              ? 'Contribute KPI metric definitions, SQL aggregations & quantitative trends only'
              : collab.id === 'ai_ml_research_agent'
                ? 'Contribute RAG/embedding/LLM evaluation architecture details only'
                : collab.platform !== primary.platform
                  ? `Cover strictly ${collab.platform.toUpperCase()}-side objects, security & interface contract only`
                  : `Add strictly incremental ${collab.shortName} considerations not covered by ${primary.shortName}`;

    allocations.push({
      agentId: collab.id,
      agentName: collab.name,
      role: 'collaborator',
      inputTokenBudget: cInput,
      outputTokenBudget: cOutput,
      thinkingTokenBudget: cThinking,
      totalTokenBudget: cInput + cOutput + cThinking,
      weight: perCollabWeight,
      focusScope: scope,
      actualInputTokens: 0,
      actualOutputTokens: 0,
      actualThinkingTokens: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      status: 'allocated',
    });
  });

  // Compact, deduplicated orchestrator directive enforcing distinct responsibilities & vendor isolation
  const directiveLines: string[] = [];
  if (classification.mode === 'economy') {
    if (decision.confidence >= 0.6) {
      directiveLines.push(`Specialist: ${primary.name}. ${primary.isolationRule}`);
    }
  } else {
    const levelTag = decision.executionCategoryLabel ? ` · ${decision.executionCategoryLabel.toUpperCase()}` : '';
    directiveLines.push(`### MULTI-AGENT ORCHESTRATION (${classification.modeLabel.toUpperCase()}${levelTag})`);
    directiveLines.push(
      `- **Primary (${primary.name} · ${Math.round(primaryWeight * 100)}% share):** ${primary.isolationRule}`
    );
    if (activeCollaborators.length > 0) {
      for (let i = 0; i < activeCollaborators.length; i++) {
        const collab = activeCollaborators[i];
        const alloc = allocations[i + 1];
        directiveLines.push(
          `- **Collaborator (${collab.name} · ${Math.round(alloc.weight * 100)}% share):** ${alloc.focusScope}. ${collab.isolationRule}`
        );
      }
      directiveLines.push(
        `- **Non-Duplication Rule:** Present one unified response where each specialist contributes only its unique delta—never repeat the same explanation across sections.`
      );
    }
    if (decision.isCrossPlatform) {
      directiveLines.push(
        `- **Cross-Platform Separation:** Keep ${decision.detectedPlatforms.map((p) => p.toUpperCase()).join(' × ')} terminology, objects, and security models in strictly separated sections/columns.`
      );
    }
  }

  return {
    primaryAgent: primary,
    activeCollaborators,
    skippedCollaborators,
    allocations,
    totalAllocatedInputTokens: allocatedInput,
    totalAllocatedOutputTokens: allocatedOutput,
    totalAllocatedThinkingTokens: allocatedThinking,
    orchestratorDirective: directiveLines.join('\n'),
    preventedDuplicateAnalysis: activeCollaborators.length > 0 || skippedCollaborators.length > 0,
  };
}

/**
 * Dynamic stateful token budget ledger for multi-step / multi-agent workflows
 * (used by AutonomousOrchestrator and multi-round tool loops).
 *
 * Allows the orchestrator to:
 * - Allocate independent per-agent/per-step token budgets
 * - Record actual provider-reported vs estimated consumption per agent
 * - Dynamically adjust budgets or reclaim unused budget from finished agents
 *   and redistribute it to active/pending agents needing deeper synthesis
 */
export class MultiAgentBudgetLedger {
  private readonly totalPoolTokens: number;
  private readonly agents = new Map<string, AgentTokenAllocation>();
  private unallocatedReserveTokens: number;

  constructor(totalPoolTokens: number, initialReserveRatio = 0.15) {
    this.totalPoolTokens = Math.max(1_024, Math.round(totalPoolTokens));
    const safeRatio = Math.max(0, Math.min(0.4, initialReserveRatio));
    this.unallocatedReserveTokens = Math.round(this.totalPoolTokens * safeRatio);
  }

  allocateAgent(params: {
    agentId: string;
    agentName: string;
    role?: AgentTokenAllocation['role'];
    inputTokenBudget: number;
    outputTokenBudget: number;
    thinkingTokenBudget?: number;
    weight?: number;
    focusScope?: string;
  }): AgentTokenAllocation {
    const existing = this.agents.get(params.agentId);
    const inputB = Math.max(128, Math.round(params.inputTokenBudget));
    const outputB = Math.max(128, Math.round(params.outputTokenBudget));
    const thinkB = Math.max(0, Math.round(params.thinkingTokenBudget ?? 0));

    if (existing) {
      existing.inputTokenBudget += inputB;
      existing.outputTokenBudget += outputB;
      existing.thinkingTokenBudget += thinkB;
      existing.totalTokenBudget =
        existing.inputTokenBudget + existing.outputTokenBudget + existing.thinkingTokenBudget;
      return { ...existing };
    }

    const alloc: AgentTokenAllocation = {
      agentId: params.agentId,
      agentName: params.agentName,
      role: params.role ?? 'orchestrator_step',
      inputTokenBudget: inputB,
      outputTokenBudget: outputB,
      thinkingTokenBudget: thinkB,
      totalTokenBudget: inputB + outputB + thinkB,
      weight: params.weight ?? 0.25,
      focusScope: params.focusScope ?? params.agentName,
      actualInputTokens: 0,
      actualOutputTokens: 0,
      actualThinkingTokens: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      status: 'allocated',
    };
    this.agents.set(params.agentId, alloc);
    return { ...alloc };
  }

  recordConsumption(params: {
    agentId: string;
    agentName?: string;
    actualInputTokens?: number;
    actualOutputTokens?: number;
    actualThinkingTokens?: number;
    estimatedInputTokens?: number;
    estimatedOutputTokens?: number;
    markCompleted?: boolean;
  }): AgentTokenAllocation {
    let alloc = this.agents.get(params.agentId);
    if (!alloc) {
      alloc = {
        agentId: params.agentId,
        agentName: params.agentName ?? params.agentId,
        role: 'orchestrator_step',
        inputTokenBudget: Math.max(512, params.estimatedInputTokens ?? 2_048),
        outputTokenBudget: Math.max(512, params.estimatedOutputTokens ?? 1_536),
        thinkingTokenBudget: 0,
        totalTokenBudget:
          Math.max(512, params.estimatedInputTokens ?? 2_048) +
          Math.max(512, params.estimatedOutputTokens ?? 1_536),
        weight: 0.2,
        focusScope: params.agentName ?? params.agentId,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        actualThinkingTokens: 0,
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        status: 'active',
      };
      this.agents.set(params.agentId, alloc);
    }

    if (typeof params.actualInputTokens === 'number' && params.actualInputTokens >= 0) {
      alloc.actualInputTokens += Math.round(params.actualInputTokens);
    }
    if (typeof params.actualOutputTokens === 'number' && params.actualOutputTokens >= 0) {
      alloc.actualOutputTokens += Math.round(params.actualOutputTokens);
    }
    if (typeof params.actualThinkingTokens === 'number' && params.actualThinkingTokens >= 0) {
      alloc.actualThinkingTokens += Math.round(params.actualThinkingTokens);
    }
    if (typeof params.estimatedInputTokens === 'number' && params.estimatedInputTokens >= 0) {
      alloc.estimatedInputTokens += Math.round(params.estimatedInputTokens);
    }
    if (typeof params.estimatedOutputTokens === 'number' && params.estimatedOutputTokens >= 0) {
      alloc.estimatedOutputTokens += Math.round(params.estimatedOutputTokens);
    }
    alloc.status = params.markCompleted ? 'completed' : 'active';
    return { ...alloc };
  }

  /**
   * Dynamically adjusts an agent's output or input budget from the shared unallocated reserve.
   */
  adjustAgentBudget(
    agentId: string,
    delta: { inputTokens?: number; outputTokens?: number }
  ): AgentTokenAllocation | null {
    const alloc = this.agents.get(agentId);
    if (!alloc) return null;

    const reqIn = Math.round(delta.inputTokens ?? 0);
    const reqOut = Math.round(delta.outputTokens ?? 0);
    const totalIncrease = Math.max(0, reqIn) + Math.max(0, reqOut);

    if (totalIncrease > 0 && totalIncrease > this.unallocatedReserveTokens) {
      const scale = this.unallocatedReserveTokens / totalIncrease;
      const grantIn = reqIn > 0 ? Math.floor(reqIn * scale) : reqIn;
      const grantOut = reqOut > 0 ? Math.floor(reqOut * scale) : reqOut;
      alloc.inputTokenBudget = Math.max(128, alloc.inputTokenBudget + grantIn);
      alloc.outputTokenBudget = Math.max(128, alloc.outputTokenBudget + grantOut);
      this.unallocatedReserveTokens = Math.max(
        0,
        this.unallocatedReserveTokens - Math.max(0, grantIn) - Math.max(0, grantOut)
      );
    } else {
      alloc.inputTokenBudget = Math.max(128, alloc.inputTokenBudget + reqIn);
      alloc.outputTokenBudget = Math.max(128, alloc.outputTokenBudget + reqOut);
      this.unallocatedReserveTokens = Math.max(0, this.unallocatedReserveTokens - (reqIn + reqOut));
    }

    alloc.totalTokenBudget =
      alloc.inputTokenBudget + alloc.outputTokenBudget + alloc.thinkingTokenBudget;
    return { ...alloc };
  }

  /**
   * Reclaims unused tokens from a completed agent and either credits a target agent
   * or returns them to the shared reserve pool for downstream agents.
   */
  reallocateUnusedBudget(fromAgentId: string, toAgentId?: string): number {
    const source = this.agents.get(fromAgentId);
    if (!source) return 0;

    const used =
      source.actualInputTokens + source.actualOutputTokens + source.actualThinkingTokens ||
      source.estimatedInputTokens + source.estimatedOutputTokens;
    const unused = Math.max(0, source.totalTokenBudget - used);
    if (unused === 0) return 0;

    // Trim source down to actual used floor
    const unusedInput = Math.max(
      0,
      source.inputTokenBudget - (source.actualInputTokens || source.estimatedInputTokens)
    );
    const unusedOutput = Math.max(
      0,
      source.outputTokenBudget - (source.actualOutputTokens || source.estimatedOutputTokens)
    );
    source.inputTokenBudget = Math.max(128, source.inputTokenBudget - unusedInput);
    source.outputTokenBudget = Math.max(128, source.outputTokenBudget - unusedOutput);
    source.totalTokenBudget =
      source.inputTokenBudget + source.outputTokenBudget + source.thinkingTokenBudget;
    source.status = 'completed';

    const reclaimed = unusedInput + unusedOutput;
    if (toAgentId && this.agents.has(toAgentId)) {
      const target = this.agents.get(toAgentId)!;
      target.inputTokenBudget += unusedInput;
      target.outputTokenBudget += unusedOutput;
      target.totalTokenBudget =
        target.inputTokenBudget + target.outputTokenBudget + target.thinkingTokenBudget;
    } else {
      this.unallocatedReserveTokens += reclaimed;
    }
    return reclaimed;
  }

  getRemainingForAgent(agentId: string): number {
    const alloc = this.agents.get(agentId);
    if (!alloc) return this.unallocatedReserveTokens;
    const used =
      alloc.actualInputTokens + alloc.actualOutputTokens + alloc.actualThinkingTokens ||
      alloc.estimatedInputTokens + alloc.estimatedOutputTokens;
    return Math.max(0, alloc.totalTokenBudget - used);
  }

  getSnapshot(): {
    totalPoolTokens: number;
    unallocatedReserveTokens: number;
    totalActualConsumedTokens: number;
    agents: AgentTokenAllocation[];
  } {
    const list = [...this.agents.values()].map((a) => ({ ...a }));
    const totalActualConsumedTokens = list.reduce(
      (sum, a) => sum + a.actualInputTokens + a.actualOutputTokens + a.actualThinkingTokens,
      0
    );
    return {
      totalPoolTokens: this.totalPoolTokens,
      unallocatedReserveTokens: this.unallocatedReserveTokens,
      totalActualConsumedTokens,
      agents: list,
    };
  }
}
