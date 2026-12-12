import crypto from 'node:crypto';
import {
  type AiFailureReason,
  isAbortOrCancelError,
  isHardBillingQuotaError,
  isNonRetryableConfigError,
  isPayloadTooLargeOrContextError,
} from './errors.ts';
import { areAllModelBreakersOpen, type CircuitBreaker } from './resilience.ts';
import { sanitizeDiagnosticText } from './systemTelemetry.ts';

export type RecoverablePromptStatus =
  | 'pending_recovery'
  | 'recovering'
  | 'recovered'
  | 'exhausted';

export interface RecoverablePromptContentTurn {
  role: 'user' | 'model';
  text: string;
}

export interface RecoverableAiPromptRecord {
  id: string;
  requestId: string;
  idempotencyKey: string;
  conversationId?: string;
  ownerEmail: string;
  ownerId?: string;
  promptText: string;
  contentsSnapshot: RecoverablePromptContentTurn[];
  modelId: string;
  roleId: string;
  thinkingMode?: 'auto' | 'fast' | 'deep';
  failureReason: AiFailureReason;
  httpStatus?: number;
  status: RecoverablePromptStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt: string;
  recoveredAt?: string;
  recoveredMessageId?: string;
  lastErrorSummary?: string;
}

export interface EnqueueRecoverablePromptInput {
  requestId: string;
  idempotencyKey?: string;
  conversationId?: string;
  ownerEmail: string;
  ownerId?: string;
  promptText: string;
  contentsSnapshot?: RecoverablePromptContentTurn[];
  modelId: string;
  roleId: string;
  thinkingMode?: 'auto' | 'fast' | 'deep';
  failureReason: AiFailureReason;
  httpStatus?: number;
  lastErrorSummary?: string;
  rawError?: unknown;
  maxAttempts?: number;
  initialDelayMs?: number;
  nowMs?: number;
}

export interface AiRecoveryStatsSnapshot {
  pendingCount: number;
  recoveringCount: number;
  recoveredCount: number;
  exhaustedCount: number;
  totalCount: number;
  recoverySuccessRatePct: number;
  records: Array<{
    id: string;
    requestId: string;
    conversationId?: string;
    modelId: string;
    failureReason: AiFailureReason;
    httpStatus?: number;
    status: RecoverablePromptStatus;
    attempts: number;
    maxAttempts: number;
    createdAt: string;
    updatedAt: string;
    nextAttemptAt: string;
    recoveredAt?: string;
    recoveredMessageId?: string;
    lastErrorSummary?: string;
  }>;
}

export interface ProcessRecoveryBatchResult {
  attempted: number;
  recovered: number;
  failed: number;
  skippedBecauseBreakersOpen: boolean;
  recoveredRecords: Array<{
    record: RecoverableAiPromptRecord;
    messageId: string;
    text: string;
    modelId: string;
  }>;
}

const RECOVERABLE_FAILURE_REASONS = new Set<AiFailureReason>([
  'rate_limit_429',
  'service_unavailable_503',
  'timeout_504',
  'network_drop',
  'internal_500',
]);

export const MAX_RECOVERABLE_PROMPTS_STORED = 100;
const DEFAULT_MAX_RECOVERY_ATTEMPTS = 5;

export function isRecoverableAiFailure(reason: AiFailureReason, rawError?: unknown): boolean {
  if (!RECOVERABLE_FAILURE_REASONS.has(reason)) return false;
  if (rawError !== undefined) {
    if (isAbortOrCancelError(rawError)) return false;
    if (isNonRetryableConfigError(rawError)) return false;
    if (isPayloadTooLargeOrContextError(rawError)) return false;
    if (isHardBillingQuotaError(rawError)) return false;
  }
  return true;
}

export function computeRecoveryNextDelayMs(attempts: number, baseMs = 3_000): number {
  const clampedAttempt = Math.max(0, Math.min(attempts, 6));
  const ceiling = Math.min(120_000, baseMs * Math.pow(2, clampedAttempt));
  const half = ceiling * 0.5;
  return Math.round(half + Math.random() * half);
}

export function deterministicRecoveredMessageId(requestId: string): string {
  const digest = crypto.createHash('sha256').update(`rec_msg:${requestId}`).digest('hex').slice(0, 14);
  return `msg_rec_${digest}`;
}

export class AiRecoveryCoordinator {
  private readonly loadRecords: () => RecoverableAiPromptRecord[];
  private readonly saveRecords: (records: RecoverableAiPromptRecord[]) => void;
  private readonly baseBackoffMs: number;
  private isProcessing = false;

  constructor(options?: {
    loadRecords?: () => RecoverableAiPromptRecord[];
    saveRecords?: (records: RecoverableAiPromptRecord[]) => void;
    baseBackoffMs?: number;
  }) {
    let memoryRecords: RecoverableAiPromptRecord[] = [];
    this.loadRecords = options?.loadRecords ?? (() => memoryRecords);
    this.saveRecords =
      options?.saveRecords ??
      ((next) => {
        memoryRecords = next;
      });
    this.baseBackoffMs = Math.max(50, options?.baseBackoffMs ?? 3_000);
  }

  listAll(ownerEmail?: string): RecoverableAiPromptRecord[] {
    const cleanEmail = ownerEmail?.trim().toLowerCase();
    const all = [...this.loadRecords()];
    const filtered = cleanEmail ? all.filter((r) => r.ownerEmail === cleanEmail) : all;
    return filtered.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  }

  getPendingCount(ownerEmail?: string): number {
    return this.listAll(ownerEmail).filter(
      (r) => r.status === 'pending_recovery' || r.status === 'recovering'
    ).length;
  }

  getStatsSnapshot(ownerEmail?: string, limit = 25): AiRecoveryStatsSnapshot {
    const records = this.listAll(ownerEmail);
    const pendingCount = records.filter((r) => r.status === 'pending_recovery').length;
    const recoveringCount = records.filter((r) => r.status === 'recovering').length;
    const recoveredCount = records.filter((r) => r.status === 'recovered').length;
    const exhaustedCount = records.filter((r) => r.status === 'exhausted').length;
    const terminalCount = recoveredCount + exhaustedCount;
    const recoverySuccessRatePct =
      terminalCount > 0 ? Math.round((recoveredCount / terminalCount) * 1000) / 10 : 100;

    return {
      pendingCount,
      recoveringCount,
      recoveredCount,
      exhaustedCount,
      totalCount: records.length,
      recoverySuccessRatePct,
      records: records.slice(0, limit).map((r) => ({
        id: r.id,
        requestId: r.requestId,
        ...(r.conversationId ? { conversationId: r.conversationId } : {}),
        modelId: r.modelId,
        failureReason: r.failureReason,
        ...(typeof r.httpStatus === 'number' ? { httpStatus: r.httpStatus } : {}),
        status: r.status,
        attempts: r.attempts,
        maxAttempts: r.maxAttempts,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        nextAttemptAt: r.nextAttemptAt,
        ...(r.recoveredAt ? { recoveredAt: r.recoveredAt } : {}),
        ...(r.recoveredMessageId ? { recoveredMessageId: r.recoveredMessageId } : {}),
        ...(r.lastErrorSummary ? { lastErrorSummary: r.lastErrorSummary } : {}),
      })),
    };
  }

  enqueue(input: EnqueueRecoverablePromptInput): RecoverableAiPromptRecord | null {
    if (!isRecoverableAiFailure(input.failureReason, input.rawError)) {
      return null;
    }
    const cleanEmail = input.ownerEmail.trim().toLowerCase().slice(0, 120);
    const cleanPrompt = sanitizeDiagnosticText(input.promptText, 4000);
    if (!cleanEmail || !cleanPrompt) {
      return null;
    }

    const idempotencyKey = (input.idempotencyKey || input.requestId).trim().slice(0, 120);
    const records = [...this.loadRecords()];
    const existing = records.find(
      (r) =>
        r.ownerEmail === cleanEmail &&
        (r.idempotencyKey === idempotencyKey || r.requestId === input.requestId)
    );
    if (existing) {
      return existing;
    }

    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const initialDelay =
      typeof input.initialDelayMs === 'number' && Number.isFinite(input.initialDelayMs)
        ? Math.max(0, Math.round(input.initialDelayMs))
        : computeRecoveryNextDelayMs(0, this.baseBackoffMs);

    const safeSnapshot: RecoverablePromptContentTurn[] = (input.contentsSnapshot ?? [])
      .filter((t) => t && (t.role === 'user' || t.role === 'model') && typeof t.text === 'string' && t.text.trim())
      .slice(-12)
      .map((t) => ({
        role: t.role,
        text: sanitizeDiagnosticText(t.text, 4000),
      }));

    if (safeSnapshot.length === 0) {
      safeSnapshot.push({ role: 'user', text: cleanPrompt });
    }

    const record: RecoverableAiPromptRecord = {
      id: `rec_${crypto.randomBytes(6).toString('hex')}`,
      requestId: sanitizeDiagnosticText(input.requestId, 64) || `req_${nowMs}`,
      idempotencyKey,
      ...(input.conversationId ? { conversationId: input.conversationId.trim().slice(0, 120) } : {}),
      ownerEmail: cleanEmail,
      ...(input.ownerId ? { ownerId: input.ownerId.trim().slice(0, 80) } : {}),
      promptText: cleanPrompt,
      contentsSnapshot: safeSnapshot,
      modelId: input.modelId,
      roleId: input.roleId || 'general_enterprise',
      ...(input.thinkingMode ? { thinkingMode: input.thinkingMode } : {}),
      failureReason: input.failureReason,
      ...(typeof input.httpStatus === 'number' ? { httpStatus: input.httpStatus } : {}),
      status: 'pending_recovery',
      attempts: 0,
      maxAttempts: Math.max(1, Math.min(10, Math.round(input.maxAttempts ?? DEFAULT_MAX_RECOVERY_ATTEMPTS))),
      createdAt: nowIso,
      updatedAt: nowIso,
      nextAttemptAt: new Date(nowMs + initialDelay).toISOString(),
      ...(input.lastErrorSummary
        ? { lastErrorSummary: sanitizeDiagnosticText(input.lastErrorSummary, 240) }
        : {}),
    };

    const next = [record, ...records].slice(0, MAX_RECOVERABLE_PROMPTS_STORED);
    this.saveRecords(next);
    return record;
  }

  claimDue(limit = 2, nowMs = Date.now()): RecoverableAiPromptRecord[] {
    const records = [...this.loadRecords()];
    const claimed: RecoverableAiPromptRecord[] = [];
    const nowIso = new Date(nowMs).toISOString();

    for (let i = 0; i < records.length && claimed.length < limit; i++) {
      const r = records[i];
      if (r.status !== 'pending_recovery') continue;
      const dueMs = Date.parse(r.nextAttemptAt);
      if (Number.isFinite(dueMs) && dueMs > nowMs) continue;
      if (r.attempts >= r.maxAttempts) {
        records[i] = { ...r, status: 'exhausted', updatedAt: nowIso };
        continue;
      }
      const updated: RecoverableAiPromptRecord = {
        ...r,
        status: 'recovering',
        attempts: r.attempts + 1,
        updatedAt: nowIso,
      };
      records[i] = updated;
      claimed.push(updated);
    }

    if (claimed.length > 0) {
      this.saveRecords(records);
    }
    return claimed;
  }

  requeueStuckRecovering(staleAfterMs = 120_000, nowMs = Date.now()): number {
    const records = [...this.loadRecords()];
    let changed = 0;
    const nowIso = new Date(nowMs).toISOString();
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.status !== 'recovering') continue;
      const updatedMs = Date.parse(r.updatedAt) || 0;
      if (nowMs - updatedMs >= staleAfterMs) {
        records[i] = {
          ...r,
          status: r.attempts >= r.maxAttempts ? 'exhausted' : 'pending_recovery',
          updatedAt: nowIso,
          nextAttemptAt: new Date(nowMs + 1000).toISOString(),
        };
        changed += 1;
      }
    }
    if (changed > 0) {
      this.saveRecords(records);
    }
    return changed;
  }

  markRecovered(
    id: string,
    assistantMessageId: string,
    nowMs = Date.now()
  ): RecoverableAiPromptRecord | null {
    const records = [...this.loadRecords()];
    const idx = records.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const existing = records[idx];
    if (existing.status === 'recovered' && existing.recoveredMessageId) {
      return existing;
    }
    const nowIso = new Date(nowMs).toISOString();
    const updated: RecoverableAiPromptRecord = {
      ...existing,
      status: 'recovered',
      recoveredAt: nowIso,
      recoveredMessageId: assistantMessageId,
      updatedAt: nowIso,
      lastErrorSummary: undefined,
    };
    records[idx] = updated;
    this.saveRecords(records);
    return updated;
  }

  markFailed(
    id: string,
    summary: string,
    permanent = false,
    nowMs = Date.now()
  ): RecoverableAiPromptRecord | null {
    const records = [...this.loadRecords()];
    const idx = records.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const existing = records[idx];
    const nowIso = new Date(nowMs).toISOString();
    const exhausted = permanent || existing.attempts >= existing.maxAttempts;
    const nextDelay = computeRecoveryNextDelayMs(existing.attempts, this.baseBackoffMs);
    const updated: RecoverableAiPromptRecord = {
      ...existing,
      status: exhausted ? 'exhausted' : 'pending_recovery',
      updatedAt: nowIso,
      nextAttemptAt: exhausted ? existing.nextAttemptAt : new Date(nowMs + nextDelay).toISOString(),
      lastErrorSummary: sanitizeDiagnosticText(summary, 240),
    };
    records[idx] = updated;
    this.saveRecords(records);
    return updated;
  }

  async processRecoveryBatch(params: {
    executor: (record: RecoverableAiPromptRecord) => Promise<{
      text: string;
      modelId?: string;
      roleLabel?: string;
    }>;
    onConversationAppend?: (
      record: RecoverableAiPromptRecord,
      reply: {
        messageId: string;
        text: string;
        modelId: string;
        roleLabel?: string;
      }
    ) => Promise<void> | void;
    onRecordOutcome?: (outcome: {
      record: RecoverableAiPromptRecord;
      succeeded: boolean;
      errorSummary?: string;
    }) => void;
    circuitBreakers?: Map<string, CircuitBreaker>;
    limit?: number;
    nowMs?: number;
  }): Promise<ProcessRecoveryBatchResult> {
    if (this.isProcessing) {
      return {
        attempted: 0,
        recovered: 0,
        failed: 0,
        skippedBecauseBreakersOpen: false,
        recoveredRecords: [],
      };
    }

    const nowMs = params.nowMs ?? Date.now();
    this.requeueStuckRecovering(120_000, nowMs);

    if (params.circuitBreakers && areAllModelBreakersOpen(params.circuitBreakers, nowMs)) {
      return {
        attempted: 0,
        recovered: 0,
        failed: 0,
        skippedBecauseBreakersOpen: true,
        recoveredRecords: [],
      };
    }

    const claimed = this.claimDue(params.limit ?? 2, nowMs);
    if (claimed.length === 0) {
      return {
        attempted: 0,
        recovered: 0,
        failed: 0,
        skippedBecauseBreakersOpen: false,
        recoveredRecords: [],
      };
    }

    this.isProcessing = true;
    let recovered = 0;
    let failed = 0;
    const recoveredRecords: ProcessRecoveryBatchResult['recoveredRecords'] = [];

    try {
      for (const record of claimed) {
        try {
          const result = await params.executor(record);
          const cleanText = typeof result?.text === 'string' ? result.text.trim() : '';
          if (!cleanText) {
            throw new Error('Upstream returned empty response during recovery');
          }
          const messageId = deterministicRecoveredMessageId(record.requestId);
          const finalModelId = result.modelId || record.modelId;

          if (params.onConversationAppend) {
            await params.onConversationAppend(record, {
              messageId,
              text: cleanText,
              modelId: finalModelId,
              roleLabel: result.roleLabel,
            });
          }

          const marked = this.markRecovered(record.id, messageId, Date.now()) ?? record;
          recovered += 1;
          recoveredRecords.push({
            record: marked,
            messageId,
            text: cleanText,
            modelId: finalModelId,
          });
          params.onRecordOutcome?.({ record: marked, succeeded: true });
        } catch (err) {
          failed += 1;
          const permanent =
            isNonRetryableConfigError(err) ||
            isPayloadTooLargeOrContextError(err) ||
            isHardBillingQuotaError(err);
          const summary = sanitizeDiagnosticText(err, 220) || 'Recovery attempt failed';
          const marked = this.markFailed(record.id, summary, permanent, Date.now()) ?? record;
          params.onRecordOutcome?.({ record: marked, succeeded: false, errorSummary: summary });
        }
      }
    } finally {
      this.isProcessing = false;
    }

    return {
      attempted: claimed.length,
      recovered,
      failed,
      skippedBecauseBreakersOpen: false,
      recoveredRecords,
    };
  }
}
