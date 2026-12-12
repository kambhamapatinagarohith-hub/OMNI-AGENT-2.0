/**
 * Unified Conversational Experience Engine for OMNI AGENT 2.0
 *
 * Pure, deterministic, side-effect-free modules supporting:
 * 1. Unified Ready Status / Ready Time formatting across Chat & Automation headers
 * 2. 7-category Intelligent Response Adaptation & natural formatting directives
 * 3. Context-Aware Intelligent Follow-Up Engine (0 suggestions for ordinary queries;
 *    1–2 high-value, non-redundant next steps only when continuation genuinely helps)
 */

import {
  extractCoreTopic,
  extractResponseSubtopics,
  generateFollowUpQuestions,
} from './chatResponseHelpers.ts';
import type { DetailPreference, ExecutionMode } from './itms/types.ts';

// ---------------------------------------------------------------------------
// 1. Unified Agent Header Status & Ready Time
// ---------------------------------------------------------------------------

export type UnifiedSurface = 'chat' | 'automation' | 'voice';

export type AgentReadyState =
  | 'ready'
  | 'working'
  | 'awaiting_approval'
  | 'offline'
  | 'error';

export interface UnifiedAgentHeaderInput {
  surface: UnifiedSurface;
  isOnline?: boolean;
  isBusy?: boolean;
  activeTaskCount?: number;
  awaitingApprovalCount?: number;
  hasError?: boolean;
  /** Live voice status when surface === 'voice' */
  voiceStatus?: 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';
  /** ISO timestamp when the agent last became ready */
  readyAtIso?: string | null;
  /** Optional pre-computed read time label (e.g. "< 1 min read") */
  readTimeLabel?: string | null;
  /** Optional explicit status label override for task cards */
  taskStatus?:
    | 'pending'
    | 'scheduled'
    | 'planning'
    | 'running'
    | 'paused'
    | 'awaiting_approval'
    | 'completed'
    | 'failed'
    | 'cancelled';
}

export interface UnifiedAgentHeaderStatus {
  state: AgentReadyState;
  label: string;
  timeLabel: string | null;
  ariaLabel: string;
}

export function formatReadyClockTime(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

/**
 * Resolves the minimal, consistent Ready Status / Ready Time displayed in user-facing
 * headers across Chat, Automation, Voice, and in-thread Automation cards.
 * Never returns model IDs, thinking levels, or internal orchestration names.
 */
export function resolveUnifiedAgentHeaderStatus(
  input: UnifiedAgentHeaderInput
): UnifiedAgentHeaderStatus {
  const readyTime =
    input.readTimeLabel?.trim() || formatReadyClockTime(input.readyAtIso);

  if (input.isOnline === false) {
    return {
      state: 'offline',
      label: 'Offline',
      timeLabel: null,
      ariaLabel: 'Agent status: Offline',
    };
  }

  if (input.surface === 'voice' && input.voiceStatus) {
    switch (input.voiceStatus) {
      case 'connecting':
        return {
          state: 'working',
          label: 'Connecting',
          timeLabel: null,
          ariaLabel: 'Voice status: Connecting',
        };
      case 'listening':
        return {
          state: 'ready',
          label: 'Listening',
          timeLabel: readyTime,
          ariaLabel: readyTime ? `Voice status: Listening, ready at ${readyTime}` : 'Voice status: Listening',
        };
      case 'speaking':
        return {
          state: 'working',
          label: 'Speaking',
          timeLabel: null,
          ariaLabel: 'Voice status: Speaking',
        };
      case 'error':
        return {
          state: 'error',
          label: 'Unavailable',
          timeLabel: null,
          ariaLabel: 'Voice status: Unavailable',
        };
      default:
        return {
          state: 'ready',
          label: 'Ready',
          timeLabel: readyTime,
          ariaLabel: readyTime ? `Voice status: Ready · ${readyTime}` : 'Voice status: Ready',
        };
    }
  }

  if (input.taskStatus) {
    switch (input.taskStatus) {
      case 'planning':
      case 'running':
        return {
          state: 'working',
          label: 'Running',
          timeLabel: null,
          ariaLabel: 'Automation status: Running',
        };
      case 'awaiting_approval':
        return {
          state: 'awaiting_approval',
          label: 'Waiting for approval',
          timeLabel: null,
          ariaLabel: 'Automation status: Waiting for approval',
        };
      case 'paused':
        return {
          state: 'awaiting_approval',
          label: 'Paused',
          timeLabel: readyTime,
          ariaLabel: readyTime ? `Automation status: Paused · ${readyTime}` : 'Automation status: Paused',
        };
      case 'scheduled':
        return {
          state: 'ready',
          label: 'Scheduled',
          timeLabel: readyTime,
          ariaLabel: readyTime ? `Automation status: Scheduled · ${readyTime}` : 'Automation status: Scheduled',
        };
      case 'failed':
        return {
          state: 'error',
          label: 'Needs attention',
          timeLabel: readyTime,
          ariaLabel: 'Automation status: Needs attention',
        };
      case 'cancelled':
        return {
          state: 'offline',
          label: 'Cancelled',
          timeLabel: readyTime,
          ariaLabel: 'Automation status: Cancelled',
        };
      case 'pending':
        return {
          state: 'working',
          label: 'Queued',
          timeLabel: null,
          ariaLabel: 'Automation status: Queued',
        };
      case 'completed':
      default:
        return {
          state: 'ready',
          label: 'Ready',
          timeLabel: readyTime,
          ariaLabel: readyTime ? `Automation status: Ready · ${readyTime}` : 'Automation status: Ready',
        };
    }
  }

  if (input.hasError) {
    return {
      state: 'error',
      label: 'Attention needed',
      timeLabel: readyTime,
      ariaLabel: 'Agent status: Attention needed',
    };
  }

  if ((input.awaitingApprovalCount ?? 0) > 0 && input.surface === 'automation') {
    return {
      state: 'awaiting_approval',
      label: 'Approval needed',
      timeLabel: null,
      ariaLabel: `Agent status: ${input.awaitingApprovalCount} automation approval pending`,
    };
  }

  if (input.isBusy || (input.activeTaskCount ?? 0) > 0) {
    const label =
      input.surface === 'automation' || (input.activeTaskCount ?? 0) > 0
        ? 'Running'
        : 'Responding';
    return {
      state: 'working',
      label,
      timeLabel: null,
      ariaLabel: `Agent status: ${label}`,
    };
  }

  return {
    state: 'ready',
    label: 'Ready',
    timeLabel: readyTime,
    ariaLabel: readyTime ? `Agent status: Ready · ${readyTime}` : 'Agent status: Ready',
  };
}

// ---------------------------------------------------------------------------
// 2. Intelligent Response Adaptation (7 Intent Categories)
// ---------------------------------------------------------------------------

export type ConversationalIntent =
  | 'simple_informational'
  | 'general_conversation'
  | 'technical_question'
  | 'business_professional'
  | 'complex_engineering'
  | 'research_analytical'
  | 'multi_step_implementation';

export interface ConversationalIntentAnalysis {
  intent: ConversationalIntent;
  depthTier: 'brief' | 'natural' | 'structured' | 'deep';
  useStructuredFormatting: 'minimal' | 'when_helpful' | 'recommended';
  suppressBoilerplateLabels: boolean;
}

const GREETING_CONVERSATION_RE =
  /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening|night)|howdy|greetings|yo|sup|what'?s\s+up|how\s+are\s+you(?:\s+doing)?|thanks?(?:\s+(?:you|a\s+lot|so\s+much))?|thx|appreciate\s+it|ok(?:ay)?|got\s+it|makes\s+sense|sounds\s+good|perfect|great|cool|awesome|nice|understood|bye|goodbye|see\s+ya|take\s+care|who\s+are\s+you|what\s+can\s+you\s+do|tell\s+me\s+a\s+joke|chat\s+with\s+me)[!.,?\s]*$/i;

const SIMPLE_MATH_OR_UNIT_RE =
  /^(?:what(?:'s|\s+is)\s+|calculate\s+|compute\s+|convert\s+)?[\d\s.,+\-*/^()%x×÷]+(?:\s*(?:to|in)\s+[a-z°]+)?(?:\s*\?)?$/i;

const SIMPLE_FACTUAL_PREFIX_RE =
  /^(?:what(?:'s|\s+is|\s+are|\s+does|\s+was|\s+were)|who(?:'s|\s+is|\s+was|\s+invented|\s+created)|when(?:\s+was|\s+did|\s+is)|where(?:\s+is|\s+are)|define|meaning\s+of|what\s+does\s+\S+\s+stand\s+for|capital\s+of|population\s+of|currency\s+of|is\s+\w+\s+(?:a|an|the)|how\s+many\s+\w+\s+(?:are|in)|how\s+old\s+is|what\s+time\s+is\s+it|what\s+is\s+the\s+(?:current\s+)?(?:date|time))\b/i;

const COMPLEX_ENGINEERING_RE =
  /\b(architect(?:ure|ural)?|system\s+design|distributed\s+system|microservices|cross[- ]platform|multi[- ]agent|end[- ]to[- ]end\s+(?:design|architecture|integration|pipeline)|root[- ]cause|\brca\b|post[- ]?mortem|security\s+audit|threat\s+model|zero[- ]trust|disaster\s+recovery|failover|high\s+availability|10[- ]point\s+integration|reconciliation\s+(?:framework|architecture)|idempotency|orchestration\s+engine|database\s+schema\s+design|refactor(?:ing)?\s+(?:the|our|this)\s+(?:entire|whole|architecture|codebase)|performance\s+bottleneck)\b/i;

const MULTI_STEP_IMPL_RE =
  /\b(step[- ]by[- ]step|walk\s+me\s+through|migration\s+(?:plan|guide|roadmap|steps)|implementation\s+(?:plan|guide|roadmap|steps)|how\s+(?:do\s+i|to|can\s+i)\s+(?:build|create|implement|configure|set\s*up|deploy|migrate|integrate|automate|fix|resolve|troubleshoot|debug)|build\s+(?:a|an)\s+.{6,}|set\s*up\s+.{4,}|configure\s+.{4,}|deploy\s+.{4,}|runbook|playbook|checklist|phased\s+(?:rollout|plan)|uat\s+(?:plan|suite|script))\b/i;

const RESEARCH_ANALYTICAL_RE =
  /\b(compare|comparison|versus|\bvs\.?\b|difference\s+between|trade[- ]?offs?|pros\s+and\s+cons|decision\s+matrix|benchmark|evaluate|evaluation|analy[sz]e|analysis|deep[- ]dive|research|synthesis|literature\s+review|forecast|financial\s+model|sensitivity\s+analysis|gap\s+analysis|impact\s+assessment|trend|correlat|roi|npv|cagr)\b/i;

const TECHNICAL_RE =
  /\b(code|function|class|api|rest|graphql|soap|webhook|sql|query|database|schema|index|typescript|javascript|python|react|node\.js|java|rust|golang|docker|kubernetes|aws|gcp|azure|oauth|saml|jwt|ssl|tls|cors|regex|algorithm|complexity|big[- ]o|async|promise|bug|error|exception|stack\s*trace|timeout|crash|debug|troubleshoot|fix|http\s*[45]\d\d|401|403|404|429|500|502|503|workday|eib|peci|picof|xslt|raas|issg|sap\b|s\/4hana|abap|btp|idoc|odata|oracle\s+fusion|hdl|otbi|oic|salesforce|apex|soql|lwc|servicenow|itsm|hrsd|cmdb|dynamics\s*365|dataverse|mulesoft|boomi|llm|rag\b|vector|embedding|unit\s+test)\b|```/i;

const BUSINESS_PRO_RE =
  /\b(email|memo|letter|proposal|pitch|executive\s+summary|board\s+deck|presentation|report|policy|sop\b|brief|brd\b|fdd\b|stakeholder|leadership|roadmap|strategy|okr|kpi|quarterly|budget|hiring|job\s+description|interview|resume|cover\s+letter|onboarding|announcement|client\s+update|incident\s+update|contract|vendor\s+selection|sla\b|business\s+case)\b/i;

const EXPLICIT_BRIEF_RE =
  /\b(in\s+(?:one|a\s+single|1|two|2|three|3)\s+(?:word|sentence|line|bullet)s?|yes\s+or\s+no|just\s+(?:the\s+)?(?:answer|number|result|name)|short\s+answer|brief(?:ly)?|tl;?dr|concise(?:ly)?|keep\s+it\s+(?:short|brief|quick|simple))\b/i;

/**
 * Classifies a user prompt into one of the 7 conversational intent categories
 * so response depth and formatting naturally match user expectations.
 */
export function classifyConversationalIntent(
  prompt: string,
  options?: {
    hasDocuments?: boolean;
    messageCount?: number;
    isCrossPlatform?: boolean;
    detailPreference?: DetailPreference;
  }
): ConversationalIntentAnalysis {
  const trimmed = (prompt || '').trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const questionMarks = (trimmed.match(/\?/g) ?? []).length;
  const hasDocuments = Boolean(options?.hasDocuments);
  const isCrossPlatform = Boolean(options?.isCrossPlatform);
  const detailPref = options?.detailPreference ?? 'auto';
  const wantsBrief = detailPref === 'concise' || EXPLICIT_BRIEF_RE.test(trimmed);

  // 1. General casual conversation / greetings / acknowledgements
  if (
    !trimmed ||
    (!hasDocuments && trimmed.length <= 90 && GREETING_CONVERSATION_RE.test(trimmed))
  ) {
    return {
      intent: 'general_conversation',
      depthTier: 'natural',
      useStructuredFormatting: 'minimal',
      suppressBoilerplateLabels: true,
    };
  }

  // 2. Simple math / quick conversion
  if (!hasDocuments && trimmed.length <= 80 && SIMPLE_MATH_OR_UNIT_RE.test(trimmed)) {
    return {
      intent: 'simple_informational',
      depthTier: 'brief',
      useStructuredFormatting: 'minimal',
      suppressBoilerplateLabels: true,
    };
  }

  // 3. Explicit short factual lookup (even if it mentions a technical acronym like "What is Workday EIB?" or "What is REST?")
  const hasComplexSignal = COMPLEX_ENGINEERING_RE.test(trimmed);
  const hasMultiStepSignal = MULTI_STEP_IMPL_RE.test(trimmed);
  const hasResearchSignal = RESEARCH_ANALYTICAL_RE.test(trimmed);
  const hasTechSignal = TECHNICAL_RE.test(trimmed);
  const hasBusinessSignal = BUSINESS_PRO_RE.test(trimmed);

  if (
    !hasDocuments &&
    !isCrossPlatform &&
    !hasComplexSignal &&
    !hasMultiStepSignal &&
    !hasResearchSignal &&
    questionMarks <= 1 &&
    words <= 14 &&
    detailPref !== 'detailed' &&
    SIMPLE_FACTUAL_PREFIX_RE.test(trimmed) &&
    !trimmed.includes('```')
  ) {
    return {
      intent: 'simple_informational',
      depthTier: 'brief',
      useStructuredFormatting: 'minimal',
      suppressBoilerplateLabels: true,
    };
  }

  // 4. Complex engineering / architecture / cross-platform / deep RCA
  if (
    isCrossPlatform ||
    hasComplexSignal ||
    (hasTechSignal && detailPref === 'detailed') ||
    (hasTechSignal && words >= 45 && (hasMultiStepSignal || hasDocuments))
  ) {
    return {
      intent: 'complex_engineering',
      depthTier: wantsBrief ? 'structured' : 'deep',
      useStructuredFormatting: wantsBrief ? 'when_helpful' : 'recommended',
      suppressBoilerplateLabels: false,
    };
  }

  // 5. Multi-step implementation activities
  if (hasMultiStepSignal) {
    return {
      intent: 'multi_step_implementation',
      depthTier: wantsBrief ? 'structured' : 'deep',
      useStructuredFormatting: 'recommended',
      suppressBoilerplateLabels: true,
    };
  }

  // 6. Research & analytical requests (comparisons, benchmarks, synthesis, docs)
  if (hasResearchSignal || (hasDocuments && words >= 8)) {
    return {
      intent: 'research_analytical',
      depthTier: wantsBrief ? 'brief' : 'structured',
      useStructuredFormatting: wantsBrief ? 'when_helpful' : 'recommended',
      suppressBoilerplateLabels: !hasDocuments,
    };
  }

  // 7. Technical questions (debugging, code, platform questions)
  if (hasTechSignal) {
    return {
      intent: 'technical_question',
      depthTier: wantsBrief ? 'brief' : 'structured',
      useStructuredFormatting: wantsBrief ? 'minimal' : 'when_helpful',
      suppressBoilerplateLabels: true,
    };
  }

  // 8. Professional & business requirements
  if (hasBusinessSignal) {
    return {
      intent: 'business_professional',
      depthTier: wantsBrief ? 'brief' : 'structured',
      useStructuredFormatting: 'when_helpful',
      suppressBoilerplateLabels: true,
    };
  }

  // 9. Short ordinary questions without technical/business/analytical markers
  if (words <= 18 && questionMarks <= 1 && detailPref !== 'detailed') {
    const looksLikeQuestion =
      trimmed.endsWith('?') ||
      /^(?:can|could|would|do|does|did|is|are|was|were|will|how|why|what|who|when|where|which|name|list|give)\b/i.test(
        trimmed
      );
    return {
      intent: looksLikeQuestion ? 'simple_informational' : 'general_conversation',
      depthTier: looksLikeQuestion ? 'brief' : 'natural',
      useStructuredFormatting: 'minimal',
      suppressBoilerplateLabels: true,
    };
  }

  // 10. Default conversational / structured balance
  return {
    intent: 'general_conversation',
    depthTier: detailPref === 'detailed' ? 'deep' : 'natural',
    useStructuredFormatting: 'when_helpful',
    suppressBoilerplateLabels: true,
  };
}

/**
 * Generates a compact, human-friendly conversational adaptation directive for the LLM.
 * Prevents over-formatted, robotic boilerplate on ordinary questions while preserving
 * full rigor and structured depth on complex engineering, research, and implementation tasks.
 */
export function buildConversationalAdaptationDirective(params: {
  prompt: string;
  mode: ExecutionMode;
  detailPreference: DetailPreference;
  hasDocuments?: boolean;
  messageCount?: number;
  isCrossPlatform?: boolean;
}): string {
  const analysis = classifyConversationalIntent(params.prompt, {
    hasDocuments: params.hasDocuments,
    messageCount: params.messageCount,
    isCrossPlatform: params.isCrossPlatform,
    detailPreference: params.detailPreference,
  });

  const sharedRules =
    'Use headings, bullets, or tables only when they genuinely improve readability. Never append meta labels, internal framework numbers, or unrequested follow-up lists at the bottom of your reply. Never sacrifice accuracy or reasoning quality for brevity.';

  switch (analysis.intent) {
    case 'general_conversation':
      return `CONVERSATIONAL STYLE (NATURAL): Respond warmly, naturally, and concisely in plain conversational prose (1–3 sentences unless the user invites more). Do not use formal section headings, tables, or boilerplate technical labels. ${sharedRules}`;

    case 'simple_informational':
      return `CONVERSATIONAL STYLE (DIRECT ANSWER): Give a clear, direct, accurate answer in 1–3 natural sentences (or a few tight lines if listing facts). Skip unnecessary headings, verbose technical scaffolding, and metadata labels. ${sharedRules}`;

    case 'business_professional':
      return `CONVERSATIONAL STYLE (PROFESSIONAL): Deliver polished, executive-ready writing matched to the requested format (email, summary, memo, or strategy). Keep prose clear, scannable, and free of internal AI jargon. ${sharedRules}`;

    case 'technical_question':
      return `CONVERSATIONAL STYLE (TECHNICAL): Provide a clear, technically accurate explanation proportional to the question. Lead with the direct answer or fix, add concise code/config examples where helpful, and keep formatting clean without forcing all 8 template sections onto straightforward questions. ${sharedRules}`;

    case 'research_analytical':
      return `CONVERSATIONAL STYLE (ANALYTICAL): Synthesize findings directly with evidence and clear trade-offs. Use a compact Markdown table only when comparing multiple options or metrics side by side. Clearly note assumptions or caveats only where material. ${sharedRules}`;

    case 'multi_step_implementation':
      return `CONVERSATIONAL STYLE (ACTIONABLE STEPS): Present clear, sequenced, progress-oriented steps with prerequisites, key validation checks, and common pitfalls concisely integrated. Keep the response easy to scan on both desktop and mobile. ${sharedRules}`;

    case 'complex_engineering':
    default:
      return `CONVERSATIONAL STYLE (ENGINEERING DEPTH): Deliver thorough, well-organized, actionable architectural or diagnostic guidance covering concrete design choices, edge cases, risks, and verification steps. Use crisp headings, code blocks, or tables where they clarify complexity—avoid repetition and filler. ${sharedRules}`;
  }
}

// ---------------------------------------------------------------------------
// 3. Intelligent Follow-Up Engine
// ---------------------------------------------------------------------------

export interface IntelligentFollowUpInput {
  userPrompt: string;
  assistantText: string;
  specialistName?: string;
  domainLabel?: string;
  priorUserPrompts?: string[];
  toolNames?: string[];
  hasDocuments?: boolean;
  isCrossPlatform?: boolean;
  isAutonomousTask?: boolean;
  /** Maximum suggestions to surface when warranted (clamped to 1..2). */
  maxSuggestions?: number;
}

export interface IntelligentFollowUpDecision {
  shouldShow: boolean;
  intent: ConversationalIntent;
  reason: string;
  suggestions: string[];
}

function countWords(text: string): number {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' code ')
    .replace(/[#*_~`>|[\]()]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Checks whether the assistant already ended its response with a direct question
 * or invitation to proceed, so the UI doesn't double-prompt the user.
 */
function assistantEndsWithQuestion(assistantText: string): boolean {
  const stripped = assistantText
    .replace(/```[\s\S]*?```/g, '')
    .trim();
  if (!stripped) return false;
  const lastParagraph = stripped.split(/\n{2,}/).pop()?.trim() ?? '';
  if (!lastParagraph) return false;
  if (lastParagraph.endsWith('?')) return true;
  const lastLine = lastParagraph.split('\n').pop()?.trim() ?? '';
  return (
    lastLine.endsWith('?') ||
    /\b(?:let me know if you(?:'d| would) like|would you like me to|which option would you prefer|could you share|please share your)\b/i.test(
      lastLine
    )
  );
}

/**
 * Detects whether a candidate follow-up asks for something the assistant's reply
 * already substantively delivered (prevents repetitive/tone-deaf suggestions).
 */
function isAlreadyCoveredByReply(candidate: string, assistantText: string): boolean {
  const q = candidate.toLowerCase();
  const reply = assistantText;

  // Already has a Markdown comparison table
  const hasTable = /^\s*\|.*\|\s*\n\s*\|(?:\s*:?-{2,}:?\s*\|)+/m.test(reply);
  if (hasTable && /\b(?:comparison table|decision matrix|pros,\s*cons)\b/i.test(q)) {
    return true;
  }

  // Already includes unit tests / test cases
  const hasTests =
    /\b(?:describe\(|it\(|test\(|assert\.|expect\(|pytest|unittest|unit test)/i.test(reply) &&
    /```/.test(reply);
  if (hasTests && /\bunit tests?\b/i.test(q)) {
    return true;
  }

  // Already includes a step-by-step numbered checklist/procedure
  const numberedLines = (reply.match(/^\s*\d+\.\s+/gm) ?? []).length;
  const hasChecklist = (reply.match(/^\s*[-*]\s+\[[ xX]\]/gm) ?? []).length >= 2;
  if (hasChecklist && /\bchecklist\b/i.test(q)) {
    return true;
  }
  if (numberedLines >= 4 && /\bstep[- ]by[- ]step\b/i.test(q) && /\b(?:walk through|configure|create)\b/i.test(q)) {
    // Only consider covered if the reply itself already has a dedicated steps heading
    if (/^#{1,4}\s+.*(?:steps?|configuration|setup|implementation|how to|walkthrough)/im.test(reply)) {
      return true;
    }
  }

  // Already explicitly covers security groups / permissions / ACLs / roles
  if (
    /\b(?:security groups?|permissions?|roles?|acls?|authorizations?)\b/i.test(q) &&
    /^#{1,4}\s+.*(?:security|permissions?|roles?|acls?|authorization)/im.test(reply)
  ) {
    return true;
  }

  // Already explicitly covers common mistakes / pitfalls / troubleshooting
  if (
    /\b(?:common mistakes?|pitfalls?|limitations?)\b/i.test(q) &&
    /^#{1,4}\s+.*(?:pitfalls?|mistakes?|limitations?|caveats?|risks?)/im.test(reply)
  ) {
    return true;
  }

  // Already explicitly covers monitoring / preventive controls
  if (
    /\b(?:monitoring|preventive controls?)\b/i.test(q) &&
    /^#{1,4}\s+.*(?:monitoring|prevention|preventive)/im.test(reply)
  ) {
    return true;
  }

  // Already has an executive summary
  if (
    /\bexecutive summary\b/i.test(q) &&
    /^#{1,4}\s+.*executive summary/im.test(reply)
  ) {
    return true;
  }

  // Generic subtopic deep-dive check: skip if the candidate mentions a generic section
  if (/\bline by line\b/i.test(q) && reply.length > 2600) {
    return false;
  }

  return false;
}

const GENERIC_FALLBACK_RE =
  /^(?:can you give a practical real-world example of|what are the step-by-step best practices to get started with|what common mistakes or limitations should i know about|can you summarize the key takeaways into a quick 5-point checklist)/i;

/**
 * Evaluates whether a conversation genuinely warrants follow-up continuation,
 * suppressing unnecessary prompts for ordinary/complete answers and returning
 * at most 1–2 highly relevant, non-repetitive next steps for complex tasks.
 */
export function evaluateIntelligentFollowUps(
  input: IntelligentFollowUpInput
): IntelligentFollowUpDecision {
  const prompt = (input.userPrompt || '').trim();
  const reply = (input.assistantText || '').trim();
  const maxSuggestions = Math.max(1, Math.min(2, input.maxSuggestions ?? 2));

  const intentInfo = classifyConversationalIntent(prompt, {
    hasDocuments: input.hasDocuments,
    isCrossPlatform: input.isCrossPlatform,
  });

  if (!prompt || !reply) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'empty_exchange',
      suggestions: [],
    };
  }

  // Never suggest follow-ups for explicit brevity / one-shot requests
  if (EXPLICIT_BRIEF_RE.test(prompt)) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'explicit_brevity_request',
      suggestions: [],
    };
  }

  // Never interrupt casual conversation or simple informational lookups
  if (
    intentInfo.intent === 'general_conversation' ||
    intentInfo.intent === 'simple_informational'
  ) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: `suppressed_for_${intentInfo.intent}`,
      suggestions: [],
    };
  }

  // Never double-ask when the assistant already asked a closing question
  if (assistantEndsWithQuestion(reply)) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'assistant_already_asked_question',
      suggestions: [],
    };
  }

  // Pure single-action utility tool calls (time check, save/delete note, basic calculation)
  const toolNames = input.toolNames ?? [];
  const onlySimpleUtilityTools =
    toolNames.length > 0 &&
    toolNames.every((t) =>
      ['get_current_datetime', 'save_note', 'delete_note', 'calculate'].includes(t)
    );
  const replyWords = countWords(reply);
  const hasCodeBlock = /```[\s\S]*?```/.test(reply);
  const hasMultipleSections = (reply.match(/^#{1,4}\s+/gm) ?? []).length >= 2;
  const isTroubleshooting =
    /\b(?:error|fail|failed|failure|bug|issue|exception|timeout|crash|fix|troubleshoot|debug|broken|not working|500|403|404|401|outage|incident|rca)\b/i.test(
      prompt
    );

  if (onlySimpleUtilityTools && replyWords < 120 && !isTroubleshooting && !hasCodeBlock) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'simple_utility_tool_result',
      suggestions: [],
    };
  }

  // Threshold gating by intent so short/complete answers stay clean
  if (intentInfo.intent === 'technical_question') {
    const isSubstantive = hasCodeBlock || isTroubleshooting || hasMultipleSections || replyWords >= 85;
    if (!isSubstantive) {
      return {
        shouldShow: false,
        intent: intentInfo.intent,
        reason: 'concise_technical_answer_complete',
        suggestions: [],
      };
    }
  } else if (intentInfo.intent === 'business_professional') {
    const isDraftOrPlan =
      /\b(?:write|draft|compose|create|proposal|plan|roadmap|strategy|policy|sop|report|memo|email|pitch|brd|fdd)\b/i.test(
        prompt
      );
    if (!isDraftOrPlan || replyWords < 75) {
      return {
        shouldShow: false,
        intent: intentInfo.intent,
        reason: 'simple_business_answer_complete',
        suggestions: [],
      };
    }
  } else if (replyWords < 45 && !hasCodeBlock && !input.isAutonomousTask) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'reply_too_brief_for_continuation',
      suggestions: [],
    };
  }

  // Build focused candidate pool via existing contextual generator + filter out generic / already-answered items
  const rawCandidates = generateFollowUpQuestions({
    userPrompt: prompt,
    assistantText: reply,
    specialistName: input.specialistName,
    domainLabel: input.domainLabel,
    priorUserPrompts: input.priorUserPrompts,
    toolNames: input.toolNames,
    count: 5,
  });

  const topic = extractCoreTopic(prompt);
  const subtopics = extractResponseSubtopics(reply, 3);
  const tailored: string[] = [];

  for (const candidate of rawCandidates) {
    if (GENERIC_FALLBACK_RE.test(candidate)) continue;
    if (isAlreadyCoveredByReply(candidate, reply)) continue;
    tailored.push(candidate);
    if (tailored.length >= maxSuggestions) break;
  }

  // For deep multi-step / engineering replies where template rules were already covered,
  // offer at most 1 grounded subtopic or concrete next-phase action if genuinely distinct.
  if (
    tailored.length === 0 &&
    (intentInfo.intent === 'complex_engineering' ||
      intentInfo.intent === 'multi_step_implementation' ||
      intentInfo.intent === 'research_analytical') &&
    subtopics.length > 0 &&
    replyWords >= 120
  ) {
    const primarySub = subtopics[0];
    if (primarySub && primarySub.toLowerCase() !== topic.toLowerCase()) {
      const nextStep = `Dive deeper into "${primarySub}" with a concrete implementation example?`;
      if (!isAlreadyCoveredByReply(nextStep, reply)) {
        tailored.push(nextStep);
      }
    }
  }

  if (tailored.length === 0) {
    return {
      shouldShow: false,
      intent: intentInfo.intent,
      reason: 'no_non_redundant_next_step',
      suggestions: [],
    };
  }

  return {
    shouldShow: true,
    intent: intentInfo.intent,
    reason: `high_value_${intentInfo.intent}`,
    suggestions: tailored.slice(0, maxSuggestions),
  };
}
