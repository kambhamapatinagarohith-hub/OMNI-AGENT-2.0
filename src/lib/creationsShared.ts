import type { ChatImageAttachment, ImageAspectRatio, ImageQualityTier } from '../types/chat.ts';
import type {
  DocumentCategory,
  GeneratedDocumentRecord,
  UniversalDocumentFormat,
} from './documentEngineShared.ts';

export type CreationKind = 'document' | 'image';
export type CreationsFilterCategory = 'all' | 'documents' | 'images' | 'recent';
export type CreationsSortMode = 'newest' | 'oldest' | 'name' | 'size';
export type CreationStatus = 'ready' | 'cleanup_pending';

export interface UnifiedCreationRecord {
  id: string;
  kind: CreationKind;
  title: string;
  fileName: string;
  format: string;
  mimeType: string;
  category?: DocumentCategory | 'image';
  sizeBytes: number;
  status: CreationStatus;
  verified?: boolean;
  source?: 'generated' | 'uploaded' | 'edited';
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  version?: number;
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
