import type { ChatImageAttachment, ImageAspectRatio, ImageQualityTier } from '../types/chat.ts';
import type {
  DocumentCategory,
  GeneratedDocumentRecord,
  UniversalDocumentFormat,
} from './documentEngineShared.ts';

export type CreationKind = 'document' | 'image';
export type CreationAssetType = 'DOCUMENT' | 'IMAGE';
export type AssetSourceStudio = 'ai_chat' | 'document_studio' | 'image_studio';
export type AssetSaveStatus = 'saving' | 'saved' | 'pending' | 'failed';
export type CreationsFilterCategory = 'all' | 'documents' | 'images' | 'recent';
export type CreationsDateFilter = 'all' | 'today' | 'last_7_days' | 'last_30_days';
export type CreationsSortMode = 'newest' | 'oldest' | 'name' | 'size';
export type CreationStatus = 'ready' | 'cleanup_pending';

export interface UnifiedCreationRecord {
  id: string;
  assetId: string;
  userId?: string;
  kind: CreationKind;
  assetType: CreationAssetType;
  title: string;
  assetName: string;
  fileName: string;
  format: string;
  assetFormat: string;
  mimeType: string;
  category?: DocumentCategory | 'image';
  sizeBytes: number;
  status: CreationStatus;
  saveStatus: AssetSaveStatus;
  sourceStudio: AssetSourceStudio;
  storageReference: string;
  verified?: boolean;
  source?: 'generated' | 'uploaded' | 'edited';
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  version?: number;
  versionId: string;
  isDeleted: boolean;
  idempotencyKey?: string;
  groupId?: string;
  sourcePrompt?: string;
  summary?: string;
  conversationId?: string;
  downloadUrl: string;
  previewUrl: string;
  createdAt: string;
  updatedAt: string;
  documentRecord?: GeneratedDocumentRecord;
  imageAttachment?: ChatImageAttachment;
}

export interface CreationsListCounts {
  all: number;
  documents: number;
  images: number;
  recent: number;
}

export interface CreationsListResponse {
  creations: UnifiedCreationRecord[];
  counts: CreationsListCounts;
}

export interface PersistCreationResult {
  ok: boolean;
  creation: UnifiedCreationRecord;
  deduplicated: boolean;
  verified: boolean;
  recovered?: boolean;
}

export interface CreationsIntegrityIssue {
  kind: CreationKind;
  id: string;
  fileName: string;
  status: 'recovered' | 'missing_file' | 'metadata_repaired' | 'deduplicated';
  detail: string;
}

export interface CreationsIntegrityReport {
  checkedAt: string;
  documentsChecked: number;
  documentsVerified: number;
  documentsRecovered: number;
  documentsMissing: number;
  imagesChecked: number;
  imagesVerified: number;
  imagesMissing: number;
  metadataRepaired: number;
  duplicatesRemoved: number;
  issues: CreationsIntegrityIssue[];
}

export interface CreationDeleteItemInput {
  kind: CreationKind;
  id: string;
}

export interface CreationDeleteResult {
  ok: boolean;
  kind: CreationKind;
  id: string;
  status?: number;
  error?: string;
  storageCleaned: boolean;
  cleanupPending: boolean;
  conversationsUpdated: number;
}

export interface BulkDeleteCreationsResult {
  ok: boolean;
  deleted: CreationDeleteItemInput[];
  failed: Array<CreationDeleteItemInput & { status: number; error: string }>;
  storageCleanedCount: number;
  cleanupPendingCount: number;
  conversationsUpdated: number;
}

export interface CreationRenameResult {
  ok: boolean;
  kind: CreationKind;
  id: string;
  title: string;
  fileName: string;
  updatedAt: string;
  documentRecord?: GeneratedDocumentRecord;
  imageAttachment?: ChatImageAttachment;
}

export function sanitizeCreationTitleInput(raw: unknown): {
  valid: boolean;
  title: string;
  error?: string;
} {
  const cleaned = typeof raw === 'string' ? raw.replace(/[\r\n\t]+/g, ' ').trim() : '';
  if (!cleaned || cleaned.length < 2) {
    return { valid: false, title: '', error: 'Please enter a name with at least 2 characters.' };
  }
  if (cleaned.length > 120) {
    return { valid: true, title: cleaned.slice(0, 120).trim() };
  }
  return { valid: true, title: cleaned };
}

export function buildImageFileName(title: string, extension: string): string {
  const cleanExt = extension.replace(/^\.+/, '').toLowerCase() || 'svg';
  const base =
    title
      .trim()
      .toLowerCase()
      .replace(/\.(png|jpe?g|webp|svg)$/i, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'omni-visual';
  return `${base}.${cleanExt}`;
}

export function isDocumentCreationFormat(
  record: UnifiedCreationRecord
): record is UnifiedCreationRecord & { format: UniversalDocumentFormat } {
  return record.kind === 'document';
}

export function normalizeSourceStudio(
  raw: unknown,
  fallback: AssetSourceStudio = 'ai_chat'
): AssetSourceStudio {
  if (raw === 'ai_chat' || raw === 'document_studio' || raw === 'image_studio') {
    return raw;
  }
  return fallback;
}

export function formatSourceStudioLabel(studio?: AssetSourceStudio): string {
  switch (studio) {
    case 'document_studio':
      return 'Document Studio';
    case 'image_studio':
      return 'Image Studio';
    case 'ai_chat':
    default:
      return 'AI Chat';
  }
}

export function formatSaveStatusLabel(status?: AssetSaveStatus): string {
  switch (status) {
    case 'saving':
      return 'Saving';
    case 'pending':
      return 'Pending';
    case 'failed':
      return 'Save Failed';
    case 'saved':
    default:
      return 'Saved';
  }
}

export function generatePersistenceKey(prefix = 'idem'): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}
