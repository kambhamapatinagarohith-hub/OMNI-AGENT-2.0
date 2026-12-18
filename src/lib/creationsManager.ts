import {
  normalizeSourceStudio,
  type AssetSourceStudio,
  type BulkDeleteCreationsResult,
  type CreationDeleteItemInput,
  type CreationDeleteResult,
  type CreationKind,
  type CreationRenameResult,
  type CreationsDateFilter,
  type CreationsFilterCategory,
  type CreationsListCounts,
  type CreationsListResponse,
  type CreationsSortMode,
  type PersistCreationResult,
  type UnifiedCreationRecord,
} from './creationsShared.ts';
import {
  extensionForImageMime,
  extractAndSanitizeSvg,
  getDimensionsForAspectRatio,
  validateAspectRatio,
  validateImageQuality,
  validateImageUploadPayload,
  type ConfinedMediaStore,
  type StoredMediaEntry,
} from './imageService.ts';
import type { ServerWorkspaceStore } from './serverStore.ts';
import {
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
  validateGeneratedDocumentBuffer,
  type ConfinedDocumentStore,
  type DocumentOwnerContext,
} from './universalDocumentEngine.ts';
import {
  buildDocumentFileName,
  normalizeUniversalFormat,
  type DocumentCategory,
  type GeneratedDocumentRecord,
} from './documentEngineShared.ts';

export interface CreationsRequester {
  requesterId: string;
  requesterEmail: string;
  isGuest: boolean;
  guestSessionId?: string;
}

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export class CreationsManager {
  private readonly documentStore: ConfinedDocumentStore;
  private readonly mediaStore: ConfinedMediaStore;
  private readonly workspaceStore: ServerWorkspaceStore;

  constructor(params: {
    documentStore: ConfinedDocumentStore;
    mediaStore: ConfinedMediaStore;
    workspaceStore: ServerWorkspaceStore;
  }) {
    this.documentStore = params.documentStore;
    this.mediaStore = params.mediaStore;
    this.workspaceStore = params.workspaceStore;
  }

  private documentToCreation(
    doc: GeneratedDocumentRecord,
    requesterId?: string
  ): UnifiedCreationRecord {
    const isDeleted = Boolean(doc.isDeleted);
    const saveStatus = doc.saveStatus ?? (doc.verified === false ? 'failed' : 'saved');
    const sourceStudio = normalizeSourceStudio(doc.sourceStudio, 'document_studio');
    const version = doc.version ?? 1;
    const versionId = doc.versionId ?? `v${version}`;
    const storageReference = doc.storageReference ?? `vault://documents/${doc.id}`;
    return {
      id: doc.id,
      assetId: doc.id,
      ...(requesterId ? { userId: requesterId } : {}),
      kind: 'document',
      assetType: 'DOCUMENT',
      title: doc.title,
      assetName: doc.title,
      fileName: doc.fileName,
      format: doc.format,
      assetFormat: doc.format.toUpperCase(),
      mimeType: doc.mimeType,
      category: doc.category,
      sizeBytes: doc.sizeBytes,
      status: 'ready',
      saveStatus,
      sourceStudio,
      storageReference,
      verified: doc.verified,
      version,
      versionId,
      isDeleted,
      ...(doc.idempotencyKey ? { idempotencyKey: doc.idempotencyKey } : {}),
      groupId: doc.groupId,
      sourcePrompt: doc.sourcePrompt,
      summary: doc.summary,
      conversationId: doc.conversationId,
      downloadUrl: doc.downloadUrl,
      previewUrl: doc.previewUrl,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt || doc.createdAt,
      documentRecord: {
        ...doc,
        version,
        versionId,
        sourceStudio,
        saveStatus,
        storageReference,
        isDeleted,
      },
    };
  }

  private mediaToCreation(
    entry: StoredMediaEntry,
    requesterId?: string
  ): UnifiedCreationRecord {
    const attachment = this.mediaStore.toPublicAttachment(entry);
    const title = entry.title || entry.prompt || entry.fileName || `Visual (${entry.id.slice(-4)})`;
    const fileName = entry.fileName || `${entry.id}.${entry.extension}`;
    const sourceStudio = normalizeSourceStudio(
      attachment.sourceStudio ?? entry.sourceStudio,
      'image_studio'
    );
    const saveStatus = attachment.saveStatus ?? 'saved';
    const version = attachment.version ?? entry.version ?? 1;
    const versionId = attachment.versionId ?? entry.versionId ?? `v${version}`;
    const storageReference =
      attachment.storageReference ?? entry.storageReference ?? `vault://media/${entry.id}`;
    const isDeleted = Boolean(
      attachment.isDeleted ||
        entry.isDeleted ||
        (entry.deletionStatus && entry.deletionStatus !== 'active')
    );
    return {
      id: entry.id,
      assetId: entry.id,
      ...(requesterId ? { userId: requesterId } : {}),
      kind: 'image',
      assetType: 'IMAGE',
      title,
      assetName: title,
      fileName,
      format: entry.extension,
      assetFormat: entry.extension.toUpperCase(),
      mimeType: entry.mimeType,
      category: 'image',
      sizeBytes: entry.sizeBytes,
      status: entry.deletionStatus === 'cleanup_pending' ? 'cleanup_pending' : 'ready',
      saveStatus,
      sourceStudio,
      storageReference,
      verified: saveStatus === 'saved',
      source: entry.source,
      aspectRatio: entry.aspectRatio,
      quality: entry.quality,
      version,
      versionId,
      isDeleted,
      ...(entry.idempotencyKey ? { idempotencyKey: entry.idempotencyKey } : {}),
      sourcePrompt: entry.prompt,
      conversationId: entry.conversationId,
      downloadUrl: attachment.url,
      previewUrl: attachment.url,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt || entry.createdAt,
      imageAttachment: attachment,
    };
  }

  private matchesDateFilter(
    item: UnifiedCreationRecord,
    dateFilter: CreationsDateFilter,
    nowMs: number
  ): boolean {
    if (dateFilter === 'all') return true;
    const ts = Date.parse(item.createdAt || item.updatedAt);
    if (!Number.isFinite(ts)) return false;
    if (dateFilter === 'today') {
      const nowDate = new Date(nowMs);
      const startOfDay = Date.UTC(
        nowDate.getUTCFullYear(),
        nowDate.getUTCMonth(),
        nowDate.getUTCDate()
      );
      // Include local-day tolerant 24h window or same UTC calendar day
      return ts >= Math.min(startOfDay, nowMs - DAY_MS);
    }
    if (dateFilter === 'last_7_days') {
      return ts >= nowMs - 7 * DAY_MS;
    }
    if (dateFilter === 'last_30_days') {
      return ts >= nowMs - 30 * DAY_MS;
    }
    return true;
  }

  listUnifiedCreations(
    requester: CreationsRequester,
    options?: {
      category?: CreationsFilterCategory;
      query?: string;
      format?: string;
      dateFilter?: CreationsDateFilter;
      sort?: CreationsSortMode;
      limit?: number;
      nowMs?: number;
    }
  ): CreationsListResponse {
    const docs = this.documentStore.listOwnerDocuments({
      requesterId: requester.requesterId,
      requesterEmail: requester.requesterEmail,
      isGuest: requester.isGuest,
      limit: 200,
    });
    const media = this.mediaStore.listOwnerMedia({
      requesterId: requester.requesterId,
      requesterEmail: requester.requesterEmail,
      isGuest: requester.isGuest,
      limit: 200,
    });

    const allItems: UnifiedCreationRecord[] = [
      ...docs.map((d) => this.documentToCreation(d, requester.requesterId)),
      ...media.map((m) => this.mediaToCreation(m, requester.requesterId)),
    ];

    const nowMs = options?.nowMs ?? Date.now();
    const recentCutoff = nowMs - RECENT_WINDOW_MS;

    const counts: CreationsListCounts = {
      all: allItems.length,
      documents: docs.length,
      images: media.length,
      recent: allItems.filter((item) => {
        const ts = Date.parse(item.updatedAt || item.createdAt);
        return Number.isFinite(ts) && ts >= recentCutoff;
      }).length,
    };

    const category = options?.category ?? 'all';
    const query = (options?.query ?? '').trim().toLowerCase();
    const formatFilter = (options?.format ?? '').trim().toLowerCase();
    const dateFilter = options?.dateFilter ?? 'all';
    const sort = options?.sort ?? 'newest';

    let filtered = allItems.filter((item) => {
      if (category === 'documents' && item.kind !== 'document') return false;
      if (category === 'images' && item.kind !== 'image') return false;
      if (category === 'recent') {
        const ts = Date.parse(item.updatedAt || item.createdAt);
        if (!Number.isFinite(ts) || ts < recentCutoff) return false;
      }
      if (!this.matchesDateFilter(item, dateFilter, nowMs)) {
        return false;
      }
      if (formatFilter && formatFilter !== 'all') {
        if (item.format.toLowerCase() !== formatFilter) return false;
      }
      if (query) {
        const hay = `${item.title} ${item.fileName} ${item.format} ${item.category ?? ''} ${item.sourceStudio} ${item.sourcePrompt ?? ''} ${item.summary ?? ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sort === 'oldest') {
        return (a.updatedAt || a.createdAt).localeCompare(b.updatedAt || b.createdAt);
      }
      if (sort === 'name') {
        return a.title.localeCompare(b.title);
      }
      if (sort === 'size') {
        return b.sizeBytes - a.sizeBytes;
      }
      return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
    });

    const limit = Math.max(1, Math.min(options?.limit ?? 240, 300));
    filtered = filtered.slice(0, limit);

    return {
      creations: filtered,
      counts,
    };
  }

  verifyAndPersistCreation(params: {
    requester: CreationsRequester;
    owner: DocumentOwnerContext;
    kind: CreationKind;
    assetId?: string;
    idempotencyKey?: string;
    sourceStudio?: AssetSourceStudio;
    conversationId?: string;
    title?: string;
    format?: string;
    category?: DocumentCategory;
    sourcePrompt?: string;
    fallbackTextContent?: string;
    fallbackSvgOrBase64?: string;
    fallbackMimeType?: string;
    aspectRatio?: string;
    quality?: string;
  }):
    | ({ ok: true } & PersistCreationResult)
    | { ok: false; status: 400 | 403 | 404 | 422; error: string } {
    if (params.kind === 'document') {
      if (params.assetId?.trim() || params.idempotencyKey?.trim()) {
        const reconciled = this.documentStore.reconcileDocumentRecord({
          docId: params.assetId,
          idempotencyKey: params.idempotencyKey,
          requesterId: params.requester.requesterId,
          requesterEmail: params.requester.requesterEmail,
          isGuest: params.requester.isGuest,
          sourceStudio: params.sourceStudio,
          conversationId: params.conversationId,
        });
        if (reconciled.ok) {
          if (!reconciled.fileVerified) {
            return {
              ok: false,
              status: 422,
              error: 'Document metadata exists, but stored file verification failed on disk.',
            };
          }
          return {
            ok: true,
            creation: this.documentToCreation(reconciled.record, params.requester.requesterId),
            deduplicated: reconciled.deduplicated,
            verified: true,
          };
        }
        if (reconciled.status === 403) {
          return { ok: false, status: 403, error: reconciled.error };
        }
      }

      const fallbackText = params.fallbackTextContent?.trim() ?? '';
      if (!fallbackText) {
        return { ok: false, status: 404, error: 'Document record not found for persistence.' };
      }

      const targetFormat = normalizeUniversalFormat(params.format) ?? 'md';
      const title = params.title?.trim() || 'Recovered Document';
      const category = params.category ?? 'general';
      const spec = normalizeStructuredDocumentSpec(
        {
          title,
          category,
          summary: params.sourcePrompt?.trim() || `Saved ${title}`,
          markdownContent: fallbackText,
        },
        title,
        category
      );
      const buffer = renderStructuredDocumentToBuffer(spec, targetFormat);
      const provisionalName = buildDocumentFileName(spec.title, targetFormat, spec.variantLabel);
      const qa = validateGeneratedDocumentBuffer(targetFormat, buffer, provisionalName);
      const saved = this.documentStore.saveDocument({
        spec,
        format: targetFormat,
        buffer,
        verified: qa.verified,
        verificationSummary: qa.summary,
        owner: params.owner,
        sourcePrompt: params.sourcePrompt,
        conversationId: params.conversationId,
        sourceStudio: normalizeSourceStudio(params.sourceStudio, 'document_studio'),
        idempotencyKey: params.idempotencyKey,
      });
      return {
        ok: true,
        creation: this.documentToCreation(saved, params.requester.requesterId),
        deduplicated: false,
        verified: saved.saveStatus === 'saved',
      };
    }

    if (params.assetId?.trim() || params.idempotencyKey?.trim()) {
      const reconciled = this.mediaStore.reconcileMediaRecord({
        mediaId: params.assetId,
        idempotencyKey: params.idempotencyKey,
        requesterId: params.requester.requesterId,
        requesterEmail: params.requester.requesterEmail,
        isGuest: params.requester.isGuest,
        sourceStudio: params.sourceStudio,
        conversationId: params.conversationId,
      });
      if (reconciled.ok) {
        if (!reconciled.fileVerified) {
          return {
            ok: false,
            status: 422,
            error: 'Image metadata exists, but stored file verification failed on disk.',
          };
        }
        return {
          ok: true,
          creation: this.mediaToCreation(reconciled.entry, params.requester.requesterId),
          deduplicated: reconciled.deduplicated,
          verified: true,
        };
      }
      if (reconciled.status === 403) {
        return { ok: false, status: 403, error: reconciled.error };
      }
    }

    const fallbackPayload = params.fallbackSvgOrBase64?.trim() ?? '';
    if (!fallbackPayload) {
      return { ok: false, status: 404, error: 'Image record not found for persistence.' };
    }

    const aspectRatio = validateAspectRatio(params.aspectRatio);
    const quality = validateImageQuality(params.quality);
    const dims = getDimensionsForAspectRatio(aspectRatio, quality);

    let buffer: Buffer;
    let mimeType: string;
    if (fallbackPayload.includes('<svg')) {
      const sanitized = extractAndSanitizeSvg(fallbackPayload, dims);
      if (!sanitized) {
        return { ok: false, status: 400, error: 'Fallback SVG payload is invalid.' };
      }
      buffer = Buffer.from(sanitized.svg, 'utf8');
      mimeType = 'image/svg+xml';
    } else {
      const validated = validateImageUploadPayload({
        base64Data: fallbackPayload,
        declaredMimeType: params.fallbackMimeType,
      });
      if (!validated.ok) {
        return { ok: false, status: 400, error: validated.error };
      }
      buffer = validated.buffer;
      mimeType = validated.mimeType;
    }

    const saved = this.mediaStore.saveMediaBuffer({
      buffer,
      mimeType,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail,
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      title: params.title,
      fileName: params.title
        ? `${params.title.slice(0, 60)}.${extensionForImageMime(mimeType)}`
        : undefined,
      prompt: params.sourcePrompt,
      aspectRatio,
      quality,
      source: 'generated',
      sourceStudio: normalizeSourceStudio(params.sourceStudio, 'image_studio'),
      idempotencyKey: params.idempotencyKey,
      conversationId: params.conversationId,
    });
    return {
      ok: true,
      creation: this.mediaToCreation(saved.entry, params.requester.requesterId),
      deduplicated: false,
      verified: true,
    };
  }

  renameOwnedCreation(params: {
    requester: CreationsRequester;
    kind: CreationKind;
    id: string;
    newTitle: string;
  }):
    | { ok: true; result: CreationRenameResult }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    if (params.kind === 'document') {
      const renamed = this.documentStore.renameOwnedDocument({
        docId: params.id,
        requesterId: params.requester.requesterId,
        requesterEmail: params.requester.requesterEmail,
        isGuest: params.requester.isGuest,
        newTitle: params.newTitle,
      });
      if (!renamed.ok) return renamed;

      this.workspaceStore.renameCreationReference({
        ownerEmail: params.requester.requesterEmail,
        isGuest: params.requester.isGuest,
        guestSessionId: params.requester.guestSessionId,
        kind: 'document',
        assetId: params.id,
        newTitle: renamed.record.title,
        newFileName: renamed.record.fileName,
      });

      return {
        ok: true,
        result: {
          ok: true,
          kind: 'document',
          id: renamed.record.id,
          title: renamed.record.title,
          fileName: renamed.record.fileName,
          updatedAt: renamed.record.updatedAt || renamed.record.createdAt,
          documentRecord: renamed.record,
        },
      };
    }

    const renamed = this.mediaStore.renameOwnedMedia({
      mediaId: params.id,
      requesterId: params.requester.requesterId,
      requesterEmail: params.requester.requesterEmail,
      isGuest: params.requester.isGuest,
      newTitle: params.newTitle,
    });
    if (!renamed.ok) return renamed;

    const publicImg = renamed.attachment;
    this.workspaceStore.renameCreationReference({
      ownerEmail: params.requester.requesterEmail,
      isGuest: params.requester.isGuest,
      guestSessionId: params.requester.guestSessionId,
      kind: 'image',
      assetId: params.id,
      newTitle: renamed.entry.title || params.newTitle,
      newFileName: renamed.entry.fileName,
    });

    return {
      ok: true,
      result: {
        ok: true,
        kind: 'image',
        id: renamed.entry.id,
        title: renamed.entry.title || params.newTitle,
        fileName: renamed.entry.fileName || publicImg.fileName || `${renamed.entry.id}.${renamed.entry.extension}`,
        updatedAt: renamed.entry.updatedAt || renamed.entry.createdAt,
        imageAttachment: publicImg,
      },
    };
  }

  deleteOwnedCreation(params: {
    requester: CreationsRequester;
    kind: CreationKind;
    id: string;
  }): CreationDeleteResult {
    if (params.kind === 'document') {
      const outcome = this.documentStore.deleteOwnedDocument({
        docId: params.id,
        requesterId: params.requester.requesterId,
        requesterEmail: params.requester.requesterEmail,
        isGuest: params.requester.isGuest,
      });
      if (!outcome.ok) {
        return {
          ok: false,
          kind: 'document',
          id: params.id,
          status: outcome.status,
          error: outcome.error,
          storageCleaned: false,
          cleanupPending: false,
          conversationsUpdated: 0,
        };
      }
      const conversationsUpdated = this.workspaceStore.unlinkCreationReference({
        ownerEmail: params.requester.requesterEmail,
        isGuest: params.requester.isGuest,
        guestSessionId: params.requester.guestSessionId,
        kind: 'document',
        assetId: params.id,
      });
      return {
        ok: true,
        kind: 'document',
        id: params.id,
        storageCleaned: outcome.storageCleaned,
        cleanupPending: outcome.cleanupPending,
        ...(outcome.cleanupError ? { error: outcome.cleanupError } : {}),
        conversationsUpdated,
      };
    }

    const outcome = this.mediaStore.deleteOwnedMedia({
      mediaId: params.id,
      requesterId: params.requester.requesterId,
      requesterEmail: params.requester.requesterEmail,
      isGuest: params.requester.isGuest,
    });
    if (!outcome.ok) {
      return {
        ok: false,
        kind: 'image',
        id: params.id,
        status: outcome.status,
        error: outcome.error,
        storageCleaned: false,
        cleanupPending: false,
        conversationsUpdated: 0,
      };
    }
    const conversationsUpdated = this.workspaceStore.unlinkCreationReference({
      ownerEmail: params.requester.requesterEmail,
      isGuest: params.requester.isGuest,
      guestSessionId: params.requester.guestSessionId,
      kind: 'image',
      assetId: params.id,
    });
    return {
      ok: true,
      kind: 'image',
      id: params.id,
      storageCleaned: outcome.storageCleaned,
      cleanupPending: outcome.cleanupPending,
      ...(outcome.cleanupError ? { error: outcome.cleanupError } : {}),
      conversationsUpdated,
    };
  }

  bulkDeleteOwnedCreations(params: {
    requester: CreationsRequester;
    items: CreationDeleteItemInput[];
  }): BulkDeleteCreationsResult {
    const deleted: CreationDeleteItemInput[] = [];
    const failed: Array<CreationDeleteItemInput & { status: number; error: string }> = [];
    let storageCleanedCount = 0;
    let cleanupPendingCount = 0;
    let conversationsUpdated = 0;

    const seen = new Set<string>();
    for (const item of params.items) {
      if (!item || (item.kind !== 'document' && item.kind !== 'image') || !item.id?.trim()) {
        continue;
      }
      const key = `${item.kind}:${item.id.trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const res = this.deleteOwnedCreation({
        requester: params.requester,
        kind: item.kind,
        id: item.id.trim(),
      });
      if (res.ok) {
        deleted.push({ kind: item.kind, id: item.id.trim() });
        if (res.storageCleaned) storageCleanedCount++;
        if (res.cleanupPending) cleanupPendingCount++;
        conversationsUpdated += res.conversationsUpdated;
      } else {
        failed.push({
          kind: item.kind,
          id: item.id.trim(),
          status: res.status ?? 404,
          error: res.error ?? 'Unable to delete item.',
        });
      }
    }

    return {
      ok: deleted.length > 0 || failed.length === 0,
      deleted,
      failed,
      storageCleanedCount,
      cleanupPendingCount,
      conversationsUpdated,
    };
  }
}
