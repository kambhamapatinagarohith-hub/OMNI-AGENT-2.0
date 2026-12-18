import {
  computeFinancial,
  computeStatistics,
  evaluateExpression,
  fractionDecimalConvert,
  percentageCalculation,
  ratioAndProportion,
  solveLinearOrQuadratic,
  type VerifiedMathOutput,
} from './calculator.ts';

/**
 * OPMIE — Omni Personality & Mathematical Intelligence Engine.
 *
 * Part 1: Context-aware adaptive personality & communication style (per-user preference +
 *         real-time prompt context sensing, automatically suppressing humor/emoji in
 *         formal, incident, security, audit, or compliance contexts).
 * Part 2: Deterministic, zero-fabrication mathematical tool routing with step-by-step
 *         working and independent self-verification checks.
 */

export type CommunicationTone = 'auto' | 'professional' | 'casual' | 'analytical' | 'empathetic';

export interface UserPersonalityPreference {
  tone: CommunicationTone;
  allowHumor: boolean;
  allowEmoji: boolean;
  updatedAt?: string;
}

export const DEFAULT_PERSONALITY_PREFERENCE: UserPersonalityPreference = {
  tone: 'auto',
  allowHumor: false,
  allowEmoji: false,
};

const VALID_TONES: CommunicationTone[] = [
  'auto',
  'professional',
  'casual',
  'analytical',
  'empathetic',
];

export function sanitizePersonalityPreference(raw: unknown): UserPersonalityPreference | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<UserPersonalityPreference>;
  const tone: CommunicationTone =
    typeof obj.tone === 'string' && VALID_TONES.includes(obj.tone as CommunicationTone)
      ? (obj.tone as CommunicationTone)
      : 'auto';
  return {
    tone,
    allowHumor: typeof obj.allowHumor === 'boolean' ? obj.allowHumor : false,
    allowEmoji: typeof obj.allowEmoji === 'boolean' ? obj.allowEmoji : false,
    ...(typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? { updatedAt: obj.updatedAt.trim().slice(0, 40) }
      : {}),
  };
}

export interface ToneAnalysisResult {
  resolvedTone: Exclude<CommunicationTone, 'auto'>;
  contextCategory: 'formal_critical' | 'analytical_technical' | 'empathetic_support' | 'casual_social' | 'standard_work';
  allowHumorNow: boolean;
  allowEmojiNow: boolean;
  suppressedForSeriousContext: boolean;
  mathIntentDetected: boolean;
}

const SERIOUS_FORMAL_RE =
  /\b(p1|sev1|sev2|outage|incident|root cause|rca\b|audit|sox|gdpr|hipaa|compliance|security breach|vulnerability|termination|layoff|legal|litigation|executive board|cab approval|post[- ]?mortem|payroll error|production down)\b/i;

const FRUSTRATED_EMPATHETIC_RE =
  /\b(frustrated|stuck|stressed|overwhelmed|urgent help|panic|worried|confused|lost|failing again|nothing works|burnout|sorry to bother|exhausted)\b/i;

const CASUAL_PLAYFUL_RE =
  /\b(hey+|hi+|hello|yo\b|what's up|how are you|lol|haha|joke|fun fact|cheer me up|chatting|casual|friendly|awesome|cool thanks|brainstorm fun)\b/i;

const ANALYTICAL_RE =
  /\b(architecture|algorithm|compare|benchmark|calculate|equation|variance|npv|cagr|roi|sql|apex|abap|odata|xslt|debug|trace|schema|matrix|proof|derive|statistics)\b/i;

const MATH_INTENT_RE =
  /(\d+\s*[-+*/^×÷%]\s*\d+)|(\b(calculate|compute|solve|what is \d|percent|percentage|ratio|proportion|fraction|decimal|quadratic|linear equation|mean|median|mode|standard deviation|stdev|variance|percentile|compound interest|simple interest|loan payment|pmt|npv|net present value|roi|cagr|gross margin|markup|sqrt|logarithm)\b)/i;

export function detectMathematicalIntent(prompt: string): boolean {
  const s = String(prompt ?? '').trim();
  if (s.length < 3) return false;
  return MATH_INTENT_RE.test(s);
}

/**
 * Resolves the active response tone & optional humor/emoji policy based on
 * the user's saved preference AND the real-time seriousness of the prompt.
 */
export function analyzeConversationalTone(
  prompt: string,
  preference?: UserPersonalityPreference | null
): ToneAnalysisResult {
  const text = String(prompt ?? '').trim();
  const pref = preference ?? DEFAULT_PERSONALITY_PREFERENCE;
  const mathIntentDetected = detectMathematicalIntent(text);

  const isSerious = SERIOUS_FORMAL_RE.test(text);
  const isEmpathetic = FRUSTRATED_EMPATHETIC_RE.test(text);
  const isAnalytical = ANALYTICAL_RE.test(text) || mathIntentDetected;
  const isCasual = !isSerious && !isAnalytical && CASUAL_PLAYFUL_RE.test(text);

  let contextCategory: ToneAnalysisResult['contextCategory'] = 'standard_work';
  if (isSerious) contextCategory = 'formal_critical';
  else if (isEmpathetic) contextCategory = 'empathetic_support';
  else if (isAnalytical) contextCategory = 'analytical_technical';
  else if (isCasual) contextCategory = 'casual_social';

  let resolvedTone: Exclude<CommunicationTone, 'auto'>;
  if (pref.tone === 'auto') {
    if (isSerious) resolvedTone = 'professional';
    else if (isEmpathetic) resolvedTone = 'empathetic';
    else if (isAnalytical) resolvedTone = 'analytical';
    else if (isCasual) resolvedTone = 'casual';
    else resolvedTone = 'professional';
  } else if (isSerious && pref.tone === 'casual') {
    // Safety override: never respond jokingly to a P1 outage, audit, or security breach
    resolvedTone = 'professional';
  } else {
    resolvedTone = pref.tone;
  }

  const userExplicitlyAskedForJoke = /\b(tell me a joke|make me laugh|be funny|with humor|lighthearted)\b/i.test(text);
  const playfulSignal = /\b(lol|haha|hehe|fun fact|cheer me up|brainstorm fun)\b/i.test(text);
  const suppressedForSeriousContext = isSerious && (pref.allowHumor || pref.allowEmoji || pref.tone === 'casual');

  const allowHumorNow =
    !isSerious &&
    !isEmpathetic &&
    (userExplicitlyAskedForJoke ||
      (isCasual && pref.tone === 'auto' && playfulSignal) ||
      (pref.allowHumor && (isCasual || resolvedTone === 'casual')));

  const allowEmojiNow =
    !isSerious &&
    !isAnalytical &&
    (pref.allowEmoji || (isCasual && (playfulSignal || /[\u{1F300}-\u{1FAFF}]/u.test(text))));

  return {
    resolvedTone,
    contextCategory,
    allowHumorNow,
    allowEmojiNow,
    suppressedForSeriousContext,
    mathIntentDetected,
  };
}

/**
 * Generates a concise OPMIE personality & mathematical-accuracy directive suitable
 * for ITMS deduplication (adds minimal tokens while maintaining clear persona control).
 */
export function buildPersonalityDirective(analysis: ToneAnalysisResult): string {
  const toneRules: Record<Exclude<CommunicationTone, 'auto'>, string> = {
    professional: 'Tone: crisp, confident, calm, and executive-ready.',
    casual: 'Tone: warm, approachable, conversational, and clear without fluff.',
    analytical: 'Tone: precise, structured, evidence-first, and objective.',
    empathetic: 'Tone: calm, supportive, reassuring, and immediately actionable.',
  };

  const parts: string[] = [toneRules[analysis.resolvedTone]];

  if (analysis.allowHumorNow) {
    parts.push('Light, tasteful wit is welcome if natural—never at the expense of clarity.');
  } else {
    parts.push('Keep delivery straightforward without jokes.');
  }

  if (analysis.allowEmojiNow) {
    parts.push('At most 1–2 tasteful emojis when helpful.');
  } else {
    parts.push('Avoid emojis.');
  }

  if (analysis.mathIntentDetected) {
    parts.push(
      'MATH ACCURACY RULE: Never guess numeric results. Use `calculate` or `math_solve` for arithmetic, percentages, ratios, fractions, equations, statistics, or financial math; show concise steps and confirm the verified result.'
    );
  }

  return `OPMIE STYLE: ${parts.join(' ')}`;
}

// -------------------- Unified Verified Math Tool Dispatcher --------------------

export interface MathSolveToolArgs {
  category:
    | 'expression'
    | 'percentage'
    | 'ratio'
    | 'fraction'
    | 'algebra'
    | 'statistics'
    | 'financial';
  expression?: string;
  mode?: string;
  a?: number;
  b?: number;
  c?: number;
  targetA?: number;
  targetB?: number;
  numerator?: number;
  denominator?: number;
  decimal?: number;
  values?: number[];
  sample?: boolean;
  percentile?: number;
  principal?: number;
  annualRatePct?: number;
  years?: number;
  compoundsPerYear?: number;
  cashFlows?: number[];
  cost?: number;
  gainOrRevenue?: number;
  beginValue?: number;
  endValue?: number;
}

export function executeVerifiedMathTool(args: MathSolveToolArgs): VerifiedMathOutput {
  switch (args.category) {
    case 'expression': {
      const expr = String(args.expression ?? '');
      const res = evaluateExpression(expr);
      return {
        operation: 'expression',
        result: res.result,
        formatted: res.formatted,
        steps: [`Evaluated "${res.expression}" using deterministic parser = ${res.result}`],
        verified: Number.isFinite(res.result),
        verificationNote: 'Computed via recursive-descent safe arithmetic parser.',
      };
    }
    case 'percentage': {
      const mode = (args.mode ?? 'percent_of') as
        | 'percent_of'
        | 'what_percent'
        | 'percent_change'
        | 'increase_by'
        | 'decrease_by';
      return percentageCalculation({
        mode,
        a: Number(args.a),
        b: Number(args.b),
      });
    }
    case 'ratio':
      return ratioAndProportion({
        a: Number(args.a),
        b: Number(args.b),
        targetA: args.targetA !== undefined ? Number(args.targetA) : undefined,
        targetB: args.targetB !== undefined ? Number(args.targetB) : undefined,
      });
    case 'fraction':
      return fractionDecimalConvert({
        numerator: args.numerator !== undefined ? Number(args.numerator) : undefined,
        denominator: args.denominator !== undefined ? Number(args.denominator) : undefined,
        decimal: args.decimal !== undefined ? Number(args.decimal) : undefined,
      });
    case 'algebra':
      return solveLinearOrQuadratic({
        a: args.a !== undefined ? Number(args.a) : 0,
        b: Number(args.b),
        c: Number(args.c),
      });
    case 'statistics':
      return computeStatistics(Array.isArray(args.values) ? args.values.map(Number) : [], {
        sample: args.sample,
        percentile: args.percentile !== undefined ? Number(args.percentile) : undefined,
      });
    case 'financial': {
      const mode = (args.mode ?? 'compound_interest') as
        | 'compound_interest'
        | 'simple_interest'
        | 'pmt'
        | 'npv'
        | 'roi'
        | 'cagr'
        | 'margin';
      return computeFinancial({
        mode,
        principal: args.principal !== undefined ? Number(args.principal) : undefined,
        annualRatePct: args.annualRatePct !== undefined ? Number(args.annualRatePct) : undefined,
        years: args.years !== undefined ? Number(args.years) : undefined,
        compoundsPerYear: args.compoundsPerYear !== undefined ? Number(args.compoundsPerYear) : undefined,
        cashFlows: Array.isArray(args.cashFlows) ? args.cashFlows.map(Number) : undefined,
        cost: args.cost !== undefined ? Number(args.cost) : undefined,
        gainOrRevenue: args.gainOrRevenue !== undefined ? Number(args.gainOrRevenue) : undefined,
        beginValue: args.beginValue !== undefined ? Number(args.beginValue) : undefined,
        endValue: args.endValue !== undefined ? Number(args.endValue) : undefined,
      });
    }
    default:
      throw new Error(`Unsupported math category "${String(args.category)}".`);
  }
}
