import type {
  AssetSaveStatus,
  AssetSourceStudio,
  CreationKind,
  PersistCreationResult,
} from './creationsShared';

export interface AssetRecoveryPayload {
  format?: string;
  category?: string;
  sourcePrompt?: string;
  fallbackTextContent?: string;
  fallbackSvgOrBase64?: string;
  fallbackMimeType?: string;
  aspectRatio?: string;
  quality?: string;
}

export interface PendingAssetSyncItem {
  key: string;
  assetId?: string;
  kind: CreationKind;
  title: string;
  fileName: string;
  format: string;
  sourceStudio: AssetSourceStudio;
  conversationId?: string;
  idempotencyKey: string;
  saveStatus: AssetSaveStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  recoveryPayload?: AssetRecoveryPayload;
}

export interface AssetSyncStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistAssetInput {
  kind: CreationKind;
  assetId?: string;
  idempotencyKey?: string;
  sourceStudio?: AssetSourceStudio;
  conversationId?: string;
  title?: string;
  format?: string;
  category?: string;
  sourcePrompt?: string;
  fallbackTextContent?: string;
  fallbackSvgOrBase64?: string;
  fallbackMimeType?: string;
  aspectRatio?: string;
  quality?: string;
}

export type PersistAssetExecutor = (input: PersistAssetInput) => Promise<PersistCreationResult>;

const STORAGE_PREFIX = 'omniagent_asset_persistence_v1:';

function defaultBrowserStorage(): AssetSyncStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage restriction errors
  }
  return null;
}

function defaultOnlineCheck(): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
  } catch {
    // ignore
  }
  return true;
}

export function isTransientPersistenceError(err: unknown, isOnline = true): boolean {
  if (!isOnline) return true;
  if (!err || typeof err !== 'object') {
    const text = String(err ?? '').toLowerCase();
    return (
      text.includes('network') ||
      text.includes('fetch') ||
      text.includes('timeout') ||
      text.includes('offline') ||
      text.includes('abort')
    );
  }
  const obj = err as { status?: unknown; name?: unknown; message?: unknown };
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  if (status !== undefined) {
    if (status === 401 || status === 403 || status === 400 || status === 404 || status === 422) {
      return false;
    }
    if (status === 0 || status === 408 || status === 429 || status >= 500) {
      return true;
    }
  }
  const msg = `${typeof obj.name === 'string' ? obj.name : ''} ${
    typeof obj.message === 'string' ? obj.message : ''
  }`.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('offline') ||
    msg.includes('connection') ||
    msg.includes('abort') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429')
  );
}

export class AssetPersistenceEngine {
  private readonly storage: AssetSyncStorageAdapter | null;
  private persistFn: PersistAssetExecutor;
  private readonly isOnlineFn: () => boolean;
  private readonly baseDelayMs: number;
  private readonly maxAttempts: number;
  private userScope: string | null = null;
  private items = new Map<string, PendingAssetSyncItem>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private inFlight = new Set<string>();
  private listeners = new Set<(snapshot: PendingAssetSyncItem[]) => void>();
  private onSavedListeners = new Set<(result: PersistCreationResult) => void>();

  constructor(options?: {
    storage?: AssetSyncStorageAdapter | null;
    persistFn?: PersistAssetExecutor;
    isOnlineFn?: () => boolean;
    baseDelayMs?: number;
    maxAttempts?: number;
  }) {
    this.storage = options?.storage === undefined ? defaultBrowserStorage() : options.storage;
    this.persistFn =
      options?.persistFn ??
      (async () => {
        throw new Error('Persistence executor not configured.');
      });
    this.isOnlineFn = options?.isOnlineFn ?? defaultOnlineCheck;
    this.baseDelayMs = Math.max(20, options?.baseDelayMs ?? 1_500);
    this.maxAttempts = Math.max(1, options?.maxAttempts ?? 4);
  }

  configureExecutor(executor: PersistAssetExecutor): void {
    this.persistFn = executor;
  }

  private storageKeyForScope(scope: string): string {
    return `${STORAGE_PREFIX}${encodeURIComponent(scope)}`;
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private clearTimerForKey(key: string): void {
    const timer = this.timers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
  }

  private saveQueueToStorage(): void {
    if (!this.storage || !this.userScope) return;
    const key = this.storageKeyForScope(this.userScope);
    const persistable = [...this.items.values()].filter(
      (item) => item.saveStatus !== 'saved'
    );
    try {
      if (persistable.length === 0) {
        this.storage.removeItem(key);
      } else {
        this.storage.setItem(key, JSON.stringify(persistable.slice(-60)));
      }
    } catch {
      // ignore quota limits cleanly
    }
  }

  private loadQueueFromStorage(scope: string): void {
    this.items.clear();
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKeyForScope(scope));
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as PendingAssetSyncItem).key === 'string' &&
          typeof (item as PendingAssetSyncItem).idempotencyKey === 'string'
        ) {
          const record = item as PendingAssetSyncItem;
          if (record.saveStatus !== 'saved') {
            this.items.set(record.key, {
              ...record,
              saveStatus: record.saveStatus === 'failed' ? 'failed' : 'pending',
            });
          }
        }
      }
    } catch {
      // ignore malformed storage
    }
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // ignore subscriber errors
      }
    }
  }

  subscribe(listener: (snapshot: PendingAssetSyncItem[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  onAssetSaved(listener: (result: PersistCreationResult) => void): () => void {
    this.onSavedListeners.add(listener);
    return () => {
      this.onSavedListeners.delete(listener);
    };
  }

  getSnapshot(): PendingAssetSyncItem[] {
    return [...this.items.values()].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  getStatusForAsset(assetId: string, fallback: AssetSaveStatus = 'saved'): AssetSaveStatus {
    for (const item of this.items.values()) {
      if (item.assetId === assetId) {
        return item.saveStatus;
      }
    }
    return fallback;
  }

  setUserScope(scope: string | null): void {
    const normalized = scope?.trim() || null;
    if (normalized === this.userScope) return;
    this.clearAllTimers();
    this.inFlight.clear();
    this.userScope = normalized;
    if (!normalized) {
      this.items.clear();
      this.notify();
      return;
    }
    this.loadQueueFromStorage(normalized);
    this.notify();
    if (this.isOnlineFn()) {
      void this.flushPending();
    }
  }

  private findItemKey(params: { assetId?: string; idempotencyKey: string; kind: CreationKind }): string {
    if (params.assetId?.trim()) {
      const candidate = `${params.kind}:${params.assetId.trim()}`;
      if (this.items.has(candidate)) return candidate;
    }
    for (const [k, existing] of this.items.entries()) {
      if (
        existing.idempotencyKey === params.idempotencyKey ||
        (params.assetId && existing.assetId === params.assetId)
      ) {
        return k;
      }
    }
    return params.assetId?.trim()
      ? `${params.kind}:${params.assetId.trim()}`
      : `${params.kind}:${params.idempotencyKey}`;
  }

  async registerGeneratedAsset(params: {
    kind: CreationKind;
    assetId?: string;
    title: string;
    fileName: string;
    format: string;
    sourceStudio: AssetSourceStudio;
    conversationId?: string;
    idempotencyKey: string;
    recoveryPayload?: AssetRecoveryPayload;
  }): Promise<PendingAssetSyncItem> {
    const key = this.findItemKey({
      assetId: params.assetId,
      idempotencyKey: params.idempotencyKey,
      kind: params.kind,
    });
    const existing = this.items.get(key);
    if (existing && (existing.saveStatus === 'saved' || existing.saveStatus === 'saving')) {
      return existing;
    }

    const now = new Date().toISOString();
    const entry: PendingAssetSyncItem = {
      key,
      ...(params.assetId ? { assetId: params.assetId } : {}),
      kind: params.kind,
      title: params.title,
      fileName: params.fileName,
      format: params.format,
      sourceStudio: params.sourceStudio,
      ...(params.conversationId ? { conversationId: params.conversationId } : {}),
      idempotencyKey: params.idempotencyKey,
      saveStatus: 'saving',
      attempts: existing?.attempts ?? 0,
      maxAttempts: this.maxAttempts,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      ...(params.recoveryPayload ? { recoveryPayload: params.recoveryPayload } : {}),
    };

    this.items.set(key, entry);
    this.saveQueueToStorage();
    this.notify();
    await this.attemptPersist(key);
    return this.items.get(key) ?? entry;
  }

  private scheduleRetry(key: string, attempts: number): void {
    this.clearTimerForKey(key);
    const delayMs = Math.min(30_000, this.baseDelayMs * Math.pow(2, Math.max(0, attempts - 1)));
    const nextRetryAt = new Date(Date.now() + delayMs).toISOString();
    const current = this.items.get(key);
    if (current) {
      this.items.set(key, {
        ...current,
        nextRetryAt,
        updatedAt: new Date().toISOString(),
      });
      this.saveQueueToStorage();
      this.notify();
    }
    const timer = setTimeout(() => {
      this.timers.delete(key);
      void this.attemptPersist(key);
    }, delayMs);
    this.timers.set(key, timer);
  }

  async attemptPersist(key: string): Promise<boolean> {
    const item = this.items.get(key);
    if (!item || item.saveStatus === 'saved') return true;
    if (this.inFlight.has(key)) return false;

    const scopeAtStart = this.userScope;
    if (!this.isOnlineFn()) {
      this.items.set(key, {
        ...item,
        saveStatus: 'pending',
        lastError: 'Offline — queued automatically until connection returns.',
        updatedAt: new Date().toISOString(),
      });
      this.saveQueueToStorage();
      this.notify();
      return false;
    }

    this.clearTimerForKey(key);
    this.inFlight.add(key);
    const nextAttempt = item.attempts + 1;
    this.items.set(key, {
      ...item,
      saveStatus: 'saving',
      attempts: nextAttempt,
      updatedAt: new Date().toISOString(),
    });
    this.notify();

    try {
      const res = await this.persistFn({
        kind: item.kind,
        assetId: item.assetId,
        idempotencyKey: item.idempotencyKey,
        sourceStudio: item.sourceStudio,
        conversationId: item.conversationId,
        title: item.title,
        format: item.recoveryPayload?.format ?? item.format,
        category: item.recoveryPayload?.category,
        sourcePrompt: item.recoveryPayload?.sourcePrompt,
        fallbackTextContent: item.recoveryPayload?.fallbackTextContent,
        fallbackSvgOrBase64: item.recoveryPayload?.fallbackSvgOrBase64,
        fallbackMimeType: item.recoveryPayload?.fallbackMimeType,
        aspectRatio: item.recoveryPayload?.aspectRatio,
        quality: item.recoveryPayload?.quality,
      });
      if (this.userScope !== scopeAtStart) {
        return false;
      }
      if (!res.ok || !res.verified) {
        throw new Error('Asset persistence could not be verified on persistent storage.');
      }
      const savedNow = new Date().toISOString();
      this.items.set(key, {
        ...item,
        assetId: res.creation.id,
        saveStatus: 'saved',
        attempts: nextAttempt,
        lastError: undefined,
        nextRetryAt: undefined,
        recoveryPayload: undefined,
        updatedAt: savedNow,
      });
      this.saveQueueToStorage();
      this.notify();
      for (const cb of this.onSavedListeners) {
        try {
          cb(res);
        } catch {
          // ignore
        }
      }
      return true;
    } catch (err) {
      if (this.userScope !== scopeAtStart) {
        return false;
      }
      const latest = this.items.get(key) ?? item;
      const errMsg =
        err instanceof Error && err.message ? err.message : 'Unable to save asset to records.';
      const transient = isTransientPersistenceError(err, this.isOnlineFn());

      if (transient && nextAttempt < latest.maxAttempts) {
        this.items.set(key, {
          ...latest,
          saveStatus: 'pending',
          attempts: nextAttempt,
          lastError: errMsg,
          updatedAt: new Date().toISOString(),
        });
        this.scheduleRetry(key, nextAttempt);
      } else {
        this.items.set(key, {
          ...latest,
          saveStatus: 'failed',
          attempts: nextAttempt,
          lastError: errMsg,
          nextRetryAt: undefined,
          updatedAt: new Date().toISOString(),
        });
        this.saveQueueToStorage();
        this.notify();
      }
      return false;
    } finally {
      this.inFlight.delete(key);
    }
  }

  async retryAsset(key: string): Promise<boolean> {
    const item = this.items.get(key);
    if (!item) return false;
    this.items.set(key, {
      ...item,
      attempts: 0,
      maxAttempts: this.maxAttempts,
      saveStatus: 'pending',
      lastError: undefined,
      updatedAt: new Date().toISOString(),
    });
    this.saveQueueToStorage();
    this.notify();
    return this.attemptPersist(key);
  }

  dismissAsset(key: string): void {
    this.clearTimerForKey(key);
    this.items.delete(key);
    this.saveQueueToStorage();
    this.notify();
  }

  async flushPending(): Promise<void> {
    if (!this.userScope || !this.isOnlineFn()) return;
    const pendingKeys = [...this.items.values()]
      .filter((item) => item.saveStatus === 'pending')
      .map((item) => item.key);
    for (const key of pendingKeys) {
      await this.attemptPersist(key);
    }
  }

  handleOnline(): void {
    void this.flushPending();
  }
}

export const assetPersistenceEngine = new AssetPersistenceEngine();
