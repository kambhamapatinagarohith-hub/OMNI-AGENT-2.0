/**
 * In-memory sliding-window rate limiter for API protection and burst control.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private blockedCount = 0;
  private allowedCount = 0;

  constructor(params: { windowMs: number; maxRequests: number }) {
    this.windowMs = Math.max(1000, params.windowMs);
    this.maxRequests = Math.max(1, params.maxRequests);
  }

  check(key: string, nowMs = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.blockedCount += 1;
      this.buckets.set(key, active);
      const oldest = active[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    this.allowedCount += 1;

    // Periodic pruning so buckets map stays bounded
    if (this.buckets.size > 500) {
      for (const [k, list] of this.buckets.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSec: 0,
    };
  }

  getStats(): {
    activeKeys: number;
    allowedCount: number;
    blockedCount: number;
    windowMs: number;
    maxRequests: number;
  } {
    return {
      activeKeys: this.buckets.size,
      allowedCount: this.allowedCount,
      blockedCount: this.blockedCount,
      windowMs: this.windowMs,
      maxRequests: this.maxRequests,
    };
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

/**
 * Bounded LRU cache with per-entry TTL for RAG query results and computed diagnostics.
 */
export class LruTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private hits = 0;
  private misses = 0;

  constructor(params: { maxEntries?: number; defaultTtlMs?: number } = {}) {
    this.maxEntries = Math.max(10, params.maxEntries ?? 120);
    this.defaultTtlMs = Math.max(1000, params.defaultTtlMs ?? 60_000);
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expiresAtMs <= nowMs) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh recency order
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: T, ttlMs?: number, nowMs = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAtMs: nowMs + Math.max(500, ttlMs ?? this.defaultTtlMs),
    });
  }

  clear(): void {
    this.store.clear();
  }

  getStats(): {
    size: number;
    maxEntries: number;
    hits: number;
    misses: number;
    hitRatePct: number;
  } {
    const total = this.hits + this.misses;
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Math.round((this.hits / total) * 100) : 0,
    };
  }
}

interface TokenUsageEvent {
  ts: number;
  tokens: number;
}

interface UserTokenBucket {
  events: TokenUsageEvent[];
  requests: number[];
}

export interface TokenQuotaCheckResult {
  allowed: boolean;
  reason?: 'token_quota' | 'request_quota';
  remainingTokens: number;
  remainingRequests: number;
  retryAfterSec: number;
  usedTokensWindow: number;
  limitTokensWindow: number;
}

/**
 * Per-user sliding-window token & request quota tracker so one heavy workload
 * cannot starve shared upstream provider capacity while keeping privileged admins elevated.
 */
export class PerUserTokenQuotaTracker {
  private readonly buckets = new Map<string, UserTokenBucket>();
  private readonly windowMs: number;
  private readonly hourlyTokenLimit: number;
  private readonly hourlyRequestLimit: number;
  private readonly privilegedMultiplier: number;
  private blockedCount = 0;
  private totalTokensRecorded = 0;

  constructor(
    params: {
      windowMs?: number;
      hourlyTokenLimit?: number;
      hourlyRequestLimit?: number;
      privilegedMultiplier?: number;
    } = {}
  ) {
    this.windowMs = Math.max(60_000, params.windowMs ?? 60 * 60_000);
    this.hourlyTokenLimit = Math.max(10_000, params.hourlyTokenLimit ?? 650_000);
    this.hourlyRequestLimit = Math.max(10, params.hourlyRequestLimit ?? 240);
    this.privilegedMultiplier = Math.max(1, params.privilegedMultiplier ?? 4);
  }

  private normalizeKey(userKey: string): string {
    return (userKey || 'anon').trim().toLowerCase() || 'anon';
  }

  private getPrunedBucket(key: string, nowMs: number): UserTokenBucket {
    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(key) ?? { events: [], requests: [] };
    const events = existing.events.filter((e) => e.ts > cutoff);
    const requests = existing.requests.filter((ts) => ts > cutoff);
    const pruned: UserTokenBucket = { events, requests };
    this.buckets.set(key, pruned);
    return pruned;
  }

  check(
    userKey: string,
    options?: { isPrivileged?: boolean; nowMs?: number }
  ): TokenQuotaCheckResult {
    const nowMs = options?.nowMs ?? Date.now();
    const mult = options?.isPrivileged ? this.privilegedMultiplier : 1;
    const limitTokensWindow = this.hourlyTokenLimit * mult;
    const limitRequestsWindow = this.hourlyRequestLimit * mult;

    const normKey = this.normalizeKey(userKey);
    const bucket = this.getPrunedBucket(normKey, nowMs);
    const usedTokensWindow = bucket.events.reduce((sum, e) => sum + e.tokens, 0);

    if (bucket.requests.length >= limitRequestsWindow) {
      this.blockedCount += 1;
      const oldestReq = bucket.requests[0] ?? nowMs;
      return {
        allowed: false,
        reason: 'request_quota',
        remainingTokens: Math.max(0, limitTokensWindow - usedTokensWindow),
        remainingRequests: 0,
        retryAfterSec: Math.max(5, Math.ceil((oldestReq + this.windowMs - nowMs) / 1000)),
        usedTokensWindow,
        limitTokensWindow,
      };
    }

    if (usedTokensWindow >= limitTokensWindow) {
      this.blockedCount += 1;
      const oldestEv = bucket.events[0]?.ts ?? nowMs;
      return {
        allowed: false,
        reason: 'token_quota',
        remainingTokens: 0,
        remainingRequests: Math.max(0, limitRequestsWindow - bucket.requests.length),
        retryAfterSec: Math.max(10, Math.ceil((oldestEv + this.windowMs - nowMs) / 1000)),
        usedTokensWindow,
        limitTokensWindow,
      };
    }

    bucket.requests.push(nowMs);
    if (this.buckets.size > 1000) {
      const cutoff = nowMs - this.windowMs;
      for (const [k, b] of this.buckets.entries()) {
        if (
          (b.events.length === 0 || b.events[b.events.length - 1].ts <= cutoff) &&
          (b.requests.length === 0 || b.requests[b.requests.length - 1] <= cutoff)
        ) {
          this.buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remainingTokens: Math.max(0, limitTokensWindow - usedTokensWindow),
      remainingRequests: Math.max(0, limitRequestsWindow - bucket.requests.length),
      retryAfterSec: 0,
      usedTokensWindow,
      limitTokensWindow,
    };
  }

  recordUsage(userKey: string, totalTokens: number, nowMs = Date.now()): void {
    const safeTokens = Number.isFinite(totalTokens) ? Math.max(0, Math.round(totalTokens)) : 0;
    if (safeTokens <= 0) return;
    const normKey = this.normalizeKey(userKey);
    const bucket = this.getPrunedBucket(normKey, nowMs);
    bucket.events.push({ ts: nowMs, tokens: safeTokens });
    this.totalTokensRecorded += safeTokens;
  }

  getStats(): {
    trackedUsers: number;
    totalTokensRecorded: number;
    blockedCount: number;
    hourlyTokenLimit: number;
    hourlyRequestLimit: number;
  } {
    return {
      trackedUsers: this.buckets.size,
      totalTokensRecorded: this.totalTokensRecorded,
      blockedCount: this.blockedCount,
      hourlyTokenLimit: this.hourlyTokenLimit,
      hourlyRequestLimit: this.hourlyRequestLimit,
    };
  }
}

