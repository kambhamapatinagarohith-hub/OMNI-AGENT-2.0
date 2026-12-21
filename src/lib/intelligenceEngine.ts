import type { AllowedModelId } from './prompts';

export type ThinkingMode = 'auto' | 'deep' | 'fast';

export type ThinkingDepthName = 'XHIGH' | 'HIGH' | 'MEDIUM' | 'LOW' | 'MINIMAL';

export type PromptComplexity = 'deep' | 'analytical' | 'simple';

export interface GroundingSource {
  title: string;
  url: string;
}

export interface AdaptiveThinkingPlan {
  thinkingMode: ThinkingMode;
  complexity: PromptComplexity;
  thinkingLevelName: ThinkingDepthName;
  firstChunkTimeoutMs: number;
  useSearchGrounding: boolean;
  modeLabel: string;
}

export interface ThinkingModeOption {
  id: ThinkingMode;
  label: string;
  summary: string;
}

export const THINKING_MODE_OPTIONS: ThinkingModeOption[] = [
  {
    id: 'auto',
    label: 'Auto · Smart',
    summary: 'Automatically scales from fast replies to maximum XHIGH supercompute reasoning',
  },
  {
    id: 'deep',
    label: 'Supercompute · XHIGH',
    summary: 'Maximum reasoning depth + live Google Search grounding on every query',
  },
  {
    id: 'fast',
    label: 'Instant · Fast',
    summary: 'Lowest latency for rapid answers and quick edits',
  },
];

export function resolveThinkingMode(requested?: string): ThinkingMode {
  if (requested === 'deep' || requested === 'fast' || requested === 'auto') {
    return requested;
  }
  return 'auto';
}

const DEEP_COMPLEXITY_PATTERNS = [
  /\b(architect|architecture|design pattern|distributed|microservices|root[- ]cause|rca|debug|troubleshoot|optimize|benchmark|algorithm|complexity|big[- ]o|prove|proof|derive|derivation|theorem|differential|integral|eigenvalue|quantum|thermodynamics|relativity|crispr|pharmacokinetics)\b/i,
  /\b(compare|versus|vs\.?|trade[- ]?offs?|pros and cons|matrix|comprehensive|end[- ]to[- ]end|step[- ]by[- ]step|migration|reconcil|integration|oauth|saml|xslt|apex|soql|abap|s\/4hana|workday|oracle fusion|salesforce|dynamics 365|servicenow)\b/i,
  /\b(write|implement|refactor|build|audit|security|vulnerability|sql|typescript|python|rust|go|java|react)\b/i,
];

const ANALYTICAL_COMPLEXITY_PATTERNS = [
  /\b(why|how|explain|analyze|analyse|evaluate|calculate|compute|convert|forecast|summarize|correlate|plan|roadmap|schedule|recommend|difference between)\b/i,
  /[?].*[?]/s, // Multiple questions in one turn
  /\d+\s*[%^*\/+-]\s*\d+/, // Explicit arithmetic / quantitative formula
];

const LOCAL_ONLY_NOTES_OR_TIME_PATTERN =
  /^(what time is it|what is the current (date|time)|list my notes|read my notes|show my notes|delete note|save a note)\b/i;

export function classifyPromptComplexity(
  prompt: string,
  options?: {
    roleId?: string;
    hasDocuments?: boolean;
    messageCount?: number;
  }
): PromptComplexity {
  const trimmed = prompt.trim();
  if (!trimmed) return 'simple';

  const hasDocuments = Boolean(options?.hasDocuments);
  const roleId = options?.roleId ?? 'general';
  const isSpecialistRole =
    roleId === 'enterprise_architect' ||
    roleId === 'integration_architect' ||
    roleId === 'coder' ||
    roleId === 'researcher';

  const deepSignalCount = DEEP_COMPLEXITY_PATTERNS.reduce(
    (count, re) => count + (re.test(trimmed) ? 1 : 0),
    0
  );

  if (
    deepSignalCount >= 2 ||
    (deepSignalCount >= 1 && (trimmed.length >= 120 || hasDocuments || isSpecialistRole)) ||
    trimmed.length >= 320 ||
    (hasDocuments && ANALYTICAL_COMPLEXITY_PATTERNS.some((re) => re.test(trimmed)))
  ) {
    return 'deep';
  }

  if (
    deepSignalCount === 1 ||
    ANALYTICAL_COMPLEXITY_PATTERNS.some((re) => re.test(trimmed)) ||
    trimmed.length >= 110 ||
    hasDocuments ||
    (options?.messageCount ?? 0) >= 6
  ) {
    return 'analytical';
  }

  return 'simple';
}

const LIVE_WEB_GROUNDING_PATTERN =
  /\b(latest|recent|recently|today|current|currently|news|breaking|headline|2025|2026|2027|release notes|latest version|price|stock|market cap|weather|forecast|who won|standings|score|ceo of|president of|prime minister|exchange rate|regulation update|search the web|look up online|web search|cite sources)\b/i;

export function shouldEnableSearchGrounding(
  prompt: string,
  thinkingMode: ThinkingMode
): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  if (LOCAL_ONLY_NOTES_OR_TIME_PATTERN.test(trimmed)) {
    return false;
  }
  if (/^[\d\s+\-*/^().%?=]+$/.test(trimmed)) {
    return false;
  }
  if (thinkingMode === 'fast') {
    return /\b(latest|today|current|news|price|weather|who won|score|search the web)\b/i.test(
      trimmed
    );
  }
  return LIVE_WEB_GROUNDING_PATTERN.test(trimmed);
}

export function resolveAdaptiveThinkingPlan(params: {
  model: AllowedModelId;
  prompt: string;
  roleId?: string;
  hasDocuments?: boolean;
  messageCount?: number;
  thinkingMode?: string;
}): AdaptiveThinkingPlan {
  const mode = resolveThinkingMode(params.thinkingMode);
  const complexity = classifyPromptComplexity(params.prompt, {
    roleId: params.roleId,
    hasDocuments: params.hasDocuments,
    messageCount: params.messageCount,
  });
  const useSearchGrounding = shouldEnableSearchGrounding(params.prompt, mode);

  if ((params.model as string) === 'gemini-3.5-flash-lite' || (params.model as string) === 'gemini-3.1-flash-lite') {
    // gemini-3.5-flash-lite supports LOW / MINIMAL (never XHIGH)
    const useLow = mode === 'deep' || (mode === 'auto' && complexity !== 'simple');
    return {
      thinkingMode: mode,
      complexity,
      thinkingLevelName: useLow ? 'LOW' : 'MINIMAL',
      firstChunkTimeoutMs: useLow ? 9500 : 7000,
      useSearchGrounding,
      modeLabel: useLow ? 'Fast · LOW' : 'Instant · MINIMAL',
    };
  }

  // gemini-4-hydrogen supports XHIGH, HIGH, MEDIUM, LOW (never MINIMAL)
  if (mode === 'deep') {
    return {
      thinkingMode: mode,
      complexity,
      thinkingLevelName: 'XHIGH',
      firstChunkTimeoutMs: 120000,
      useSearchGrounding,
      modeLabel: 'Supercompute · XHIGH',
    };
  }

  if (mode === 'fast') {
    return {
      thinkingMode: mode,
      complexity,
      thinkingLevelName: 'LOW',
      firstChunkTimeoutMs: 10000,
      useSearchGrounding,
      modeLabel: 'Fast · LOW',
    };
  }

  // Smart Auto routing on gemini-4-hydrogen: balances deep accuracy with fast reading delivery
  if (complexity === 'deep') {
    return {
      thinkingMode: mode,
      complexity,
      thinkingLevelName: 'HIGH',
      firstChunkTimeoutMs: 32000,
      useSearchGrounding,
      modeLabel: 'Deep · HIGH',
    };
  }

  if (complexity === 'analytical') {
    return {
      thinkingMode: mode,
      complexity,
      thinkingLevelName: 'MEDIUM',
      firstChunkTimeoutMs: 18000,
      useSearchGrounding,
      modeLabel: 'Balanced · MEDIUM',
    };
  }

  return {
    thinkingMode: mode,
    complexity,
    thinkingLevelName: 'LOW',
    firstChunkTimeoutMs: 10500,
    useSearchGrounding,
    modeLabel: 'Fast · LOW',
  };
}

const SMALL_GENERAL_GREETING_RE =
  /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|what'?s\s+up|thanks?(?:\s+a\s+lot|\s+so\s+much)?|thank\s+you|ok(?:ay)?|cool|great|nice|got\s+it|yes|no|sure|bye|goodbye|who\s+are\s+you|what\s+can\s+you\s+do|help)[!?. ,\s]*$/i;

const MULTI_AGENT_OR_HEAVY_RE =
  /\b(architect|architecture|distributed|microservices|root[- ]cause|rca|debug|troubleshoot|benchmark|migration|reconcil|integration|oauth|saml|xslt|apex|soql|abap|s\/4hana|workday|oracle\s+fusion|salesforce|dynamics\s+365|servicenow|compare\b.*\band\b|versus|\bvs\.?\b|trade[- ]?offs?|end[- ]to[- ]end|runbook|fdd|tdd|brd|uat|pdf|docx|xlsx|pptx|spreadsheet|slide\s+deck|presentation|generate\s+(?:an?\s+)?image|create\s+(?:an?\s+)?image|draw|render|database\s+schema|firestore\s+rules|step[- ]by[- ]step)\b/i;

/**
 * Identifies typical small messages and everyday general questions that should bypass
 * Master Orchestration and respond directly via Google's ultra-fast Flash Lite pool.
 */
export function isSmallGeneralMessage(
  prompt: string,
  options?: {
    hasDocuments?: boolean;
    isCrossPlatform?: boolean;
    isDeliverableRequest?: boolean;
    thinkingMode?: ThinkingMode;
  }
): boolean {
  if (options?.hasDocuments || options?.isCrossPlatform || options?.isDeliverableRequest) {
    return false;
  }
  if (options?.thinkingMode === 'deep') {
    return false;
  }
  const trimmed = (prompt || '').trim();
  if (!trimmed) return true;
  if (SMALL_GENERAL_GREETING_RE.test(trimmed)) return true;
  if (trimmed.length > 140) return false;
  if (MULTI_AGENT_OR_HEAVY_RE.test(trimmed)) return false;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount <= 16;
}

/**
 * Selects the fastest model for Auto/Fast modes without degrading accuracy on complex work.
 * Routes simple, general, fast-mode, or cooled-down requests (including default gemini-helium
 * and economy/balanced simple queries) straight to gemini-3.5-flash-lite unless its circuit
 * breaker is open, while preserving higher tiers for deep reasoning, documents, deliverables,
 * cross-platform orchestration, or explicit Deep mode.
 */
export function resolveOptimalModelForAutoMode(params: {
  requestedModel: AllowedModelId;
  thinkingMode: ThinkingMode;
  itmsMode: 'economy' | 'balanced' | 'advanced';
  complexity: PromptComplexity;
  needsMultiAgent: boolean;
  hasDocuments: boolean;
  isCrossPlatform?: boolean;
  isDeliverableRequest?: boolean;
  isFlashLiteBreakerOpen?: boolean;
  isRequestedModelInCooldown?: boolean;
  isSmallGeneral?: boolean;
}): AllowedModelId {
  if (params.requestedModel === 'gemini-3.5-flash-lite') {
    return params.isFlashLiteBreakerOpen ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
  }
  if (params.thinkingMode === 'deep') {
    return params.requestedModel;
  }
  if (params.isFlashLiteBreakerOpen) {
    return params.requestedModel;
  }
  if (params.isRequestedModelInCooldown) {
    return 'gemini-3.5-flash-lite';
  }
  const canUseFastPool =
    !params.needsMultiAgent &&
    !params.hasDocuments &&
    !params.isCrossPlatform &&
    !params.isDeliverableRequest;

  if (canUseFastPool && (params.isSmallGeneral || params.thinkingMode === 'fast')) {
    return 'gemini-3.5-flash-lite';
  }
  if (
    canUseFastPool &&
    params.requestedModel === 'gemini-helium' &&
    params.complexity !== 'deep'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  if (
    params.requestedModel === 'gemini-4-hydrogen' &&
    params.itmsMode === 'economy' &&
    canUseFastPool &&
    params.complexity === 'simple'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  return params.requestedModel;
}

export function extractGroundingSources(rawChunks: unknown): GroundingSource[] {
  if (!Array.isArray(rawChunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of rawChunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
    if (!web || typeof web.uri !== 'string') continue;

    let safeUrl: string;
    try {
      const parsed = new URL(web.uri);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      safeUrl = parsed.toString();
    } catch {
      continue;
    }

    if (seen.has(safeUrl)) continue;
    seen.add(safeUrl);

    const rawTitle = typeof web.title === 'string' ? web.title.trim() : '';
    const title = rawTitle || new URL(safeUrl).hostname.replace(/^www\./, '');
    sources.push({ title: title.slice(0, 120), url: safeUrl });

    if (sources.length >= 8) break;
  }

  return sources;
}

export type EnterpriseDomainId =
  | 'workday'
  | 'sap'
  | 'oracle'
  | 'dynamics365'
  | 'salesforce'
  | 'servicenow'
  | 'other_erp'
  | 'integration'
  | 'ai_automation'
  | 'software'
  | 'general';

export interface EnterpriseDomainDetection {
  id: EnterpriseDomainId;
  label: string;
  matchedPlatforms: string[];
  isMultiPlatform: boolean;
  directive?: string;
}

const DOMAIN_RULES: Array<{
  id: EnterpriseDomainId;
  label: string;
  pattern: RegExp;
  directive: string;
}> = [
  {
    id: 'workday',
    label: 'Workday',
    pattern: /\b(workday|eib|workday studio|peci|picof|core connector|supervisory org|calculated field|issg|prism analytics|workday extend|workday orchestrate|raas|wd[- ]?hcm)\b/i,
    directive: 'Primary platform: Workday. Use exact Workday terminology (Business Processes, Domain Security Policies, Supervisory Orgs, Calculated Fields, EIB, Core Connectors, Workday Studio, Extend). Do not mix in SAP/Oracle/Salesforce object names unless comparing.',
  },
  {
    id: 'sap',
    label: 'SAP',
    pattern: /\b(sap\b|s\/4hana|successfactors|sap fico|sap mm|sap sd|sap pp|sap btp|sap fiori|sap ariba|sap concur|abap|idoc|bapi|odata.*sap|sap cpi|employee central)\b/i,
    directive: 'Primary platform: SAP (S/4HANA / ECC / SuccessFactors). Use accurate SAP module, transaction/Fiori app, BTP, and Integration Suite terminology without conflating with other vendors.',
  },
  {
    id: 'oracle',
    label: 'Oracle Fusion Cloud',
    pattern: /\b(oracle fusion|oracle hcm|oracle cloud erp|oracle financials|oracle scm|oracle integration cloud|\boic\b|otbi|bip report|hdl\b|hsdl|fast formula|oracle cx)\b/i,
    directive: 'Primary platform: Oracle Fusion Cloud (ERP / HCM / OIC). Use exact Oracle Fusion terminology (HDL/HSDL, OTBI, BIP, Fast Formulas, OIC, Role-Based Access Control).',
  },
  {
    id: 'dynamics365',
    label: 'Microsoft Dynamics 365',
    pattern: /\b(dynamics 365|\bd365\b|business central|power automate|power apps|dataverse|azure integration services|azure logic apps|x\+\+)\b/i,
    directive: 'Primary platform: Microsoft Dynamics 365 & Power Platform. Use exact D365, Dataverse, Power Automate, and Azure Integration Services concepts.',
  },
  {
    id: 'salesforce',
    label: 'Salesforce / CRM',
    pattern: /\b(salesforce|sales cloud|service cloud|marketing cloud|experience cloud|apex\b|soql|sosl|lightning web component|\blwc\b|salesforce flow|hubspot)\b/i,
    directive: 'Primary platform: Salesforce / CRM. Use accurate CRM objects, Flow, Apex, SOQL, LWC, Profiles/Permission Sets, and governor-limit considerations.',
  },
  {
    id: 'servicenow',
    label: 'ServiceNow',
    pattern: /\b(servicenow|\bsnow\b.*(?:itsm|hrsd|cmdb|ticket|flow)|hrsd|cmdb|csdm|gliderecord|glideajax|script include|integrationhub|flow designer|update set|scoped app)\b/i,
    directive: 'Primary platform: ServiceNow. Use accurate ITSM/HRSD/CSM/CMDB/CSDM, Flow Designer, IntegrationHub, ACL, Business Rule, Script Include, and Scoped App terminology.',
  },
  {
    id: 'other_erp',
    label: 'ERP Platforms',
    pattern: /\b(netsuite|infor cloudsuite|sage erp|epicor|ifs cloud|odoo)\b/i,
    directive: 'Apply exact terminology for the named ERP platform and note strengths, standard features, customization options, and licensing/version caveats.',
  },
  {
    id: 'integration',
    label: 'Enterprise Integration',
    pattern: /\b(mulesoft|dell boomi|boomi|informatica|ipaas|xslt|soap api|rest api|oauth\s*2|saml|webhook|sftp|edi\b|middleware|reconciliation)\b/i,
    directive: 'Integration focus: cover source/target, business requirement, mapping, transformation, auth, integration pattern, error handling, monitoring, and reconciliation clearly.',
  },
  {
    id: 'ai_automation',
    label: 'AI & Automation',
    pattern: /\b(llm|rag\b|agentic|multi-agent|vector database|embedding|model context protocol|\bmcp\b|prompt engineering|machine learning|deep learning|ai governance)\b/i,
    directive: 'AI & Automation focus: provide practical architecture, evaluation criteria, security/governance guardrails, latency/cost trade-offs, and failure recovery.',
  },
  {
    id: 'software',
    label: 'Software Engineering',
    pattern: /\b(typescript|javascript|react|node\.js|python|rust|golang|java\b|sql\b|postgres|docker|kubernetes|graphql|microservice|algorithm|unit test|refactor|debug)\b/i,
    directive: 'Software engineering focus: provide clean, secure, typed, edge-case-safe code with clear rationale and verification steps.',
  },
];

export function detectEnterpriseDomain(prompt: string): EnterpriseDomainDetection {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return {
      id: 'general',
      label: 'General Intelligence',
      matchedPlatforms: [],
      isMultiPlatform: false,
    };
  }

  const matched = DOMAIN_RULES.filter((rule) => rule.pattern.test(trimmed));
  if (matched.length === 0) {
    return {
      id: 'general',
      label: 'General Intelligence',
      matchedPlatforms: [],
      isMultiPlatform: false,
    };
  }

  const vendorMatches = matched.filter((m) =>
    ['workday', 'sap', 'oracle', 'dynamics365', 'salesforce', 'servicenow', 'other_erp'].includes(
      m.id
    )
  );

  if (vendorMatches.length >= 2) {
    const names = vendorMatches.map((m) => m.label);
    return {
      id: vendorMatches[0].id,
      label: names.slice(0, 3).join(' × '),
      matchedPlatforms: names,
      isMultiPlatform: true,
      directive: `Cross-platform scenario involving ${names.join(', ')}. Maintain strict platform separation — never mix vendor-specific configuration names across systems, and provide a structured comparison table or 10-point integration spec as appropriate.`,
    };
  }

  const primary = vendorMatches[0] ?? matched[0];
  return {
    id: primary.id,
    label: primary.label,
    matchedPlatforms: matched.map((m) => m.label),
    isMultiPlatform: false,
    directive: primary.directive,
  };
}

