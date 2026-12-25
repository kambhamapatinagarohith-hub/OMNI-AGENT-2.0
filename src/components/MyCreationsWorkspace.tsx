import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatSaveStatusLabel,
  formatSourceStudioLabel,
  type AssetSaveStatus,
  type CreationsDateFilter,
  type CreationsFilterCategory,
  type CreationsListCounts,
  type CreationsSortMode,
  type UnifiedCreationRecord,
} from '../lib/creationsShared';
import {
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  type GeneratedDocumentRecord,
  type UniversalDocumentFormat,
} from '../lib/documentEngineShared';
import {
  downloadUniversalDocumentFile,
  GuestRestrictedError,
  listCreationsApi,
  performUniversalDocumentActionApi,
  regenerateImageApi,
  renameCreationApi,
} from '../lib/autonomousClient';
import {
  assetPersistenceEngine,
  type PendingAssetSyncItem,
} from '../lib/assetPersistenceQueue';
import {
  isCloudCreationsSyncAvailable,
  reconcileCreationsWithCloud,
  syncSingleCreationToCloud,
} from '../lib/creationsCloudSync';
import type { GuestConversionReason } from '../lib/guestAccess';
import type { ChatImageAttachment } from '../types/chat';
import {
  AuthenticatedImage,
  downloadAuthenticatedImage,
} from './AuthenticatedImage';
import type { DeleteCreationTarget } from './DeleteConfirmationModal';
import {
  formatDocumentSize,
  renderUniversalFormatIcon,
} from './GeneratedDocumentCard';

interface MyCreationsWorkspaceProps {
  refreshSignal?: number;
  onInspectDocument: (doc: GeneratedDocumentRecord) => void;
  onEditImage: (image: ChatImageAttachment) => void;
  onRequestDelete: (items: DeleteCreationTarget[]) => void;
  onRenamed?: (payload: {
    kind: 'document' | 'image';
    id: string;
    title: string;
    fileName: string;
    document?: GeneratedDocumentRecord;
    image?: ChatImageAttachment;
  }) => void;
  onImageRegenerated?: (image: ChatImageAttachment) => void;
  onDocumentRegenerated?: (doc: GeneratedDocumentRecord) => void;
  onNotify: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
}

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function MyCreationsWorkspace({
  refreshSignal = 0,
  onInspectDocument,
  onEditImage,
  onRequestDelete,
  onRenamed,
  onImageRegenerated,
  onDocumentRegenerated,
  onNotify,
  onRequestGuestConversion,
}: MyCreationsWorkspaceProps) {
  const [category, setCategory] = useState<CreationsFilterCategory>('all');
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<CreationsDateFilter>('all');
  const [sort, setSort] = useState<CreationsSortMode>('newest');
  const [items, setItems] = useState<UnifiedCreationRecord[]>([]);
  const [queueItems, setQueueItems] = useState<PendingAssetSyncItem[]>([]);
  const [counts, setCounts] = useState<CreationsListCounts>({
    all: 0,
    documents: 0,
    images: 0,
    recent: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    image: ChatImageAttachment;
    objectUrl: string;
  } | null>(null);

  const loadCreations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCreationsApi({
        category,
        query: query.trim() || undefined,
        format: formatFilter !== 'all' ? formatFilter : undefined,
        dateFilter,
        sort,
        limit: 2000,
      });
      setItems(res.creations);
      setCounts(res.counts);
      setSelectedKeys((prev) => {
        if (prev.size === 0) return prev;
        const valid = new Set(res.creations.map((item) => `${item.kind}:${item.id}`));
        const next = new Set<string>();
        for (const k of prev) {
          if (valid.has(k)) next.add(k);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load My Creations.');
    } finally {
      setLoading(false);
    }
  }, [category, query, formatFilter, dateFilter, sort]);

  const [cloudSyncing, setCloudSyncing] = useState(false);

  const runCloudSync = useCallback(
    async (localRows?: ReadonlyArray<UnifiedCreationRecord>) => {
      if (!isCloudCreationsSyncAvailable()) return;
      setCloudSyncing(true);
      try {
        const summary = await reconcileCreationsWithCloud(localRows);
        if (summary.restored > 0) {
          onNotify(
            'success',
            `Restored ${summary.restored} creation${summary.restored === 1 ? '' : 's'} from permanent cloud backup.`
          );
          await loadCreations();
        }
      } catch {
        // non-blocking background sync
      } finally {
        setCloudSyncing(false);
      }
    },
    [loadCreations, onNotify]
  );

  useEffect(() => {
    void loadCreations();
  }, [loadCreations, refreshSignal]);

  useEffect(() => {
    if (!isCloudCreationsSyncAvailable()) return;
    void runCloudSync();
  }, [refreshSignal, runCloudSync]);

  useEffect(() => {
    const unsubQueue = assetPersistenceEngine.subscribe(setQueueItems);
    const unsubSaved = assetPersistenceEngine.onAssetSaved((saved) => {
      void loadCreations();
      if (saved?.creation?.id && isCloudCreationsSyncAvailable()) {
        void syncSingleCreationToCloud(saved.creation.kind, saved.creation.id);
      }
    });
    return () => {
      unsubQueue();
      unsubSaved();
    };
  }, [loadCreations]);

  const availableFormats = useMemo(() => {
    const fmts = new Set<string>();
    for (const item of items) {
      if (item.format) fmts.add(item.format.toLowerCase());
    }
    return [...fmts].sort();
  }, [items]);

  const unsavedQueueItems = useMemo(() => {
    const existingIds = new Set(items.map((it) => it.id));
    const q = query.trim().toLowerCase();
    return queueItems.filter((entry) => {
      if (entry.saveStatus === 'saved') return false;
      if (entry.assetId && existingIds.has(entry.assetId)) return false;
      if (category === 'documents' && entry.kind !== 'document') return false;
      if (category === 'images' && entry.kind !== 'image') return false;
      if (formatFilter !== 'all' && entry.format.toLowerCase() !== formatFilter.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${entry.title} ${entry.fileName} ${entry.format}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queueItems, items, category, formatFilter, query]);

  const toggleSelect = (item: UnifiedCreationRecord) => {
    const key = `${item.kind}:${item.id}`;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allSelected = items.length > 0 && items.every((it) => selectedKeys.has(`${it.kind}:${it.id}`));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
      return;
    }
    setSelectedKeys(new Set(items.map((it) => `${it.kind}:${it.id}`)));
  };

  const handleBulkDelete = () => {
    const targets: DeleteCreationTarget[] = items
      .filter((it) => selectedKeys.has(`${it.kind}:${it.id}`))
      .map((it) => ({ kind: it.kind, id: it.id, title: it.title }));
    if (targets.length === 0) return;
    onRequestDelete(targets);
  };

  const startRename = (item: UnifiedCreationRecord) => {
    setEditingKey(`${item.kind}:${item.id}`);
    setRenameDraft(item.title);
  };

  const commitRename = async (item: UnifiedCreationRecord) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      onNotify('warning', 'Please enter a title before saving.');
      return;
    }
    const key = `${item.kind}:${item.id}`;
    setRenamingKey(key);
    try {
      const res = await renameCreationApi({
        kind: item.kind,
        id: item.id,
        title: trimmed,
      });
      setEditingKey(null);
      setItems((prev) =>
        prev.map((row) =>
          row.kind === item.kind && row.id === item.id
            ? {
                ...row,
                title: res.title,
                fileName: res.fileName,
                updatedAt: res.updatedAt,
                documentRecord: res.documentRecord ?? row.documentRecord,
                imageAttachment: res.imageAttachment ?? row.imageAttachment,
              }
            : row
        )
      );
      if (isCloudCreationsSyncAvailable()) {
        void syncSingleCreationToCloud(item.kind, item.id);
      }
      onRenamed?.({
        kind: item.kind,
        id: item.id,
        title: res.title,
        fileName: res.fileName,
        document: res.documentRecord,
        image: res.imageAttachment,
      });
      onNotify('success', `Renamed to "${res.title}"`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Rename failed.');
    } finally {
      setRenamingKey(null);
    }
  };

  const handleDownloadItem = async (item: UnifiedCreationRecord) => {
    const key = `dl:${item.kind}:${item.id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    try {
      if (item.kind === 'document' && item.documentRecord) {
        await downloadUniversalDocumentFile(item.documentRecord);
        onNotify('success', `Downloaded ${item.documentRecord.fileName}`);
      } else if (item.kind === 'image' && item.imageAttachment) {
        const fmt =
          item.imageAttachment.mimeType === 'image/svg+xml'
            ? 'svg'
            : item.imageAttachment.mimeType === 'image/jpeg'
              ? 'jpeg'
              : item.imageAttachment.mimeType === 'image/webp'
                ? 'webp'
                : 'png';
        const name = await downloadAuthenticatedImage(item.imageAttachment, fmt);
        onNotify('success', `Downloaded ${name}`);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRegenerateItem = async (item: UnifiedCreationRecord) => {
    const key = `regen:${item.kind}:${item.id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    try {
      if (item.kind === 'document' && item.documentRecord) {
        const res = await performUniversalDocumentActionApi({
          docId: item.documentRecord.id,
          action: 'regenerate',
        });
        onDocumentRegenerated?.(res.document);
        onNotify('success', `Regenerated "${res.document.title}"`);
        await loadCreations();
      } else if (item.kind === 'image' && item.imageAttachment) {
        const res = await regenerateImageApi({
          sourceMediaId: item.imageAttachment.id,
          conversationId: item.conversationId,
        });
        onImageRegenerated?.(res.image);
        onNotify('success', `Regenerated "${res.image.title || res.image.fileName || 'visual'}"`);
        await loadCreations();
      }
    } catch (err) {
      if (err instanceof GuestRestrictedError) {
        onRequestGuestConversion?.(err.conversionReason);
      }
      onNotify('error', err instanceof Error ? err.message : 'Regeneration failed.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const categoryTabs: ReadonlyArray<{
    id: CreationsFilterCategory;
    label: string;
    count: number;
    icon: typeof Layers;
  }> = [
    { id: 'all', label: 'All Creations', count: counts.all, icon: Layers },
    { id: 'documents', label: 'Documents', count: counts.documents, icon: FileText },
    { id: 'images', label: 'Images', count: counts.images, icon: ImageIcon },
    { id: 'recent', label: 'Recent Creations', count: counts.recent, icon: Clock },
  ];

  return (
    <div
      data-testid="my-creations-workspace"
      className="flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6"
    >
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce3f2] pb-4 dark:border-[#1d2d57]">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#141b3a] dark:text-white">
                My Creations
              </h1>
              <span
                data-testid="creations-auto-save-notice"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Automatically saved to your records.
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#52607a] dark:text-slate-400">
              Centralized records manager for every generated document, presentation, spreadsheet, and AI visual.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedKeys.size > 0 && (
              <button
                type="button"
                data-testid="creations-bulk-delete-btn"
                onClick={handleBulkDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#be123c] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#9f1239] dark:bg-rose-600 dark:hover:bg-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete Selected ({selectedKeys.size})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadCreations();
                void runCloudSync();
              }}
              disabled={loading || cloudSyncing}
              aria-label="Refresh creations"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs font-semibold text-[#1e295b] transition-colors hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || cloudSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{cloudSyncing ? 'Syncing…' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Category Tabs & Filters */}
        <div className="flex flex-col gap-3 rounded-2xl border border-[#dce3f2] bg-white p-3.5 shadow-xs dark:border-[#1f3263] dark:bg-[#0b1533]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Creation categories">
              {categoryTabs.map((tab) => {
                const Icon = tab.icon;
                const active = category === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={`creations-tab-${tab.id}`}
                    aria-selected={active}
                    onClick={() => {
                      setCategory(tab.id);
                      setFormatFilter('all');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'omni-btn-primary text-white shadow-2xs'
                        : 'border border-[#dce3f2] bg-[#f8faff] text-[#2b364f] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:bg-[#15244d]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#e6ecfa] text-[#1e295b] dark:bg-[#162754] dark:text-slate-200'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {items.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1 text-[11px] font-semibold text-[#1e295b] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
              >
                {allSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-[#64748b]" aria-hidden="true" />
                )}
                <span>{allSelected ? 'Clear Selection' : 'Select All'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[#eef2fa] pt-2.5 dark:border-[#1b2b55]">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search creations by title, file name, or format…"
                aria-label="Search My Creations"
                data-testid="creations-search-input"
                className="w-full rounded-xl border border-[#cfd8ec] bg-[#f8faff] py-1.5 pl-8 pr-3 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
              />
            </div>

            <select
              aria-label="Filter creations by format"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="rounded-xl border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1.5 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
            >
              <option value="all">All formats</option>
              {availableFormats.map((fmt) => (
                <option key={fmt} value={fmt}>
                  .{fmt.toUpperCase()}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter creations by date"
              data-testid="creations-date-filter"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as CreationsDateFilter)}
              className="rounded-xl border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1.5 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
            >
              <option value="all">All dates</option>
              <option value="today">Today</option>
              <option value="last_7_days">Last 7 days</option>
              <option value="last_30_days">Last 30 days</option>
            </select>

            <select
              aria-label="Sort creations"
              value={sort}
              onChange={(e) => setSort(e.target.value as CreationsSortMode)}
              className="rounded-xl border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1.5 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name (A–Z)</option>
              <option value="size">Largest file</option>
            </select>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {unsavedQueueItems.length > 0 && (
          <div
            data-testid="creations-recovery-queue"
            className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-500/40 dark:bg-amber-950/25"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Background Persistence Queue ({unsavedQueueItems.length})
              </span>
              <button
                type="button"
                onClick={() => void assetPersistenceEngine.flushPending()}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#0d1836] dark:text-amber-200"
              >
                Retry All
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {unsavedQueueItems.map((qItem) => (
                <div
                  key={qItem.key}
                  data-testid={`pending-creation-card-${qItem.key}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 text-xs dark:border-amber-500/30 dark:bg-[#0b1533]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-[#141b3a] dark:text-white">
                        {qItem.title}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          qItem.saveStatus === 'failed'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : qItem.saveStatus === 'saving'
                              ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {formatSaveStatusLabel(qItem.saveStatus)}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[10.5px] text-[#52607a] dark:text-slate-400">
                      {formatSourceStudioLabel(qItem.sourceStudio)} · .{qItem.format.toUpperCase()} · {formatDateShort(qItem.createdAt)}
                    </div>
                    {qItem.lastError && (
                      <p className="line-clamp-1 text-[11px] text-rose-700 dark:text-rose-300">
                        {qItem.lastError}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`retry-save-btn-${qItem.key}`}
                      onClick={() => void assetPersistenceEngine.retryAsset(qItem.key)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1d4ed8]"
                    >
                      <RotateCw className="h-3 w-3" aria-hidden="true" />
                      <span>Retry Save</span>
                    </button>
                    {qItem.saveStatus === 'failed' && (
                      <button
                        type="button"
                        onClick={() => assetPersistenceEngine.dismissAsset(qItem.key)}
                        aria-label={`Dismiss ${qItem.title}`}
                        className="rounded-lg border border-[#cfd8ec] p-1 text-[#52607a] hover:bg-[#eef2ff] dark:border-[#24396b] dark:text-slate-300"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#dce3f2] bg-white py-20 text-xs text-[#52607a] dark:border-[#1f3263] dark:bg-[#0b1533] dark:text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" aria-hidden="true" />
            Loading your creations…
          </div>
        ) : items.length === 0 && unsavedQueueItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#cfd8ec] bg-white/80 px-6 py-16 text-center dark:border-[#223564] dark:bg-[#0b1533]/80">
            <FolderOpen className="mb-3 h-9 w-9 text-[#94a3b8] dark:text-slate-500" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#141b3a] dark:text-white">
              No creations found in this view
            </p>
            <p className="mt-1 max-w-md text-xs text-[#52607a] dark:text-slate-400">
              Generate documents or images from AI Chat, Document Studio, or Image Studio and manage everything right here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {items.map((item) => {
              const key = `${item.kind}:${item.id}`;
              const isSelected = selectedKeys.has(key);
              const isEditing = editingKey === key;
              const isRenaming = renamingKey === key;
              const isRegenerating = busyActionKey === `regen:${key}`;
              const isDownloading = busyActionKey === `dl:${key}`;

              return (
                <article
                  key={key}
                  data-testid={`creation-card-${item.kind}-${item.id}`}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border bg-white p-4 shadow-xs transition-colors dark:bg-[#0b1533] ${
                    isSelected
                      ? 'border-[#2563eb] ring-1 ring-[#2563eb]/30 dark:border-sky-400'
                      : 'border-[#dce3f2] hover:border-[#9fb4e8] dark:border-[#1f3263] dark:hover:border-[#3b5aa3]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSelect(item)}
                      aria-label={isSelected ? `Deselect ${item.title}` : `Select ${item.title}`}
                      aria-pressed={isSelected}
                      className="mt-0.5 shrink-0 rounded text-[#52607a] hover:text-[#2563eb] dark:text-slate-400 dark:hover:text-sky-300"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                      ) : (
                        <Square className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    {item.kind === 'image' && item.imageAttachment ? (
                      <AuthenticatedImage
                        image={item.imageAttachment}
                        compact
                        onPreview={(img, url) => setLightboxImage({ image: img, objectUrl: url })}
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#d6e0f5] bg-[#f8faff] dark:border-[#24396b] dark:bg-[#0e1c3f]">
                        {item.documentRecord
                          ? renderUniversalFormatIcon(item.documentRecord.format)
                          : renderUniversalFormatIcon((item.format as UniversalDocumentFormat) || 'pdf')}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void commitRename(item);
                              } else if (e.key === 'Escape') {
                                setEditingKey(null);
                              }
                            }}
                            aria-label="New creation title"
                            data-testid={`rename-input-${item.id}`}
                            autoFocus
                            className="min-w-0 flex-1 rounded-lg border border-[#2563eb] bg-white px-2 py-1 text-xs font-semibold text-[#141b3a] focus:outline-none dark:border-sky-400 dark:bg-[#081127] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={isRenaming}
                            data-testid={`rename-save-btn-${item.id}`}
                            onClick={() => void commitRename(item)}
                            aria-label="Save name"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                          >
                            {isRenaming ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isRenaming}
                            onClick={() => setEditingKey(null)}
                            aria-label="Cancel rename"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#cfd8ec] text-[#52607a] hover:bg-[#eef2ff] dark:border-[#24396b] dark:text-slate-300"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h3 className="truncate text-[13px] font-bold text-[#141b3a] dark:text-white">
                            {item.title}
                          </h3>
                          <span className="rounded-md bg-[#eef2ff] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                            {item.kind === 'document' ? 'Document' : 'Image'}
                          </span>
                          <span className="font-mono text-[10px] font-bold uppercase text-[#2563eb] dark:text-sky-300">
                            .{item.format}
                          </span>
                        </div>
                      )}

                      <p className="truncate font-mono text-[11px] text-[#52607a] dark:text-slate-400">
                        {item.fileName}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#52607a] dark:text-slate-400">
                        <span>
                          {item.kind === 'document' && item.documentRecord
                            ? `${getDocumentCategoryLabel(item.documentRecord.category)} · ${DOCUMENT_FORMAT_META[item.documentRecord.format]?.label ?? item.format.toUpperCase()}`
                            : item.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatSourceStudioLabel(item.sourceStudio)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatDocumentSize(item.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span title={`Updated ${formatDateShort(item.updatedAt || item.createdAt)}`}>
                          Created {formatDateShort(item.createdAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        {(() => {
                          const liveQueueMatch = queueItems.find((q) => q.assetId === item.id);
                          const effectiveStatus: AssetSaveStatus =
                            liveQueueMatch?.saveStatus ??
                            item.saveStatus ??
                            (item.verified === false ? 'failed' : 'saved');
                          const statusText =
                            item.status === 'cleanup_pending'
                              ? 'Pending cleanup'
                              : formatSaveStatusLabel(effectiveStatus);
                          const pillStyle =
                            effectiveStatus === 'failed' || item.status === 'cleanup_pending'
                              ? 'text-rose-700 dark:text-rose-300'
                              : effectiveStatus === 'pending'
                                ? 'text-amber-700 dark:text-amber-300'
                                : effectiveStatus === 'saving'
                                  ? 'text-sky-700 dark:text-sky-300'
                                  : 'text-emerald-700 dark:text-emerald-300';
                          return (
                            <span
                              data-testid={`creation-save-status-${item.id}`}
                              className={`inline-flex items-center gap-1 font-medium ${pillStyle}`}
                            >
                              {effectiveStatus === 'failed' ? (
                                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                              ) : effectiveStatus === 'pending' ? (
                                <Clock className="h-3 w-3" aria-hidden="true" />
                              ) : effectiveStatus === 'saving' ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              )}
                              {statusText}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Operations Bar: Preview | Download | Rename | Edit | Regenerate | Delete */}
                  <div className="flex flex-wrap items-center gap-1 border-t border-[#eef2fa] pt-2.5 dark:border-[#1b2b55]">
                    <button
                      type="button"
                      data-testid={`creation-preview-btn-${item.id}`}
                      onClick={() => {
                        if (item.kind === 'document' && item.documentRecord) {
                          onInspectDocument(item.documentRecord);
                        } else if (item.kind === 'image' && item.imageAttachment) {
                          onEditImage(item.imageAttachment);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2 py-1 text-[11px] font-semibold text-[#1e295b] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]"
                    >
                      <Eye className="h-3 w-3 text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      disabled={isDownloading}
                      data-testid={`creation-download-btn-${item.id}`}
                      onClick={() => void handleDownloadItem(item)}
                      className="omni-btn-primary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>Download</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`creation-rename-btn-${item.id}`}
                      onClick={() => startRename(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2 py-1 text-[11px] font-semibold text-[#1e295b] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Rename</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`creation-edit-btn-${item.id}`}
                      onClick={() => {
                        if (item.kind === 'document' && item.documentRecord) {
                          onInspectDocument(item.documentRecord);
                        } else if (item.kind === 'image' && item.imageAttachment) {
                          onEditImage(item.imageAttachment);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2 py-1 text-[11px] font-semibold text-[#3730a3] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-indigo-300 dark:hover:bg-[#15244d]"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      disabled={isRegenerating}
                      data-testid={`creation-regenerate-btn-${item.id}`}
                      onClick={() => void handleRegenerateItem(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2 py-1 text-[11px] font-semibold text-[#1e295b] hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
                    >
                      {isRegenerating ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>Regenerate</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`creation-delete-btn-${item.id}`}
                      onClick={() =>
                        onRequestDelete([{ kind: item.kind, id: item.id, title: item.title }])
                      }
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11px] font-semibold text-[#be123c] hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/80"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060d1f]/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#cfd8ec] bg-white text-[#141b3a] shadow-2xl dark:border-[#2a407a] dark:bg-[#081127] dark:text-slate-200"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e1e7f5] bg-[#f8faff] px-4 py-3 text-xs dark:border-[#1c2e5b] dark:bg-[#0c1631]">
              <span className="truncate font-semibold">
                {lightboxImage.image.title || lightboxImage.image.fileName || lightboxImage.image.prompt || 'Visual Preview'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const target = lightboxImage.image;
                    setLightboxImage(null);
                    onEditImage(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1 font-semibold text-[#3730a3] hover:bg-[#eef2ff] dark:border-indigo-400/40 dark:bg-indigo-950/70 dark:text-indigo-200"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit in Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-[#52607a] hover:bg-[#e5ecfa] dark:text-slate-400 dark:hover:bg-[#14234a]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#eff3fb] p-4 dark:bg-[#040917]">
              <img
                src={lightboxImage.objectUrl}
                alt={lightboxImage.image.title || lightboxImage.image.prompt || 'Preview'}
                className="max-h-[75vh] max-w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
