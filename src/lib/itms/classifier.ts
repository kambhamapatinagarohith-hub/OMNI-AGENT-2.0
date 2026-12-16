import type { ThinkingDepthName, ThinkingMode } from '../intelligenceEngine.ts';
import type { AgentRoutingDecision } from '../multiAgentRouter.ts';
import { defaultTokenEstimator } from './modelRegistry.ts';
import type {
  DetailPreference,
  ExecutionMode,
  ModelProfile,
  RequestClassification,
  TokenEstimator,
} from './types.ts';

const GREETING_OR_ACK_RE =
  /^(hi+|hello+|hey+|good\s+(?:morning|afternoon|evening|night)|howdy|greetings|yo|sup|thanks?(?:\s+you)?|thx|ok(?:ay)?|got\s+it|sounds\s+good|great|cool|awesome|bye|goodbye|see\s+ya|who\s+are\s+you|what\s+can\s+you\s+do|help\s*me?)[!.,?\s]*$/i;

const SIMPLE_ARITHMETIC_RE =
  /^(?:what\s+is\s+|calculate\s+|compute\s+)?[\d\s.,+\-*/^()%x×÷]+(?:\s*\?)?$/i;

const SIMPLE_DEFINITION_RE =
  /^(?:what\s+(?:is|are|does|do)|define|meaning\s+of|stand\s+for|what\s+time\s+is\s+it|what\s+is\s+the\s+(?:current\s+)?(?:date|time)|who\s+(?:is|was|invented|created)|when\s+(?:was|did)|where\s+is|capital\s+of|convert\s+\d)\b/i;

const EXPLICIT_DETAIL_PATTERNS: RegExp[] = [
  /\b(in\s+(?:full\s+|great\s+|complete\s+)?detail|detailed|comprehensive|in[- ]depth|deep[- ]dive|exhaustive|thorough|elaborate|extensive|complete\s+(?:guide|implementation|walkthrough|breakdown|spec(?:ification)?|analysis|document))\b/i,
  /\b(don'?t\s+summarize|do\s+not\s+summarize|no\s+summary|leave\s+nothing\s+out|cover\s+everything|full\s+explanation|long\s+explanation|step[- ]by[- ]step\s+(?:guide|tutorial|implementation|walkthrough))\b/i,
  /\b(write\s+an?\s+(?:essay|report|whitepaper|fdd|tdd|brd|runbook|sop|play?book|architecture\s+doc))\b/i,
];

const EXPLICIT_CONCISE_PATTERNS: RegExp[] = [
  /\b(brief(?:ly)?|tl;?dr|concise(?:ly)?|short\s+answer|quick\s+(?:answer|summary|overview)|in\s+(?:one|a\s+few|2|3|two|three)\s+(?:sentence|line|bullet|word)s?|keep\s+it\s+(?:short|brief|concise)|summarize\s+in\s+\d)\b/i,
];

const EXPLICIT_WORD_TARGET_RE = /\b(\d{2,5})\s*(?:words?|w\b)/i;

const ADVANCED_PATTERNS: RegExp[] = [
  /\b(architect(?:ure|ural)?|end[- ]to[- ]end|cross[- ]platform|multi[- ]agent|distributed\s+system|microservices|system\s+design|migration\s+(?:plan|strategy|roadmap)|enterprise\s+(?:blueprint|design|strategy))\b/i,
  /\b(root[- ]cause|\brca\b|postmortem|forensics|security\s+audit|threat\s+model|compliance\s+audit|zero[- ]trust|disaster\s+recovery|failover\s+design|high\s+availability)\b/i,
  /\b(\bfdd\b|\btdd\b|\bbrd\b|functional\s+design|technical\s+design|business\s+requirement\s+doc|gap\s+analysis|impact\s+assessment|uat\s+(?:suite|plan|script)|regression\s+suite|executive\s+(?:deck|presentation|report)|implementation\s+roadmap)\b/i,
  /\b(derive|derivation|mathematical\s+proof|prove\s+that|theorem|benchmark\s+analysis|research\s+(?:paper|synthesis)|literature\s+review|quantitative\s+model)\b/i,
  /\b(10[- ]point\s+integration|reconciliation\s+(?:framework|architecture|design)|idempotency\s+architecture|orchestration\s+engine)\b/i,
];

const BALANCED_PATTERNS: RegExp[] = [
  /\b(explain|how\s+(?:does|do|to|can|should)|why\s+(?:does|do|is|are|did)|compare|versus|\bvs\.?\b|difference\s+between|trade[- ]?offs?|pros\s+and\s+cons)\b/i,
  /\b(troubleshoot|debug|fix|error|issue|failing|failed|exception|stack\s*trace|timeout|401|403|404|429|500|502|503|504)\b/i,
  /\b(implement|write\s+(?:a|an|the)?\s*(?:function|script|query|code|class|test|component|api)|refactor|optimize|review\s+(?:this|my)\s+code|configure|setup|set\s+up)\b/i,
  /\b(analyze|analyse|evaluate|recommend|plan|schedule|roadmap|checklist|best\s+practices|workflow|steps\s+to|interview\s+question)\b/i,
  /\b(workday|sap\b|s\/4hana|oracle\s+fusion|dynamics\s*365|salesforce|servicenow|mulesoft|boomi|oauth|saml|xslt|apex|soql|abap|sql|typescript|python|react|docker|kubernetes|\brag\b|embedding|vector)\b/i,
];

const WORKSPACE_OR_RAG_HINT_RE =
  /\b(workday|sap\b|s\/4hana|oracle|dynamics|d365|salesforce|servicenow|hrsd|itsm|eib|peci|picof|core\s+connector|supervisory\s+org|business\s+process|calculated\s+field|integrationhub|idoc|odata|btp|fico|runbook|policy|standard|sla|retention|auth(?:entication)?|knowledge\s*base|document|uploaded|our\s+(?:guide|doc|policy|standard|process|system|tenant))\b/i;

const CODE_OR_LOG_RE =
  /```|[{};]\s*\n|\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|function\s+\w+|const\s+\w+\s*=|def\s+\w+|class\s+\w+|import\s+.+\s+from)\b|\b(?:Exception|Error|Traceback|at\s+\w+\.\w+\s*\()/;

const DELIVERABLE_HINT_RE =
  /\b(\bfdd\b|\btdd\b|\bbrd\b|docx|xlsx|pptx|word\s+doc|excel|powerpoint|runbook|sop\b|test\s+script|gap\s+analysis|deliverable|presentation|whitepaper)\b/i;

function pickSupportedThinkingLevel(
  desired: ThinkingDepthName,
  profile: ModelProfile
): ThinkingDepthName {
  const supported = profile.supportedThinkingLevels;
  if (supported.length === 0) return desired;
  if (supported.includes(desired)) return desired;

  const preferenceOrder: Record<ThinkingDepthName, ThinkingDepthName[]> = {
    XHIGH: ['XHIGH', 'HIGH', 'MEDIUM', 'LOW', 'MINIMAL'],
    HIGH: ['HIGH', 'MEDIUM', 'LOW', 'MINIMAL', 'XHIGH'],
    MEDIUM: ['MEDIUM', 'LOW', 'HIGH', 'MINIMAL', 'XHIGH'],
    LOW: ['LOW', 'MINIMAL', 'MEDIUM', 'HIGH', 'XHIGH'],
    MINIMAL: ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
  };
  for (const candidate of preferenceOrder[desired]) {
    if (supported.includes(candidate)) return candidate;
  }
  return supported[0];
}

export function detectDetailPreference(prompt: string): {
  preference: DetailPreference;
  explicitWordTarget?: number;
} {
  const trimmed = (prompt || '').trim();
  if (!trimmed) return { preference: 'auto' };

  const wordMatch = trimmed.match(EXPLICIT_WORD_TARGET_RE);
  let explicitWordTarget: number | undefined;
  if (wordMatch) {
    const parsed = Number.parseInt(wordMatch[1], 10);
    if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 25_000) {
      explicitWordTarget = parsed;
    }
  }

  const wantsDetailed =
    EXPLICIT_DETAIL_PATTERNS.some((re) => re.test(trimmed)) ||
    (typeof explicitWordTarget === 'number' && explicitWordTarget >= 400);

  const wantsConcise =
    EXPLICIT_CONCISE_PATTERNS.some((re) => re.test(trimmed)) ||
    (typeof explicitWordTarget === 'number' && explicitWordTarget <= 150);

  // Explicit detail request overrides ambiguity if user asks e.g. "comprehensive guide with a short summary"
  if (wantsDetailed && !/\b(?:only|just)\s+(?:a\s+)?(?:brief|short|one[- ]sentence|tl;?dr)/i.test(trimmed)) {
    return { preference: 'detailed', explicitWordTarget };
  }
  if (wantsConcise) {
    return { preference: 'concise', explicitWordTarget };
  }
  return { preference: 'auto', explicitWordTarget };
}

export interface ClassifyRequestInput {
  prompt: string;
  modelProfile: ModelProfile;
  roleId?: string;
  thinkingMode?: ThinkingMode;
  messageCount?: number;
  hasDocuments?: boolean;
  specialistDecision?: AgentRoutingDecision;
  estimator?: TokenEstimator;
}

/**
 * Automatically classifies an incoming user request into ECONOMY, BALANCED, or ADVANCED
 * execution mode without requiring any manual user selection.
 */
export function classifyRequestForItms(input: ClassifyRequestInput): RequestClassification {
  const estimator = input.estimator ?? defaultTokenEstimator;
  const trimmed = (input.prompt || '').trim();
  const promptChars = trimmed.length;
  const promptTokens = estimator.estimateTextTokens(trimmed);
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const questionCount = (trimmed.match(/\?/g) ?? []).length;
  const messageCount = Math.max(1, input.messageCount ?? 1);
  const hasDocuments = Boolean(input.hasDocuments);
  const hasCodeBlockOrSnippet = CODE_OR_LOG_RE.test(trimmed);
  const hasErrorOrLogSnippet =
    /\b(stack\s*trace|exception|traceback|error\s+code|http\s*[45]\d\d|failed\s+with|caused\s+by)\b/i.test(
      trimmed
    );
  const isDeliverableRequest = DELIVERABLE_HINT_RE.test(trimmed);
  const roleId = input.roleId ?? 'general';
  const isSpecialistRole =
    roleId === 'enterprise_architect' ||
    roleId === 'integration_architect' ||
    roleId === 'coder' ||
    roleId === 'researcher';

  const detectedPlatformsCount = input.specialistDecision?.detectedPlatforms?.filter(
    (p) => p !== 'general' && p !== 'ai_automation' && p !== 'integration'
  ).length ?? 0;
  const isCrossPlatform = Boolean(input.specialistDecision?.isCrossPlatform) || detectedPlatformsCount >= 2;
  const collaboratingAgentCount = input.specialistDecision?.collaboratingAgents?.length ?? 0;

  const isGreetingOrAck = promptChars <= 80 && GREETING_OR_ACK_RE.test(trimmed);
  const isSimpleArithmetic = promptChars <= 80 && SIMPLE_ARITHMETIC_RE.test(trimmed);
  const isSimpleDefinition =
    promptChars <= 120 &&
    wordCount <= 18 &&
    questionCount <= 1 &&
    SIMPLE_DEFINITION_RE.test(trimmed) &&
    !hasCodeBlockOrSnippet &&
    !isCrossPlatform &&
    !hasDocuments;
  const isSimpleDefinitionOrMath = isSimpleArithmetic || isSimpleDefinition;

  const { preference: detailPreference, explicitWordTarget } = detectDetailPreference(trimmed);

  const advancedHits = ADVANCED_PATTERNS.reduce((acc, re) => acc + (re.test(trimmed) ? 1 : 0), 0);
  const balancedHits = BALANCED_PATTERNS.reduce((acc, re) => acc + (re.test(trimmed) ? 1 : 0), 0);
  const hasWorkspaceRagHint = WORKSPACE_OR_RAG_HINT_RE.test(trimmed);

  const reasons: string[] = [];
  let mode: ExecutionMode = 'balanced';
  let confidence = 0.72;

  // 1. Explicit user supercompute mode elevates analytical/complex prompts (but greetings stay economy unless detailed)
  const requestedThinkingMode: ThinkingMode = input.thinkingMode ?? 'auto';

  if (
    (isGreetingOrAck || isSimpleArithmetic) &&
    !hasDocuments &&
    detailPreference !== 'detailed'
  ) {
    mode = 'economy';
    confidence = 0.96;
    reasons.push(isGreetingOrAck ? 'Greeting or conversational acknowledgement' : 'Direct arithmetic evaluation');
  } else if (
    isCrossPlatform ||
    advancedHits >= 2 ||
    isDeliverableRequest ||
    (advancedHits >= 1 && (wordCount >= 16 || hasDocuments || collaboratingAgentCount > 0 || detailPreference === 'detailed')) ||
    (collaboratingAgentCount >= 2 && wordCount >= 14) ||
    promptTokens >= 450 ||
    (hasDocuments && (advancedHits >= 1 || balancedHits >= 2 || detailPreference === 'detailed')) ||
    (detailPreference === 'detailed' && (balancedHits >= 1 || hasDocuments || wordCount >= 18 || isSpecialistRole)) ||
    (requestedThinkingMode === 'deep' && !isGreetingOrAck && !isSimpleDefinitionOrMath)
  ) {
    mode = 'advanced';
    confidence = Math.min(0.97, 0.78 + Math.min(0.19, advancedHits * 0.06 + (isCrossPlatform ? 0.08 : 0)));
    if (isCrossPlatform) reasons.push('Cross-platform multi-vendor orchestration');
    if (advancedHits > 0) reasons.push(`Complex reasoning/architecture signals (${advancedHits})`);
    if (isDeliverableRequest) reasons.push('Structured deliverable generation');
    if (collaboratingAgentCount > 0) reasons.push(`Multi-agent collaboration (${collaboratingAgentCount + 1} specialists)`);
    if (promptTokens >= 450) reasons.push(`Long complex prompt (~${promptTokens} tokens)`);
    if (hasDocuments) reasons.push('Attached document synthesis');
    if (detailPreference === 'detailed') reasons.push('Explicit detailed output requested');
    if (requestedThinkingMode === 'deep') reasons.push('Deep thinking mode selected');
  } else if (
    (isSimpleDefinitionOrMath || (wordCount <= 14 && balancedHits === 0 && !hasCodeBlockOrSnippet && !hasErrorOrLogSnippet && !hasDocuments && questionCount <= 1)) &&
    detailPreference !== 'detailed' &&
    advancedHits === 0 &&
    !isCrossPlatform
  ) {
    mode = 'economy';
    confidence = isSimpleDefinitionOrMath ? 0.9 : 0.82;
    reasons.push(
      isSimpleDefinitionOrMath
        ? 'Concise definition or straightforward factual lookup'
        : 'Short straightforward request without multi-step complexity'
    );
  } else {
    mode = 'balanced';
    confidence = balancedHits >= 2 ? 0.88 : 0.78;
    if (hasErrorOrLogSnippet) reasons.push('Technical troubleshooting / error log analysis');
    if (hasCodeBlockOrSnippet) reasons.push('Code snippet or technical implementation');
    if (balancedHits > 0) reasons.push(`Technical/analytical intent signals (${balancedHits})`);
    if (questionCount >= 2) reasons.push(`Multi-question turn (${questionCount} questions)`);
    if (hasDocuments) reasons.push('Document-grounded query');
    if (reasons.length === 0) reasons.push('Standard explanation or technical assistance');
  }

  // Honors fast thinking mode gently without misclassifying cross-platform multi-agent architecture
  let desiredThinking: ThinkingDepthName;
  if (requestedThinkingMode === 'deep') {
    desiredThinking = mode === 'economy' ? 'LOW' : 'XHIGH';
  } else if (requestedThinkingMode === 'fast') {
    desiredThinking = mode === 'economy' ? 'MINIMAL' : 'LOW';
  } else if (mode === 'economy') {
    desiredThinking = detailPreference === 'detailed' ? 'LOW' : 'MINIMAL';
  } else if (mode === 'balanced') {
    desiredThinking = detailPreference === 'detailed' ? 'HIGH' : 'MEDIUM';
  } else {
    desiredThinking = 'HIGH';
  }
  const recommendedThinkingLevel = pickSupportedThinkingLevel(desiredThinking, input.modelProfile);

  // RAG retrieval gating: never break RAG when enterprise/workspace/doc terms appear;
  // only skip on pure greetings, basic arithmetic, or generic non-workspace chitchat.
  const shouldRetrieveRag =
    !isGreetingOrAck &&
    !isSimpleArithmetic &&
    (mode !== 'economy' || hasWorkspaceRagHint || hasDocuments || detectedPlatformsCount > 0);

  const ragChunkLimit = mode === 'economy' ? 2 : mode === 'balanced' ? 4 : 5;
  const ragMinScore = mode === 'economy' ? 0.28 : mode === 'balanced' ? 0.24 : 0.22;

  // Multi-agent collaboration gating: prevent unnecessary specialist fan-out on simple prompts
  const needsMultiAgent =
    mode === 'advanced' ||
    isCrossPlatform ||
    (mode === 'balanced' && collaboratingAgentCount > 0 && (wordCount >= 10 || hasErrorOrLogSnippet || hasDocuments));
  const maxCollaboratingAgents =
    mode === 'economy' ? 0 : mode === 'balanced' ? 1 : 2;

  const modeLabel =
    mode === 'economy'
      ? 'Economy'
      : mode === 'balanced'
        ? 'Balanced'
        : 'Advanced';

  return {
    mode,
    modeLabel,
    detailPreference,
    explicitWordTarget,
    confidence: Math.round(confidence * 100) / 100,
    recommendedThinkingLevel,
    shouldRetrieveRag,
    ragChunkLimit,
    ragMinScore,
    needsMultiAgent,
    maxCollaboratingAgents,
    reasons,
    signals: {
      promptChars,
      promptTokens,
      wordCount,
      questionCount,
      messageCount,
      hasDocuments,
      hasCodeBlockOrSnippet,
      hasErrorOrLogSnippet,
      detectedPlatformsCount,
      isCrossPlatform,
      isGreetingOrAck,
      isSimpleDefinitionOrMath,
      isDeliverableRequest,
      isSpecialistRole,
      collaboratingAgentCount,
      explicitWordTarget,
    },
  };
}
