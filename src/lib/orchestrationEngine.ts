import type {
  AgentRoutingDecision,
  EnterpriseSpecialistSpec,
} from './multiAgentRouter.ts';
import type { CircuitBreakerSnapshot } from './resilience.ts';

let fallbackPlanCounter = 0;

function generateShortPlanId(): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(5);
    webCrypto.getRandomValues(bytes);
    return `orch_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  fallbackPlanCounter += 1;
  return `orch_${Date.now().toString(16).slice(-6)}${fallbackPlanCounter.toString(16).padStart(4, '0')}`;
}

/**
 * Pure-TypeScript synchronous SHA-256 hex digest (isomorphic across Node.js & browsers)
 * used strictly to build opaque in-memory deduplication keys without embedding raw prompts/emails.
 */
function sha256HexSync(input: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * OMNI AGENT 2.0 — Central Multi-Agent Orchestration, Governance, Synthesis & Telemetry Engine.
 *
 * Implements:
 * 1. Three-tier automatic execution classification:
 *    - LEVEL 1 (single_agent): Straightforward lookups, explanations, single-domain work.
 *    - LEVEL 2 (parallel_multi_agent): Independent subtasks / cross-platform comparisons run concurrently.
 *    - LEVEL 3 (sequential_multi_agent): Dependent pipelines where downstream agents consume upstream outputs.
 * 2. Communication governance:
 *    - Strictly hub-and-spoke (all handoffs mediated by the central orchestrator).
 *    - Kahn topological sort cycle detection + max recursion/depth guard.
 *    - Duplicate (agentId, responsibilityKey) deduplication.
 * 3. Controlled parallel/wave execution:
 *    - Configurable concurrency cap, per-agent timeouts, overall deadline, AbortSignal cancellation.
 *    - Per-user scoped in-flight deduplication (zero cross-user leakage).
 *    - Transient-only exponential backoff retry with failure isolation (failed agent skips ONLY dependents).
 * 4. Centralized response synthesis:
 *    - Validates agent output contracts, compresses oversized intermediate payloads preserving key facts,
 *      deduplicates overlapping paragraphs/bullets, detects conflicting factual metrics/stances,
 *      and emits one coherent user-friendly response with preserved contributor transparency.
 * 5. Super Admin orchestration telemetry & automatic bottleneck detection.
 */

export type ExecutionLevelNumber = 1 | 2 | 3;

export type ExecutionLevelCategory =
  | 'single_agent'
  | 'parallel_multi_agent'
  | 'sequential_multi_agent';

export type AgentExecutionStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'timed_out'
  | 'cancelled'
  | 'deduplicated';

export interface AgentInputContract {
  nodeId: string;
  agentId: string;
  agentName: string;
  role: 'primary' | 'collaborator';
  responsibilityKey: string;
  focusScope: string;
  isolationRule: string;
  dependsOn: string[];
  maxInputTokens: number;
  maxOutputTokens: number;
  timeoutMs: number;
  maxRetries: number;
  depth: number;
  /** Strictly enforced: only 'orchestrator' may authorize node dispatch */
  authorizedBy: 'orchestrator';
}

export interface AgentOutputContract {
  nodeId: string;
  agentId: string;
  agentName: string;
  status: AgentExecutionStatus;
  content: string;
  verifiedFacts: string[];
  confidence: number;
  durationMs: number;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  deduplicated?: boolean;
  compressed?: boolean;
  errorCode?: string;
  errorMessage?: string;
  transientError?: boolean;
}

export interface SkippedNodeNotice {
  agentId: string;
  agentName: string;
  reason: string;
  estimatedTokensSaved: number;
}

export interface OrchestrationPlan {
  planId: string;
  level: ExecutionLevelNumber;
  category: ExecutionLevelCategory;
  categoryLabel: string;
  rationale: string;
  nodes: AgentInputContract[];
  waves: string[][];
  skippedAgents: SkippedNodeNotice[];
  maxConcurrency: number;
  overallDeadlineMs: number;
  totalTokenBudget: number;
  maxDepth: number;
  governanceValidated: boolean;
}

export interface GraphValidationResult {
  valid: boolean;
  errors: string[];
  waves: string[][];
  maxObservedDepth: number;
}

export interface OrchestrationConfig {
  maxConcurrency: number;
  defaultAgentTimeoutMs: number;
  overallDeadlineMs: number;
  maxRetriesPerAgent: number;
  maxTotalPlanRetries: number;
  retryBaseDelayMs: number;
  retryMaxDelayMs: number;
  maxDepth: number;
  maxTotalNodes: number;
  intermediateMaxChars: number;
}

export const DEFAULT_ORCHESTRATION_CONFIG: OrchestrationConfig = {
  maxConcurrency: 3,
  defaultAgentTimeoutMs: 30_000,
  overallDeadlineMs: 90_000,
  maxRetriesPerAgent: 2,
  maxTotalPlanRetries: 4,
  retryBaseDelayMs: 350,
  retryMaxDelayMs: 5_000,
  maxDepth: 4,
  maxTotalNodes: 8,
  intermediateMaxChars: 3_600,
};

// ==================== 1. EXECUTION LEVEL CLASSIFICATION ====================

const SEQUENTIAL_DEPENDENCY_PATTERNS: RegExp[] = [
  /\b(first|step\s*1|initially)\b[\s\S]{3,160}\b(then|next|after\s+that|second|finally|subsequently|based\s+on\s+(?:that|those|the\s+findings|the\s+results))\b/i,
  /\b(based\s+on\s+(?:the\s+)?(?:analysis|findings|results|audit|rca|output)|from\s+those\s+findings|using\s+that\s+(?:analysis|plan|output))\b/i,
  /\b(root[- ]cause|\brca\b|debug|diagnose|troubleshoot|log\s+forensics)\b[\s\S]{0,140}\b(remediat|draft|generate|create|write|build)\b[\s\S]{0,80}\b(fdd|tdd|brd|report|runbook|sop|uat|test\s+script|plan|docx|xlsx|pptx)\b/i,
  /\b(analyze|audit|assess|inspect)\b[\s\S]{0,120}\b(then|and\s+then|followed\s+by|before)\b[\s\S]{0,100}\b(design|implement|migrate|generate|produce|deliver)\b/i,
  /\b(end[- ]to[- ]end\s+(?:pipeline|workflow|migration\s+and\s+verification)|prerequisite|depends\s+on|once\s+.{3,50}\s+is\s+(?:done|complete|verified))\b/i,
];

const PARALLEL_INDEPENDENT_PATTERNS: RegExp[] = [
  /\b(compare|comparison|versus|\bvs\.?\b|side[- ]by[- ]side|contrast|benchmark\s+between|gap\s+analysis\s+between)\b/i,
  /\b(simultaneously|in\s+parallel|independently|at\s+the\s+same\s+time|separately\s+(?:analyze|evaluate|review))\b/i,
  /\b(both\s+.{2,45}\s+and\s+.{2,45}\s+(?:models?|security|architectures?|apis?|workflows?|configs?|integration))\b/i,
  /\b(cross[- ]platform|multi[- ]vendor)\b/i,
];

const SIMPLE_SINGLE_AGENT_RE =
  /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|what'?s\s+up|thanks?(?:\s+a\s+lot|\s+so\s+much)?|thank\s+you|ok(?:ay)?|cool|great|nice|got\s+it|yes|no|sure|bye|goodbye|who\s+are\s+you|what\s+can\s+you\s+do|what\s+(?:is|are|does|do)\s+[^?]{1,90}|tell\s+me\s+(?:about|briefly)\s+[^?]{1,90}|define\s+[^?]{1,70}|meaning\s+of\s+[^?]{1,70}|who\s+(?:is|was)\s+[^?]{1,70}|when\s+(?:was|did)\s+[^?]{1,70}|(?:please\s+)?explain\s+[^?]{1,80}|calculate\s+[\d\s.+\-*/^()%]+|[\d\s.+\-*/^()%]+)[?!.,\s]*$/i;

export interface ClassifyExecutionLevelInput {
  prompt: string;
  decision: AgentRoutingDecision;
  hasDocuments?: boolean;
  /** Optional explicit collaborator count cap from ITMS classifier */
  maxCollaboratingAgents?: number;
}

export interface ExecutionLevelClassification {
  level: ExecutionLevelNumber;
  category: ExecutionLevelCategory;
  categoryLabel: string;
  selectedCollaborators: EnterpriseSpecialistSpec[];
  skippedAgents: SkippedNodeNotice[];
  rationale: string;
}

function estimateSpecialistOverheadTokens(spec: EnterpriseSpecialistSpec): number {
  return Math.ceil((spec.name.length + spec.mission.length + spec.isolationRule.length + 64) / 3.8) + 140;
}

function buildResponsibilityKey(spec: EnterpriseSpecialistSpec, primary: EnterpriseSpecialistSpec): string {
  if (spec.id === primary.id) return `primary:${spec.platform}:${spec.id}`;
  if (spec.id === 'documentation_report_agent') return 'deliverable:documentation_structuring';
  if (spec.id === 'technical_troubleshooting_agent') return 'diagnostics:rca_troubleshooting';
  if (spec.id === 'coding_agent') return 'engineering:software_implementation';
  if (spec.id === 'data_analytics_agent') return 'analytics:bi_metrics';
  if (spec.id === 'ai_ml_research_agent') return 'ai:ml_rag_research';
  if (spec.id === 'general_knowledge_agent') return 'general:conversational_assistance';
  if (spec.platform !== primary.platform) return `vendor:${spec.platform}`;
  return `domain:${spec.platform}:${spec.id}`;
}

/**
 * Classifies a routed prompt into LEVEL 1 (Single Agent), LEVEL 2 (Parallel Multi-Agent),
 * or LEVEL 3 (Sequential Multi-Agent), pruning duplicate or unnecessary specialists.
 */
export function classifyExecutionLevel(
  input: ClassifyExecutionLevelInput
): ExecutionLevelClassification {
  const text = (input.prompt || '').trim();
  const wordCount = text ? text.split(/\s+/).length : 0;
  const primary = input.decision.primaryAgent;
  const rawCollaborators = Array.isArray(input.decision.collaboratingAgents)
    ? input.decision.collaboratingAgents
    : [];
  const cap =
    typeof input.maxCollaboratingAgents === 'number'
      ? Math.max(0, Math.min(2, input.maxCollaboratingAgents))
      : 2;

  const skippedAgents: SkippedNodeNotice[] = [];
  const seenAgentIds = new Set<string>([primary.id]);
  const seenResponsibilities = new Set<string>([buildResponsibilityKey(primary, primary)]);

  const isStraightforward =
    !input.hasDocuments &&
    !input.decision.isCrossPlatform &&
    (SIMPLE_SINGLE_AGENT_RE.test(text) || (wordCount <= 18 && !SEQUENTIAL_DEPENDENCY_PATTERNS.some((re) => re.test(text))));

  const selectedCollaborators: EnterpriseSpecialistSpec[] = [];

  for (const collab of rawCollaborators) {
    if (seenAgentIds.has(collab.id)) {
      skippedAgents.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: 'Duplicate agent assignment prevented',
        estimatedTokensSaved: estimateSpecialistOverheadTokens(collab),
      });
      continue;
    }

    if (isStraightforward || cap === 0) {
      skippedAgents.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: 'Straightforward request handled by Level 1 single-agent fast path',
        estimatedTokensSaved: estimateSpecialistOverheadTokens(collab),
      });
      continue;
    }

    const respKey = buildResponsibilityKey(collab, primary);
    if (seenResponsibilities.has(respKey)) {
      skippedAgents.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: 'Duplicate responsibility already assigned to an active agent',
        estimatedTokensSaved: estimateSpecialistOverheadTokens(collab),
      });
      continue;
    }

    // Avoid attaching a same-vendor ERP sibling for short single-domain questions
    if (
      !input.decision.isCrossPlatform &&
      collab.platform === primary.platform &&
      collab.platform !== 'general' &&
      wordCount < 16 &&
      !input.hasDocuments
    ) {
      skippedAgents.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: `Same-platform scope (${collab.platform}) covered by primary specialist`,
        estimatedTokensSaved: estimateSpecialistOverheadTokens(collab),
      });
      continue;
    }

    if (selectedCollaborators.length >= cap) {
      skippedAgents.push({
        agentId: collab.id,
        agentName: collab.name,
        reason: `Bounded to ${cap} collaborating specialist(s) for latency and token control`,
        estimatedTokensSaved: estimateSpecialistOverheadTokens(collab),
      });
      continue;
    }

    seenAgentIds.add(collab.id);
    seenResponsibilities.add(respKey);
    selectedCollaborators.push(collab);
  }

  // LEVEL 1 — SINGLE AGENT
  if (selectedCollaborators.length === 0) {
    return {
      level: 1,
      category: 'single_agent',
      categoryLabel: 'Level 1 · Single Agent',
      selectedCollaborators: [],
      skippedAgents,
      rationale: `Straightforward or single-domain request assigned strictly to ${primary.shortName}.`,
    };
  }

  const hasSequentialDependency =
    SEQUENTIAL_DEPENDENCY_PATTERNS.some((re) => re.test(text)) ||
    (selectedCollaborators.some((c) => c.id === 'documentation_report_agent') &&
      (primary.id === 'technical_troubleshooting_agent' ||
        selectedCollaborators.some((c) => c.id === 'technical_troubleshooting_agent') ||
        /\b(fdd|tdd|brd|runbook|uat|test\s+script|report|docx|xlsx|pptx)\b/i.test(text)));

  const hasParallelSignal =
    input.decision.isCrossPlatform ||
    PARALLEL_INDEPENDENT_PATTERNS.some((re) => re.test(text)) ||
    selectedCollaborators.every((c) => c.platform !== primary.platform && c.id !== 'documentation_report_agent');

  // LEVEL 3 — SEQUENTIAL MULTI-AGENT (explicit dependencies or deliverable depending on upstream RCA/analysis)
  if (hasSequentialDependency && !(input.decision.isCrossPlatform && !SEQUENTIAL_DEPENDENCY_PATTERNS.some((re) => re.test(text)) && !selectedCollaborators.some((c) => c.id === 'documentation_report_agent'))) {
    return {
      level: 3,
      category: 'sequential_multi_agent',
      categoryLabel: 'Level 3 · Sequential Multi-Agent',
      selectedCollaborators,
      skippedAgents,
      rationale: `Dependent multi-stage task routed sequentially (${[primary, ...selectedCollaborators].map((a) => a.shortName).join(' -> ')}).`,
    };
  }

  // LEVEL 2 — PARALLEL MULTI-AGENT
  if (hasParallelSignal || selectedCollaborators.length >= 1) {
    return {
      level: 2,
      category: 'parallel_multi_agent',
      categoryLabel: 'Level 2 · Parallel Multi-Agent',
      selectedCollaborators,
      skippedAgents,
      rationale: `Independent multi-specialist task dispatched concurrently (${[primary, ...selectedCollaborators].map((a) => a.shortName).join(' || ')}).`,
    };
  }

  return {
    level: 1,
    category: 'single_agent',
    categoryLabel: 'Level 1 · Single Agent',
    selectedCollaborators: [],
    skippedAgents,
    rationale: `Single-agent fallback to ${primary.shortName}.`,
  };
}

// ==================== 2. GOVERNANCE & GRAPH VALIDATION ====================

/**
 * Validates an orchestration graph against strict governance rules:
 * - No circular dependencies (Kahn's algorithm)
 * - Every dependency references a known node
 * - No node depends on itself
 * - No unauthorized initiator (must be 'orchestrator')
 * - No duplicate (agentId, responsibilityKey)
 * - Depth and total node count stay within configured recursion bounds
 */
export function validateOrchestrationGraph(
  nodes: AgentInputContract[],
  options?: { maxDepth?: number; maxTotalNodes?: number }
): GraphValidationResult {
  const maxDepth = Math.max(1, options?.maxDepth ?? DEFAULT_ORCHESTRATION_CONFIG.maxDepth);
  const maxTotalNodes = Math.max(1, options?.maxTotalNodes ?? DEFAULT_ORCHESTRATION_CONFIG.maxTotalNodes);
  const errors: string[] = [];

  if (nodes.length === 0) {
    return { valid: false, errors: ['Orchestration plan must contain at least one agent node.'], waves: [], maxObservedDepth: 0 };
  }
  if (nodes.length > maxTotalNodes) {
    errors.push(`Orchestration plan exceeds max node limit (${nodes.length} > ${maxTotalNodes}).`);
  }

  const byId = new Map<string, AgentInputContract>();
  const seenResp = new Set<string>();

  for (const node of nodes) {
    if (byId.has(node.nodeId)) {
      errors.push(`Duplicate nodeId detected: "${node.nodeId}".`);
    }
    byId.set(node.nodeId, node);

    if (node.authorizedBy !== 'orchestrator') {
      errors.push(`Node "${node.nodeId}" lacks central orchestrator authorization.`);
    }

    const dupKey = `${node.agentId}::${node.responsibilityKey}`;
    if (seenResp.has(dupKey)) {
      errors.push(`Duplicate agent responsibility detected: "${dupKey}".`);
    }
    seenResp.add(dupKey);

    if (node.dependsOn.includes(node.nodeId)) {
      errors.push(`Self-dependency detected on node "${node.nodeId}".`);
    }
  }

  for (const node of nodes) {
    for (const dep of node.dependsOn) {
      if (!byId.has(dep)) {
        errors.push(`Node "${node.nodeId}" references unknown dependency "${dep}".`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, waves: [], maxObservedDepth: 0 };
  }

  // Kahn's algorithm grouped by topological wave (independent nodes in same wave run concurrently)
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const node of nodes) {
    inDegree.set(node.nodeId, node.dependsOn.length);
    for (const dep of node.dependsOn) {
      const list = dependents.get(dep) ?? [];
      list.push(node.nodeId);
      dependents.set(dep, list);
    }
  }

  const waves: string[][] = [];
  let processed = 0;
  let frontier = nodes.filter((n) => (inDegree.get(n.nodeId) ?? 0) === 0).map((n) => n.nodeId);

  while (frontier.length > 0) {
    waves.push(frontier);
    processed += frontier.length;
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      for (const child of dependents.get(id) ?? []) {
        const deg = (inDegree.get(child) ?? 0) - 1;
        inDegree.set(child, deg);
        if (deg === 0) nextFrontier.push(child);
      }
    }
    frontier = nextFrontier;
  }

  if (processed !== nodes.length) {
    const stuck = nodes.filter((n) => (inDegree.get(n.nodeId) ?? 0) > 0).map((n) => n.nodeId);
    errors.push(`Circular dependency detected involving node(s): ${stuck.join(', ')}.`);
    return { valid: false, errors, waves: [], maxObservedDepth: waves.length };
  }

  if (waves.length > maxDepth) {
    errors.push(`Orchestration dependency depth exceeds limit (${waves.length} > ${maxDepth}).`);
  }

  return {
    valid: errors.length === 0,
    errors,
    waves,
    maxObservedDepth: waves.length,
  };
}

/**
 * Builds a complete, validated OrchestrationPlan with per-agent token budgets and contracts.
 */
export function buildOrchestrationPlan(params: {
  prompt: string;
  decision: AgentRoutingDecision;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  hasDocuments?: boolean;
  maxCollaboratingAgents?: number;
  config?: Partial<OrchestrationConfig>;
}): OrchestrationPlan {
  const cfg: OrchestrationConfig = { ...DEFAULT_ORCHESTRATION_CONFIG, ...params.config };
  const classified = classifyExecutionLevel({
    prompt: params.prompt,
    decision: params.decision,
    hasDocuments: params.hasDocuments,
    maxCollaboratingAgents: params.maxCollaboratingAgents,
  });

  const primary = params.decision.primaryAgent;
  const collabs = classified.selectedCollaborators;
  const totalAgents = 1 + collabs.length;

  const baseIn = Math.max(
    512,
    Math.round(
      params.totalInputTokens ??
        (classified.level === 1 ? 2_400 : classified.level === 2 ? 4_800 : 6_000)
    )
  );
  const baseOut = Math.max(
    256,
    Math.round(
      params.totalOutputTokens ??
        (classified.level === 1 ? 1_200 : classified.level === 2 ? 2_400 : 3_200)
    )
  );

  const primaryShare = totalAgents === 1 ? 1 : totalAgents === 2 ? 0.6 : 0.48;
  const collabShare = totalAgents > 1 ? (1 - primaryShare) / (totalAgents - 1) : 0;

  const nodes: AgentInputContract[] = [];
  const primaryNodeId = `node_0_${primary.id}`;

  nodes.push({
    nodeId: primaryNodeId,
    agentId: primary.id,
    agentName: primary.name,
    role: 'primary',
    responsibilityKey: buildResponsibilityKey(primary, primary),
    focusScope:
      collabs.length === 0
        ? `Answer completely using ${primary.shortName} expertise.`
        : `Lead core ${primary.shortName} domain analysis without duplicating collaborating specialists.`,
    isolationRule: primary.isolationRule,
    dependsOn: [],
    maxInputTokens: Math.round(baseIn * primaryShare),
    maxOutputTokens: Math.round(baseOut * primaryShare),
    timeoutMs: cfg.defaultAgentTimeoutMs,
    maxRetries: cfg.maxRetriesPerAgent,
    depth: 1,
    authorizedBy: 'orchestrator',
  });

  // Order documentation agent last in sequential pipelines so it consumes upstream findings
  const orderedCollabs =
    classified.level === 3
      ? [...collabs].sort((a, b) => {
          if (a.id === 'documentation_report_agent') return 1;
          if (b.id === 'documentation_report_agent') return -1;
          return 0;
        })
      : collabs;

  let prevSeqId = primaryNodeId;
  const upstreamForDocs: string[] = [primaryNodeId];

  orderedCollabs.forEach((spec, idx) => {
    const nodeId = `node_${idx + 1}_${spec.id}`;
    let dependsOn: string[] = [];
    let depth = 1;

    if (classified.level === 3) {
      if (spec.id === 'documentation_report_agent') {
        dependsOn = [...upstreamForDocs];
        depth = Math.min(cfg.maxDepth, upstreamForDocs.length > 1 ? 3 : 2);
      } else if (spec.platform !== primary.platform && idx === 0 && orderedCollabs.length > 1 && orderedCollabs[1].id === 'documentation_report_agent') {
        // Hybrid wave: independent vendor analysis runs concurrently with primary before doc synthesis
        dependsOn = [];
        depth = 1;
      } else {
        dependsOn = [prevSeqId];
        depth = Math.min(cfg.maxDepth, idx + 2);
      }
      prevSeqId = nodeId;
      upstreamForDocs.push(nodeId);
    }

    const focusScope =
      spec.id === 'documentation_report_agent'
        ? 'Format verified upstream findings into a structured deliverable, table, or checklist.'
        : spec.id === 'technical_troubleshooting_agent'
          ? 'Perform root-cause diagnostics, error-code verification, and remediation checks.'
          : spec.id === 'coding_agent'
            ? 'Provide clean, verified code implementation, scripts, tests, or syntax fixes only.'
            : spec.id === 'data_analytics_agent'
              ? 'Provide SQL aggregations, KPI metric definitions, and quantitative/trend analytics only.'
              : spec.id === 'ai_ml_research_agent'
                ? 'Contribute RAG, embedding, LLM evaluation, and AI architecture specifics only.'
                : spec.platform !== primary.platform
                  ? `Cover strictly ${spec.platform.toUpperCase()}-side objects, interfaces, and security rules.`
                  : `Add strictly incremental ${spec.shortName} details not addressed by ${primary.shortName}.`;

    nodes.push({
      nodeId,
      agentId: spec.id,
      agentName: spec.name,
      role: 'collaborator',
      responsibilityKey: buildResponsibilityKey(spec, primary),
      focusScope,
      isolationRule: spec.isolationRule,
      dependsOn,
      maxInputTokens: Math.max(256, Math.round(baseIn * collabShare)),
      maxOutputTokens: Math.max(192, Math.round(baseOut * collabShare)),
      timeoutMs: cfg.defaultAgentTimeoutMs,
      maxRetries: cfg.maxRetriesPerAgent,
      depth,
      authorizedBy: 'orchestrator',
    });
  });

  const validation = validateOrchestrationGraph(nodes, {
    maxDepth: cfg.maxDepth,
    maxTotalNodes: cfg.maxTotalNodes,
  });

  return {
    planId: generateShortPlanId(),
    level: classified.level,
    category: classified.category,
    categoryLabel: classified.categoryLabel,
    rationale: classified.rationale,
    nodes,
    waves: validation.valid ? validation.waves : [nodes.map((n) => n.nodeId)],
    skippedAgents: classified.skippedAgents,
    maxConcurrency: classified.level === 1 ? 1 : Math.max(1, cfg.maxConcurrency),
    overallDeadlineMs: cfg.overallDeadlineMs,
    totalTokenBudget: baseIn + baseOut,
    maxDepth: cfg.maxDepth,
    governanceValidated: validation.valid,
  };
}

// ==================== 3. TRANSIENT ERROR CLASSIFICATION ====================

/**
 * Determines whether an error is safe and worthwhile to retry with exponential backoff.
 * Permanent errors (validation, 400, 401, 403, 404, circular graph, policy block) fail fast.
 */
export function isTransientOrchestrationError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { status?: number; code?: string; message?: string; name?: string; retryable?: boolean };
  if (typeof anyErr.retryable === 'boolean') return anyErr.retryable;

  const status = typeof anyErr.status === 'number' ? anyErr.status : 0;
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 422) {
    return false;
  }
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }

  const code = String(anyErr.code || '').toUpperCase();
  if (['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'EBUSY', 'EAGAIN', 'ENETUNREACH'].includes(code)) {
    return true;
  }

  const msg = String(anyErr.message || err).toLowerCase();
  if (/(invalid\s+argument|bad\s+request|unauthorized|forbidden|permission\s+denied|api_key_invalid|invalid\s+api\s+key|gemini_api_key|not\s+found|validation\s+failed|circular\s+dependency|blocked\s+by.*security|human_approval_required)/i.test(msg)) {
    return false;
  }
  return /(timeout|timed\s+out|rate\s+limit|too\s+many\s+requests|429|502|503|504|temporarily\s+unavailable|high\s+demand|overloaded|service\s+unavailable|connection\s+reset|socket\s+hang\s+up|network\s+error|econnreset|fetch\s+failed)/i.test(msg);
}

// ==================== 4. USER-SCOPED IN-FLIGHT DEDUPLICATION ====================

/**
 * Coalesces identical simultaneous in-flight async calls strictly within the same
 * user/role scope so parallel triggers never duplicate API calls or leak data across users.
 */
export class ScopedInFlightCoalescer {
  private readonly inflight = new Map<string, Promise<unknown>>();
  private totalCalls = 0;
  private coalescedCalls = 0;

  static buildScopedKey(params: {
    userScope: string;
    namespace: string;
    payload: string;
  }): string {
    const cleanScope = (params.userScope || 'anonymous').trim().toLowerCase();
    const digest = sha256HexSync(`${cleanScope}|${params.namespace}|${params.payload}`).slice(0, 32);
    return `${params.namespace}:${digest}`;
  }

  async run<T>(
    key: string,
    factory: () => Promise<T>
  ): Promise<{ value: T; deduplicated: boolean }> {
    this.totalCalls += 1;
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalescedCalls += 1;
      const value = await existing;
      return { value, deduplicated: true };
    }

    const promise = Promise.resolve().then(factory);
    this.inflight.set(key, promise);
    try {
      const value = await promise;
      return { value, deduplicated: false };
    } finally {
      this.inflight.delete(key);
    }
  }

  getStats(): { inFlightCount: number; totalCalls: number; coalescedCalls: number } {
    return {
      inFlightCount: this.inflight.size,
      totalCalls: this.totalCalls,
      coalescedCalls: this.coalescedCalls,
    };
  }
}

// ==================== 5. INTERMEDIATE COMPRESSION & CENTRALIZED SYNTHESIS ====================

/**
 * Compresses an intermediate agent handoff payload without dropping bulleted facts,
 * error codes, numeric values, headings, or conclusions.
 */
export function compressIntermediateOutput(
  text: string,
  maxChars = DEFAULT_ORCHESTRATION_CONFIG.intermediateMaxChars
): { text: string; compressed: boolean; originalChars: number; estimatedTokensSaved: number } {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) {
    return { text: clean, compressed: false, originalChars: clean.length, estimatedTokensSaved: 0 };
  }

  const lines = clean.split(/\r?\n/);
  const essential: string[] = [];
  const secondary: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isHighSignal =
      /^#{1,4}\s+/.test(line) ||
      /^[-*•]\s+/.test(line) ||
      /^\d+\.\s+/.test(line) ||
      /^\|.*\|$/.test(line) ||
      /\b(\d+(?:\.\d+)?%|\d+\s*(?:ms|s|sec|min|hr|gb|mb|kb|tokens?|retries)|http\s*[45]\d\d|err[_-][a-z0-9]+|must|critical|warning|verified|conflict|root\s+cause|conclusion|recommendation)\b/i.test(line);
    if (isHighSignal) {
      essential.push(line);
    } else {
      secondary.push(line);
    }
  }

  const kept: string[] = [];
  let used = 0;
  for (const line of essential) {
    if (used + line.length + 1 > maxChars - 64) break;
    kept.push(line);
    used += line.length + 1;
  }
  for (const line of secondary) {
    if (used + line.length + 1 > maxChars - 64) break;
    kept.push(line);
    used += line.length + 1;
  }

  let result = kept.join('\n').trim();
  if (result.length < Math.min(200, maxChars)) {
    const head = Math.floor(maxChars * 0.65);
    const tail = Math.max(60, maxChars - head - 48);
    result = `${clean.slice(0, head)}\n[... middle compacted ...]\n${clean.slice(clean.length - tail)}`;
  }

  const savedChars = Math.max(0, clean.length - result.length);
  return {
    text: result,
    compressed: true,
    originalChars: clean.length,
    estimatedTokensSaved: Math.ceil(savedChars / 4),
  };
}

function tokenizeForSimilarity(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface SynthesisConflict {
  topic: string;
  entries: Array<{ agentName: string; claim: string }>;
}

export interface SynthesizedResponse {
  text: string;
  contributingAgents: string[];
  failedAgents: Array<{ agentName: string; reason: string }>;
  skippedAgents: string[];
  duplicatesRemoved: number;
  conflictsDetected: SynthesisConflict[];
  validatedOutputsCount: number;
  partialResult: boolean;
  synthesisDurationMs: number;
}

const RAW_INTERNAL_LOG_LINE_RE =
  /^\s*(?:\[(?:DEBUG|TRACE|INTERNAL|HANDOFF|ORCHESTRATOR_MSG)\]|AGENT_TO_AGENT:|RAW_PROMPT:|THINKING_TRACE:)/i;

/**
 * Validates every individual agent output contract prior to synthesis.
 */
export function validateAgentOutputContract(output: AgentOutputContract): {
  valid: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  if (!output.nodeId || !output.agentId || !output.agentName) {
    issues.push('Missing required agent identity fields.');
  }
  if (output.status === 'completed' || output.status === 'deduplicated') {
    if (!output.content || output.content.trim().length === 0) {
      issues.push(`Completed agent "${output.agentName}" returned empty content.`);
    }
  }
  if (!Number.isFinite(output.confidence) || output.confidence < 0 || output.confidence > 1) {
    issues.push(`Invalid confidence value on "${output.agentName}".`);
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Extracts simple `metric_key: numeric_value` claims to flag cross-agent factual conflicts
 * (e.g., Agent A says "SLA: 99.9%" vs Agent B says "SLA: 99.5%").
 */
function extractKeyedNumericClaims(text: string): Array<{ key: string; value: string; snippet: string }> {
  const claims: Array<{ key: string; value: string; snippet: string }> = [];
  const re = /\b([a-z][a-z0-9 _/-]{2,28})\s*(?::|=|\bis\b)\s*(\d+(?:\.\d+)?(?:\s*(?:%|ms|s|sec|seconds|min|minutes|hours|hrs|days|mb|gb|kb))?)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const key = match[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const value = match[2].trim().toLowerCase().replace(/\s+/g, '');
    if (key.length >= 3 && !/^(step|phase|item|point|line|row|number|version|part|section|page|level)$/.test(key)) {
      claims.push({ key, value, snippet: match[0].trim() });
    }
  }
  return claims;
}

/**
 * Centralized Response Synthesis Layer:
 * 1. Collects & validates completed agent outputs.
 * 2. Strips any raw internal agent chatter / debug prefixes.
 * 3. Prioritizes higher-confidence verified outputs.
 * 4. Deduplicates redundant blocks across agents (Jaccard >= 0.72).
 * 5. Detects conflicting numeric claims across different agents and notes them transparently.
 * 6. Combines into ONE coherent, user-friendly response with clean limitation callout if partial.
 */
export function synthesizeAgentOutputs(
  outputs: AgentOutputContract[]
): SynthesizedResponse {
  const startedAt = performance.now();
  const validCompleted: AgentOutputContract[] = [];
  const failedAgents: Array<{ agentName: string; reason: string }> = [];
  const skippedAgents: string[] = [];

  for (const out of outputs) {
    if (out.status === 'completed' || out.status === 'deduplicated') {
      const check = validateAgentOutputContract(out);
      if (check.valid) {
        validCompleted.push(out);
      } else {
        failedAgents.push({
          agentName: out.agentName,
          reason: check.issues.join(' '),
        });
      }
    } else if (out.status === 'skipped' || out.status === 'cancelled') {
      skippedAgents.push(out.agentName);
    } else if (out.status === 'failed' || out.status === 'timed_out') {
      failedAgents.push({
        agentName: out.agentName,
        reason: out.errorMessage || (out.status === 'timed_out' ? 'Execution deadline exceeded.' : 'Agent execution error.'),
      });
    }
  }

  // Prioritize verified higher-confidence findings first
  validCompleted.sort((a, b) => {
    const scoreA = a.confidence + Math.min(0.15, a.verifiedFacts.length * 0.03);
    const scoreB = b.confidence + Math.min(0.15, b.verifiedFacts.length * 0.03);
    return scoreB - scoreA;
  });

  const contributingAgents = Array.from(new Set(validCompleted.map((o) => o.agentName)));

  // Conflict detection across distinct agents
  const claimsByTopic = new Map<string, Array<{ agentName: string; value: string; claim: string }>>();
  for (const out of validCompleted) {
    const seenInAgent = new Set<string>();
    for (const c of extractKeyedNumericClaims(out.content)) {
      const agentTopicKey = `${out.agentName}|${c.key}`;
      if (seenInAgent.has(agentTopicKey)) continue;
      seenInAgent.add(agentTopicKey);
      const list = claimsByTopic.get(c.key) ?? [];
      list.push({ agentName: out.agentName, value: c.value, claim: c.snippet });
      claimsByTopic.set(c.key, list);
    }
  }
  const conflictsDetected: SynthesisConflict[] = [];
  for (const [topic, list] of claimsByTopic.entries()) {
    const distinctValues = new Set(list.map((e) => e.value));
    const distinctAgents = new Set(list.map((e) => e.agentName));
    if (distinctValues.size >= 2 && distinctAgents.size >= 2) {
      conflictsDetected.push({
        topic,
        entries: list.map((e) => ({ agentName: e.agentName, claim: e.claim })),
      });
    }
  }

  // Single-agent fast path: sanitize internal lines only, preserve exact formatting
  if (validCompleted.length === 1 && failedAgents.length === 0) {
    const cleaned = validCompleted[0].content
      .split(/\r?\n/)
      .filter((line) => !RAW_INTERNAL_LOG_LINE_RE.test(line))
      .join('\n')
      .trim();
    return {
      text: cleaned,
      contributingAgents,
      failedAgents,
      skippedAgents,
      duplicatesRemoved: 0,
      conflictsDetected: [],
      validatedOutputsCount: 1,
      partialResult: false,
      synthesisDurationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  }

  // Multi-agent consolidation with paragraph/bullet deduplication
  const acceptedBlocks: string[] = [];
  const acceptedTokenSets: Set<string>[] = [];
  let duplicatesRemoved = 0;

  for (const out of validCompleted) {
    const rawBlocks = out.content
      .split(/\n{2,}/)
      .map((blk) =>
        blk
          .split(/\r?\n/)
          .filter((line) => !RAW_INTERNAL_LOG_LINE_RE.test(line))
          .join('\n')
          .trim()
      )
      .filter(Boolean);

    for (const blk of rawBlocks) {
      const normalizedKey = blk.toLowerCase().replace(/\s+/g, ' ');
      const tokens = tokenizeForSimilarity(blk);
      let isDup = false;

      for (let i = 0; i < acceptedBlocks.length; i++) {
        const prevNorm = acceptedBlocks[i].toLowerCase().replace(/\s+/g, ' ');
        if (prevNorm === normalizedKey) {
          isDup = true;
          break;
        }
        if (tokens.size >= 6 && acceptedTokenSets[i].size >= 6) {
          if (jaccardSimilarity(tokens, acceptedTokenSets[i]) >= 0.78) {
            isDup = true;
            break;
          }
        }
      }

      if (isDup) {
        duplicatesRemoved += 1;
        continue;
      }
      acceptedBlocks.push(blk);
      acceptedTokenSets.push(tokens);
    }
  }

  const sections: string[] = [];
  if (acceptedBlocks.length > 0) {
    sections.push(acceptedBlocks.join('\n\n'));
  }

  if (conflictsDetected.length > 0) {
    const conflictLines = conflictsDetected.slice(0, 5).map(
      (c) =>
        `- **${c.topic}**: ${c.entries.map((e) => `${e.claim} (${e.agentName})`).join(' vs. ')}`
    );
    sections.push(
      `### Notes Requiring Verification\nDifferent specialist sources reported varying figures—confirm the authoritative value against your target environment:\n${conflictLines.join('\n')}`
    );
  }

  const partialResult = failedAgents.length > 0 && validCompleted.length > 0;
  if (partialResult) {
    const limitLines = failedAgents.map((f) => `- ${f.agentName}: unavailable for this pass.`);
    sections.push(
      `### Scope Limitations\nThis response includes verified results from ${contributingAgents.length} completed specialist check${contributingAgents.length === 1 ? '' : 's'}. The following portion could not be completed automatically:\n${limitLines.join('\n')}`
    );
  } else if (validCompleted.length === 0) {
    sections.push(
      'Unable to produce a verified answer because no required specialist step completed. Please retry shortly.'
    );
  }

  return {
    text: sections.join('\n\n').trim(),
    contributingAgents,
    failedAgents,
    skippedAgents,
    duplicatesRemoved,
    conflictsDetected,
    validatedOutputsCount: validCompleted.length,
    partialResult,
    synthesisDurationMs: Math.round((performance.now() - startedAt) * 100) / 100,
  };
}

// ==================== 6. CONTROLLED PARALLEL / SEQUENTIAL COORDINATOR ====================

export interface AgentNodeExecutionContext {
  planId: string;
  userScope: string;
  node: AgentInputContract;
  upstreamOutputs: Record<string, string>;
  signal: AbortSignal;
  attempt: number;
}

export interface AgentNodeHandlerResult {
  content: string;
  verifiedFacts?: string[];
  confidence?: number;
  inputTokens?: number;
  outputTokens?: number;
}

export type AgentNodeHandler = (
  ctx: AgentNodeExecutionContext
) => Promise<AgentNodeHandlerResult>;

export interface OrchestrationExecutionResult {
  plan: OrchestrationPlan;
  status: 'completed' | 'partial' | 'failed' | 'cancelled';
  outputs: AgentOutputContract[];
  synthesized: SynthesizedResponse;
  totalDurationMs: number;
  initialResponseMs: number | null;
  totalRetries: number;
  apiFailures: number;
  deduplicatedCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedTokensSaved: number;
  maxObservedConcurrency: number;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Operation cancelled'), { name: 'AbortError' }));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Operation cancelled'), { name: 'AbortError' }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executes an async batch of items with bounded concurrency and optional early cancellation.
 */
export async function runWithConcurrencyLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const safeLimit = Math.max(1, Math.min(items.length || 1, Math.round(limit)));
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runner = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: safeLimit }, () => runner());
  await Promise.all(workers);
  return results;
}

export class OrchestrationCoordinator {
  private readonly coalescer = new ScopedInFlightCoalescer();
  private readonly config: OrchestrationConfig;

  constructor(config?: Partial<OrchestrationConfig>) {
    this.config = { ...DEFAULT_ORCHESTRATION_CONFIG, ...config };
  }

  getCoalescerStats() {
    return this.coalescer.getStats();
  }

  async executePlan(params: {
    plan: OrchestrationPlan;
    userScope: string;
    promptFingerprint?: string;
    handler: AgentNodeHandler;
    externalSignal?: AbortSignal;
    recordTelemetry?: boolean;
    isUpstreamBlocked?: () => boolean;
  }): Promise<OrchestrationExecutionResult> {
    const { plan, userScope, handler } = params;
    const shouldRecord = params.recordTelemetry !== false;
    const runStartMs = performance.now();

    const validation = validateOrchestrationGraph(plan.nodes, {
      maxDepth: plan.maxDepth,
      maxTotalNodes: this.config.maxTotalNodes,
    });
    if (!validation.valid) {
      throw new Error(`Orchestration governance rejected plan: ${validation.errors.join(' ')}`);
    }

    const runController = new AbortController();
    let deadlineReached = false;
    const deadlineTimer = setTimeout(() => {
      deadlineReached = true;
      runController.abort();
    }, Math.max(100, plan.overallDeadlineMs));

    const onExternalAbort = () => runController.abort();
    params.externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const nodeById = new Map(plan.nodes.map((n) => [n.nodeId, n]));
    const outputById = new Map<string, AgentOutputContract>();
    let totalRetries = 0;
    let apiFailures = 0;
    let deduplicatedCount = 0;
    let initialResponseMs: number | null = null;
    let currentRunning = 0;
    let maxObservedConcurrency = 0;
    let compressionTokensSaved = 0;
    // Serialized wave retry gate prevents parallel sibling agents from firing simultaneous retry storms
    let waveRetryGate: Promise<void> = Promise.resolve();
    const maxPlanRetries = Math.max(1, this.config.maxTotalPlanRetries ?? 4);

    const skippedTokensSaved = plan.skippedAgents.reduce(
      (sum, s) => sum + s.estimatedTokensSaved,
      0
    );

    try {
      for (const wave of validation.waves) {
        if (runController.signal.aborted) {
          for (const nodeId of wave) {
            const node = nodeById.get(nodeId)!;
            outputById.set(nodeId, {
              nodeId,
              agentId: node.agentId,
              agentName: node.agentName,
              status: deadlineReached ? 'timed_out' : 'cancelled',
              content: '',
              verifiedFacts: [],
              confidence: 0,
              durationMs: 0,
              attempts: 0,
              inputTokens: 0,
              outputTokens: 0,
              errorMessage: deadlineReached
                ? `Overall orchestration deadline (${plan.overallDeadlineMs}ms) reached.`
                : 'Cancelled before execution.',
            });
          }
          continue;
        }

        await runWithConcurrencyLimit(wave, plan.maxConcurrency, async (nodeId) => {
          const node = nodeById.get(nodeId)!;

          // Check upstream dependency health — isolate failure strictly to dependent children
          const failedDeps = node.dependsOn.filter((depId) => {
            const depOut = outputById.get(depId);
            return !depOut || (depOut.status !== 'completed' && depOut.status !== 'deduplicated');
          });
          if (failedDeps.length > 0) {
            outputById.set(nodeId, {
              nodeId,
              agentId: node.agentId,
              agentName: node.agentName,
              status: 'skipped',
              content: '',
              verifiedFacts: [],
              confidence: 0,
              durationMs: 0,
              attempts: 0,
              inputTokens: 0,
              outputTokens: 0,
              errorMessage: `Skipped because upstream dependency failed: ${failedDeps.join(', ')}.`,
            });
            return;
          }

          // Prepare compressed orchestrator-mediated handoffs (no direct agent-to-agent messaging)
          const upstreamOutputs: Record<string, string> = {};
          for (const depId of node.dependsOn) {
            const depOut = outputById.get(depId);
            if (depOut) {
              const comp = compressIntermediateOutput(
                depOut.content,
                this.config.intermediateMaxChars
              );
              compressionTokensSaved += comp.estimatedTokensSaved;
              upstreamOutputs[depOut.agentName] = comp.text;
            }
          }

          const dedupKey = ScopedInFlightCoalescer.buildScopedKey({
            userScope,
            namespace: `agent:${node.agentId}`,
            payload: `${params.promptFingerprint ?? plan.planId}|${node.responsibilityKey}|${JSON.stringify(upstreamOutputs)}`,
          });

          const nodeStartMs = performance.now();
          let attempts = 0;
          const maxAttempts = Math.max(1, node.maxRetries + 1);

          currentRunning += 1;
          if (currentRunning > maxObservedConcurrency) {
            maxObservedConcurrency = currentRunning;
          }
          if (shouldRecord) orchestrationMonitor.incrementActiveAgents(1);

          try {
            const { value, deduplicated } = await this.coalescer.run(dedupKey, async () => {
              let lastErr: unknown;
              for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                attempts = attempt;
                const nodeController = new AbortController();
                let nodeTimedOut = false;

                const onRunAbort = () => nodeController.abort();
                runController.signal.addEventListener('abort', onRunAbort, { once: true });
                const timer = setTimeout(() => {
                  nodeTimedOut = true;
                  nodeController.abort();
                }, Math.max(50, node.timeoutMs));

                try {
                  const res = await new Promise<AgentNodeHandlerResult>((resolve, reject) => {
                    const onAbort = () => {
                      reject(
                        nodeTimedOut
                          ? Object.assign(new Error(`Agent "${node.agentName}" timed out after ${node.timeoutMs}ms`), {
                              status: 504,
                              code: 'ETIMEDOUT',
                            })
                          : Object.assign(new Error('Agent execution cancelled'), { name: 'AbortError' })
                      );
                    };
                    if (nodeController.signal.aborted) {
                      onAbort();
                      return;
                    }
                    nodeController.signal.addEventListener('abort', onAbort, { once: true });
                    handler({
                      planId: plan.planId,
                      userScope,
                      node,
                      upstreamOutputs,
                      signal: nodeController.signal,
                      attempt,
                    }).then(
                      (val) => {
                        nodeController.signal.removeEventListener('abort', onAbort);
                        resolve(val);
                      },
                      (err) => {
                        nodeController.signal.removeEventListener('abort', onAbort);
                        reject(err);
                      }
                    );
                  });
                  clearTimeout(timer);
                  runController.signal.removeEventListener('abort', onRunAbort);
                  return res;
                } catch (err) {
                  clearTimeout(timer);
                  runController.signal.removeEventListener('abort', onRunAbort);
                  lastErr = err;
                  if (runController.signal.aborted && !nodeTimedOut) {
                    throw err;
                  }
                  const canRetry =
                    attempt < maxAttempts &&
                    totalRetries < maxPlanRetries &&
                    !params.isUpstreamBlocked?.() &&
                    isTransientOrchestrationError(err);
                  if (!canRetry) {
                    throw err;
                  }
                  // Coordinated single-file retry gate across sibling nodes in the wave + jittered backoff
                  const waitTurn = waveRetryGate.then(async () => {
                    if (totalRetries >= maxPlanRetries || params.isUpstreamBlocked?.()) {
                      throw err;
                    }
                    totalRetries += 1;
                    const expCap = Math.min(
                      this.config.retryMaxDelayMs,
                      Math.round(this.config.retryBaseDelayMs * Math.pow(2, attempt - 1))
                    );
                    const jitteredDelayMs = Math.round(expCap * (0.5 + 0.5 * Math.random()));
                    await sleepAbortable(jitteredDelayMs, runController.signal);
                  });
                  waveRetryGate = waitTurn.catch(() => undefined);
                  await waitTurn;
                }
              }
              throw lastErr;
            });

            const durationMs = Math.round((performance.now() - nodeStartMs) * 100) / 100;
            if (initialResponseMs === null) {
              initialResponseMs = Math.round((performance.now() - runStartMs) * 100) / 100;
            }
            if (deduplicated) {
              deduplicatedCount += 1;
            }

            const estIn =
              typeof value.inputTokens === 'number'
                ? value.inputTokens
                : Math.min(node.maxInputTokens, Math.ceil((node.focusScope.length + 120) / 4));
            const estOut =
              typeof value.outputTokens === 'number'
                ? value.outputTokens
                : Math.ceil((value.content || '').length / 4);

            outputById.set(nodeId, {
              nodeId,
              agentId: node.agentId,
              agentName: node.agentName,
              status: deduplicated ? 'deduplicated' : 'completed',
              content: value.content ?? '',
              verifiedFacts: Array.isArray(value.verifiedFacts) ? value.verifiedFacts : [],
              confidence:
                typeof value.confidence === 'number'
                  ? Math.max(0, Math.min(1, value.confidence))
                  : 0.85,
              durationMs,
              attempts: deduplicated ? 0 : Math.max(1, attempts),
              inputTokens: deduplicated ? 0 : estIn,
              outputTokens: deduplicated ? 0 : estOut,
              deduplicated,
            });
          } catch (err) {
            const durationMs = Math.round((performance.now() - nodeStartMs) * 100) / 100;
            const anyErr = err as { name?: string; code?: string; status?: number; message?: string };
            const isAbortCancel =
              anyErr?.name === 'AbortError' && !deadlineReached && anyErr?.code !== 'ETIMEDOUT';
            const isTimeout = anyErr?.code === 'ETIMEDOUT' || anyErr?.status === 504 || deadlineReached;
            if (!isAbortCancel) {
              apiFailures += 1;
            }
            outputById.set(nodeId, {
              nodeId,
              agentId: node.agentId,
              agentName: node.agentName,
              status: isAbortCancel ? 'cancelled' : isTimeout ? 'timed_out' : 'failed',
              content: '',
              verifiedFacts: [],
              confidence: 0,
              durationMs,
              attempts: Math.max(1, attempts),
              inputTokens: 0,
              outputTokens: 0,
              errorCode: anyErr?.code || (anyErr?.status ? `HTTP_${anyErr.status}` : 'AGENT_ERROR'),
              errorMessage: anyErr?.message || 'Agent execution failed.',
              transientError: isTransientOrchestrationError(err),
            });
          } finally {
            currentRunning -= 1;
            if (shouldRecord) orchestrationMonitor.incrementActiveAgents(-1);
          }
        });
      }
    } finally {
      clearTimeout(deadlineTimer);
      params.externalSignal?.removeEventListener('abort', onExternalAbort);
      // Cancel any lingering background callbacks cleanly once plan completes
      if (!runController.signal.aborted) {
        runController.abort();
      }
    }

    const outputs = plan.nodes.map((n) => outputById.get(n.nodeId)!);
    const synthesized = synthesizeAgentOutputs(outputs);
    const totalDurationMs = Math.round((performance.now() - runStartMs) * 100) / 100;

    const totalInputTokens = outputs.reduce((s, o) => s + o.inputTokens, 0);
    const totalOutputTokens = outputs.reduce((s, o) => s + o.outputTokens, 0);
    const dedupTokensSaved = deduplicatedCount * 420;
    const estimatedTokensSaved = skippedTokensSaved + compressionTokensSaved + dedupTokensSaved;

    const completedCount = outputs.filter(
      (o) => o.status === 'completed' || o.status === 'deduplicated'
    ).length;
    const cancelledOnly = outputs.every((o) => o.status === 'cancelled');
    const status: OrchestrationExecutionResult['status'] = cancelledOnly
      ? 'cancelled'
      : completedCount === outputs.length
        ? 'completed'
        : completedCount > 0
          ? 'partial'
          : 'failed';

    if (shouldRecord) {
      orchestrationMonitor.recordRun({
        source: 'coordinator',
        level: plan.level,
        status,
        agentsActivated: outputs.filter((o) => o.status !== 'skipped').length,
        agentsSkipped: plan.skippedAgents.length,
        totalDurationMs,
        initialResponseMs,
        synthesisDurationMs: synthesized.synthesisDurationMs,
        retries: totalRetries,
        apiFailures,
        deduplicatedCalls: deduplicatedCount,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        tokensSaved: estimatedTokensSaved,
        agentDurations: outputs
          .filter((o) => o.attempts > 0 || o.status === 'failed' || o.status === 'timed_out')
          .map((o) => ({
            agentId: o.agentId,
            agentName: o.agentName,
            durationMs: o.durationMs,
            ok: o.status === 'completed' || o.status === 'deduplicated',
            retries: Math.max(0, o.attempts - 1),
            tokens: o.inputTokens + o.outputTokens,
          })),
      });
    }

    return {
      plan,
      status,
      outputs,
      synthesized,
      totalDurationMs,
      initialResponseMs,
      totalRetries,
      apiFailures,
      deduplicatedCount,
      totalInputTokens,
      totalOutputTokens,
      estimatedTokensSaved,
      maxObservedConcurrency,
    };
  }
}

// ==================== 7. ADMINISTRATIVE ORCHESTRATION TELEMETRY ====================

export interface AgentPerformanceMetric {
  agentId: string;
  agentName: string;
  executions: number;
  succeeded: number;
  failed: number;
  retries: number;
  avgDurationMs: number;
  p95DurationMs: number;
  maxDurationMs: number;
  totalTokens: number;
}

export interface OrchestrationBottleneck {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  component: string;
  summary: string;
  recommendation: string;
}

export interface OrchestrationTelemetrySnapshot {
  generatedAt: string;
  activeAgents: number;
  peakConcurrentAgents: number;
  totalRuns: number;
  successfulRuns: number;
  partialRuns: number;
  failedRuns: number;
  cancelledRuns: number;
  successRatePct: number;
  avgAgentsPerRequest: number;
  totalAgentsSkipped: number;
  levelDistribution: {
    level1Single: number;
    level2Parallel: number;
    level3Sequential: number;
  };
  latency: {
    avgTotalMs: number;
    p95TotalMs: number;
    avgInitialResponseMs: number;
    avgSynthesisMs: number;
    avgApiResponseMs: number;
  };
  reliability: {
    totalRetries: number;
    retryRatePct: number;
    apiFailures: number;
    deduplicatedCalls: number;
    parallelWavesExecuted: number;
    parallelStepsSavedMs: number;
  };
  tokens: {
    totalInputTokens: number;
    totalOutputTokens: number;
    totalTokens: number;
    estimatedTokensSaved: number;
  };
  byAgent: AgentPerformanceMetric[];
  bottlenecks: OrchestrationBottleneck[];
  databaseHealth?: {
    healthy: boolean;
    message: string;
    persistedWrites?: number;
    skippedRedundantWrites?: number;
    batchedTransactions?: number;
    failedWrites?: number;
  };
}

export interface RecordOrchestrationRunInput {
  source: 'chat' | 'chat_stream' | 'autonomous_task' | 'coordinator';
  level: ExecutionLevelNumber;
  status: 'completed' | 'partial' | 'failed' | 'cancelled';
  agentsActivated: number;
  agentsSkipped?: number;
  totalDurationMs: number;
  initialResponseMs?: number | null;
  synthesisDurationMs?: number;
  apiResponseMs?: number | null;
  retries?: number;
  apiFailures?: number;
  deduplicatedCalls?: number;
  inputTokens?: number;
  outputTokens?: number;
  tokensSaved?: number;
  agentDurations?: Array<{
    agentId: string;
    agentName: string;
    durationMs: number;
    ok: boolean;
    retries?: number;
    tokens?: number;
  }>;
}

interface InternalAgentBucket {
  agentId: string;
  agentName: string;
  executions: number;
  succeeded: number;
  failed: number;
  retries: number;
  totalTokens: number;
  durations: number[];
  maxDurationMs: number;
}

const MAX_LATENCY_SAMPLES = 200;

function computeAvg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

function computeP95(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return Math.round(sorted[idx] * 10) / 10;
}

export class OrchestrationTelemetryMonitor {
  private activeAgents = 0;
  private peakConcurrentAgents = 0;
  private totalRuns = 0;
  private successfulRuns = 0;
  private partialRuns = 0;
  private failedRuns = 0;
  private cancelledRuns = 0;
  private totalAgentsActivated = 0;
  private totalAgentsSkipped = 0;
  private level1Single = 0;
  private level2Parallel = 0;
  private level3Sequential = 0;
  private totalRetries = 0;
  private apiFailures = 0;
  private deduplicatedCalls = 0;
  private parallelWavesExecuted = 0;
  private parallelStepsSavedMs = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private estimatedTokensSaved = 0;

  private readonly totalDurations: number[] = [];
  private readonly initialResponseDurations: number[] = [];
  private readonly synthesisDurations: number[] = [];
  private readonly apiResponseDurations: number[] = [];
  private readonly agentBuckets = new Map<string, InternalAgentBucket>();

  private pushSample(arr: number[], value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    arr.push(value);
    if (arr.length > MAX_LATENCY_SAMPLES) {
      arr.shift();
    }
  }

  incrementActiveAgents(delta: number): void {
    this.activeAgents = Math.max(0, this.activeAgents + delta);
    if (this.activeAgents > this.peakConcurrentAgents) {
      this.peakConcurrentAgents = this.activeAgents;
    }
  }

  recordParallelWave(params: { stepCount: number; sumStepDurationMs: number; wallClockMs: number }): void {
    if (params.stepCount < 2) return;
    this.parallelWavesExecuted += 1;
    const saved = Math.max(0, Math.round(params.sumStepDurationMs - params.wallClockMs));
    this.parallelStepsSavedMs += saved;
  }

  recordDeduplicatedCall(estimatedTokensSaved = 320): void {
    this.deduplicatedCalls += 1;
    this.estimatedTokensSaved += Math.max(0, Math.round(estimatedTokensSaved));
  }

  recordAgentStep(params: {
    agentId: string;
    agentName: string;
    durationMs: number;
    ok: boolean;
    retries?: number;
    tokens?: number;
  }): void {
    let bucket = this.agentBuckets.get(params.agentId);
    if (!bucket) {
      bucket = {
        agentId: params.agentId,
        agentName: params.agentName,
        executions: 0,
        succeeded: 0,
        failed: 0,
        retries: 0,
        totalTokens: 0,
        durations: [],
        maxDurationMs: 0,
      };
      this.agentBuckets.set(params.agentId, bucket);
    }
    bucket.executions += 1;
    if (params.ok) bucket.succeeded += 1;
    else bucket.failed += 1;
    bucket.retries += Math.max(0, Math.round(params.retries ?? 0));
    bucket.totalTokens += Math.max(0, Math.round(params.tokens ?? 0));
    const dur = Math.max(0, params.durationMs);
    this.pushSample(bucket.durations, dur);
    if (dur > bucket.maxDurationMs) bucket.maxDurationMs = Math.round(dur * 10) / 10;
  }

  recordRun(input: RecordOrchestrationRunInput): void {
    this.totalRuns += 1;
    if (input.status === 'completed') this.successfulRuns += 1;
    else if (input.status === 'partial') this.partialRuns += 1;
    else if (input.status === 'cancelled') this.cancelledRuns += 1;
    else this.failedRuns += 1;

    if (input.level === 1) this.level1Single += 1;
    else if (input.level === 2) this.level2Parallel += 1;
    else this.level3Sequential += 1;

    this.totalAgentsActivated += Math.max(1, Math.round(input.agentsActivated));
    this.totalAgentsSkipped += Math.max(0, Math.round(input.agentsSkipped ?? 0));
    this.totalRetries += Math.max(0, Math.round(input.retries ?? 0));
    this.apiFailures += Math.max(0, Math.round(input.apiFailures ?? 0));
    this.deduplicatedCalls += Math.max(0, Math.round(input.deduplicatedCalls ?? 0));
    this.totalInputTokens += Math.max(0, Math.round(input.inputTokens ?? 0));
    this.totalOutputTokens += Math.max(0, Math.round(input.outputTokens ?? 0));
    this.estimatedTokensSaved += Math.max(0, Math.round(input.tokensSaved ?? 0));

    this.pushSample(this.totalDurations, input.totalDurationMs);
    if (typeof input.initialResponseMs === 'number' && input.initialResponseMs >= 0) {
      this.pushSample(this.initialResponseDurations, input.initialResponseMs);
    }
    if (typeof input.synthesisDurationMs === 'number' && input.synthesisDurationMs >= 0) {
      this.pushSample(this.synthesisDurations, input.synthesisDurationMs);
    }
    if (typeof input.apiResponseMs === 'number' && input.apiResponseMs >= 0) {
      this.pushSample(this.apiResponseDurations, input.apiResponseMs);
    }

    for (const a of input.agentDurations ?? []) {
      this.recordAgentStep(a);
    }
  }

  getSnapshot(context?: {
    databaseHealth?: OrchestrationTelemetrySnapshot['databaseHealth'];
    circuitBreakers?: CircuitBreakerSnapshot[];
  }): OrchestrationTelemetrySnapshot {
    const byAgent: AgentPerformanceMetric[] = [...this.agentBuckets.values()]
      .map((b) => ({
        agentId: b.agentId,
        agentName: b.agentName,
        executions: b.executions,
        succeeded: b.succeeded,
        failed: b.failed,
        retries: b.retries,
        avgDurationMs: computeAvg(b.durations),
        p95DurationMs: computeP95(b.durations),
        maxDurationMs: b.maxDurationMs,
        totalTokens: b.totalTokens,
      }))
      .sort((a, b) => b.executions - a.executions || b.avgDurationMs - a.avgDurationMs);

    const avgTotalMs = computeAvg(this.totalDurations);
    const p95TotalMs = computeP95(this.totalDurations);
    const retryRatePct =
      this.totalRuns > 0 ? Math.round((this.totalRetries / this.totalRuns) * 1000) / 10 : 0;
    const completedOrPartial = this.successfulRuns + this.partialRuns;
    const denom = this.totalRuns - this.cancelledRuns;
    const successRatePct = denom > 0 ? Math.round((completedOrPartial / denom) * 1000) / 10 : 100;

    // Automatic bottleneck detection
    const bottlenecks: OrchestrationBottleneck[] = [];

    if (context?.databaseHealth && !context.databaseHealth.healthy) {
      bottlenecks.push({
        id: 'db_unhealthy',
        severity: 'critical',
        component: 'Storage / Database',
        summary: context.databaseHealth.message || 'Storage layer reported degraded health.',
        recommendation: 'Inspect disk write permissions, backup status, and recent failed writes.',
      });
    } else if ((context?.databaseHealth?.failedWrites ?? 0) > 0) {
      bottlenecks.push({
        id: 'db_write_retries',
        severity: 'warning',
        component: 'Storage / Database',
        summary: `${context!.databaseHealth!.failedWrites} transient persistence failure(s) occurred.`,
        recommendation: 'Review storage I/O latency and verify atomic backup space.',
      });
    }

    for (const cb of context?.circuitBreakers ?? []) {
      if (cb.state !== 'closed') {
        bottlenecks.push({
          id: `circuit_${cb.name}`,
          severity: cb.state === 'open' ? 'critical' : 'warning',
          component: `Model Pool (${cb.name})`,
          summary: `Circuit breaker is ${cb.state} (${cb.consecutiveFailures} consecutive failure(s), ${cb.totalRejected} fast-failed).`,
          recommendation: 'Traffic is automatically isolated onto alternate healthy capacity until cooldown completes.',
        });
      }
    }

    if (this.totalRuns >= 5 && retryRatePct >= 25) {
      bottlenecks.push({
        id: 'high_retry_rate',
        severity: retryRatePct >= 50 ? 'critical' : 'warning',
        component: 'API Reliability',
        summary: `Elevated retry rate (${retryRatePct}% across ${this.totalRuns} run(s)).`,
        recommendation: 'Inspect upstream provider latency or reduce per-request context size.',
      });
    }

    const slowAgent = byAgent.find((a) => a.executions >= 3 && a.avgDurationMs >= 12_000);
    if (slowAgent) {
      bottlenecks.push({
        id: `slow_agent_${slowAgent.agentId}`,
        severity: slowAgent.avgDurationMs >= 25_000 ? 'critical' : 'warning',
        component: slowAgent.agentName,
        summary: `High average duration (${Math.round(slowAgent.avgDurationMs)}ms avg, ${Math.round(slowAgent.p95DurationMs)}ms p95).`,
        recommendation: 'Verify token budget cap and consider decomposing into Level 2 parallel sub-steps.',
      });
    }

    if (p95TotalMs >= 20_000 && this.totalRuns >= 4) {
      bottlenecks.push({
        id: 'high_p95_latency',
        severity: 'warning',
        component: 'End-to-End Pipeline',
        summary: `p95 orchestration latency reached ${Math.round(p95TotalMs)}ms.`,
        recommendation: 'Check context window compaction triggers and model thinking-depth allocation.',
      });
    }

    const failingAgent = byAgent.find((a) => a.executions >= 3 && a.failed / a.executions >= 0.3);
    if (failingAgent) {
      bottlenecks.push({
        id: `failing_agent_${failingAgent.agentId}`,
        severity: 'warning',
        component: failingAgent.agentName,
        summary: `${failingAgent.failed}/${failingAgent.executions} executions failed (${Math.round((failingAgent.failed / failingAgent.executions) * 100)}%).`,
        recommendation: 'Review transient vs permanent error classifications for this agent.',
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      activeAgents: this.activeAgents,
      peakConcurrentAgents: this.peakConcurrentAgents,
      totalRuns: this.totalRuns,
      successfulRuns: this.successfulRuns,
      partialRuns: this.partialRuns,
      failedRuns: this.failedRuns,
      cancelledRuns: this.cancelledRuns,
      successRatePct,
      avgAgentsPerRequest:
        this.totalRuns > 0
          ? Math.round((this.totalAgentsActivated / this.totalRuns) * 100) / 100
          : 0,
      totalAgentsSkipped: this.totalAgentsSkipped,
      levelDistribution: {
        level1Single: this.level1Single,
        level2Parallel: this.level2Parallel,
        level3Sequential: this.level3Sequential,
      },
      latency: {
        avgTotalMs,
        p95TotalMs,
        avgInitialResponseMs: computeAvg(this.initialResponseDurations),
        avgSynthesisMs: computeAvg(this.synthesisDurations),
        avgApiResponseMs: computeAvg(this.apiResponseDurations),
      },
      reliability: {
        totalRetries: this.totalRetries,
        retryRatePct,
        apiFailures: this.apiFailures,
        deduplicatedCalls: this.deduplicatedCalls,
        parallelWavesExecuted: this.parallelWavesExecuted,
        parallelStepsSavedMs: this.parallelStepsSavedMs,
      },
      tokens: {
        totalInputTokens: this.totalInputTokens,
        totalOutputTokens: this.totalOutputTokens,
        totalTokens: this.totalInputTokens + this.totalOutputTokens,
        estimatedTokensSaved: this.estimatedTokensSaved,
      },
      byAgent,
      bottlenecks,
      ...(context?.databaseHealth ? { databaseHealth: context.databaseHealth } : {}),
    };
  }

  reset(): void {
    this.activeAgents = 0;
    this.peakConcurrentAgents = 0;
    this.totalRuns = 0;
    this.successfulRuns = 0;
    this.partialRuns = 0;
    this.failedRuns = 0;
    this.cancelledRuns = 0;
    this.totalAgentsActivated = 0;
    this.totalAgentsSkipped = 0;
    this.level1Single = 0;
    this.level2Parallel = 0;
    this.level3Sequential = 0;
    this.totalRetries = 0;
    this.apiFailures = 0;
    this.deduplicatedCalls = 0;
    this.parallelWavesExecuted = 0;
    this.parallelStepsSavedMs = 0;
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.estimatedTokensSaved = 0;
    this.totalDurations.length = 0;
    this.initialResponseDurations.length = 0;
    this.synthesisDurations.length = 0;
    this.apiResponseDurations.length = 0;
    this.agentBuckets.clear();
  }
}

export const orchestrationMonitor = new OrchestrationTelemetryMonitor();
export const chatRequestCoalescer = new ScopedInFlightCoalescer();
