import type { AssetSourceStudio, CreationKind, UnifiedCreationRecord } from './creationsShared.ts';
import type { ImageAspectRatio, ImageQualityTier } from '../types/chat.ts';

export const MAX_CLOUD_CHUNK_CHARS = 200_000;
export const MAX_CLOUD_BINARY_CHUNKS = 64;
export const MAX_CLOUD_SPEC_CHUNKS = 16;
/** ~9.6 MB raw binary stays comfortably inside 64 base64 chunks x 200k chars (12.8 MB base64). */
export const MAX_CLOUD_BINARY_BYTES = 9_600_000;
/** ~3.0 MB UTF-8 JSON stays inside 16 spec chunks x 200k chars. */
export const MAX_CLOUD_SPEC_CHARS = MAX_CLOUD_SPEC_CHUNKS * MAX_CLOUD_CHUNK_CHARS;
export const VALID_CLOUD_ID_RE = /^[a-zA-Z0-9_\-]+$/;

export interface CloudCreationMetadata {
  id: string;
  ownerId: string;
  kind: CreationKind;
  title: string;
  fileName: string;
  format: string;
  mimeType: string;
  category?: string;
  sizeBytes: number;
  sourceStudio: AssetSourceStudio;
  source?: 'generated' | 'uploaded' | 'edited';
  version: number;
  versionId: string;
  storageReference: string;
  conversationId?: string | null;
  idempotencyKey?: string;
  sourcePrompt?: string;
  summary?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  verified: boolean;
  saveStatus: 'saved' | 'failed';
  chunkCount: number;
  specChunkCount?: number;
  checksumSha256: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CloudCreationPayloadChunk {
  id: string;
  creationId: string;
  ownerId: string;
  chunkType: 'binary' | 'spec';
  chunkIndex: number;
  encoding: 'base64' | 'utf8';
  data: string;
  checksumSha256: string;
}

export interface CloudCreationExportBundle {
  kind: CreationKind;
  id: string;
  title: string;
  fileName: string;
  format: string;
  mimeType: string;
  category?: string;
  sizeBytes: number;
  sourceStudio: AssetSourceStudio;
  source?: 'generated' | 'uploaded' | 'edited';
  version: number;
  versionId: string;
  storageReference: string;
  conversationId?: string;
  idempotencyKey?: string;
  sourcePrompt?: string;
  summary?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  verified: boolean;
  saveStatus: 'saved' | 'failed';
  checksumSha256: string;
  binaryBase64: string;
  specJson?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudRestoreRequestPayload {
  kind: CreationKind;
  id: string;
  title: string;
  fileName: string;
  format: string;
  mimeType: string;
  category?: string;
  sourceStudio: AssetSourceStudio;
  source?: 'generated' | 'uploaded' | 'edited';
  version: number;
  versionId: string;
  storageReference?: string;
  conversationId?: string;
  idempotencyKey?: string;
  sourcePrompt?: string;
  summary?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  checksumSha256: string;
  binaryBase64: string;
  specJson?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudSyncSummary {
  restored: number;
  backedUp: number;
  skippedTooLarge: number;
  failed: number;
  cloudTotal: number;
  syncedAt: string;
  error?: string;
}

export function sanitizeCloudId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

export function shouldSkipCloudMirror(sizeBytes: number): boolean {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return true;
  return sizeBytes > MAX_CLOUD_BINARY_BYTES;
}

export function partitionPayloadIntoChunks(
  payload: string,
  maxChunkChars = MAX_CLOUD_CHUNK_CHARS
): string[] {
  if (!payload) return [];
  const step = Math.max(1024, Math.min(Math.floor(maxChunkChars), 220_000));
  const chunks: string[] = [];
  for (let i = 0; i < payload.length; i += step) {
    chunks.push(payload.slice(i, i + step));
  }
  return chunks;
}

export function reassemblePayloadChunks(
  chunks: ReadonlyArray<{ chunkType: 'binary' | 'spec'; chunkIndex: number; data: string }>,
  chunkType: 'binary' | 'spec'
): string | null {
  const filtered = chunks
    .filter((c) => c.chunkType === chunkType && typeof c.data === 'string')
    .sort((a, b) => a.chunkIndex - b.chunkIndex);
  if (filtered.length === 0) return null;
  for (let i = 0; i < filtered.length; i += 1) {
    if (filtered[i].chunkIndex !== i) {
      return null;
    }
  }
  return filtered.map((c) => c.data).join('');
}

export function computeCreationSyncDiff(
  localCreations: ReadonlyArray<Pick<UnifiedCreationRecord, 'id' | 'kind' | 'saveStatus' | 'sizeBytes' | 'updatedAt'>>,
  cloudCreations: ReadonlyArray<Pick<CloudCreationMetadata, 'id' | 'kind' | 'checksumSha256' | 'chunkCount' | 'updatedAtIso'>>
): {
  toRestore: Array<Pick<CloudCreationMetadata, 'id' | 'kind' | 'checksumSha256' | 'chunkCount' | 'updatedAtIso'>>;
  toUpload: Array<Pick<UnifiedCreationRecord, 'id' | 'kind' | 'saveStatus' | 'sizeBytes' | 'updatedAt'>>;
  alreadySynced: number;
} {
  const localById = new Map<string, (typeof localCreations)[number]>();
  for (const item of localCreations) {
    localById.set(item.id, item);
  }
  const cloudById = new Map<string, (typeof cloudCreations)[number]>();
  for (const item of cloudCreations) {
    cloudById.set(item.id, item);
  }

  const toRestore: typeof cloudCreations[number][] = [];
  let alreadySynced = 0;

  for (const cloudItem of cloudCreations) {
    const local = localById.get(cloudItem.id);
    if (!local || local.saveStatus === 'failed') {
      if (cloudItem.chunkCount > 0) {
        toRestore.push(cloudItem);
      }
      continue;
    }
    alreadySynced += 1;
  }

  const toUpload: typeof localCreations[number][] = [];
  for (const local of localCreations) {
    if (local.saveStatus !== 'saved') continue;
    if (shouldSkipCloudMirror(local.sizeBytes)) continue;
    const cloud = cloudById.get(local.id);
    if (!cloud) {
      toUpload.push(local);
      continue;
    }
    const localTs = Date.parse(local.updatedAt || '');
    const cloudTs = Date.parse(cloud.updatedAtIso || '');
    if (Number.isFinite(localTs) && Number.isFinite(cloudTs) && localTs > cloudTs + 1000) {
      toUpload.push(local);
    }
  }

  return { toRestore, toUpload, alreadySynced };
}
