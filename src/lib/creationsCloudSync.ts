import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
} from './firebase';
import {
  computeCreationSyncDiff,
  MAX_CLOUD_BINARY_CHUNKS,
  MAX_CLOUD_CHUNK_CHARS,
  MAX_CLOUD_SPEC_CHUNKS,
  partitionPayloadIntoChunks,
  reassemblePayloadChunks,
  sanitizeCloudId,
  shouldSkipCloudMirror,
  VALID_CLOUD_ID_RE,
  type CloudCreationExportBundle,
  type CloudCreationMetadata,
  type CloudRestoreRequestPayload,
  type CloudSyncSummary,
} from './creationsCloudSyncShared';
import type { CreationKind, UnifiedCreationRecord } from './creationsShared';
import {
  exportCreationCloudBundleApi,
  listCreationsApi,
  restoreCreationFromCloudApi,
} from './autonomousClient';

const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'kambhamapatinagarohith@gmail.com';

const syncedCreationChecksums = new Map<string, string>();
let activeReconcilePromise: Promise<CloudSyncSummary> | null = null;

function getParentCollection(): { rootCollection: 'users' | 'super_admins'; uid: string } | null {
  if (!isFirebaseConfigured || !db || !auth?.currentUser || !auth.currentUser.emailVerified) {
    return null;
  }
  const uid = auth.currentUser.uid;
  if (!uid || !VALID_CLOUD_ID_RE.test(uid)) return null;
  const email = (auth.currentUser.email || '').trim().toLowerCase();
  const rootCollection = email === BOOTSTRAPPED_SUPER_ADMIN_EMAIL ? 'super_admins' : 'users';
  return { rootCollection, uid };
}

export function isCloudCreationsSyncAvailable(): boolean {
  return getParentCollection() !== null;
}

async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function buildMetadataPayload(
  uid: string,
  safeId: string,
  bundle: CloudCreationExportBundle,
  chunkCount: number,
  specChunkCount: number
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerId: uid,
    kind: bundle.kind,
    title: (bundle.title || 'Untitled Creation').trim().slice(0, 120) || 'Untitled Creation',
    fileName: (bundle.fileName || `${safeId}.${bundle.format}`).trim().slice(0, 160),
    format: bundle.format.trim().slice(0, 24) || 'pdf',
    mimeType: bundle.mimeType.trim().slice(0, 100) || 'application/octet-stream',
    sizeBytes: Math.max(0, Math.min(50_000_000, Math.round(bundle.sizeBytes))),
    sourceStudio: bundle.sourceStudio,
    version: Math.max(1, Math.min(10_000, Math.round(bundle.version || 1))),
    versionId: (bundle.versionId || 'v1').trim().slice(0, 32),
    storageReference: (bundle.storageReference || `vault://${bundle.kind === 'document' ? 'documents' : 'media'}/${safeId}`).slice(0, 160),
    verified: Boolean(bundle.verified),
    saveStatus: bundle.saveStatus === 'failed' ? 'failed' : 'saved',
    chunkCount,
    checksumSha256: bundle.checksumSha256,
    createdAtIso: (bundle.createdAt || new Date().toISOString()).slice(0, 40),
    updatedAtIso: (bundle.updatedAt || bundle.createdAt || new Date().toISOString()).slice(0, 40),
  };
  if (bundle.category) payload.category = bundle.category.slice(0, 48);
  if (bundle.source) payload.source = bundle.source;
  if (bundle.conversationId) {
    const safeConvId = sanitizeCloudId(bundle.conversationId);
    if (safeConvId && VALID_CLOUD_ID_RE.test(safeConvId)) {
      payload.conversationId = safeConvId;
    }
  }
  if (bundle.idempotencyKey) payload.idempotencyKey = bundle.idempotencyKey.slice(0, 128);
  if (bundle.sourcePrompt) payload.sourcePrompt = bundle.sourcePrompt.slice(0, 1200);
  if (bundle.summary) payload.summary = bundle.summary.slice(0, 2000);
  if (bundle.aspectRatio) payload.aspectRatio = bundle.aspectRatio.slice(0, 16);
  if (bundle.quality) payload.quality = bundle.quality.slice(0, 16);
  if (specChunkCount > 0) payload.specChunkCount = specChunkCount;
  return payload;
}

export async function syncCreationBundleToFirestore(
  bundle: CloudCreationExportBundle
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const ctx = getParentCollection();
  if (!ctx || !db) return { ok: false, skipped: true, reason: 'cloud_auth_inactive' };
  if (shouldSkipCloudMirror(bundle.sizeBytes)) {
    return { ok: false, skipped: true, reason: 'exceeds_size_limit' };
  }
  const safeId = sanitizeCloudId(bundle.id);
  if (!safeId || safeId.length < 4 || !VALID_CLOUD_ID_RE.test(safeId)) {
    return { ok: false, skipped: true, reason: 'invalid_id' };
  }

  const binaryChunks = partitionPayloadIntoChunks(bundle.binaryBase64, MAX_CLOUD_CHUNK_CHARS);
  if (binaryChunks.length === 0 || binaryChunks.length > MAX_CLOUD_BINARY_CHUNKS) {
    return { ok: false, skipped: true, reason: 'chunk_limit_exceeded' };
  }
  const specChunks = bundle.specJson
    ? partitionPayloadIntoChunks(bundle.specJson, MAX_CLOUD_CHUNK_CHARS).slice(0, MAX_CLOUD_SPEC_CHUNKS)
    : [];

  const cacheKey = `${ctx.rootCollection}/${ctx.uid}/${safeId}`;
  const stateFingerprint = `${bundle.checksumSha256}|${bundle.title}|${bundle.fileName}|${bundle.updatedAt}|${specChunks.length}`;
  if (syncedCreationChecksums.get(cacheKey) === stateFingerprint) {
    return { ok: true, skipped: true, reason: 'already_synced' };
  }

  const metaRef = doc(db, ctx.rootCollection, ctx.uid, 'creations', safeId);
  const metaPath = `${ctx.rootCollection}/${ctx.uid}/creations/${safeId}`;
  const metaData = buildMetadataPayload(ctx.uid, safeId, bundle, binaryChunks.length, specChunks.length);

  try {
    // 1. Write parent metadata first so Master Gate passes on chunk writes
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(metaRef);
      if (!existing.exists()) {
        tx.set(metaRef, {
          ...metaData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const updateFields: Record<string, unknown> = { updatedAt: serverTimestamp() };
        for (const key of [
          'title',
          'fileName',
          'sizeBytes',
          'version',
          'versionId',
          'conversationId',
          'sourcePrompt',
          'summary',
          'verified',
          'saveStatus',
          'chunkCount',
          'specChunkCount',
          'checksumSha256',
          'updatedAtIso',
        ]) {
          if (key in metaData) updateFields[key] = metaData[key];
        }
        tx.update(metaRef, updateFields);
      }
    });

    // 2. Write binary chunks (only when binary checksum differs from cached)
    const binCacheKey = `${cacheKey}:bin`;
    if (syncedCreationChecksums.get(binCacheKey) !== bundle.checksumSha256) {
      for (let i = 0; i < binaryChunks.length; i += 1) {
        const chunkData = binaryChunks[i];
        const chunkId = `bin_${String(i).padStart(4, '0')}`;
        const chunkHash = await computeSha256Hex(chunkData);
        const chunkRef = doc(db, ctx.rootCollection, ctx.uid, 'creations', safeId, 'payload_chunks', chunkId);
        await runTransaction(db, async (tx) => {
          const existingChunk = await tx.get(chunkRef);
          if (!existingChunk.exists()) {
            tx.set(chunkRef, {
              id: chunkId,
              creationId: safeId,
              ownerId: ctx.uid,
              chunkType: 'binary',
              chunkIndex: i,
              encoding: 'base64',
              data: chunkData,
              checksumSha256: chunkHash,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (existingChunk.data()?.checksumSha256 !== chunkHash) {
            tx.update(chunkRef, {
              encoding: 'base64',
              data: chunkData,
              checksumSha256: chunkHash,
              updatedAt: serverTimestamp(),
            });
          }
        });
      }
      syncedCreationChecksums.set(binCacheKey, bundle.checksumSha256);
    }

    // 3. Write optional .spec.json chunks for documents
    if (specChunks.length > 0 && bundle.specJson) {
      const specHashAll = await computeSha256Hex(bundle.specJson);
      const specCacheKey = `${cacheKey}:spec`;
      if (syncedCreationChecksums.get(specCacheKey) !== specHashAll) {
        for (let i = 0; i < specChunks.length; i += 1) {
          const chunkData = specChunks[i];
          const chunkId = `spec_${String(i).padStart(4, '0')}`;
          const chunkHash = await computeSha256Hex(chunkData);
          const chunkRef = doc(db, ctx.rootCollection, ctx.uid, 'creations', safeId, 'payload_chunks', chunkId);
          await runTransaction(db, async (tx) => {
            const existingChunk = await tx.get(chunkRef);
            if (!existingChunk.exists()) {
              tx.set(chunkRef, {
                id: chunkId,
                creationId: safeId,
                ownerId: ctx.uid,
                chunkType: 'spec',
                chunkIndex: i,
                encoding: 'utf8',
                data: chunkData,
                checksumSha256: chunkHash,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else if (existingChunk.data()?.checksumSha256 !== chunkHash) {
              tx.update(chunkRef, {
                encoding: 'utf8',
                data: chunkData,
                checksumSha256: chunkHash,
                updatedAt: serverTimestamp(),
              });
            }
          });
        }
        syncedCreationChecksums.set(specCacheKey, specHashAll);
      }
    }

    syncedCreationChecksums.set(cacheKey, stateFingerprint);
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, metaPath);
  }
}

export async function fetchCloudCreationsMetadata(
  maxItems = 500
): Promise<CloudCreationMetadata[]> {
  const ctx = getParentCollection();
  if (!ctx || !db) return [];
  const colPath = `${ctx.rootCollection}/${ctx.uid}/creations`;
  try {
    const q = query(
      collection(db, ctx.rootCollection, ctx.uid, 'creations'),
      where('ownerId', '==', ctx.uid),
      limit(Math.min(Math.max(1, maxItems), 1000))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || ctx.uid),
          kind: (data.kind === 'image' ? 'image' : 'document') as CreationKind,
          title: String(data.title || 'Untitled'),
          fileName: String(data.fileName || d.id),
          format: String(data.format || 'pdf'),
          mimeType: String(data.mimeType || 'application/octet-stream'),
          ...(typeof data.category === 'string' ? { category: data.category } : {}),
          sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
          sourceStudio: (
            data.sourceStudio === 'document_studio' || data.sourceStudio === 'image_studio'
              ? data.sourceStudio
              : 'ai_chat'
          ) as CloudCreationMetadata['sourceStudio'],
          ...(data.source === 'generated' || data.source === 'uploaded' || data.source === 'edited'
            ? { source: data.source as CloudCreationMetadata['source'] }
            : {}),
          version: typeof data.version === 'number' ? data.version : 1,
          versionId: typeof data.versionId === 'string' ? data.versionId : 'v1',
          storageReference:
            typeof data.storageReference === 'string'
              ? data.storageReference
              : `vault://${data.kind === 'image' ? 'media' : 'documents'}/${d.id}`,
          ...(typeof data.conversationId === 'string' ? { conversationId: data.conversationId } : {}),
          ...(typeof data.idempotencyKey === 'string' ? { idempotencyKey: data.idempotencyKey } : {}),
          ...(typeof data.sourcePrompt === 'string' ? { sourcePrompt: data.sourcePrompt } : {}),
          ...(typeof data.summary === 'string' ? { summary: data.summary } : {}),
          ...(typeof data.aspectRatio === 'string'
            ? { aspectRatio: data.aspectRatio as CloudCreationMetadata['aspectRatio'] }
            : {}),
          ...(typeof data.quality === 'string'
            ? { quality: data.quality as CloudCreationMetadata['quality'] }
            : {}),
          verified: Boolean(data.verified),
          saveStatus: (data.saveStatus === 'failed' ? 'failed' : 'saved') as 'saved' | 'failed',
          chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : 0,
          ...(typeof data.specChunkCount === 'number' ? { specChunkCount: data.specChunkCount } : {}),
          checksumSha256: typeof data.checksumSha256 === 'string' ? data.checksumSha256 : '',
          createdAtIso: typeof data.createdAtIso === 'string' ? data.createdAtIso : new Date().toISOString(),
          updatedAtIso: typeof data.updatedAtIso === 'string' ? data.updatedAtIso : new Date().toISOString(),
        };
      })
      .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function fetchCloudCreationPayload(
  creationId: string
): Promise<{ binaryBase64: string; specJson?: string } | null> {
  const ctx = getParentCollection();
  if (!ctx || !db) return null;
  const safeId = sanitizeCloudId(creationId);
  if (!safeId || !VALID_CLOUD_ID_RE.test(safeId)) return null;
  const colPath = `${ctx.rootCollection}/${ctx.uid}/creations/${safeId}/payload_chunks`;
  try {
    const q = query(
      collection(db, ctx.rootCollection, ctx.uid, 'creations', safeId, 'payload_chunks'),
      where('ownerId', '==', ctx.uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const chunks = snap.docs.map((d) => {
      const data = d.data();
      return {
        chunkType: (data.chunkType === 'spec' ? 'spec' : 'binary') as 'binary' | 'spec',
        chunkIndex: typeof data.chunkIndex === 'number' ? data.chunkIndex : 0,
        data: typeof data.data === 'string' ? data.data : '',
      };
    });
    const binaryBase64 = reassemblePayloadChunks(chunks, 'binary');
    if (!binaryBase64) return null;
    const specJson = reassemblePayloadChunks(chunks, 'spec') ?? undefined;
    return { binaryBase64, specJson };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function deleteCloudCreation(creationId: string): Promise<void> {
  const ctx = getParentCollection();
  if (!ctx || !db) return;
  const safeId = sanitizeCloudId(creationId);
  if (!safeId || !VALID_CLOUD_ID_RE.test(safeId)) return;
  const docPath = `${ctx.rootCollection}/${ctx.uid}/creations/${safeId}`;
  try {
    const chunkQuery = query(
      collection(db, ctx.rootCollection, ctx.uid, 'creations', safeId, 'payload_chunks'),
      where('ownerId', '==', ctx.uid),
      limit(100)
    );
    const chunkSnap = await getDocs(chunkQuery).catch(() => null);
    if (chunkSnap && !chunkSnap.empty) {
      await Promise.all(chunkSnap.docs.map((c) => deleteDoc(c.ref).catch(() => {})));
    }
    await deleteDoc(doc(db, ctx.rootCollection, ctx.uid, 'creations', safeId)).catch(() => {});
    const cacheKey = `${ctx.rootCollection}/${ctx.uid}/${safeId}`;
    syncedCreationChecksums.delete(cacheKey);
    syncedCreationChecksums.delete(`${cacheKey}:bin`);
    syncedCreationChecksums.delete(`${cacheKey}:spec`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function syncSingleCreationToCloud(
  kind: CreationKind,
  id: string
): Promise<boolean> {
  if (!isCloudCreationsSyncAvailable()) return false;
  try {
    const bundle = await exportCreationCloudBundleApi(kind, id);
    if (!bundle) return false;
    const res = await syncCreationBundleToFirestore(bundle);
    return res.ok;
  } catch {
    return false;
  }
}

export async function reconcileCreationsWithCloud(
  existingLocal?: ReadonlyArray<UnifiedCreationRecord>
): Promise<CloudSyncSummary> {
  if (!isCloudCreationsSyncAvailable()) {
    return {
      restored: 0,
      backedUp: 0,
      skippedTooLarge: 0,
      failed: 0,
      cloudTotal: 0,
      syncedAt: new Date().toISOString(),
    };
  }
  if (activeReconcilePromise) {
    return activeReconcilePromise;
  }

  activeReconcilePromise = (async (): Promise<CloudSyncSummary> => {
    let restored = 0;
    let backedUp = 0;
    let skippedTooLarge = 0;
    let failed = 0;
    try {
      const [localList, cloudList] = await Promise.all([
        existingLocal
          ? Promise.resolve(existingLocal)
          : listCreationsApi({ category: 'all', limit: 2000 }).then((r) => r.creations),
        fetchCloudCreationsMetadata(500),
      ]);

      const diff = computeCreationSyncDiff(localList, cloudList);
      const cloudMap = new Map(cloudList.map((c) => [c.id, c]));

      for (const item of localList) {
        if (item.saveStatus === 'saved' && shouldSkipCloudMirror(item.sizeBytes)) {
          skippedTooLarge += 1;
        }
      }

      // 1. Restore any cloud creations missing or failed on local server disk
      for (const itemToRestore of diff.toRestore) {
        const meta = cloudMap.get(itemToRestore.id);
        if (!meta) continue;
        try {
          const payload = await fetchCloudCreationPayload(meta.id);
          if (!payload) {
            failed += 1;
            continue;
          }
          const restoreReq: CloudRestoreRequestPayload = {
            kind: meta.kind,
            id: meta.id,
            title: meta.title,
            fileName: meta.fileName,
            format: meta.format,
            mimeType: meta.mimeType,
            category: meta.category,
            sourceStudio: meta.sourceStudio,
            source: meta.source,
            version: meta.version,
            versionId: meta.versionId,
            storageReference: meta.storageReference,
            conversationId: meta.conversationId ?? undefined,
            idempotencyKey: meta.idempotencyKey,
            sourcePrompt: meta.sourcePrompt,
            summary: meta.summary,
            aspectRatio: meta.aspectRatio,
            quality: meta.quality,
            checksumSha256: meta.checksumSha256,
            binaryBase64: payload.binaryBase64,
            specJson: payload.specJson,
            createdAt: meta.createdAtIso,
            updatedAt: meta.updatedAtIso,
          };
          const out = await restoreCreationFromCloudApi(restoreReq);
          if (out.restored) restored += 1;
        } catch {
          failed += 1;
        }
      }

      // 2. Back up any intact local creations not yet in Firestore (or updated after cloud copy)
      for (const localItem of diff.toUpload) {
        try {
          const ok = await syncSingleCreationToCloud(localItem.kind, localItem.id);
          if (ok) backedUp += 1;
        } catch {
          failed += 1;
        }
      }

      return {
        restored,
        backedUp,
        skippedTooLarge,
        failed,
        cloudTotal: cloudList.length + backedUp,
        syncedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        restored,
        backedUp,
        skippedTooLarge,
        failed: failed + 1,
        cloudTotal: 0,
        syncedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Cloud backup sync failed.',
      };
    } finally {
      activeReconcilePromise = null;
    }
  })();

  return activeReconcilePromise;
}
