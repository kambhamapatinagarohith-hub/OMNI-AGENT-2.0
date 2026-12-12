export type AiQueuePriority = 'realtime_stream' | 'chat' | 'autonomous';

export interface AiQueueEnqueueOptions {
  userKey?: string;
  priority?: AiQueuePriority;
  signal?: AbortSignal;
  timeoutMs?: number;
  requestId?: string;
}

export interface AiQueueSnapshot {
  maxGlobalConcurrent: number;
  maxPerUserConcurrent: number;
  maxQueueSize: number;
  activeCount: number;
  queuedCount: number;
  activeUsersCount: number;
  totalDispatched: number;
  totalCompleted: number;
  totalRejected: number;
  totalTimedOut: number;
  totalCancelled: number;
  avgQueueWaitMs: number;
  p95QueueWaitMs: number;
  maxQueueWaitMs: number;
  byPriority: Record<AiQueuePriority, number>;
}

export interface AiQueueEnqueueResult<T> {
  value: T;
  queueWaitMs: number;
}

export class AiQueueFullError extends Error {
  readonly status = 503;
  readonly retryable = true;
  constructor(message = 'The AI service is currently handling peak load. Please retry in a few seconds.') {
    super(message);
    this.name = 'AiQueueFullError';
  }
}

export class AiQueueTimeoutError extends Error {
  readonly status = 504;
  readonly retryable = true;
  constructor(waitMs: number) {
    super(`Request timed out waiting in AI execution queue after ${waitMs}ms.`);
    this.name = 'AiQueueTimeoutError';
  }
}

export class AiQueueAbortedError extends Error {
  readonly status = 499;
  readonly retryable = false;
  constructor(message = 'Request cancelled while waiting in AI queue.') {
    super(message);
    this.name = 'AbortError';
  }
}

interface Waiter {
  id: number;
  userKey: string;
  priority: AiQueuePriority;
  priorityRank: number;
  enqueuedAtMs: number;
  signal?: AbortSignal;
  onAbort?: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
  resolve: (waitMs: number) => void;
  reject: (err: Error) => void;
}

const PRIORITY_RANK: Record<AiQueuePriority, number> = {
  realtime_stream: 3,
  chat: 2,
  autonomous: 1,
};

const MAX_WAIT_SAMPLES = 200;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Math.round(sorted[idx]);
}

/**
 * Bounded, fair, priority-aware AI execution queue.
 * - Limits simultaneous upstream AI calls globally (`maxGlobalConcurrent`) to prevent 429 burst overload.
 * - Enforces per-user fairness (`maxPerUserConcurrent`) so one heavy user or autonomous workflow never starves interactive users.
 * - Supports immediate AbortSignal cancellation while queued without leaking capacity.
 */
export class AiExecutionQueue {
  private readonly maxGlobalConcurrent: number;
  private readonly maxPerUserConcurrent: number;
  private readonly maxQueueSize: number;
  private readonly defaultQueueTimeoutMs: number;

  private activeCount = 0;
  private nextWaiterId = 1;
  private readonly activeByUser = new Map<string, number>();
  private readonly waiters: Waiter[] = [];
  private readonly waitSamplesMs: number[] = [];

  private totalDispatched = 0;
  private totalCompleted = 0;
  private totalRejected = 0;
  private totalTimedOut = 0;
  private totalCancelled = 0;
  private maxQueueWaitMs = 0;
  private lastServedUserKey = '';

  constructor(options?: {
    maxGlobalConcurrent?: number;
    maxPerUserConcurrent?: number;
    maxQueueSize?: number;
    defaultQueueTimeoutMs?: number;
  }) {
    this.maxGlobalConcurrent = Math.max(1, Math.round(options?.maxGlobalConcurrent ?? 8));
    this.maxPerUserConcurrent = Math.max(1, Math.round(options?.maxPerUserConcurrent ?? 3));
    this.maxQueueSize = Math.max(1, Math.round(options?.maxQueueSize ?? 64));
    this.defaultQueueTimeoutMs = Math.max(250, Math.round(options?.defaultQueueTimeoutMs ?? 25_000));
  }

  private normalizeUserKey(userKey?: string): string {
    const clean = (userKey ?? '').trim().toLowerCase();
    return clean || 'anonymous';
  }

  private getUserActiveCount(userKey: string): number {
    return this.activeByUser.get(userKey) ?? 0;
  }

  private incrementActive(userKey: string): void {
    this.activeCount += 1;
    this.activeByUser.set(userKey, this.getUserActiveCount(userKey) + 1);
    this.lastServedUserKey = userKey;
  }

  private decrementActive(userKey: string): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const nextUser = this.getUserActiveCount(userKey) - 1;
    if (nextUser <= 0) {
      this.activeByUser.delete(userKey);
    } else {
      this.activeByUser.set(userKey, nextUser);
    }
  }

  private recordWaitSample(waitMs: number): void {
    const safeWait = Math.max(0, Math.round(waitMs));
    this.waitSamplesMs.push(safeWait);
    if (this.waitSamplesMs.length > MAX_WAIT_SAMPLES) {
      this.waitSamplesMs.splice(0, this.waitSamplesMs.length - MAX_WAIT_SAMPLES);
    }
    if (safeWait > this.maxQueueWaitMs) {
      this.maxQueueWaitMs = safeWait;
    }
  }

  private cleanupWaiter(waiter: Waiter): void {
    if (waiter.timer) {
      clearTimeout(waiter.timer);
      waiter.timer = null;
    }
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
    const idx = this.waiters.indexOf(waiter);
    if (idx >= 0) {
      this.waiters.splice(idx, 1);
    }
  }

  private dispatchNext(): void {
    while (this.activeCount < this.maxGlobalConcurrent && this.waiters.length > 0) {
      // Pick highest priority waiter whose per-user concurrency is below limit.
      // Tie-break fairly by preferring users different from `lastServedUserKey` when queue is backed up.
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 0; i < this.waiters.length; i++) {
        const w = this.waiters[i];
        if (w.settled) continue;
        if (this.getUserActiveCount(w.userKey) >= this.maxPerUserConcurrent) {
          continue;
        }
        const fairnessBonus = w.userKey !== this.lastServedUserKey ? 0.5 : 0;
        const ageBonus = Math.min(0.4, (Date.now() - w.enqueuedAtMs) / 60_000);
        const score = w.priorityRank + fairnessBonus + ageBonus;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      if (bestIdx < 0) {
        // Remaining waiters belong to users currently at per-user limit
        break;
      }

      const chosen = this.waiters[bestIdx];
      chosen.settled = true;
      this.cleanupWaiter(chosen);

      if (chosen.signal?.aborted) {
        this.totalCancelled += 1;
        chosen.reject(new AiQueueAbortedError());
        continue;
      }

      const waitMs = Math.max(0, Date.now() - chosen.enqueuedAtMs);
      this.incrementActive(chosen.userKey);
      this.totalDispatched += 1;
      this.recordWaitSample(waitMs);
      chosen.resolve(waitMs);
    }
  }

  async acquireSlot(options?: AiQueueEnqueueOptions): Promise<{ waitMs: number; release: () => void }> {
    if (options?.signal?.aborted) {
      this.totalCancelled += 1;
      throw new AiQueueAbortedError();
    }

    const userKey = this.normalizeUserKey(options?.userKey);
    const priority: AiQueuePriority = options?.priority ?? 'chat';

    // Fast path: immediate execution when capacity exists globally & per user and no higher priority waiter is stuck
    if (
      this.activeCount < this.maxGlobalConcurrent &&
      this.getUserActiveCount(userKey) < this.maxPerUserConcurrent &&
      !this.waiters.some(
        (w) =>
          w.priorityRank >= PRIORITY_RANK[priority] &&
          this.getUserActiveCount(w.userKey) < this.maxPerUserConcurrent
      )
    ) {
      this.incrementActive(userKey);
      this.totalDispatched += 1;
      this.recordWaitSample(0);
      let released = false;
      return {
        waitMs: 0,
        release: () => {
          if (released) return;
          released = true;
          this.totalCompleted += 1;
          this.decrementActive(userKey);
          this.dispatchNext();
        },
      };
    }

    if (this.waiters.length >= this.maxQueueSize) {
      this.totalRejected += 1;
      throw new AiQueueFullError();
    }

    const timeoutMs = Math.max(100, Math.round(options?.timeoutMs ?? this.defaultQueueTimeoutMs));
    const waitMs = await new Promise<number>((resolve, reject) => {
      const waiter: Waiter = {
        id: this.nextWaiterId++,
        userKey,
        priority,
        priorityRank: PRIORITY_RANK[priority],
        enqueuedAtMs: Date.now(),
        signal: options?.signal,
        timer: null,
        settled: false,
        resolve,
        reject,
      };

      waiter.timer = setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        this.cleanupWaiter(waiter);
        this.totalTimedOut += 1;
        reject(new AiQueueTimeoutError(timeoutMs));
      }, timeoutMs);

      if (waiter.signal) {
        waiter.onAbort = () => {
          if (waiter.settled) return;
          waiter.settled = true;
          this.cleanupWaiter(waiter);
          this.totalCancelled += 1;
          reject(new AiQueueAbortedError());
        };
        waiter.signal.addEventListener('abort', waiter.onAbort, { once: true });
      }

      this.waiters.push(waiter);
    });

    let released = false;
    return {
      waitMs,
      release: () => {
        if (released) return;
        released = true;
        this.totalCompleted += 1;
        this.decrementActive(userKey);
        this.dispatchNext();
      },
    };
  }

  async run<T>(
    options: AiQueueEnqueueOptions,
    taskFn: (meta: { queueWaitMs: number }) => Promise<T>
  ): Promise<AiQueueEnqueueResult<T>> {
    const slot = await this.acquireSlot(options);
    try {
      const value = await taskFn({ queueWaitMs: slot.waitMs });
      return { value, queueWaitMs: slot.waitMs };
    } finally {
      slot.release();
    }
  }

  getSnapshot(): AiQueueSnapshot {
    const sorted = [...this.waitSamplesMs].sort((a, b) => a - b);
    const avgQueueWaitMs =
      this.waitSamplesMs.length > 0
        ? Math.round(this.waitSamplesMs.reduce((s, n) => s + n, 0) / this.waitSamplesMs.length)
        : 0;
    const byPriority: Record<AiQueuePriority, number> = {
      realtime_stream: 0,
      chat: 0,
      autonomous: 0,
    };
    for (const w of this.waiters) {
      byPriority[w.priority] += 1;
    }

    return {
      maxGlobalConcurrent: this.maxGlobalConcurrent,
      maxPerUserConcurrent: this.maxPerUserConcurrent,
      maxQueueSize: this.maxQueueSize,
      activeCount: this.activeCount,
      queuedCount: this.waiters.length,
      activeUsersCount: this.activeByUser.size,
      totalDispatched: this.totalDispatched,
      totalCompleted: this.totalCompleted,
      totalRejected: this.totalRejected,
      totalTimedOut: this.totalTimedOut,
      totalCancelled: this.totalCancelled,
      avgQueueWaitMs,
      p95QueueWaitMs: percentile(sorted, 0.95),
      maxQueueWaitMs: this.maxQueueWaitMs,
      byPriority,
    };
  }
}

export const sharedAiExecutionQueue = new AiExecutionQueue({
  maxGlobalConcurrent: 8,
  maxPerUserConcurrent: 3,
  maxQueueSize: 64,
  defaultQueueTimeoutMs: 25_000,
});
