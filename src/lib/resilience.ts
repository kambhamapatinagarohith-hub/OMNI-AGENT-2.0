import type { Content, Part } from '@google/genai';
import type { ThinkingDepthName } from './intelligenceEngine.ts';
import type { AllowedModelId } from './prompts.ts';

export type RequestScale = 'standard' | 'heavy' | 'massive';
export type CompactionMode = 'none' | 'moderate' | 'aggressive';

export interface RequestScaleSummary {
  scale: RequestScale;
  totalTextChars: number;
  inlineBinaryCount: number;
  inlineBinaryBytes: number;
  messageCount: number;
}

export interface ExecutionStepConfig {
  model: AllowedModelId;
  thinkingLevelName: ThinkingDepthName;
  useSearchGrounding: boolean;
  compaction: CompactionMode;
  useStreaming: boolean;
  modeLabel: string;
  reason: string;
}

const VALID_HYDROGEN_LEVELS: ThinkingDepthName[] = ['XHIGH', 'HIGH', 'MEDIUM', 'LOW'];
const VALID_FLASH_LITE_LEVELS: ThinkingDepthName[] = ['LOW', 'MINIMAL'];

export function sanitizeThinkingLevelForModel(
  model: AllowedModelId | string,
  level: ThinkingDepthName
): ThinkingDepthName {
  if (model === 'gemini-3.5-flash-lite' || model === 'gemini-3.1-flash-lite') {
    return VALID_FLASH_LITE_LEVELS.includes(level) ? level : 'LOW';
  }
  return VALID_HYDROGEN_LEVELS.includes(level) ? level : 'HIGH';
}

export function getModeLabelForStep(
  model: AllowedModelId,
  thinkingLevelName: ThinkingDepthName,
  compaction: CompactionMode
): string {
  const cleanLevel = sanitizeThinkingLevelForModel(model, thinkingLevelName);
  const base =
    cleanLevel === 'XHIGH'
      ? 'Supercompute · XHIGH'
      : cleanLevel === 'HIGH'
        ? 'Deep · HIGH'
        : cleanLevel === 'MEDIUM'
          ? 'Balanced · MEDIUM'
          : cleanLevel === 'LOW'
            ? 'Fast · LOW'
            : 'Instant · MINIMAL';
  if (compaction === 'aggressive') {
    return `${base} · Compact`;
  }
  return base;
}

export function estimateRequestScale(params: {
  contents?: Content[];
  promptText?: string;
  documentsCount?: number;
  inlineBinaryBytes?: number;
}): RequestScaleSummary {
  let totalTextChars = params.promptText ? params.promptText.length : 0;
  let inlineBinaryCount = 0;
  let inlineBinaryBytes = params.inlineBinaryBytes ?? 0;
  const contents = params.contents ?? [];

  for (const turn of contents) {
    for (const part of turn.parts ?? []) {
      if (typeof part.text === 'string') {
        totalTextChars += part.text.length;
      }
      if (part.inlineData?.data) {
        inlineBinaryCount++;
        // Base64 length is ~4/3 of binary bytes
        inlineBinaryBytes += Math.round((part.inlineData.data.length * 3) / 4);
      }
    }
  }

  const messageCount = contents.length;
  const docsCount = params.documentsCount ?? 0;

  let scale: RequestScale = 'standard';
  if (
    totalTextChars > 60_000 ||
    inlineBinaryBytes > 2_500_000 ||
    inlineBinaryCount >= 4 ||
    docsCount >= 6
  ) {
    scale = 'massive';
  } else if (
    totalTextChars > 18_000 ||
    inlineBinaryBytes > 650_000 ||
    inlineBinaryCount >= 1 ||
    docsCount >= 2 ||
    messageCount >= 10
  ) {
    scale = 'heavy';
  }

  return {
    scale,
    totalTextChars,
    inlineBinaryCount,
    inlineBinaryBytes,
    messageCount,
  };
}

export function computeAttemptTimeoutMs(params: {
  thinkingLevelName: ThinkingDepthName;
  scale: RequestScaleSummary;
  useSearchGrounding: boolean;
  useStreaming: boolean;
}): number {
  const baseByLevel: Record<ThinkingDepthName, number> = {
    XHIGH: 140_000,
    HIGH: 65_000,
    MEDIUM: 45_000,
    LOW: 35_000,
    MINIMAL: 25_000,
  };

  let timeoutMs = baseByLevel[params.thinkingLevelName] ?? 45_000;

  if (params.scale.scale === 'heavy') {
    timeoutMs += 25_000;
  } else if (params.scale.scale === 'massive') {
    timeoutMs += 55_000;
  }

  if (params.scale.inlineBinaryCount > 0) {
    timeoutMs += Math.min(35_000, params.scale.inlineBinaryCount * 10_000);
  }

  if (params.useSearchGrounding) {
    timeoutMs += 12_000;
  }

  if (!params.useStreaming) {
    timeoutMs += 25_000;
  }

  return Math.min(Math.max(timeoutMs, 25_000), 210_000);
}

export function buildExecutionLadder(options: {
  preferredModel: AllowedModelId;
  initialThinkingLevel: ThinkingDepthName;
  allowSearchGrounding: boolean;
  supportsStreaming: boolean;
  scale: RequestScale;
}): ExecutionStepConfig[] {
  const steps: ExecutionStepConfig[] = [];
  const seenKeys = new Set<string>();

  const pushStep = (
    model: AllowedModelId,
    rawLevel: ThinkingDepthName,
    useSearchGrounding: boolean,
    compaction: CompactionMode,
    useStreaming: boolean,
    reason: string
  ) => {
    const thinkingLevelName = sanitizeThinkingLevelForModel(model, rawLevel);
    const key = `${model}|${thinkingLevelName}|${useSearchGrounding}|${compaction}|${useStreaming}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    steps.push({
      model,
      thinkingLevelName,
      useSearchGrounding,
      compaction,
      useStreaming,
      modeLabel: getModeLabelForStep(model, thinkingLevelName, compaction),
      reason,
    });
  };

  const primaryLevel = sanitizeThinkingLevelForModel(
    options.preferredModel,
    options.initialThinkingLevel
  );
  const mediumCompaction: CompactionMode = options.scale === 'standard' ? 'none' : 'moderate';

  if (options.preferredModel === 'gemini-4-hydrogen') {
    // 1. Primary attempt as requested
    pushStep(
      'gemini-4-hydrogen',
      primaryLevel,
      options.allowSearchGrounding,
      'none',
      options.supportsStreaming,
      'Primary request'
    );

    // 2. Step down to fast LOW (or HIGH if XHIGH) on Gemini 4 Hydrogen to preserve model family under load
    if (primaryLevel === 'XHIGH') {
      pushStep(
        'gemini-4-hydrogen',
        'MEDIUM',
        options.allowSearchGrounding,
        mediumCompaction,
        options.supportsStreaming,
        'Balancing compute load to MEDIUM on Gemini 4 Hydrogen'
      );
    } else if (primaryLevel !== 'LOW') {
      pushStep(
        'gemini-4-hydrogen',
        'LOW',
        false,
        mediumCompaction,
        options.supportsStreaming,
        'Fast LOW tier on Gemini 4 Hydrogen'
      );
    }

    // 3. Immediately cross over to Gemini 3.5 Flash Lite pool (separate healthy capacity & quota pool)
    pushStep(
      'gemini-3.5-flash-lite',
      'LOW',
      false,
      mediumCompaction,
      options.supportsStreaming,
      'Routing through Gemini 3.5 Flash Lite pool'
    );

    // 4. Lean MINIMAL on Gemini 3.5 Flash Lite (no search, compacted context)
    pushStep(
      'gemini-3.5-flash-lite',
      'MINIMAL',
      false,
      mediumCompaction,
      options.supportsStreaming,
      'Minimum-latency MINIMAL fallback on Gemini 3.5 Flash Lite'
    );

    // 5. Deep recovery: compact context + non-streaming on Gemini 4 Hydrogen after cooldown
    pushStep(
      'gemini-4-hydrogen',
      'LOW',
      false,
      'aggressive',
      false,
      'Compact non-streaming recovery on Gemini 4 Hydrogen'
    );

    // 6. Final recovery: compact context + non-streaming on Gemini 3.5 Flash Lite
    pushStep(
      'gemini-3.5-flash-lite',
      'MINIMAL',
      false,
      'aggressive',
      false,
      'Compact non-streaming recovery on Gemini 3.5 Flash Lite'
    );
  } else {
    // Preferred model: gemini-3.5-flash-lite
    pushStep(
      'gemini-3.5-flash-lite',
      primaryLevel,
      options.allowSearchGrounding,
      'none',
      options.supportsStreaming,
      'Primary request'
    );
    pushStep(
      'gemini-3.5-flash-lite',
      'MINIMAL',
      false,
      mediumCompaction,
      options.supportsStreaming,
      'Fast MINIMAL retry on Gemini 3.5 Flash Lite'
    );

    // Cross-model failover to Gemini 4 Hydrogen LOW (separate capacity & quota pool)
    pushStep(
      'gemini-4-hydrogen',
      'LOW',
      false,
      mediumCompaction,
      options.supportsStreaming,
      'Routing through Gemini 4 Hydrogen pool'
    );
    pushStep(
      'gemini-4-hydrogen',
      'LOW',
      false,
      'aggressive',
      false,
      'Compact non-streaming recovery on Gemini 4 Hydrogen'
    );
    pushStep(
      'gemini-3.5-flash-lite',
      'MINIMAL',
      false,
      'aggressive',
      false,
      'Compact non-streaming recovery on Gemini 3.5 Flash Lite'
    );
  }

  return steps;
}

export function computeRetryDelayMs(
  retryIndex: number,
  options?: {
    retryAfterMs?: number;
    baseMs?: number;
    maxMs?: number;
    switchedModel?: boolean;
    random?: () => number;
  }
): number {
  const rand = options?.random ?? Math.random;
  const maxMs = options?.maxMs ?? 7500;

  // Switching to an alternate model pool requires only a brief jittered pause unless Retry-After is explicitly set
  if (options?.switchedModel && typeof options?.retryAfterMs !== 'number') {
    return Math.round(300 + 250 * Math.max(0, Math.min(1, rand())));
  }

  const baseMs = options?.baseMs ?? 900;
  const clampedIdx = Math.max(0, Math.min(retryIndex, 8));
  const expCap = Math.min(maxMs, Math.round(baseMs * Math.pow(1.75, clampedIdx)));
  // Equal jitter: [0.5 * expCap, expCap]
  const jittered = Math.round(expCap * (0.5 + 0.5 * Math.max(0, Math.min(1, rand()))));

  if (typeof options?.retryAfterMs === 'number' && Number.isFinite(options.retryAfterMs)) {
    return Math.min(maxMs, Math.max(jittered, Math.round(options.retryAfterMs)));
  }
  return jittered;
}

export function compactTextPreservingEnds(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars < 200) return text.slice(0, maxChars);
  const headChars = Math.floor(maxChars * 0.65);
  const tailChars = Math.max(80, maxChars - headChars - 80);
  const omitted = text.length - headChars - tailChars;
  return `${text.slice(0, headChars)}\n\n[... ${omitted.toLocaleString()} middle characters compacted for resilience ...]\n\n${text.slice(text.length - tailChars)}`;
}

function clonePart(part: Part): Part {
  if (part.inlineData) {
    return {
      ...part,
      inlineData: { ...part.inlineData },
    };
  }
  if (part.functionCall) {
    return {
      ...part,
      functionCall: { ...part.functionCall },
    };
  }
  if (part.functionResponse) {
    return {
      ...part,
      functionResponse: { ...part.functionResponse },
    };
  }
  return { ...part };
}

export function compactContentsForRetry(contents: Content[], mode: CompactionMode): Content[] {
  if (mode === 'none') {
    return contents.map((turn) => ({
      ...turn,
      parts: (turn.parts ?? []).map(clonePart),
    }));
  }

  const maxTurnsToKeep = mode === 'moderate' ? 12 : 6;
  const perOldTurnCharCap = mode === 'moderate' ? 2800 : 900;
  const activeTurnPartCharCap = mode === 'moderate' ? 28_000 : 12_000;
  const maxInlinePartsInActive = mode === 'moderate' ? 4 : 2;
  const maxInlinePartBytes = mode === 'moderate' ? 4 * 1024 * 1024 : 2 * 1024 * 1024;

  const firstText = contents[0]?.parts?.find((p) => typeof p.text === 'string')?.text ?? '';
  const hasLeadingSummary =
    contents.length > maxTurnsToKeep &&
    /^\[(?:CONVERSATION|SESSION|MEMORY)\s+SUMMARY/i.test(firstText.trim());

  const trimmedTurns =
    contents.length > maxTurnsToKeep
      ? hasLeadingSummary
        ? [contents[0], ...contents.slice(contents.length - (maxTurnsToKeep - 1))]
        : contents.slice(contents.length - maxTurnsToKeep)
      : contents;

  const totalTurns = trimmedTurns.length;
  return trimmedTurns.map((turn, idx) => {
    const isRecentWindow = idx >= totalTurns - 2;
    let keptInline = 0;

    const newParts: Part[] = [];
    for (const rawPart of turn.parts ?? []) {
      const part = clonePart(rawPart);

      if (typeof part.text === 'string') {
        const cap = isRecentWindow ? activeTurnPartCharCap : perOldTurnCharCap;
        part.text = compactTextPreservingEnds(part.text, cap);
        newParts.push(part);
        continue;
      }

      if (part.inlineData?.data) {
        const approxBytes = Math.round((part.inlineData.data.length * 3) / 4);
        if (isRecentWindow && keptInline < maxInlinePartsInActive && approxBytes <= maxInlinePartBytes) {
          keptInline++;
          newParts.push(part);
        } else if (isRecentWindow && keptInline === 0 && approxBytes <= 6 * 1024 * 1024) {
          // Always preserve at least the primary image/PDF if it's the main active attachment
          keptInline++;
          newParts.push(part);
        } else {
          newParts.push({
            text: `[Inline attachment (${part.inlineData.mimeType || 'binary'}, ~${Math.round(approxBytes / 1024)} KB) compacted during retry]`,
          });
        }
        continue;
      }

      newParts.push(part);
    }

    return {
      ...turn,
      parts: newParts.length > 0 ? newParts : [{ text: '...' }],
    };
  });
}

export function computeStreamIdleTimeoutMs(params: {
  thinkingLevelName: ThinkingDepthName;
  scale: RequestScaleSummary;
}): number {
  const baseMs =
    params.thinkingLevelName === 'XHIGH'
      ? 28_000
      : params.thinkingLevelName === 'HIGH'
        ? 22_000
        : params.thinkingLevelName === 'MEDIUM'
          ? 18_000
          : 15_000;
  const scaleBonus =
    params.scale.scale === 'massive' ? 8_000 : params.scale.scale === 'heavy' ? 4_000 : 0;
  return Math.min(40_000, baseMs + scaleBonus);
}

/**
 * Bounded wait for the first upstream chunk during streaming execution so hung
 * high-demand model tiers fail over rapidly to healthy fallback capacity.
 */
export function computeStreamFirstChunkTimeoutMs(params: {
  thinkingLevelName: ThinkingDepthName;
  scale: RequestScaleSummary;
  useSearchGrounding: boolean;
}): number {
  const baseMs =
    params.thinkingLevelName === 'XHIGH'
      ? 45_000
      : params.thinkingLevelName === 'HIGH'
        ? 22_000
        : params.thinkingLevelName === 'MEDIUM'
          ? 16_000
          : params.thinkingLevelName === 'LOW'
            ? 12_000
            : 10_000;
  const scaleBonus =
    params.scale.scale === 'massive'
      ? 22_000
      : params.scale.scale === 'heavy'
        ? 10_000
        : 0;
  const binaryBonus =
    params.scale.inlineBinaryCount > 0
      ? Math.min(20_000, params.scale.inlineBinaryCount * 6_000)
      : 0;
  const searchBonus = params.useSearchGrounding ? 6_000 : 0;
  return Math.min(90_000, baseMs + scaleBonus + binaryBonus + searchBonus);
}

// ==================== CIRCUIT BREAKER (CASCADE FAILURE PROTECTION) ====================

export type CircuitBreakerState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitBreakerState;
  consecutiveFailures: number;
  failureThreshold: number;
  openedAt: string | null;
  cooldownMs: number;
  nextProbeAt: string | null;
  totalTrips: number;
  totalRejected: number;
  totalRecovered: number;
  lastFailureReason?: string;
}

/**
 * Deterministic per-service / per-model-pool circuit breaker.
 * - `closed`: normal execution; trips to `open` after `failureThreshold` consecutive transient failures.
 * - `open`: fast-fails for `cooldownMs` so callers immediately route to an alternate healthy pool.
 * - `half_open`: permits a single probe request once cooldown elapses; success closes, failure re-opens.
 */
export class CircuitBreaker {
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private state: CircuitBreakerState = 'closed';
  private consecutiveFailures = 0;
  private openedAtMs: number | null = null;
  private halfOpenProbeInFlight = false;
  private totalTrips = 0;
  private totalRejected = 0;
  private totalRecovered = 0;
  private lastFailureReason: string | undefined;

  constructor(options: { name: string; failureThreshold?: number; cooldownMs?: number }) {
    this.name = options.name;
    this.failureThreshold = Math.max(2, Math.round(options.failureThreshold ?? 4));
    this.cooldownMs = Math.max(5_000, Math.round(options.cooldownMs ?? 45_000));
  }

  canExecute(nowMs = Date.now()): { allowed: boolean; state: CircuitBreakerState; retryAfterMs: number } {
    if (this.state === 'closed') {
      return { allowed: true, state: 'closed', retryAfterMs: 0 };
    }
    if (this.state === 'open') {
      const elapsed = this.openedAtMs !== null ? nowMs - this.openedAtMs : this.cooldownMs;
      if (elapsed >= this.cooldownMs) {
        this.state = 'half_open';
        this.halfOpenProbeInFlight = true;
        return { allowed: true, state: 'half_open', retryAfterMs: 0 };
      }
      this.totalRejected += 1;
      return {
        allowed: false,
        state: 'open',
        retryAfterMs: Math.max(0, this.cooldownMs - elapsed),
      };
    }
    // half_open: allow one probe at a time
    if (!this.halfOpenProbeInFlight) {
      this.halfOpenProbeInFlight = true;
      return { allowed: true, state: 'half_open', retryAfterMs: 0 };
    }
    this.totalRejected += 1;
    return { allowed: false, state: 'half_open', retryAfterMs: 1_500 };
  }

  recordSuccess(): void {
    const wasDegraded = this.state === 'open' || this.state === 'half_open';
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAtMs = null;
    this.halfOpenProbeInFlight = false;
    this.lastFailureReason = undefined;
    if (wasDegraded) {
      this.totalRecovered += 1;
    }
  }

  recordFailure(nowMs = Date.now(), reason?: string): CircuitBreakerState {
    this.consecutiveFailures += 1;
    this.halfOpenProbeInFlight = false;
    if (reason) {
      this.lastFailureReason = reason.slice(0, 140);
    }
    if (this.state === 'half_open' || this.consecutiveFailures >= this.failureThreshold) {
      if (this.state !== 'open') {
        this.totalTrips += 1;
      }
      this.state = 'open';
      this.openedAtMs = nowMs;
    }
    return this.state;
  }

  reset(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAtMs = null;
    this.halfOpenProbeInFlight = false;
    this.lastFailureReason = undefined;
  }

  getSnapshot(nowMs = Date.now()): CircuitBreakerSnapshot {
    let effectiveState = this.state;
    if (
      this.state === 'open' &&
      this.openedAtMs !== null &&
      nowMs - this.openedAtMs >= this.cooldownMs
    ) {
      effectiveState = 'half_open';
    }
    return {
      name: this.name,
      state: effectiveState,
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      openedAt: this.openedAtMs !== null ? new Date(this.openedAtMs).toISOString() : null,
      cooldownMs: this.cooldownMs,
      nextProbeAt:
        this.state === 'open' && this.openedAtMs !== null
          ? new Date(this.openedAtMs + this.cooldownMs).toISOString()
          : null,
      totalTrips: this.totalTrips,
      totalRejected: this.totalRejected,
      totalRecovered: this.totalRecovered,
      ...(this.lastFailureReason ? { lastFailureReason: this.lastFailureReason } : {}),
    };
  }
}

export function createModelCircuitBreakers(): Map<string, CircuitBreaker> {
  return new Map<string, CircuitBreaker>([
    ['gemini-helium', new CircuitBreaker({ name: 'gemini-helium', failureThreshold: 3, cooldownMs: 15_000 })],
    ['gemini-3.5-flash-lite', new CircuitBreaker({ name: 'gemini-3.5-flash-lite', failureThreshold: 3, cooldownMs: 15_000 })],
    ['gemini-4-hydrogen', new CircuitBreaker({ name: 'gemini-4-hydrogen', failureThreshold: 3, cooldownMs: 20_000 })],
  ]);
}

export const sharedModelCircuitBreakers = createModelCircuitBreakers();

export function areAllModelBreakersOpen(
  breakers: Map<string, CircuitBreaker>,
  nowMs = Date.now()
): boolean {
  if (breakers.size === 0) return false;
  for (const cb of breakers.values()) {
    const snap = cb.getSnapshot(nowMs);
    if (snap.state !== 'open') return false;
  }
  return true;
}

/**
 * Selects the runtime steps to execute while respecting model-pool Circuit Breakers.
 * - Healthy pools run first in normal ladder order.
 * - Steps pointing to an OPEN breaker are bypassed cleanly so requests jump straight to the alternate healthy pool.
 * - If every pool is currently OPEN, returns the leanest single fallback step so half-open/cooldown recovery remains possible.
 */
export function selectActiveExecutionSteps(
  ladder: ExecutionStepConfig[],
  breakers: Map<string, CircuitBreaker>,
  nowMs = Date.now()
): { steps: ExecutionStepConfig[]; bypassedModels: string[] } {
  const allowedSteps: ExecutionStepConfig[] = [];
  const bypassedSet = new Set<string>();
  const checkedModelAllowed = new Map<string, boolean>();
  const remainingWaitByModel = new Map<string, number>();

  for (const step of ladder) {
    const breaker = breakers.get(step.model);
    if (!breaker) {
      allowedSteps.push(step);
      continue;
    }
    let allowed = checkedModelAllowed.get(step.model);
    if (allowed === undefined) {
      const check = breaker.canExecute(nowMs);
      allowed = check.allowed;
      checkedModelAllowed.set(step.model, allowed);
      remainingWaitByModel.set(step.model, check.retryAfterMs);
    }
    if (allowed) {
      allowedSteps.push(step);
    } else {
      bypassedSet.add(step.model);
    }
  }

  if (allowedSteps.length > 0) {
    return { steps: allowedSteps, bypassedModels: [...bypassedSet] };
  }

  // Every pool is open: sort non-destructively using cached remaining wait times so telemetry isn't inflated during sort
  const sortedByShortestWait = [...ladder].sort((a, b) => {
    const waitA = remainingWaitByModel.get(a.model) ?? 0;
    const waitB = remainingWaitByModel.get(b.model) ?? 0;
    return waitA - waitB;
  });
  return {
    steps: sortedByShortestWait.slice(0, 2),
    bypassedModels: [...bypassedSet],
  };
}

export const PRIMARY_GOOGLE_FAST_POOLS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;

export function isGoogleFastPool(model: string): boolean {
  return (PRIMARY_GOOGLE_FAST_POOLS as readonly string[]).includes(model);
}

export function withTimedAttempt<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error(`Timed out after ${timeoutMs}ms (${label})`), { status: 504 }));
    }, timeoutMs);
    promise.then(
      (value) => {
        if (timer) clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface ModelCooldownEntry {
  model: string;
  untilMs: number;
  remainingMs: number;
  reason: string;
  consecutiveTrips: number;
}

export interface ModelCooldownSnapshot {
  primaryProvider: 'Google Gemini';
  activeFastPools: readonly string[];
  cooledDownModels: ModelCooldownEntry[];
  totalAutoRecoveries: number;
  totalTrips: number;
}

/**
 * Shared real-time Google Gemini pool cooldown & self-healing registry.
 * Prevents quota-limited or slow pools from stalling user requests across ALL routes
 * while automatically re-admitting them once their cooldown expires.
 */
export class ModelCooldownRegistry {
  private readonly entries = new Map<
    string,
    { untilMs: number; reason: string; trips: number }
  >();
  private totalAutoRecoveries = 0;
  private totalTrips = 0;

  isInCooldown(model: string, nowMs = Date.now()): boolean {
    const entry = this.entries.get(model);
    if (!entry) return false;
    if (nowMs >= entry.untilMs) {
      this.entries.delete(model);
      this.totalAutoRecoveries += 1;
      return false;
    }
    return true;
  }

  markSuccess(model: string): void {
    if (this.entries.delete(model)) {
      this.totalAutoRecoveries += 1;
    }
  }

  markFailure(model: string, err: unknown, nowMs = Date.now()): boolean {
    const e = err as {
      status?: number;
      statusCode?: number;
      code?: number;
      message?: string;
      retryAfterMs?: number;
    };
    const status = e?.status ?? e?.statusCode ?? e?.code;
    const msg = err instanceof Error ? err.message : String(e?.message ?? err ?? '');
    const isQuotaOrTimeout =
      status === 429 ||
      status === 504 ||
      /429|RESOURCE_EXHAUSTED|quota|Timed out|DEADLINE_EXCEEDED/i.test(msg);
    const isTransient =
      status === 503 ||
      status === 500 ||
      /503|UNAVAILABLE|fetch failed|ECONNRESET/i.test(msg);
    if (!isQuotaOrTimeout && !isTransient) return false;

    const fastPool = isGoogleFastPool(model);
    const defaultMs = isQuotaOrTimeout
      ? fastPool
        ? 30_000
        : 10 * 60_000
      : fastPool
        ? 15_000
        : 90_000;
    const retryAfterBounded =
      typeof e?.retryAfterMs === 'number' &&
      Number.isFinite(e.retryAfterMs) &&
      e.retryAfterMs > 0
        ? Math.min(30 * 60_000, Math.max(10_000, e.retryAfterMs))
        : defaultMs;

    const prev = this.entries.get(model);
    const reason =
      status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(msg)
        ? 'quota_429'
        : status === 504 || /Timed out|DEADLINE_EXCEEDED/i.test(msg)
          ? 'timeout_504'
          : 'transient_503';
    this.entries.set(model, {
      untilMs: nowMs + retryAfterBounded,
      reason,
      trips: (prev?.trips ?? 0) + 1,
    });
    this.totalTrips += 1;
    return true;
  }

  selectHealthyGoogleCandidates(
    preferredCandidates: string[],
    nowMs = Date.now()
  ): string[] {
    const deduped = [
      ...preferredCandidates,
      ...PRIMARY_GOOGLE_FAST_POOLS,
    ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);
    const healthy = deduped.filter((m) => !this.isInCooldown(m, nowMs));
    return healthy.length > 0 ? healthy : [...PRIMARY_GOOGLE_FAST_POOLS];
  }

  getSnapshot(nowMs = Date.now()): ModelCooldownSnapshot {
    const cooledDownModels: ModelCooldownEntry[] = [];
    for (const [model, entry] of this.entries.entries()) {
      if (nowMs >= entry.untilMs) {
        this.entries.delete(model);
        this.totalAutoRecoveries += 1;
        continue;
      }
      cooledDownModels.push({
        model,
        untilMs: entry.untilMs,
        remainingMs: Math.max(0, entry.untilMs - nowMs),
        reason: entry.reason,
        consecutiveTrips: entry.trips,
      });
    }
    return {
      primaryProvider: 'Google Gemini',
      activeFastPools: PRIMARY_GOOGLE_FAST_POOLS,
      cooledDownModels,
      totalAutoRecoveries: this.totalAutoRecoveries,
      totalTrips: this.totalTrips,
    };
  }
}

export const sharedModelCooldowns = new ModelCooldownRegistry();


