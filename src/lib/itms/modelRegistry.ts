import type { Content, Part } from '@google/genai';
import type { ModelProfile, ProviderTokenUsage, TokenEstimator } from './types.ts';

/**
 * Default built-in model profiles.
 * Future providers (OpenAI, Anthropic, Mistral, local vLLM, etc.) can register profiles
 * dynamically via `registerModelProfile()` without modifying ITMS core logic.
 */
const DEFAULT_MODEL_PROFILES: ModelProfile[] = [
  {
    id: 'gemini-4-hydrogen',
    provider: 'google-genai',
    displayName: 'Gemini 4 Hydrogen',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 1_024,
    // Per @google/genai guidance, thinking shares maxOutputTokens on Gemini 4 models;
    // drive desired response size via adaptive system instructions + thinkingLevel so output never truncates mid-sentence.
    enforceApiMaxOutputTokens: false,
  },
  {
    id: 'gemini-helium',
    provider: 'google-genai',
    displayName: 'Gemini Helium',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 1_024,
    enforceApiMaxOutputTokens: false,
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'google-genai',
    displayName: 'Gemini 3.5 Flash Lite',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['MINIMAL', 'LOW'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 768,
    enforceApiMaxOutputTokens: false,
  },
  {
    id: 'gemini-4-neon',
    provider: 'google-genai',
    displayName: 'Gemini 4 Neon',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 1_536,
    enforceApiMaxOutputTokens: false,
  },
  {
    id: 'gemini-4-carbon',
    provider: 'google-genai',
    displayName: 'Gemini 4 Carbon',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 2_048,
    enforceApiMaxOutputTokens: false,
  },
  {
    id: 'gemini-4-argon',
    provider: 'google-genai',
    displayName: 'Gemini 4 Argon',
    contextWindowTokens: 1_048_576,
    maxInputTokens: 1_048_576,
    maxOutputTokens: 65_536,
    supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH'],
    thinkingSharesOutputBudget: true,
    safetyMarginRatio: 0.08,
    minReservedOutputTokens: 1_024,
    enforceApiMaxOutputTokens: false,
  },
];

const FALLBACK_MODEL_PROFILE: ModelProfile = {
  id: 'generic-llm',
  provider: 'unknown',
  displayName: 'Generic Model',
  contextWindowTokens: 128_000,
  maxInputTokens: 128_000,
  maxOutputTokens: 8_192,
  supportedThinkingLevels: [],
  thinkingSharesOutputBudget: false,
  safetyMarginRatio: 0.1,
  minReservedOutputTokens: 512,
  enforceApiMaxOutputTokens: true,
};

const modelRegistry = new Map<string, ModelProfile>();
for (const profile of DEFAULT_MODEL_PROFILES) {
  modelRegistry.set(profile.id, { ...profile });
}

export function registerModelProfile(profile: ModelProfile): void {
  if (!profile || typeof profile.id !== 'string' || !profile.id.trim()) {
    throw new Error('Model profile requires a non-empty id.');
  }
  const normalized: ModelProfile = {
    ...profile,
    id: profile.id.trim(),
    contextWindowTokens: Math.max(1_024, Math.round(profile.contextWindowTokens)),
    maxInputTokens: Math.max(
      1_024,
      Math.min(Math.round(profile.contextWindowTokens), Math.round(profile.maxInputTokens || profile.contextWindowTokens))
    ),
    maxOutputTokens: Math.max(128, Math.round(profile.maxOutputTokens)),
    safetyMarginRatio: Math.max(0.02, Math.min(0.25, Number(profile.safetyMarginRatio) || 0.08)),
    minReservedOutputTokens: Math.max(
      128,
      Math.min(Math.round(profile.maxOutputTokens), Math.round(profile.minReservedOutputTokens || 512))
    ),
    supportedThinkingLevels: Array.isArray(profile.supportedThinkingLevels)
      ? [...profile.supportedThinkingLevels]
      : [],
  };
  modelRegistry.set(normalized.id, normalized);
}

export function unregisterModelProfile(modelId: string): boolean {
  if (DEFAULT_MODEL_PROFILES.some((p) => p.id === modelId)) {
    return false;
  }
  return modelRegistry.delete(modelId);
}

export function getModelProfile(modelId: string, override?: Partial<ModelProfile>): ModelProfile {
  const normalizedId = modelId === 'gemini-3.1-flash-lite' ? 'gemini-3.5-flash-lite' : modelId;
  const base = modelRegistry.get(normalizedId) ?? {
    ...FALLBACK_MODEL_PROFILE,
    id: normalizedId || FALLBACK_MODEL_PROFILE.id,
  };
  if (!override) return { ...base };
  const contextWindowTokens = Math.max(
    1_024,
    Math.round(override.contextWindowTokens ?? base.contextWindowTokens)
  );
  const maxOutputTokens = Math.max(128, Math.round(override.maxOutputTokens ?? base.maxOutputTokens));
  return {
    ...base,
    ...override,
    contextWindowTokens,
    maxInputTokens: Math.max(
      1_024,
      Math.min(contextWindowTokens, Math.round(override.maxInputTokens ?? contextWindowTokens))
    ),
    maxOutputTokens,
    minReservedOutputTokens: Math.max(
      128,
      Math.min(maxOutputTokens, Math.round(override.minReservedOutputTokens ?? base.minReservedOutputTokens))
    ),
  };
}

export function listModelProfiles(): ModelProfile[] {
  return [...modelRegistry.values()].map((p) => ({ ...p }));
}

/**
 * Structural content-aware token estimator.
 * More accurate than naive `chars / 4` because it accounts for:
 * - Code / JSON / XML / Markdown punctuation density (~2.7–3.2 chars/token)
 * - CJK / non-ASCII multibyte scripts (~1.2–1.6 chars/token)
 * - Standard English prose (~3.9–4.2 chars/token)
 * - Numeric sequences & identifiers
 * - Multimodal inline binary attachments (images, PDFs, audio)
 */
export function estimateTextTokens(text: string): number {
  if (!text || typeof text !== 'string') return 0;
  const len = text.length;
  if (len === 0) return 0;

  let nonAsciiCount = 0;
  let codeSymbolCount = 0;
  let whitespaceCount = 0;
  let digitCount = 0;

  for (let i = 0; i < len; i++) {
    const ch = text.charCodeAt(i);
    if (ch > 127) {
      nonAsciiCount++;
    } else if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
      whitespaceCount++;
    } else if (ch >= 48 && ch <= 57) {
      digitCount++;
    } else if (
      (ch >= 33 && ch <= 47) ||
      (ch >= 58 && ch <= 64) ||
      (ch >= 91 && ch <= 96) ||
      (ch >= 123 && ch <= 126)
    ) {
      codeSymbolCount++;
    }
  }

  const alphaCount = Math.max(0, len - nonAsciiCount - codeSymbolCount - whitespaceCount - digitCount);
  // Weighted BPE approximation (calibrated conservatively upward to prevent underestimation)
  const rawTokens =
    alphaCount / 4.05 +
    whitespaceCount / 6.0 +
    codeSymbolCount / 2.2 +
    digitCount / 2.6 +
    nonAsciiCount / 1.5;

  // Floor against word count for very short prompts
  const wordMatches = text.trim() ? text.trim().split(/\s+/).length : 0;
  const wordFloor = wordMatches > 0 ? wordMatches * 1.15 : 0;

  return Math.max(1, Math.ceil(Math.max(rawTokens, wordFloor)));
}

export function estimateInlineDataTokens(mimeType: string | undefined, approxBytes: number): number {
  const mime = (mimeType || '').toLowerCase();
  const safeBytes = Math.max(0, Number.isFinite(approxBytes) ? approxBytes : 0);

  if (mime.startsWith('image/')) {
    // Gemini image tokenization: ~258 tokens standard tile up to ~1,120 tokens high-res
    if (safeBytes < 80_000) return 260;
    if (safeBytes < 400_000) return 520;
    return Math.min(1_560, 520 + Math.ceil((safeBytes - 400_000) / 350_000) * 260);
  }
  if (mime === 'application/pdf') {
    // Approx ~258 tokens per PDF page (~45 KB/page average conservative heuristic)
    const estPages = Math.max(1, Math.ceil(safeBytes / 45_000));
    return Math.min(80_000, estPages * 290);
  }
  if (mime.startsWith('audio/')) {
    // ~32 tokens per second (~16 KB/sec compressed audio heuristic)
    const estSeconds = Math.max(1, Math.ceil(safeBytes / 16_000));
    return Math.min(60_000, estSeconds * 32);
  }
  if (mime.startsWith('video/')) {
    const estSeconds = Math.max(1, Math.ceil(safeBytes / 180_000));
    return Math.min(120_000, estSeconds * 265);
  }
  // Plain text / fallback binary encoding estimate
  return Math.max(64, Math.min(60_000, Math.ceil(safeBytes / 8)));
}

const PER_TURN_FRAMING_TOKENS = 6;
const PER_TOOL_PART_FRAMING_TOKENS = 12;

export function estimatePartTokens(part: Part | null | undefined): number {
  if (!part || typeof part !== 'object') return 0;
  let total = 0;

  if (typeof part.text === 'string' && part.text.length > 0) {
    total += estimateTextTokens(part.text);
  }
  if (part.inlineData?.data) {
    const approxBytes = Math.round((part.inlineData.data.length * 3) / 4);
    total += estimateInlineDataTokens(part.inlineData.mimeType, approxBytes);
  }
  if (part.functionCall) {
    total += PER_TOOL_PART_FRAMING_TOKENS;
    total += estimateTextTokens(part.functionCall.name || '');
    try {
      total += estimateTextTokens(JSON.stringify(part.functionCall.args ?? {}));
    } catch {
      total += 32;
    }
  }
  if (part.functionResponse) {
    total += PER_TOOL_PART_FRAMING_TOKENS;
    total += estimateTextTokens(part.functionResponse.name || '');
    try {
      total += estimateTextTokens(JSON.stringify(part.functionResponse.response ?? {}));
    } catch {
      total += 64;
    }
  }
  return total;
}

export const defaultTokenEstimator: TokenEstimator = {
  name: 'structural-bpe-heuristic-v1',
  estimateTextTokens,
  estimateInlineDataTokens,
  estimateContentTurnTokens(turn: Content): number {
    if (!turn || !Array.isArray(turn.parts) || turn.parts.length === 0) {
      return PER_TURN_FRAMING_TOKENS;
    }
    let tokens = PER_TURN_FRAMING_TOKENS;
    for (const part of turn.parts) {
      tokens += estimatePartTokens(part);
    }
    return tokens;
  },
  estimateContentsTokens(contents: Content[]): number {
    if (!Array.isArray(contents) || contents.length === 0) return 0;
    let total = 0;
    for (const turn of contents) {
      total += this.estimateContentTurnTokens(turn);
    }
    return total;
  },
};

/**
 * Extracts normalized provider-reported token usage from Gemini `usageMetadata`
 * (or compatible OpenAI/Anthropic shapes for future provider integrations).
 * Returns null if the provider did not report usage — never fabricates actual counts!
 */
export function extractProviderTokenUsage(
  rawUsage: unknown,
  finishReason?: string
): ProviderTokenUsage | null {
  if (!rawUsage || typeof rawUsage !== 'object') return null;
  const u = rawUsage as Record<string, unknown>;

  const numOrUndef = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;

  // Gemini @google/genai usageMetadata keys, with fallbacks for OpenAI / Anthropic shapes
  const promptTokens =
    numOrUndef(u.promptTokenCount) ??
    numOrUndef(u.prompt_tokens) ??
    numOrUndef(u.input_tokens);

  const candidateTokens =
    numOrUndef(u.candidatesTokenCount) ??
    numOrUndef(u.completion_tokens) ??
    numOrUndef(u.output_tokens);

  const thoughtsTokens =
    numOrUndef(u.thoughtsTokenCount) ??
    numOrUndef(u.reasoning_tokens) ??
    0;

  const cachedTokens =
    numOrUndef(u.cachedContentTokenCount) ??
    numOrUndef(u.cache_read_input_tokens);

  const reportedTotal = numOrUndef(u.totalTokenCount) ?? numOrUndef(u.total_tokens);

  if (promptTokens === undefined && candidateTokens === undefined && reportedTotal === undefined) {
    return null;
  }

  const inputTokens = promptTokens ?? 0;
  const outputTokens = candidateTokens ?? 0;
  const computedTotal = inputTokens + outputTokens + thoughtsTokens;
  const totalTokens = reportedTotal !== undefined && reportedTotal >= computedTotal ? reportedTotal : computedTotal;

  return {
    inputTokens,
    outputTokens,
    thinkingTokens: thoughtsTokens,
    totalTokens,
    cachedInputTokens: cachedTokens,
    finishReason: typeof finishReason === 'string' && finishReason.trim() ? finishReason.trim() : undefined,
    rawReported: true,
  };
}
