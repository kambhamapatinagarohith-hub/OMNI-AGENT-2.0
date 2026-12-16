import type {
  BulkDeleteCreationsResult,
  CreationDeleteItemInput,
  CreationDeleteResult,
  CreationKind,
  CreationRenameResult,
  CreationsFilterCategory,
  CreationsListCounts,
  CreationsListResponse,
  CreationsSortMode,
  UnifiedCreationRecord,
} from './creationsShared.ts';
import type { ConfinedMediaStore, StoredMediaEntry } from './imageService.ts';
import type { ServerWorkspaceStore } from './serverStore.ts';
import type { ConfinedDocumentStore } from './universalDocumentEngine.ts';
import type { GeneratedDocumentRecord } from './documentEngineShared.ts';

export interface CreationsRequester {
  requesterId: string;
  requesterEmail: string;
  isGuest: boolean;
  guestSessionId?: string;
}

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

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

  private documentToCreation(doc: GeneratedDocumentRecord): UnifiedCreationRecord {
    return {
      id: doc.id,
      kind: 'document',
      title: doc.title,
      fileName: doc.fileName,
      format: doc.format,
      mimeType: doc.mimeType,
      category: doc.category,
      sizeBytes: doc.sizeBytes,
      status: 'ready',
      verified: doc.verified,
      version: doc.version,
      groupId: doc.groupId,
      sourcePrompt: doc.sourcePrompt,
      summary: doc.summary,
      conversationId: doc.conversationId,
      downloadUrl: doc.downloadUrl,
      previewUrl: doc.previewUrl,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt || doc.createdAt,
      documentRecord: doc,
    };
  }

  private mediaToCreation(entry: StoredMediaEntry): UnifiedCreationRecord {
    const attachment = this.mediaStore.toPublicAttachment(entry);
    const title = entry.title || entry.prompt || entry.fileName || `Visual (${entry.id.slice(-4)})`;
    const fileName = entry.fileName || `${entry.id}.${entry.extension}`;
    return {
      id: entry.id,
      kind: 'image',
      title,
      fileName,
      format: entry.extension,
      mimeType: entry.mimeType,
      category: 'image',
      sizeBytes: entry.sizeBytes,
      status: entry.deletionStatus === 'cleanup_pending' ? 'cleanup_pending' : 'ready',
      source: entry.source,
      aspectRatio: entry.aspectRatio,
      quality: entry.quality,
      sourcePrompt: entry.prompt,
      conversationId: entry.conversationId,
      downloadUrl: attachment.url,
      previewUrl: attachment.url,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt || entry.createdAt,
      imageAttachment: attachment,
    };
  }

  listUnifiedCreations(
    requester: CreationsRequester,
    options?: {
      category?: CreationsFilterCategory;
      query?: string;
      format?: string;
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
      ...docs.map((d) => this.documentToCreation(d)),
      ...media.map((m) => this.mediaToCreation(m)),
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
    const sort = options?.sort ?? 'newest';

    let filtered = allItems.filter((item) => {
      if (category === 'documents' && item.kind !== 'document') return false;
      if (category === 'images' && item.kind !== 'image') return false;
      if (category === 'recent') {
        const ts = Date.parse(item.updatedAt || item.createdAt);
        if (!Number.isFinite(ts) || ts < recentCutoff) return false;
      }
      if (formatFilter && formatFilter !== 'all') {
        if (item.format.toLowerCase() !== formatFilter) return false;
      }
      if (query) {
        const hay = `${item.title} ${item.fileName} ${item.format} ${item.category ?? ''} ${item.sourcePrompt ?? ''} ${item.summary ?? ''}`.toLowerCase();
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
