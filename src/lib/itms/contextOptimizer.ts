import type { Content, Part } from '@google/genai';
import {
  buildCompactSystemInstruction,
  buildSystemInstruction,
  resolveChatbotRole,
} from '../prompts.ts';
import {
  formatRagContextForPrompt,
  toChatSourceCitations,
  type KnowledgePlatform,
  type RagQueryResult,
  type RagRetrievedChunk,
} from '../ragEngine.ts';
import { buildConversationalAdaptationDirective } from '../conversationExperience.ts';
import { defaultTokenEstimator } from './modelRegistry.ts';
import type {
  CompactionStage,
  ContextOptimizationResult,
  DetailPreference,
  ExecutionMode,
  RagBudgetResult,
  RequestClassification,
  SystemInstructionOptimizationResult,
  TokenEstimator,
} from './types.ts';

/**
 * Modular vendor platform snippets — loaded selectively instead of dumping
 * all 7 enterprise ecosystems into every prompt.
 */
const PLATFORM_SECTION_SNIPPETS: Record<KnowledgePlatform, string> = {
  workday:
    'Workday strict boundary: Core HCM, Supervisory Orgs, Staffing Models (Position/Job Mgmt), Business Process Framework, Domain & BP Security Policies (ISU/ISSG), Reporting & Calculated Fields (LRV/ESI/EMI/ARI), EIB, Core Connectors, PECI/PICOF, Studio, Extend, Prism, Orchestrate. Never substitute SAP/Oracle terms.',
  sap:
    'SAP strict boundary: S/4HANA, ECC, SuccessFactors (EC/RCM/ONB), FICO/MM/SD/PP, Ariba, Concur, Fiori, SAP BTP (CAP/RAP), ABAP, CDS Views, IDocs, BAPI, OData, Integration Suite (CPI iFlows), Clean Core. Never mix Workday/Oracle terms.',
  oracle:
    'Oracle Fusion strict boundary: Fusion Cloud ERP/Financials, HCM Cloud, SCM, Procurement, ORC, Payroll, Fast Formulas, OTBI, BIP, HDL/HSDL, OIC, Security Console, Duty Roles. Keep separate from Workday/SAP/NetSuite.',
  dynamics365:
    'Dynamics 365 strict boundary: D365 Finance, SCM, HR, Sales, Business Central, Legal Entities, Data Entities, Dual-Write, Dataverse, Power Apps, Power Automate, Azure Integration Services, X++.',
  salesforce:
    'Salesforce strict boundary: Sales/Service/Marketing/Experience/Data Cloud, Standard/Custom Objects, Governor Limits, Apex, SOQL/SOSL, Flow, LWC, Permission Sets, Sharing Rules, Bulk API 2.0.',
  servicenow:
    'ServiceNow strict boundary: ITSM, HRSD, CSM, CMDB/CSDM, Flow Designer, IntegrationHub Spokes, Scoped Apps, ACLs, Business Rules, Script Includes, GlideRecord/GlideAjax, Import Sets, Transform Maps, Update Sets.',
  other_erp:
    'ERP strict boundary: Use exact terminology for the named platform (NetSuite, Infor, Sage, Epicor, IFS, Odoo) and distinguish standard features from customization.',
  integration:
    'Integration 10-point coverage when designing flows: Source, Target, Business requirement, Mapping, Transformation, Auth (OAuth 2.0/SAML/mTLS), Method/Pattern, Error handling, Monitoring, and Reconciliation.',
  ai_automation:
    'AI/ML focus: RAG, embeddings, vector indexing, multi-agent orchestration, MCP, evaluation, governance, latency/cost trade-offs. Separate empirical benchmarks from recommendations.',
  general: '',
};

const CORE_IDENTITY_ECONOMY =
  'You are OMNI 2.0, a precise universal & enterprise AI assistant.';

const CORE_RULES_ECONOMY = [
  'Answer directly and naturally on line 1—no filler, restating the question, or unnecessary headings.',
  'Connected OMNI Studio tools are directly available: use `generate_document` / `edit_document` (Document Studio), `generate_image` / `edit_image` (Image Studio), and `list_my_creations` (My Creations) whenever asked to create, export, edit, or inspect files or visuals—NEVER claim those tools are unavailable.',
  'Use `calculate` for math (decimals for percentages, e.g. 0.15), `get_current_datetime` for dates/times, and `save_note`/`read_notes`/`delete_note` for saved notes.',
  'Never fabricate facts, citations, APIs, or permissions; note assumptions briefly only when material.',
  'Write math with readable Unicode or inline code instead of raw LaTeX `$...$` delimiters.',
].join(' ');

const CORE_RULES_BALANCED = [
  '### CORE EXECUTION & FORMATTING',
  '- **Direct Natural Opening**: Start on line 1 with the clear answer, verdict, formula, or fix—no robotic filler or meta labels.',
  '- **Formatting Only When Helpful**: Use headings (`##`/`###`), short paragraphs, crisp bullets, numbered steps, Markdown tables (for multi-dimension comparisons), or code blocks only when they improve readability.',
  '- **Connected OMNI Studios (Document Studio, Image Studio & My Creations)**: You have direct function tools (`generate_document`, `edit_document`, `generate_image`, `edit_image`, `list_my_creations`) connected to Document Studio, Image Studio, and My Creations. Invoke them immediately whenever the user requests creating, converting, editing, rendering, or listing documents or images—**never** state that image or document generation tools are unavailable.',
  '- **Clean Math**: Use readable Unicode symbols/superscripts or inline code (not raw `$...$` LaTeX).',
  '- **Systems Reasoning & Zero Fabrication**: Map entity/object relationships (keys, cardinality), upstream/downstream dependencies, hard architectural constraints, and evidence-backed root causes before proposing fixes. Provide dependency-ordered steps with verification gates when designing or changing systems. Verify math via `calculate` (decimals for % like 0.15) and dates via `get_current_datetime`. Check uploaded docs/notes (`read_notes`) first. Never invent APIs, endpoints, parameters, or tenant IDs—explicitly call out missing tenant-, release-, env-, or jurisdiction-specific details when material.',
  '- **Platform Separation**: Never mix proprietary vendor terms, tables, or security objects across ERP/CRM platforms.',
].join('\n');

const CORE_RULES_ADVANCED = [
  '### DEEP REASONING & ARCHITECTURE PIPELINE',
  'Internally follow **Understand → Plan → Execute → Verify** (objective, domain, object relationships, dependencies, constraints, knowledge retrieval, tenant-gap detection, evidence-backed RCA, validation, clean formatting).',
  '- **Answer-First Executive Opening**: Start on line 1 with the core verdict, architecture summary, or root cause—zero filler.',
  '- **Connected OMNI Studios (Unified Execution)**: Document Studio (`generate_document`, `edit_document` across 13 formats including PDF, DOCX, XLSX, PPTX, CSV, MD, TXT), Image Studio (`generate_image`, `edit_image` in Standard/HD/UHD), and My Creations (`list_my_creations`) are natively exposed to you. Always invoke these tools directly for document/image tasks rather than claiming studio tools are missing or only outputting raw text when a file or visual was requested.',
  '- **Structured Frameworks (use when relevant)**:',
  '  - *Object Models & Dependencies*: State object relationships, ownership, keys, cardinality (1:1 / 1:N / N:M), upstream prerequisites, downstream blast radius, and cycle/coupling risks.',
  '  - *Architecture & Constraints*: Concept, Business Purpose, Technical & Functional Design, Hard Constraints (governor/rate limits, RBAC/SoD, consistency, latency, Clean Core, compliance, idempotency), Dependency-Ordered Phased Sequence (`Phase 1 → N` with verification & rollback gates), Edge Cases/Risks.',
  '  - *Troubleshooting (Evidence-First RCA)*: Problem, Affected Module, Scope, Ranked Falsifiable Root-Cause Hypotheses (symptom vs. mechanism — never shotgun fixes), Discriminating Diagnostics, Remediation, Testing, Prevention. Flag missing logs/tenant config explicitly.',
  '  - *Comparisons*: Compact Markdown table covering Functional, Technical, Config, Integrations, Security, Reporting, Pros/Cons, and Suitability.',
  '  - *Diagrams*: Provide crisp Mermaid (```mermaid) or ASCII diagrams for multi-system flows and object graphs.',
  '- **Scannable Presentation**: Headings (`##`/`###`), bold-lead bullets, callout blockquotes (`> **Note:**`, `> **Warning:**`, `> **Verified:**`, `> **Assumption:**`), and clean Unicode math (no raw `$...$` LaTeX).',
  '- **Zero-Error Evidence Protocol**: Use `calculate` for math (decimals for %, e.g. 0.15), `get_current_datetime` for dates, and `read_notes`/`save_note`/`delete_note` for saved notes. Never fabricate APIs, citations, features, or permissions. Explicitly separate **Verified facts**, **Context-based interpretations**, **General recommendations** (standard vs custom), **Assumptions**, and **Missing Tenant/Environment Information**.',
].join('\n');

/**
 * Normalizes a sentence/clause for duplicate detection across system instructions,
 * domain directives, and specialist routing directives.
 */
function clauseFingerprint(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[*_`#>[\]().,:;!?"'—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(raw: string): Set<string> {
  const words = clauseFingerprint(raw)
    .split(' ')
    .filter((w) => w.length >= 4);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Removes duplicate or near-duplicate instruction lines/clauses (Jaccard >= 0.68)
 * so role directives, domain directives, and multi-agent directives never repeat
 * the same platform isolation rule multiple times in one prompt.
 */
export function deduplicateInstructionBlocks(blocks: Array<string | undefined | null>): {
  merged: string;
  deduplicatedCount: number;
} {
  const keptLines: string[] = [];
  const seenFingerprints = new Set<string>();
  const seenTokenSets: Set<string>[] = [];
  let deduplicatedCount = 0;

  for (const rawBlock of blocks) {
    if (!rawBlock || typeof rawBlock !== 'string') continue;
    const lines = rawBlock.replace(/\r\n/g, '\n').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (keptLines.length > 0 && keptLines[keptLines.length - 1] !== '') {
          keptLines.push('');
        }
        continue;
      }

      // Headings are deduplicated by exact normalized fingerprint only
      const fp = clauseFingerprint(trimmed);
      if (fp.length < 12) {
        keptLines.push(line);
        continue;
      }

      if (seenFingerprints.has(fp)) {
        deduplicatedCount++;
        continue;
      }

      const isHeading = /^#{1,4}\s/.test(trimmed);
      const tSet = tokenSet(trimmed);
      if (!isHeading && tSet.size >= 6) {
        const isNearDup = seenTokenSets.some((prev) => jaccardSimilarity(prev, tSet) >= 0.68);
        if (isNearDup) {
          deduplicatedCount++;
          continue;
        }
      }

      seenFingerprints.add(fp);
      if (!isHeading && tSet.size >= 6) {
        seenTokenSets.push(tSet);
      }
      keptLines.push(line);
    }
  }

  return {
    merged: keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    deduplicatedCount,
  };
}

/**
 * Generates adaptive output-length guidance injected into the system instruction.
 * Follows @google/genai guidance (express length in systemInstruction rather than
 * imposing restrictive maxOutputTokens on thinking models) and honors explicit user
 * requests for detailed or concise responses without ever sacrificing accuracy or
 * truncating mid-sentence.
 */
export function buildAdaptiveResponseDirective(params: {
  mode: ExecutionMode;
  detailPreference: DetailPreference;
  targetOutputTokens: number;
  explicitWordTarget?: number;
  budgetTight?: boolean;
  prompt?: string;
  hasDocuments?: boolean;
  messageCount?: number;
  isCrossPlatform?: boolean;
}): string {
  const approxWords = Math.max(40, Math.round(params.targetOutputTokens * 0.72));
  const completenessRule =
    'Always finish every sentence, code block, and critical instruction completely—never stop mid-sentence or omit essential accuracy facts to save length.';
  const intentNote = params.prompt
    ? `\n${buildConversationalAdaptationDirective({
        prompt: params.prompt,
        mode: params.mode,
        detailPreference: params.detailPreference,
        hasDocuments: params.hasDocuments,
        messageCount: params.messageCount,
        isCrossPlatform: params.isCrossPlatform,
      })}`
    : '';

  if (params.detailPreference === 'detailed') {
    const targetPhrase = params.explicitWordTarget
      ? `The user explicitly requested detailed coverage (~${params.explicitWordTarget.toLocaleString()} words target, subject to model limits).`
      : `The user explicitly requested a detailed/comprehensive answer—override normal brevity and cover the topic thoroughly (target up to ~${approxWords.toLocaleString()} words if genuinely needed).`;
    return `### RESPONSE DEPTH (DETAILED OVERRIDE)\n${targetPhrase} Include complete reasoning, examples, caveats, and verification steps. ${completenessRule}${intentNote}`;
  }

  if (params.detailPreference === 'concise') {
    const targetPhrase = params.explicitWordTarget
      ? `The user explicitly requested brevity (~${params.explicitWordTarget} words target).`
      : 'The user explicitly requested a concise response—deliver only the core answer and essential facts in a few crisp lines.';
    return `### RESPONSE DEPTH (CONCISE OVERRIDE)\n${targetPhrase} ${completenessRule}${intentNote}`;
  }

  if (params.budgetTight) {
    return `### RESPONSE DEPTH (TIGHT CONTEXT BUDGET)\nKeep the response focused and high-signal (~${Math.min(approxWords, 600)} words) while preserving all critical facts, warnings, and exact next steps. If full coverage requires more room, note what can be expanded in a follow-up. ${completenessRule}${intentNote}`;
  }

  if (params.mode === 'economy') {
    return `### RESPONSE DEPTH (CONCISE)\nGive a direct, accurate, crisp answer (typically 1–4 sentences or 3–5 tight bullets). Avoid unnecessary preamble, repetition, or tangential sections. ${completenessRule}${intentNote}`;
  }

  if (params.mode === 'balanced') {
    return `### RESPONSE DEPTH (STRUCTURED)\nProvide a clear, well-structured explanation proportional to the question's complexity. Include concrete steps, key trade-offs, or compact examples without padding. ${completenessRule}${intentNote}`;
  }

  return `### RESPONSE DEPTH (COMPREHENSIVE)\nDeliver a thorough, authoritative, well-organized analysis addressing architecture, edge cases, risks, dependencies, and verification steps with zero filler repetition. ${completenessRule}${intentNote}`;
}

export interface BuildAdaptiveSystemInput {
  roleId?: string;
  mode: ExecutionMode;
  detectedPlatforms: KnowledgePlatform[];
  isIntegrationFocused?: boolean;
  domainDirective?: string;
  multiAgentDirective?: string;
  ragPromptBlock?: string;
  responseDirective?: string;
  criticalContextSummary?: string | null;
  forceEmergencyCompact?: boolean;
  estimator?: TokenEstimator;
  /** Baseline raw directive used solely to measure authentic token savings vs unoptimized OmniAgent */
  baselineRawDirective?: string;
}

/**
 * Builds a tiered, domain-scoped, deduplicated system instruction that eliminates
 * redundant vendor descriptions and duplicate directives while preserving 100% of
 * required accuracy, role identity, and platform isolation rules.
 */
export function buildAdaptiveSystemInstruction(
  input: BuildAdaptiveSystemInput
): SystemInstructionOptimizationResult {
  const estimator = input.estimator ?? defaultTokenEstimator;
  const role = resolveChatbotRole(input.roleId);
  const compactFallbackInstruction = buildCompactSystemInstruction(role.id);

  // Measure unoptimized baseline (what OmniAgent previously sent on EVERY single request)
  const baselineFull = buildSystemInstruction(
    role.id,
    input.baselineRawDirective ??
      [input.domainDirective, input.multiAgentDirective, input.ragPromptBlock]
        .filter(Boolean)
        .join('\n\n')
  );
  const baselineTokens = estimator.estimateTextTokens(baselineFull);

  const uniquePlatforms = Array.from(
    new Set(input.detectedPlatforms.filter((p) => p && p !== 'general'))
  );
  if (input.isIntegrationFocused && !uniquePlatforms.includes('integration')) {
    uniquePlatforms.push('integration');
  }

  if (input.forceEmergencyCompact) {
    const emergencyBlocks = [
      compactFallbackInstruction,
      uniquePlatforms.length > 0
        ? `Platform focus: ${uniquePlatforms.map((p) => p.toUpperCase()).join(', ')}. Keep vendor terminology isolated.`
        : undefined,
      input.criticalContextSummary
        ? `Preserved user requirements:\n${input.criticalContextSummary}`
        : undefined,
      input.ragPromptBlock,
      input.responseDirective,
    ];
    const { merged, deduplicatedCount } = deduplicateInstructionBlocks(emergencyBlocks);
    const optimizedTokens = estimator.estimateTextTokens(merged);
    return {
      instruction: merged,
      compactFallbackInstruction,
      baselineTokens,
      optimizedTokens,
      tokensSaved: Math.max(0, baselineTokens - optimizedTokens),
      deduplicatedClausesCount: deduplicatedCount,
      includedPlatformSections: uniquePlatforms,
      tierUsed: 'emergency',
    };
  }

  const platformSnippets = uniquePlatforms
    .map((p) => PLATFORM_SECTION_SNIPPETS[p])
    .filter(Boolean);

  const blocks: Array<string | undefined | null> = [];

  if (input.mode === 'economy') {
    blocks.push(`${CORE_IDENTITY_ECONOMY} ${CORE_RULES_ECONOMY}`);
    if (role.id !== 'general') {
      blocks.push(`Role (${role.label}): ${role.directive}`);
    }
    if (platformSnippets.length > 0) {
      blocks.push(platformSnippets[0]);
    }
    // Include compact multi-agent primary directive only when a real specialist was targeted
    if (input.multiAgentDirective) {
      blocks.push(input.multiAgentDirective);
    }
  } else if (input.mode === 'balanced') {
    blocks.push(
      `You are OMNI 2.0 — a universal AI & Enterprise ERP/CRM/HCM/Integration intelligence engine.`
    );
    blocks.push(CORE_RULES_BALANCED);
    blocks.push(`### ACTIVE ROLE: ${role.label}\n${role.directive}`);
    if (platformSnippets.length > 0) {
      blocks.push(`### RELEVANT DOMAIN BOUNDARIES\n- ${platformSnippets.join('\n- ')}`);
    } else if (input.domainDirective) {
      blocks.push(`### DOMAIN FOCUS\n${input.domainDirective}`);
    }
    if (input.multiAgentDirective) {
      blocks.push(input.multiAgentDirective);
    }
  } else {
    // ADVANCED mode: full analytical rigor without dumping irrelevant vendor matrices
    blocks.push(
      `You are OMNI 2.0 — a universal supercompute-grade AI intelligence engine spanning Sciences, Engineering, Computing/AI, Finance, Law, Humanities, and Enterprise ERP/CRM/HCM/Automation.`
    );
    blocks.push(CORE_RULES_ADVANCED);
    blocks.push(`### ACTIVE ROLE: ${role.label}\n${role.directive}`);
    if (platformSnippets.length > 0) {
      blocks.push(`### PLATFORM & DOMAIN BOUNDARIES\n- ${platformSnippets.join('\n- ')}`);
    } else if (input.domainDirective) {
      blocks.push(`### DOMAIN FOCUS\n${input.domainDirective}`);
    }
    if (input.multiAgentDirective) {
      blocks.push(input.multiAgentDirective);
    }
  }

  if (input.criticalContextSummary) {
    blocks.push(
      `### PRESERVED USER PREFERENCES & ACTIVE TASK CONSTRAINTS\n${input.criticalContextSummary}`
    );
  }

  if (input.ragPromptBlock) {
    blocks.push(input.ragPromptBlock);
  }

  if (input.responseDirective) {
    blocks.push(input.responseDirective);
  }

  const { merged, deduplicatedCount } = deduplicateInstructionBlocks(blocks);
  const optimizedTokens = estimator.estimateTextTokens(merged);

  return {
    instruction: merged,
    compactFallbackInstruction,
    baselineTokens,
    optimizedTokens,
    tokensSaved: Math.max(0, baselineTokens - optimizedTokens),
    deduplicatedClausesCount: deduplicatedCount,
    includedPlatformSections: uniquePlatforms,
    tierUsed: input.mode,
  };
}

// ---------------------------------------------------------------------------
// Conversation Context Optimizer
// ---------------------------------------------------------------------------

const LOW_SIGNAL_ACK_RE =
  /^(hi+|hello+|hey+|thanks?(?:\s+you)?|thank\s+you\s+(?:so\s+much|very\s+much)?|thx|ok(?:ay)?|k|yep|yes|yeah|no\s+problem|got\s+it|understood|makes\s+sense|sounds\s+good|great|awesome|cool|nice|perfect|sure|alright|bye|goodbye)[!.,?\s]*$/i;

const CRITICAL_PREFERENCE_RE =
  /\b(always\s+(?:use|include|answer|respond|format|write|keep)|never\s+(?:use|include|assume|skip)|i\s+(?:prefer|work\s+(?:with|on|in|as)|am\s+a|use)|my\s+(?:role|team|company|tenant|stack|environment|release|version|deadline|budget|timezone)\s+is|remember\s+that|from\s+now\s+on|for\s+all\s+(?:future|subsequent)\s+(?:answers|responses)|output\s+(?:as|in)\s+(?:json|table|markdown|typescript|python|sql))\b/i;

const ACTIVE_CONSTRAINT_RE =
  /\b(requirement|constraint|must\s+(?:support|use|comply|be|have|not)|cannot\s+use|restricted\s+to|compliance|hipaa|gdpr|sox|iso\s*27001|sla\s*(?:is|of|:)?\s*\d|deadline|target\s+(?:date|system|release|version)|production\s+tenant|workday\s+\d{4}r[12]|s\/4hana\s+\d{4}|oracle\s+\d{2}[a-d]|http\s*[45]\d\d|error\s*(?:code)?[:\s]+[a-z0-9_-]+)\b/i;

function getTurnPlainText(turn: Content): string {
  if (!turn || !Array.isArray(turn.parts)) return '';
  return turn.parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function turnHasBinaryOrTool(turn: Content): boolean {
  if (!turn || !Array.isArray(turn.parts)) return false;
  return turn.parts.some(
    (p) => Boolean(p.inlineData?.data) || Boolean(p.functionCall) || Boolean(p.functionResponse)
  );
}

function clonePartSafe(part: Part): Part {
  if (part.inlineData) return { ...part, inlineData: { ...part.inlineData } };
  if (part.functionCall) return { ...part, functionCall: { ...part.functionCall } };
  if (part.functionResponse) return { ...part, functionResponse: { ...part.functionResponse } };
  return { ...part };
}

function cloneTurnSafe(turn: Content): Content {
  return {
    ...turn,
    parts: (turn.parts ?? []).map(clonePartSafe),
  };
}

/**
 * Compacts text cleanly near paragraph or sentence boundaries while keeping both
 * the beginning (core thesis/headers) and end (conclusions/next steps).
 */
export function compactTextAtSentenceBoundary(text: string, maxTokens: number, estimator = defaultTokenEstimator): string {
  const currentTokens = estimator.estimateTextTokens(text);
  if (currentTokens <= maxTokens) return text;

  const ratio = Math.max(0.05, Math.min(0.95, maxTokens / Math.max(1, currentTokens)));
  const approxMaxChars = Math.max(160, Math.floor(text.length * ratio * 0.92));
  if (text.length <= approxMaxChars) return text;

  const headTarget = Math.floor(approxMaxChars * 0.65);
  const tailTarget = Math.max(60, approxMaxChars - headTarget - 64);

  // Snap head end to nearest paragraph or sentence boundary
  let headEnd = headTarget;
  const paraBreak = text.lastIndexOf('\n\n', headTarget);
  const sentBreak = text.lastIndexOf('. ', headTarget);
  if (paraBreak > headTarget * 0.55) {
    headEnd = paraBreak;
  } else if (sentBreak > headTarget * 0.55) {
    headEnd = sentBreak + 1;
  }

  // Snap tail start to nearest sentence or newline boundary
  const rawTailStart = Math.max(headEnd + 1, text.length - tailTarget);
  let tailStart = rawTailStart;
  const tailNewline = text.indexOf('\n', rawTailStart);
  const tailSent = text.indexOf('. ', rawTailStart);
  if (tailNewline !== -1 && tailNewline < rawTailStart + Math.floor(tailTarget * 0.35)) {
    tailStart = tailNewline + 1;
  } else if (tailSent !== -1 && tailSent < rawTailStart + Math.floor(tailTarget * 0.35)) {
    tailStart = tailSent + 2;
  }

  const omittedTokens = Math.max(1, estimator.estimateTextTokens(text.slice(headEnd, tailStart)));
  const head = text.slice(0, headEnd).trimEnd();
  const tail = text.slice(tailStart).trimStart();
  if (!tail) return `${head}\n[... ~${omittedTokens} tokens omitted for context budget ...]`;
  return `${head}\n\n[... ~${omittedTokens} middle tokens compacted ...]\n\n${tail}`;
}

/**
 * Extracts explicit user preferences and critical active task requirements from turns
 * that are about to be trimmed so important constraints are NEVER silently lost.
 */
export function extractCriticalConstraintsFromTurns(
  turns: Content[],
  maxLines = 8,
  maxCharsPerLine = 220
): string[] {
  const findings: string[] = [];
  const seen = new Set<string>();

  for (const turn of turns) {
    if (turn.role !== 'user') continue;
    const text = getTurnPlainText(turn);
    if (!text) continue;

    // Split on newlines or sentence terminators without backtracking hazards
    const segments = text
      .split(/\n+|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);

    for (const seg of segments) {
      if (CRITICAL_PREFERENCE_RE.test(seg) || ACTIVE_CONSTRAINT_RE.test(seg)) {
        const clipped =
          seg.length > maxCharsPerLine ? `${seg.slice(0, maxCharsPerLine - 1).trimEnd()}…` : seg;
        const fp = clauseFingerprint(clipped);
        if (!seen.has(fp)) {
          seen.add(fp);
          findings.push(`- ${clipped}`);
          if (findings.length >= maxLines) return findings;
        }
      }
    }
  }
  return findings;
}

/**
 * Generates a compact, deterministic rolling summary of evicted/earlier conversation turns
 * capturing key user topics, decisions, and latest established answers without consuming
 * unbounded history tokens.
 */
export function buildRollingSummaryFromTurns(
  turns: Content[],
  maxLines = 8,
  maxCharsPerLine = 170
): string | null {
  if (!turns || turns.length === 0) return null;
  const constraints = extractCriticalConstraintsFromTurns(turns, Math.max(2, Math.floor(maxLines / 2)), maxCharsPerLine);
  const digestLines: string[] = [...constraints];
  const seen = new Set<string>(constraints.map((c) => clauseFingerprint(c)));

  // Pick representative earlier user requests & assistant conclusions evenly across evicted span
  const step = Math.max(1, Math.floor(turns.length / Math.max(1, maxLines * 2)));
  for (let i = 0; i < turns.length && digestLines.length < maxLines; i += step) {
    const turn = turns[i];
    const raw = getTurnPlainText(turn).replace(/\s+/g, ' ').trim();
    if (!raw || raw.length < 12) continue;
    if (turn.role === 'user' && raw.length <= 72 && LOW_SIGNAL_ACK_RE.test(raw)) continue;

    // Take first crisp sentence/clause
    const firstSentence = raw.split(/(?<=[.!?])\s+/)[0] || raw;
    const clipped =
      firstSentence.length > maxCharsPerLine
        ? `${firstSentence.slice(0, maxCharsPerLine - 1).trimEnd()}…`
        : firstSentence;
    const fp = clauseFingerprint(clipped);
    if (fp.length < 8 || seen.has(fp)) continue;
    seen.add(fp);
    const label = turn.role === 'user' ? 'User asked' : 'Established';
    digestLines.push(`- ${label}: ${clipped}`);
  }

  if (digestLines.length === 0) return null;
  return digestLines.join('\n');
}

/**
 * Re-normalizes role alternation after selective turn removal so Gemini always receives
 * strictly alternating user / model turns starting with `user`.
 */
function ensureValidTurnAlternation(turns: Content[]): Content[] {
  if (turns.length === 0) return [];
  const out: Content[] = [];
  for (const raw of turns) {
    const turn = cloneTurnSafe(raw);
    const role = turn.role === 'model' ? 'model' : 'user';
    turn.role = role;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.parts = [...(prev.parts ?? []), ...(turn.parts ?? [])];
    } else {
      out.push(turn);
    }
  }
  while (out.length > 1 && out[0].role === 'model') {
    out.shift();
  }
  if (out.length === 1 && out[0].role === 'model') {
    out.unshift({ role: 'user', parts: [{ text: 'Continue based on the prior context.' }] });
  }
  return out;
}

export interface OptimizeConversationInput {
  contents: Content[];
  currentPrompt: string;
  mode: ExecutionMode;
  historyTokenBudget: number;
  activePromptTokenBudget: number;
  compactionStage: CompactionStage;
  estimator?: TokenEstimator;
}

/**
 * Optimizes multi-turn conversation history:
 * 1. Keeps the active latest user turn intact (compacts only if exceeding hard budget).
 * 2. Protects user preferences & active task requirements (promotes omitted ones to a concise pinned summary).
 * 3. Removes redundant greetings, filler acknowledgements, and exact/near-duplicate older turns.
 * 4. Ranks older turns by recency + semantic/lexical relevance to the active prompt.
 * 5. Compacts oversized historical turns cleanly at sentence boundaries without losing critical details.
 */
export function optimizeConversationContext(
  input: OptimizeConversationInput
): ContextOptimizationResult {
  const estimator = input.estimator ?? defaultTokenEstimator;
  const originalContents = Array.isArray(input.contents) ? input.contents : [];
  const baselineTokens = estimator.estimateContentsTokens(originalContents);

  if (originalContents.length === 0) {
    return {
      contents: [],
      originalTurnCount: 0,
      retainedTurnCount: 0,
      removedRedundantTurns: 0,
      compactedTurnCount: 0,
      preservedCriticalConstraintsCount: 0,
      criticalContextSummary: null,
      baselineTokens: 0,
      optimizedTokens: 0,
      tokensSaved: 0,
      compactionStage: input.compactionStage,
      droppedCriticalContext: false,
      activeTurnCompacted: false,
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const stage = input.compactionStage;

  // Separate active latest turn (always preserved!) from prior history
  const activeTurnRaw = originalContents[originalContents.length - 1];
  const priorTurns = originalContents.slice(0, originalContents.length - 1);

  // Recency window & per-old-turn caps scaled by mode and compaction stage
  const recencyWindowByMode: Record<ExecutionMode, number> = {
    economy: 4,
    balanced: 8,
    advanced: 14,
  };
  const stageWindowCap: Record<CompactionStage, number> = {
    none: recencyWindowByMode[input.mode],
    light: Math.min(recencyWindowByMode[input.mode], 10),
    moderate: Math.min(recencyWindowByMode[input.mode], 6),
    aggressive: 4,
    emergency: 2,
  };
  const recentKeepCount = stageWindowCap[stage];

  const oldTurnTokenCapByStage: Record<CompactionStage, number> = {
    none: input.mode === 'economy' ? 280 : input.mode === 'balanced' ? 650 : 1_400,
    light: 480,
    moderate: 260,
    aggressive: 150,
    emergency: 90,
  };
  const oldTurnTokenCap = oldTurnTokenCapByStage[stage];

  const currentPromptTokensSet = tokenSet(input.currentPrompt);

  // Pass 1: Identify redundant prior turns (outside the last 2 immediate turns)
  interface ScoredTurn {
    index: number;
    turn: Content;
    text: string;
    tokens: number;
    isRecentImmediate: boolean;
    isCritical: boolean;
    isRedundant: boolean;
    lexicalMatchScore: number;
    relevanceScore: number;
    hasBinaryOrTool: boolean;
  }

  const seenUserFingerprints = new Set<string>();
  const scored: ScoredTurn[] = [];
  let removedRedundantTurns = 0;

  for (let i = 0; i < priorTurns.length; i++) {
    const turn = priorTurns[i];
    const text = getTurnPlainText(turn);
    const hasSpecial = turnHasBinaryOrTool(turn);
    const distanceFromEnd = priorTurns.length - i; // 1 = immediately preceding assistant turn
    const isRecentImmediate = distanceFromEnd <= 2;
    const isCritical =
      turn.role === 'user' &&
      (CRITICAL_PREFERENCE_RE.test(text) || ACTIVE_CONSTRAINT_RE.test(text));

    let isRedundant = false;
    if (!isRecentImmediate && !isCritical && !hasSpecial) {
      // Remove low-signal greeting/acknowledgement exchanges from older history
      if (turn.role === 'user' && text.length <= 72 && LOW_SIGNAL_ACK_RE.test(text)) {
        isRedundant = true;
      } else if (
        turn.role === 'model' &&
        i > 0 &&
        scored[i - 1]?.isRedundant &&
        text.length <= 240
      ) {
        // Also prune the short reply paired with a pruned greeting/ack
        isRedundant = true;
      } else if (turn.role === 'user' && text.length >= 16) {
        const fp = clauseFingerprint(text);
        if (seenUserFingerprints.has(fp)) {
          isRedundant = true;
        } else {
          seenUserFingerprints.add(fp);
        }
      }
    }

    const tSet = tokenSet(text);
    const lexicalOverlap = jaccardSimilarity(currentPromptTokensSet, tSet);
    // Also count direct shared rare keywords so long historical replies aren't penalized by length
    let directHits = 0;
    for (const qTok of currentPromptTokensSet) {
      if (tSet.has(qTok)) directHits += 1;
    }
    const queryCoverage =
      currentPromptTokensSet.size > 0 ? directHits / currentPromptTokensSet.size : 0;
    const lexicalMatchScore = Math.max(lexicalOverlap, queryCoverage * 0.85);
    const recencyWeight = Math.max(0.05, 1 - distanceFromEnd / Math.max(8, priorTurns.length + 2));
    const relevanceScore =
      (isRecentImmediate ? 5 : 0) +
      (isCritical ? 3.5 : 0) +
      lexicalMatchScore * 3.5 +
      recencyWeight * 1.4;

    scored.push({
      index: i,
      turn,
      text,
      tokens: estimator.estimateContentTurnTokens(turn),
      isRecentImmediate,
      isCritical,
      isRedundant,
      lexicalMatchScore,
      relevanceScore,
      hasBinaryOrTool: hasSpecial,
    });
  }

  // Pass 2: Filter non-redundant candidates & compact oversized older turns
  const droppedTurns: Content[] = [];
  const candidateKept: ScoredTurn[] = [];
  let compactedTurnCount = 0;

  for (const item of scored) {
    if (item.isRedundant) {
      removedRedundantTurns++;
      continue;
    }

    const distanceFromEnd = priorTurns.length - item.index;
    const withinWindow = distanceFromEnd <= recentKeepCount;
    const highRelevanceOlder =
      !withinWindow &&
      (item.isCritical || item.lexicalMatchScore >= 0.34);

    if (!withinWindow && !highRelevanceOlder) {
      droppedTurns.push(item.turn);
      removedRedundantTurns++;
      continue;
    }

    // In aggressive/emergency mode or on large older assistant outputs, compact long text cleanly
    const workingTurn = cloneTurnSafe(item.turn);
    const shouldCompactOld =
      (!item.isRecentImmediate && item.tokens > oldTurnTokenCap) ||
      (stage === 'aggressive' && item.tokens > oldTurnTokenCap * 1.6) ||
      (stage === 'emergency' && item.tokens > oldTurnTokenCap * 1.2);

    if (shouldCompactOld) {
      let modified = false;
      workingTurn.parts = (workingTurn.parts ?? []).map((p) => {
        if (typeof p.text === 'string') {
          const pTok = estimator.estimateTextTokens(p.text);
          const cap = item.isCritical ? Math.max(oldTurnTokenCap, 340) : oldTurnTokenCap;
          if (pTok > cap) {
            modified = true;
            return { ...p, text: compactTextAtSentenceBoundary(p.text, cap, estimator) };
          }
        }
        if (p.inlineData?.data && !item.isRecentImmediate && stage !== 'none') {
          const kb = Math.round(((p.inlineData.data.length * 3) / 4) / 1024);
          modified = true;
          return {
            text: `[Prior inline attachment (${p.inlineData.mimeType || 'binary'}, ~${kb} KB) summarized for token budget]`,
          };
        }
        return p;
      });
      if (modified) compactedTurnCount++;
    }

    candidateKept.push({
      ...item,
      turn: workingTurn,
      tokens: estimator.estimateContentTurnTokens(workingTurn),
    });
  }

  // Pass 3: Enforce historyTokenBudget by dropping lowest-relevance turns first (never recent/critical unless forced)
  let totalHistoryTokens = candidateKept.reduce((acc, c) => acc + c.tokens, 0);
  const droppedIndices = new Set<number>();
  let droppedCriticalContext = false;

  if (totalHistoryTokens > Math.max(0, input.historyTokenBudget)) {
    const evictionOrder = [...candidateKept].sort((a, b) => a.relevanceScore - b.relevanceScore);
    for (const victim of evictionOrder) {
      if (totalHistoryTokens <= input.historyTokenBudget) break;
      droppedIndices.add(victim.index);
      droppedTurns.push(victim.turn);
      totalHistoryTokens -= victim.tokens;
      removedRedundantTurns++;
      if (victim.isCritical) {
        droppedCriticalContext = true;
      }
    }
  }

  const keptHistory = candidateKept
    .filter((c) => !droppedIndices.has(c.index))
    .sort((a, b) => a.index - b.index)
    .map((c) => c.turn);

  // Extract constraints + rolling narrative summary from omitted historical turns
  const preservedLines = extractCriticalConstraintsFromTurns(
    droppedTurns,
    stage === 'emergency' ? 4 : 8
  );
  const rollingSummary = buildRollingSummaryFromTurns(
    droppedTurns,
    stage === 'emergency' ? 4 : input.mode === 'economy' ? 5 : 8
  );
  const criticalContextSummary = rollingSummary ?? (preservedLines.length > 0 ? preservedLines.join('\n') : null);
  if (criticalContextSummary) {
    // Critical constraints and rolling context were salvaged into the pinned summary
    droppedCriticalContext = false;
  }

  // Pass 4: Verify active latest user turn fits within activePromptTokenBudget
  const activeTurn = cloneTurnSafe(activeTurnRaw);
  let activeTurnCompacted = false;
  let activeTokens = estimator.estimateContentTurnTokens(activeTurn);

  if (activeTokens > Math.max(128, input.activePromptTokenBudget)) {
    activeTurnCompacted = true;
    const textParts = (activeTurn.parts ?? []).filter((p) => typeof p.text === 'string');
    const inlineParts = (activeTurn.parts ?? []).filter((p) => Boolean(p.inlineData?.data));
    const maxInline = stage === 'emergency' ? 1 : stage === 'aggressive' ? 2 : 4;
    let keptInline = 0;

    // Reserve budget for kept inline attachments first
    let inlineTokenEstimate = 0;
    const processedParts: Part[] = [];
    for (const rawPart of activeTurn.parts ?? []) {
      if (rawPart.inlineData?.data) {
        const bytes = Math.round((rawPart.inlineData.data.length * 3) / 4);
        const est = estimator.estimateInlineDataTokens(rawPart.inlineData.mimeType, bytes);
        if (
          keptInline < maxInline &&
          inlineTokenEstimate + est < input.activePromptTokenBudget * 0.6
        ) {
          keptInline++;
          inlineTokenEstimate += est;
          processedParts.push(rawPart);
        } else {
          processedParts.push({
            text: `[Attached file (${rawPart.inlineData.mimeType || 'binary'}, ~${Math.round(bytes / 1024)} KB) omitted because it exceeded the model context budget]`,
          });
          warnings.push('One or more large binary attachments were omitted to fit the model context window.');
        }
      } else {
        processedParts.push(rawPart);
      }
    }

    const remainingTextBudget = Math.max(
      128,
      input.activePromptTokenBudget - inlineTokenEstimate - 16
    );
    const perTextBudget = Math.max(
      96,
      Math.floor(remainingTextBudget / Math.max(1, textParts.length))
    );

    activeTurn.parts = processedParts.map((p) => {
      if (typeof p.text === 'string' && estimator.estimateTextTokens(p.text) > perTextBudget) {
        return {
          ...p,
          text: compactTextAtSentenceBoundary(p.text, perTextBudget, estimator),
        };
      }
      return p;
    });
    if (inlineParts.length > keptInline || textParts.length > 0) {
      warnings.push(
        'The current prompt/attachment exceeded the active model context budget and was safely compacted preserving key opening and closing sections.'
      );
    }
    compactedTurnCount++;
    activeTokens = estimator.estimateContentTurnTokens(activeTurn);
  }

  const finalContents = ensureValidTurnAlternation([...keptHistory, activeTurn]);
  const optimizedTokens = estimator.estimateContentsTokens(finalContents);

  return {
    contents: finalContents,
    originalTurnCount: originalContents.length,
    retainedTurnCount: finalContents.length,
    removedRedundantTurns,
    compactedTurnCount,
    preservedCriticalConstraintsCount: preservedLines.length,
    criticalContextSummary,
    baselineTokens,
    optimizedTokens,
    tokensSaved: Math.max(0, baselineTokens - optimizedTokens),
    compactionStage: stage,
    droppedCriticalContext,
    activeTurnCompacted,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// RAG Context Budget Optimizer
// ---------------------------------------------------------------------------

export function optimizeRagContextForBudget(params: {
  ragResult: RagQueryResult | null | undefined;
  classification: RequestClassification;
  ragTokenBudget: number;
  estimator?: TokenEstimator;
}): RagBudgetResult {
  const estimator = params.estimator ?? defaultTokenEstimator;
  const rag = params.ragResult;

  if (!rag || !Array.isArray(rag.results) || rag.results.length === 0) {
    const shouldEmitAbstentionNotice =
      Boolean(
        rag &&
          params.classification.shouldRetrieveRag &&
          rag.totalDocumentsScanned > 0 &&
          rag.lowConfidenceAbstention &&
          rag.missingCoverageNotice
      );
    const abstentionBlock = shouldEmitAbstentionNotice
      ? `### KNOWLEDGE BASE GROUNDING NOTICE\n${rag!.missingCoverageNotice}`
      : '';
    return {
      formattedPromptBlock: abstentionBlock,
      citations: [],
      originalChunkCount: 0,
      retainedChunkCount: 0,
      deduplicatedChunkCount: 0,
      baselineTokens: 0,
      optimizedTokens: abstentionBlock ? estimator.estimateTextTokens(abstentionBlock) : 0,
      tokensSaved: 0,
      skippedForEfficiency: !params.classification.shouldRetrieveRag,
      skipReason: !params.classification.shouldRetrieveRag
        ? 'Simple non-workspace query requires no RAG context injection'
        : undefined,
    };
  }

  const baselineFormatted = formatRagContextForPrompt(rag);
  const baselineTokens = estimator.estimateTextTokens(baselineFormatted);

  if (!params.classification.shouldRetrieveRag) {
    // Safety valve: if the caller still passed a very high-relevance RAG match (>= 0.55), keep top 1!
    const topScore = rag.results[0]?.combinedScore ?? 0;
    if (topScore < 0.55) {
      return {
        formattedPromptBlock: '',
        citations: [],
        originalChunkCount: rag.results.length,
        retainedChunkCount: 0,
        deduplicatedChunkCount: 0,
        baselineTokens,
        optimizedTokens: 0,
        tokensSaved: baselineTokens,
        skippedForEfficiency: true,
        skipReason: 'Low-relevance RAG hits skipped in Economy mode to avoid prompt bloat',
      };
    }
  }

  if (params.ragTokenBudget < 60) {
    return {
      formattedPromptBlock: '',
      citations: [],
      originalChunkCount: rag.results.length,
      retainedChunkCount: 0,
      deduplicatedChunkCount: 0,
      baselineTokens,
      optimizedTokens: 0,
      tokensSaved: baselineTokens,
      skippedForEfficiency: true,
      skipReason: 'Insufficient token budget for RAG excerpts after prioritizing essential prompt context',
    };
  }

  // Deduplicate overlapping chunks sharing identical document+heading or very high excerpt similarity
  const deduped: RagRetrievedChunk[] = [];
  const seenDocHeadings = new Set<string>();
  const seenExcerptSets: Set<string>[] = [];
  let deduplicatedChunkCount = 0;

  for (const chunk of rag.results) {
    if (deduped.length >= params.classification.ragChunkLimit) break;
    const key = `${chunk.documentId}::${chunk.heading.toLowerCase().trim()}`;
    const exSet = tokenSet(chunk.excerpt);
    const overlapsExisting =
      seenDocHeadings.has(key) ||
      (exSet.size >= 8 && seenExcerptSets.some((prev) => jaccardSimilarity(prev, exSet) >= 0.72));

    if (overlapsExisting) {
      deduplicatedChunkCount++;
      continue;
    }
    seenDocHeadings.add(key);
    if (exSet.size >= 8) seenExcerptSets.push(exSet);
    deduped.push(chunk);
  }

  // Fit highest-ranked chunks into ragTokenBudget, trimming excerpts cleanly at sentence/word boundaries
  const header =
    '### RETRIEVED KNOWLEDGE CONTEXT (RAG)\nCite `[ref]` codes for documented facts. Separate Documented Facts from Assumptions & Recommendations.';
  let usedTokens = estimator.estimateTextTokens(header);
  const keptChunks: RagRetrievedChunk[] = [];
  const formattedLines: string[] = [header];

  const maxExcerptCharsByMode =
    params.classification.mode === 'economy'
      ? 210
      : params.classification.mode === 'balanced'
        ? 300
        : 380;

  for (const chunk of deduped) {
    const remaining = params.ragTokenBudget - usedTokens;
    if (remaining < 45) break;

    const metaPrefix = `- [${chunk.referenceCode}] ${chunk.documentTitle} (${chunk.platform.toUpperCase()} · ${chunk.module} · ${chunk.versionLabel}${chunk.status !== 'active' ? ` · ${chunk.status.toUpperCase()}` : ''} · ${Math.round(chunk.combinedScore * 100)}%): `;
    const metaTokens = estimator.estimateTextTokens(metaPrefix);
    const availExcerptTokens = remaining - metaTokens - 4;
    if (availExcerptTokens < 18) break;

    let excerpt = chunk.excerpt.replace(/\s+/g, ' ').trim();
    if (excerpt.length > maxExcerptCharsByMode) {
      const cut = excerpt.lastIndexOf(' ', maxExcerptCharsByMode);
      excerpt = `${excerpt.slice(0, cut > 100 ? cut : maxExcerptCharsByMode).trimEnd()}…`;
    }
    if (estimator.estimateTextTokens(excerpt) > availExcerptTokens) {
      excerpt = compactTextAtSentenceBoundary(excerpt, availExcerptTokens, estimator);
    }

    const line = `${metaPrefix}${excerpt}`;
    const lineTokens = estimator.estimateTextTokens(line);
    if (usedTokens + lineTokens > params.ragTokenBudget && keptChunks.length > 0) {
      break;
    }

    formattedLines.push(line);
    usedTokens += lineTokens;
    keptChunks.push(chunk);
  }

  if (keptChunks.length === 0) {
    return {
      formattedPromptBlock: '',
      citations: [],
      originalChunkCount: rag.results.length,
      retainedChunkCount: 0,
      deduplicatedChunkCount,
      baselineTokens,
      optimizedTokens: 0,
      tokensSaved: baselineTokens,
      skippedForEfficiency: true,
      skipReason: 'RAG chunks exceeded tight remaining context window',
    };
  }

  const keptOutdated = keptChunks.filter((c) => c.status === 'outdated');
  if (keptOutdated.length > 0 && rag.outdatedWarnings.length > 0) {
    const notice = `Outdated source notice: ${rag.outdatedWarnings[0]}`;
    if (usedTokens + estimator.estimateTextTokens(notice) <= params.ragTokenBudget + 30) {
      formattedLines.push(notice);
    }
  }
  if (rag.lowConfidenceAbstention && rag.missingCoverageNotice) {
    const gapNotice = `Confidence notice: ${rag.missingCoverageNotice}`;
    if (usedTokens + estimator.estimateTextTokens(gapNotice) <= params.ragTokenBudget + 35) {
      formattedLines.push(gapNotice);
    }
  }

  const formattedPromptBlock = formattedLines.join('\n');
  const optimizedTokens = estimator.estimateTextTokens(formattedPromptBlock);
  const filteredResult: RagQueryResult = { ...rag, results: keptChunks };

  return {
    formattedPromptBlock,
    citations: toChatSourceCitations(filteredResult),
    originalChunkCount: rag.results.length,
    retainedChunkCount: keptChunks.length,
    deduplicatedChunkCount,
    baselineTokens,
    optimizedTokens,
    tokensSaved: Math.max(0, baselineTokens - optimizedTokens),
    skippedForEfficiency: false,
  };
}

// ---------------------------------------------------------------------------
// Incomplete / Truncated Response Detector
// ---------------------------------------------------------------------------

export interface IncompleteResponseCheck {
  isIncomplete: boolean;
  reason: 'max_tokens' | 'unclosed_code_fence' | 'mid_sentence' | null;
  detail: string | null;
}

const DANGLING_CONNECTOR_RE =
  /\b(and|or|but|because|therefore|however|including|such as|with|for|to|of|in|on|the|a|an|that|which|when|where|if|then|while|whereas|step \d+:?)$/i;

/**
 * Checks whether a model response was truncated (either by provider `MAX_TOKENS` finishReason
 * or by mid-sentence / unclosed code-fence interruption).
 */
export function detectIncompleteResponse(
  text: string,
  finishReason?: string
): IncompleteResponseCheck {
  const normalizedReason = (finishReason || '').toUpperCase().trim();
  if (normalizedReason === 'MAX_TOKENS' || normalizedReason === 'LENGTH') {
    return {
      isIncomplete: true,
      reason: 'max_tokens',
      detail: 'The model reached its output token ceiling before finishing the response.',
    };
  }

  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length < 40) {
    return { isIncomplete: false, reason: null, detail: null };
  }

  const fenceMatches = trimmed.match(/(^|\n)[ \t]*```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    return {
      isIncomplete: true,
      reason: 'unclosed_code_fence',
      detail: 'Response ended inside an unclosed code block.',
    };
  }

  const lastLine = trimmed.split('\n').pop()?.trim() ?? '';
  // Skip complete markdown tables, horizontal rules, headings, or sentences ending cleanly
  if (
    !lastLine ||
    /[.!?`)"'\]}|*»—]$/.test(lastLine) ||
    /^#{1,6}\s/.test(lastLine) ||
    /^\|.*\|$/.test(lastLine) ||
    /^[-*_]{3,}$/.test(lastLine)
  ) {
    return { isIncomplete: false, reason: null, detail: null };
  }

  if (DANGLING_CONNECTOR_RE.test(lastLine) || /[,;:(]$/.test(lastLine)) {
    return {
      isIncomplete: true,
      reason: 'mid_sentence',
      detail: 'Response appears to terminate mid-sentence on a dangling clause.',
    };
  }

  return { isIncomplete: false, reason: null, detail: null };
}
