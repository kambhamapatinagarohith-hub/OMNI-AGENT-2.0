import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from '../types/chat.ts';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const FREE_IMAGE_MODEL_STANDARD = 'gemini-3.5-flash-lite' as const;
export const FREE_IMAGE_MODEL_HD = 'gemini-4-hydrogen' as const;

export const MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MiB
export const VALID_IMAGE_ASPECT_RATIOS: ReadonlySet<ImageAspectRatio> = new Set([
  '1:1',
  '16:9',
  '4:3',
  '3:4',
  '9:16',
]);

import {
  buildImageFileName,
  normalizeSourceStudio,
  sanitizeCreationTitleInput,
  type AssetSaveStatus,
  type AssetSourceStudio,
} from './creationsShared.ts';

export interface StoredMediaEntry {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerClass: 'guest' | 'registered' | 'super_admin';
  tenantId: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  relativePath: string;
  title?: string;
  fileName?: string;
  prompt?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  source: 'generated' | 'uploaded' | 'edited';
  sourceStudio?: AssetSourceStudio;
  saveStatus?: AssetSaveStatus;
  version?: number;
  versionId?: string;
  storageReference?: string;
  isDeleted?: boolean;
  idempotencyKey?: string;
  revisedFromId?: string;
  conversationId?: string;
  deletionStatus?: 'active' | 'cleanup_pending' | 'deleted';
  cleanupError?: string;
  createdAt: string;
  updatedAt?: string;
}

export function detectImageMimeFromMagicBytes(buffer: Buffer): string | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function extensionForImageMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/svg+xml') return 'svg';
  return 'png';
}

export function validateAspectRatio(raw: unknown): ImageAspectRatio {
  if (
    raw === '1:1' ||
    raw === '16:9' ||
    raw === '4:3' ||
    raw === '3:4' ||
    raw === '9:16'
  ) {
    return raw;
  }
  return '1:1';
}

export function validateImageQuality(raw: unknown): ImageQualityTier {
  if (raw === 'uhd' || raw === 'hd' || raw === 'standard') {
    return raw;
  }
  return 'standard';
}

export function getDimensionsForAspectRatio(
  aspectRatio: ImageAspectRatio,
  quality: ImageQualityTier = 'standard'
): {
  width: number;
  height: number;
} {
  if (quality === 'uhd') {
    switch (aspectRatio) {
      case '16:9':
        return { width: 3840, height: 2160 };
      case '4:3':
        return { width: 2880, height: 2160 };
      case '3:4':
        return { width: 2160, height: 2880 };
      case '9:16':
        return { width: 2160, height: 3840 };
      case '1:1':
      default:
        return { width: 2560, height: 2560 };
    }
  }
  if (quality === 'hd') {
    switch (aspectRatio) {
      case '16:9':
        return { width: 1920, height: 1080 };
      case '4:3':
        return { width: 1600, height: 1200 };
      case '3:4':
        return { width: 1200, height: 1600 };
      case '9:16':
        return { width: 1080, height: 1920 };
      case '1:1':
      default:
        return { width: 1536, height: 1536 };
    }
  }
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '4:3':
      return { width: 1024, height: 768 };
    case '3:4':
      return { width: 768, height: 1024 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
    default:
      return { width: 1024, height: 1024 };
  }
}

export function getFreeImageModelCandidates(quality: ImageQualityTier): string[] {
  return quality === 'hd' || quality === 'uhd'
    ? [FREE_IMAGE_MODEL_HD, FREE_IMAGE_MODEL_STANDARD]
    : [FREE_IMAGE_MODEL_STANDARD, FREE_IMAGE_MODEL_HD];
}

export function extractAndSanitizeSvg(
  rawText: string,
  dims: { width: number; height: number },
  sourceDataUri?: string,
  options?: { preserveExistingViewBox?: boolean }
): { svg: string; caption?: string } | null {
  const raw = String(rawText || '').trim();
  if (!raw) return null;

  const unfenced = raw
    .replace(/```(?:svg|xml|html)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const match = unfenced.match(/<svg\b[^>]*>[\s\S]*?<\/svg>/i);
  if (!match) return null;

  const svgRaw = match[0];
  const before = unfenced.slice(0, match.index ?? 0).trim();
  const after = unfenced.slice((match.index ?? 0) + svgRaw.length).trim();
  const captionCandidate = [before, after]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

  let sanitized = svgRaw
    // Strip active / scriptable / external-embedding tags
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/<link\b[^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*\/?>/gi, '')
    .replace(/<base\b[^>]*\/?>/gi, '')
    // Strip inline event handlers
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize dangerous CSS expressions / external @import / external url(...)
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/url\(\s*['"]?\s*(?:https?:|javascript:|vbscript:|data:text\/html)[^)]*\)/gi, 'none');

  // Substitute {{SOURCE_IMAGE}} placeholder only with validated raster data URI
  const safeSourceDataUri =
    sourceDataUri && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(sourceDataUri)
      ? sourceDataUri
      : '';

  if (safeSourceDataUri) {
    sanitized = sanitized.replace(/\{\{\s*SOURCE_IMAGE\s*\}\}/g, safeSourceDataUri);
  } else {
    sanitized = sanitized.replace(/\{\{\s*SOURCE_IMAGE\s*\}\}/g, '');
  }

  // Strip unsafe href / xlink:href / src attribute values while preserving #fragments and safe raster data URIs
  sanitized = sanitized.replace(
    /\s+(xlink:href|href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_full, attrName: string, q1?: string, q2?: string, q3?: string) => {
      const val = (q1 ?? q2 ?? q3 ?? '').trim();
      if (!val) return '';
      if (val.startsWith('#')) {
        return ` ${attrName}="${val}"`;
      }
      if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
        return ` ${attrName}="${val}"`;
      }
      return '';
    }
  );

  // Normalize root <svg ...> tag attributes to ensure exact xmlns, viewBox, width, height
  sanitized = sanitized.replace(/^<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const existingViewBoxMatch = attrs.match(
      /\sviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i
    );
    const rawViewBox = (existingViewBoxMatch?.[1] ?? existingViewBoxMatch?.[2] ?? '').trim();
    const validExistingViewBox =
      options?.preserveExistingViewBox &&
      /^-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?$/.test(
        rawViewBox
      )
        ? rawViewBox
        : null;
    const finalViewBox = validExistingViewBox ?? `0 0 ${dims.width} ${dims.height}`;
    const cleanedAttrs = attrs
      .replace(/\s+(?:xmlns|viewBox|width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .trim();
    const extra = cleanedAttrs ? ` ${cleanedAttrs}` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${finalViewBox}" width="${dims.width}" height="${dims.height}"${extra}>`;
  });

  if (!/<svg\b[^>]*>[\s\S]+<\/svg>/i.test(sanitized)) {
    return null;
  }

  return {
    svg: sanitized,
    ...(captionCandidate ? { caption: captionCandidate } : {}),
  };
}

export function validateImageUploadPayload(params: {
  base64Data: string;
  declaredMimeType?: string;
  maxBytes?: number;
}):
  | { ok: true; buffer: Buffer; mimeType: string; extension: string }
  | { ok: false; status: 400 | 413; error: string } {
  const maxBytes = params.maxBytes ?? MAX_IMAGE_UPLOAD_BYTES;
  const cleaned = String(params.base64Data || '')
    .trim()
    .replace(/^data:[^;]+;base64,/i, '');
  if (!cleaned || cleaned.length > Math.ceil((maxBytes * 4) / 3) + 64) {
    return {
      ok: false,
      status: cleaned ? 413 : 400,
      error: cleaned
        ? 'Image exceeds the 8 MB upload limit. Please use a smaller PNG, JPEG, or WEBP image.'
        : 'Image data is empty.',
    };
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    return { ok: false, status: 400, error: 'Invalid base64 image payload.' };
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    return {
      ok: false,
      status: buffer.length > maxBytes ? 413 : 400,
      error:
        buffer.length > maxBytes
          ? 'Image exceeds the 8 MB upload limit.'
          : 'Empty image buffer.',
    };
  }
  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
    return {
      ok: false,
      status: 400,
      error: 'Unsupported image format. Only valid PNG, JPEG, and WEBP images are supported.',
    };
  }
  if (
    params.declaredMimeType &&
    params.declaredMimeType.toLowerCase() !== detectedMime &&
    !(params.declaredMimeType.toLowerCase() === 'image/jpg' && detectedMime === 'image/jpeg')
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Image file contents do not match the declared MIME type.',
    };
  }
  return {
    ok: true,
    buffer,
    mimeType: detectedMime,
    extension: extensionForImageMime(detectedMime),
  };
}

export class ConfinedMediaStore {
  readonly mediaRootDir: string;
  private readonly indexFilePath: string;
  private readonly indexBackupFilePath: string;
  private entries = new Map<string, StoredMediaEntry>();

  constructor(dataDir = path.resolve(process.cwd(), '.omniagent_data')) {
    this.mediaRootDir = path.resolve(dataDir, 'media');
    this.indexFilePath = path.resolve(this.mediaRootDir, 'media-index.json');
    this.indexBackupFilePath = path.resolve(this.mediaRootDir, 'media-index.json.bak');
    fs.mkdirSync(this.mediaRootDir, { recursive: true });
    this.loadIndex();
  }

  private parseIndexFile(filePath: string): StoredMediaEntry[] | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
      if (!Array.isArray(raw)) return null;
      return raw.filter(
        (item): item is StoredMediaEntry =>
          Boolean(item && typeof item === 'object' && typeof (item as StoredMediaEntry).id === 'string')
      );
    } catch {
      return null;
    }
  }

  private loadIndex(): void {
    const primary = this.parseIndexFile(this.indexFilePath);
    const items = primary ?? this.parseIndexFile(this.indexBackupFilePath);
    if (!items) return;
    for (const item of items) {
      this.entries.set(item.id, item);
    }
    if (!primary && items.length > 0) {
      // Restore primary index from verified backup without overwriting the good backup
      this.persistIndex(false, true);
    }
  }

  private persistIndex(throwOnError = false, skipBackupOverwrite = false): void {
    const tmp = `${this.indexFilePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      fs.mkdirSync(this.mediaRootDir, { recursive: true });
      // Never truncate permanent media records on save
      const list = [...this.entries.values()];
      const serialized = JSON.stringify(list, null, 2);
      fs.writeFileSync(tmp, serialized, 'utf8');
      if (!skipBackupOverwrite && fs.existsSync(this.indexFilePath)) {
        // Only rotate primary into .bak if primary is valid JSON so .bak is never poisoned
        if (this.parseIndexFile(this.indexFilePath) !== null) {
          try {
            fs.copyFileSync(this.indexFilePath, this.indexBackupFilePath);
          } catch {
            // backup copy failure must not block primary atomic rename
          }
        }
      }
      fs.renameSync(tmp, this.indexFilePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore temp cleanup failure
      }
      if (throwOnError) {
        throw err instanceof Error ? err : new Error('Failed to persist media records index.');
      }
    }
  }

  private resolveSafeMediaPath(relativePath: string): string {
    const cleanRel = relativePath.replace(/^[/\\]+/, '');
    const target = path.resolve(this.mediaRootDir, cleanRel);
    if (!target.startsWith(this.mediaRootDir + path.sep)) {
      throw new Error('Media path traversal rejected.');
    }
    return target;
  }

  private safeOwnerFolder(ownerId: string): string {
    return ownerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'owner';
  }

  verifyEntryFileExists(entry: StoredMediaEntry): boolean {
    if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) {
      return false;
    }
    try {
      const absPath = this.resolveSafeMediaPath(entry.relativePath);
      if (!fs.existsSync(absPath)) return false;
      const st = fs.statSync(absPath);
      return st.isFile() && st.size > 0;
    } catch {
      return false;
    }
  }

  private matchesOwner(
    entry: StoredMediaEntry,
    params: { requesterId: string; requesterEmail: string; isGuest: boolean }
  ): boolean {
    if (entry.ownerId === params.requesterId) return true;
    const emailLower = params.requesterEmail.trim().toLowerCase();
    const entryEmailLower = (entry.ownerEmail ?? '').trim().toLowerCase();
    return (
      !params.isGuest &&
      entry.ownerClass !== 'guest' &&
      emailLower.length > 0 &&
      entryEmailLower === emailLower
    );
  }

  restoreEntryBuffer(entry: StoredMediaEntry, buffer: Buffer, mimeType?: string): {
    restored: boolean;
    entry: StoredMediaEntry;
  } {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return { restored: false, entry };
    }
    try {
      const absPath = this.resolveSafeMediaPath(entry.relativePath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, buffer);
      const st = fs.existsSync(absPath) ? fs.statSync(absPath) : null;
      if (!st || !st.isFile() || st.size !== buffer.length || st.size === 0) {
        return { restored: false, entry };
      }
      const next: StoredMediaEntry = {
        ...entry,
        sizeBytes: buffer.length,
        mimeType: mimeType || entry.mimeType,
        saveStatus: 'saved',
        storageReference: entry.storageReference ?? `vault://media/${entry.id}`,
        versionId: entry.versionId ?? `v${entry.version ?? 1}`,
      };
      this.entries.set(entry.id, next);
      this.persistIndex(true);
      return { restored: true, entry: next };
    } catch {
      return { restored: false, entry };
    }
  }

  restoreCloudMedia(params: {
    id: string;
    ownerId: string;
    ownerEmail: string;
    ownerClass: 'guest' | 'registered' | 'super_admin';
    tenantId: string;
    buffer: Buffer;
    mimeType: string;
    title: string;
    fileName: string;
    source?: 'generated' | 'uploaded' | 'edited';
    sourceStudio?: AssetSourceStudio;
    aspectRatio?: ImageAspectRatio;
    quality?: ImageQualityTier;
    sourcePrompt?: string;
    version: number;
    versionId: string;
    storageReference?: string;
    conversationId?: string;
    idempotencyKey?: string;
    createdAt: string;
    updatedAt: string;
  }): { ok: true; entry: StoredMediaEntry; attachment: ChatImageAttachment; restored: boolean } | { ok: false; error: string } {
    const cleanId = params.id.trim();
    if (!/^[a-zA-Z0-9_\-]{4,128}$/.test(cleanId)) {
      return { ok: false, error: 'Invalid media identifier.' };
    }
    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      return { ok: false, error: 'Cannot restore an empty media buffer.' };
    }

    const existing = this.entries.get(cleanId);
    if (existing) {
      const ownerMatches = this.matchesOwner(existing, {
        requesterId: params.ownerId,
        requesterEmail: params.ownerEmail,
        isGuest: params.ownerClass === 'guest',
      });
      if (!ownerMatches) {
        return { ok: false, error: 'Media identifier belongs to a different account.' };
      }
      if (!existing.isDeleted && (!existing.deletionStatus || existing.deletionStatus === 'active') && this.verifyEntryFileExists(existing)) {
        return {
          ok: true,
          entry: existing,
          attachment: this.toPublicAttachment(existing),
          restored: false,
        };
      }
    }

    const ext = extensionForImageMime(params.mimeType);
    const ownerFolder = this.safeOwnerFolder(params.ownerId);
    const relativePath = existing?.relativePath || path.join(ownerFolder, `${cleanId}.${ext}`);
    const absPath = this.resolveSafeMediaPath(relativePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, params.buffer);
    const st = fs.existsSync(absPath) ? fs.statSync(absPath) : null;
    if (!st || !st.isFile() || st.size !== params.buffer.length || st.size === 0) {
      return { ok: false, error: 'Restored image failed disk write verification.' };
    }

    const nowIso = new Date().toISOString();
    const createdAt = params.createdAt || existing?.createdAt || nowIso;
    const updatedAt = params.updatedAt || existing?.updatedAt || createdAt;
    const version = Math.max(1, params.version || existing?.version || 1);
    const versionId = params.versionId?.trim() || existing?.versionId || `v${version}`;
    const sourceStudio = normalizeSourceStudio(params.sourceStudio, existing?.sourceStudio ?? 'image_studio');
    const storageReference = params.storageReference?.trim() || existing?.storageReference || `vault://media/${cleanId}`;

    const entry: StoredMediaEntry = {
      id: cleanId,
      ownerId: params.ownerId,
      ownerEmail: params.ownerEmail.toLowerCase(),
      ownerClass: params.ownerClass,
      tenantId: params.tenantId,
      mimeType: params.mimeType,
      extension: ext,
      sizeBytes: params.buffer.length,
      relativePath,
      title: params.title.trim().slice(0, 120) || `Visual (${cleanId.slice(-4)})`,
      fileName: params.fileName.trim().slice(0, 160) || buildImageFileName(params.title, ext),
      ...(params.sourcePrompt ? { prompt: params.sourcePrompt.slice(0, 400) } : {}),
      ...(params.aspectRatio ? { aspectRatio: params.aspectRatio } : {}),
      ...(params.quality ? { quality: params.quality } : {}),
      source: params.source ?? existing?.source ?? 'generated',
      sourceStudio,
      saveStatus: 'saved',
      version,
      versionId,
      storageReference,
      isDeleted: false,
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey.slice(0, 120) } : {}),
      ...(params.conversationId ? { conversationId: params.conversationId.slice(0, 80) } : {}),
      deletionStatus: 'active',
      createdAt,
      updatedAt,
    };

    this.entries.set(cleanId, entry);
    this.persistIndex(true);
    return { ok: true, entry, attachment: this.toPublicAttachment(entry), restored: true };
  }

  toPublicAttachment(entry: StoredMediaEntry): ChatImageAttachment {
    const fileOk = this.verifyEntryFileExists(entry);
    const versionNum = entry.version ?? 1;
    return {
      id: entry.id,
      url: `/api/media/${encodeURIComponent(entry.id)}`,
      mimeType: entry.mimeType,
      ...(entry.title ? { title: entry.title } : {}),
      ...(entry.fileName ? { fileName: entry.fileName } : {}),
      ...(entry.prompt ? { prompt: entry.prompt } : {}),
      ...(entry.aspectRatio ? { aspectRatio: entry.aspectRatio } : {}),
      ...(entry.quality ? { quality: entry.quality } : {}),
      source: entry.source,
      sourceStudio: entry.sourceStudio ?? 'image_studio',
      saveStatus: fileOk ? (entry.saveStatus ?? 'saved') : 'failed',
      version: versionNum,
      versionId: entry.versionId ?? `v${versionNum}`,
      storageReference: entry.storageReference ?? `vault://media/${entry.id}`,
      isDeleted: Boolean(entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')),
      ...(entry.idempotencyKey ? { idempotencyKey: entry.idempotencyKey } : {}),
      ...(entry.revisedFromId ? { revisedFromId: entry.revisedFromId } : {}),
      ...(entry.conversationId ? { conversationId: entry.conversationId } : {}),
      createdAt: entry.createdAt,
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
    };
  }

  saveMediaBuffer(params: {
    buffer: Buffer;
    mimeType: string;
    ownerId: string;
    ownerEmail: string;
    ownerClass: 'guest' | 'registered' | 'super_admin';
    tenantId: string;
    title?: string;
    fileName?: string;
    prompt?: string;
    aspectRatio?: ImageAspectRatio;
    quality?: ImageQualityTier;
    source: 'generated' | 'uploaded' | 'edited';
    sourceStudio?: AssetSourceStudio;
    idempotencyKey?: string;
    version?: number;
    versionId?: string;
    revisedFromId?: string;
    conversationId?: string;
  }): { entry: StoredMediaEntry; attachment: ChatImageAttachment } {
    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      throw new Error('Cannot save an empty image buffer.');
    }

    const cleanIdempotency = params.idempotencyKey?.trim().slice(0, 120);
    if (cleanIdempotency) {
      const ownerQuery = {
        requesterId: params.ownerId,
        requesterEmail: params.ownerEmail,
        isGuest: params.ownerClass === 'guest',
      };
      for (const existing of this.entries.values()) {
        if (
          this.matchesOwner(existing, ownerQuery) &&
          existing.idempotencyKey === cleanIdempotency &&
          !existing.isDeleted &&
          (!existing.deletionStatus || existing.deletionStatus === 'active') &&
          this.verifyEntryFileExists(existing)
        ) {
          return { entry: existing, attachment: this.toPublicAttachment(existing) };
        }
      }
    }

    const id = `med_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const ext = extensionForImageMime(params.mimeType);
    const ownerFolder = this.safeOwnerFolder(params.ownerId);
    const relativePath = path.join(ownerFolder, `${id}.${ext}`);
    const absPath = this.resolveSafeMediaPath(relativePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, params.buffer);

    const stat = fs.existsSync(absPath) ? fs.statSync(absPath) : null;
    if (!stat || !stat.isFile() || stat.size !== params.buffer.length || stat.size === 0) {
      throw new Error('Image file verification on persistent storage failed.');
    }

    const parentEntry = params.revisedFromId ? this.entries.get(params.revisedFromId) : undefined;
    const versionNum =
      typeof params.version === 'number' && params.version >= 1
        ? params.version
        : parentEntry
          ? (parentEntry.version ?? 1) + 1
          : 1;
    const versionId = params.versionId?.trim() || `v${versionNum}`;
    const sourceStudio = normalizeSourceStudio(params.sourceStudio, 'image_studio');
    const storageReference = `vault://media/${id}`;

    const createdAt = new Date().toISOString();
    const inferredTitle =
      params.title?.trim() ||
      (params.fileName ? params.fileName.replace(/\.[^.]+$/, '').trim() : '') ||
      (params.prompt ? params.prompt.trim().slice(0, 72) : '') ||
      `Visual Artwork (${id.slice(-4)})`;
    const fileName = params.fileName?.trim()
      ? params.fileName.trim().slice(0, 120)
      : buildImageFileName(inferredTitle, ext);

    const entry: StoredMediaEntry = {
      id,
      ownerId: params.ownerId,
      ownerEmail: params.ownerEmail.toLowerCase(),
      ownerClass: params.ownerClass,
      tenantId: params.tenantId,
      mimeType: params.mimeType,
      extension: ext,
      sizeBytes: params.buffer.length,
      relativePath,
      title: inferredTitle.slice(0, 120),
      fileName,
      ...(params.prompt ? { prompt: params.prompt.slice(0, 400) } : {}),
      ...(params.aspectRatio ? { aspectRatio: params.aspectRatio } : {}),
      ...(params.quality ? { quality: params.quality } : {}),
      source: params.source,
      sourceStudio,
      saveStatus: 'saved',
      version: versionNum,
      versionId,
      storageReference,
      isDeleted: false,
      ...(cleanIdempotency ? { idempotencyKey: cleanIdempotency } : {}),
      ...(params.revisedFromId ? { revisedFromId: params.revisedFromId } : {}),
      ...(params.conversationId ? { conversationId: params.conversationId.slice(0, 80) } : {}),
      deletionStatus: 'active',
      createdAt,
      updatedAt: createdAt,
    };

    this.entries.set(id, entry);
    try {
      this.persistIndex(true);
    } catch (err) {
      this.entries.delete(id);
      try {
        if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    return { entry, attachment: this.toPublicAttachment(entry) };
  }

  reconcileMediaRecord(params: {
    mediaId?: string;
    idempotencyKey?: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    sourceStudio?: AssetSourceStudio;
    conversationId?: string;
  }):
    | { ok: true; entry: StoredMediaEntry; attachment: ChatImageAttachment; deduplicated: boolean; fileVerified: boolean }
    | { ok: false; status: 403 | 404; error: string } {
    let target: StoredMediaEntry | undefined;
    if (params.mediaId?.trim()) {
      target = this.entries.get(params.mediaId.trim());
    }
    if (!target && params.idempotencyKey?.trim()) {
      const cleanKey = params.idempotencyKey.trim();
      for (const entry of this.entries.values()) {
        if (entry.idempotencyKey === cleanKey && this.matchesOwner(entry, params)) {
          target = entry;
          break;
        }
      }
    }
    if (!target) {
      return { ok: false, status: 404, error: 'Media record not found.' };
    }
    if (!this.matchesOwner(target, params)) {
      return { ok: false, status: 403, error: 'You do not have permission to access this media asset.' };
    }
    if (target.isDeleted || (target.deletionStatus && target.deletionStatus !== 'active')) {
      return { ok: false, status: 404, error: 'Media asset has been deleted.' };
    }

    const fileVerified = this.verifyEntryFileExists(target);
    let dirty = false;
    const nextEntry: StoredMediaEntry = { ...target };

    if (!nextEntry.storageReference) {
      nextEntry.storageReference = `vault://media/${target.id}`;
      dirty = true;
    }
    if (!nextEntry.versionId) {
      nextEntry.versionId = `v${target.version ?? 1}`;
      dirty = true;
    }
    if (params.conversationId && !nextEntry.conversationId) {
      nextEntry.conversationId = params.conversationId.slice(0, 80);
      dirty = true;
    }
    if (params.sourceStudio && !nextEntry.sourceStudio) {
      nextEntry.sourceStudio = params.sourceStudio;
      dirty = true;
    }
    const desiredSaveStatus: AssetSaveStatus = fileVerified ? 'saved' : 'failed';
    if (nextEntry.saveStatus !== desiredSaveStatus) {
      nextEntry.saveStatus = desiredSaveStatus;
      dirty = true;
    }
    if (dirty) {
      this.entries.set(target.id, nextEntry);
      this.persistIndex();
    }

    return {
      ok: true,
      entry: nextEntry,
      attachment: this.toPublicAttachment(nextEntry),
      deduplicated: true,
      fileVerified,
    };
  }

  getOwnedMedia(params: {
    mediaId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }):
    | { ok: true; entry: StoredMediaEntry; buffer: Buffer }
    | { ok: false; status: 403 | 404; error: string } {
    const cleanId = params.mediaId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Media asset not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return {
        ok: false,
        status: 403,
        error: 'You do not have permission to access this media asset.',
      };
    }
    if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) {
      return { ok: false, status: 404, error: 'Media asset has been deleted.' };
    }
    try {
      const absPath = this.resolveSafeMediaPath(entry.relativePath);
      if (!fs.existsSync(absPath)) {
        return { ok: false, status: 404, error: 'Media file no longer exists on disk.' };
      }
      return { ok: true, entry, buffer: fs.readFileSync(absPath) };
    } catch {
      return { ok: false, status: 404, error: 'Unable to read media file.' };
    }
  }

  listOwnerMedia(params: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    limit?: number;
  }): StoredMediaEntry[] {
    const matched: StoredMediaEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) continue;
      if (this.matchesOwner(entry, params)) {
        matched.push(entry);
      }
    }
    matched.sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    const limit =
      typeof params.limit === 'number' && Number.isFinite(params.limit)
        ? Math.max(1, Math.min(Math.round(params.limit), 10_000))
        : matched.length;
    return matched.slice(0, limit);
  }

  auditIntegrity(ownerFilter?: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }): {
    checked: number;
    verified: number;
    missing: number;
    metadataRepaired: number;
    duplicatesRemoved: number;
    issues: Array<{
      id: string;
      fileName: string;
      status: 'missing_file' | 'metadata_repaired' | 'deduplicated';
      detail: string;
    }>;
  } {
    let checked = 0;
    let verified = 0;
    let missing = 0;
    let metadataRepaired = 0;
    let duplicatesRemoved = 0;
    let dirty = false;
    const issues: Array<{
      id: string;
      fileName: string;
      status: 'missing_file' | 'metadata_repaired' | 'deduplicated';
      detail: string;
    }> = [];
    const seenIdempotency = new Map<string, string>();

    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) continue;
      if (ownerFilter && !this.matchesOwner(entry, ownerFilter)) continue;

      checked++;
      const fileOk = this.verifyEntryFileExists(entry);
      const next: StoredMediaEntry = { ...entry };
      let entryDirty = false;

      if (!next.storageReference) {
        next.storageReference = `vault://media/${entry.id}`;
        entryDirty = true;
      }
      if (!next.versionId) {
        next.versionId = `v${entry.version ?? 1}`;
        entryDirty = true;
      }
      if (!next.sourceStudio) {
        next.sourceStudio = 'image_studio';
        entryDirty = true;
      }
      const desiredStatus: AssetSaveStatus = fileOk ? 'saved' : 'failed';
      if (next.saveStatus !== desiredStatus) {
        next.saveStatus = desiredStatus;
        entryDirty = true;
      }

      if (fileOk && next.idempotencyKey) {
        const ownerKey = `${(next.ownerEmail || next.ownerId).trim().toLowerCase()}::${next.idempotencyKey}`;
        const existingWinner = seenIdempotency.get(ownerKey);
        if (existingWinner && existingWinner !== id) {
          this.entries.delete(id);
          duplicatesRemoved++;
          dirty = true;
          issues.push({
            id,
            fileName: entry.fileName || entry.id,
            status: 'deduplicated',
            detail: `Removed duplicate index record matching ${existingWinner}.`,
          });
          continue;
        }
        seenIdempotency.set(ownerKey, id);
      }

      if (entryDirty) {
        this.entries.set(id, next);
        metadataRepaired++;
        dirty = true;
        if (fileOk) {
          issues.push({
            id,
            fileName: next.fileName || next.id,
            status: 'metadata_repaired',
            detail: 'Normalized persistent storage reference and verification status.',
          });
        }
      }

      if (fileOk) {
        verified++;
      } else {
        missing++;
        issues.push({
          id,
          fileName: next.fileName || next.id,
          status: 'missing_file',
          detail: 'Binary image file is missing or empty on persistent storage; cannot recover without original bytes.',
        });
      }
    }

    if (dirty) {
      this.persistIndex(false);
    }

    return { checked, verified, missing, metadataRepaired, duplicatesRemoved, issues };
  }

  findMostRecentOwnedMedia(params: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    conversationId?: string;
    promptHint?: string;
  }): StoredMediaEntry | null {
    const all = this.listOwnerMedia({
      requesterId: params.requesterId,
      requesterEmail: params.requesterEmail,
      isGuest: params.isGuest,
      limit: 60,
    });
    if (all.length === 0) return null;
    if (params.conversationId) {
      const inConv = all.filter((e) => e.conversationId === params.conversationId);
      if (inConv.length > 0) return inConv[0];
    }
    if (params.promptHint) {
      const hintWords = params.promptHint
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const matched = all.find((e) => {
        const hay = `${e.title ?? ''} ${e.prompt ?? ''} ${e.fileName ?? ''}`.toLowerCase();
        return hintWords.some((w) => hay.includes(w));
      });
      if (matched) return matched;
    }
    return all[0];
  }

  renameOwnedMedia(params: {
    mediaId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    newTitle: string;
  }):
    | { ok: true; entry: StoredMediaEntry; attachment: ChatImageAttachment }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    const cleanId = params.mediaId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Media asset not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return { ok: false, status: 403, error: 'You do not have permission to rename this asset.' };
    }
    if (entry.deletionStatus && entry.deletionStatus !== 'active') {
      return { ok: false, status: 404, error: 'Cannot rename a deleted asset.' };
    }
    const validated = sanitizeCreationTitleInput(params.newTitle);
    if (!validated.valid) {
      return { ok: false, status: 400, error: validated.error ?? 'Invalid title.' };
    }
    const updatedAt = new Date().toISOString();
    const updated: StoredMediaEntry = {
      ...entry,
      title: validated.title,
      fileName: buildImageFileName(validated.title, entry.extension),
      updatedAt,
    };
    this.entries.set(cleanId, updated);
    this.persistIndex();
    return { ok: true, entry: updated, attachment: this.toPublicAttachment(updated) };
  }

  deleteOwnedMedia(params: {
    mediaId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }):
    | { ok: true; storageCleaned: boolean; cleanupPending: boolean; cleanupError?: string }
    | { ok: false; status: 403 | 404; error: string } {
    const cleanId = params.mediaId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Media asset not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return { ok: false, status: 403, error: 'You do not have permission to delete this asset.' };
    }
    if (entry.deletionStatus === 'deleted') {
      return { ok: false, status: 404, error: 'Media asset has already been deleted.' };
    }

    // Immediately invalidate access even if filesystem cleanup encounters a lock
    const blocked: StoredMediaEntry = {
      ...entry,
      isDeleted: true,
      deletionStatus: 'deleted',
      updatedAt: new Date().toISOString(),
    };
    this.entries.set(cleanId, blocked);

    let storageCleaned = true;
    let cleanupPending = false;
    let cleanupError: string | undefined;

    try {
      const absPath = this.resolveSafeMediaPath(entry.relativePath);
      if (fs.existsSync(absPath)) {
        fs.unlinkSync(absPath);
      }
      this.entries.delete(cleanId);
    } catch (err) {
      storageCleaned = false;
      cleanupPending = true;
      cleanupError = err instanceof Error ? err.message : 'Storage unlink failed.';
      this.entries.set(cleanId, {
        ...blocked,
        isDeleted: true,
        deletionStatus: 'cleanup_pending',
        cleanupError,
      });
    }

    this.persistIndex();
    return { ok: true, storageCleaned, cleanupPending, cleanupError };
  }

  retryPendingCleanup(): { cleaned: number; remaining: number } {
    let cleaned = 0;
    let remaining = 0;
    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.deletionStatus !== 'cleanup_pending') continue;
      try {
        const absPath = this.resolveSafeMediaPath(entry.relativePath);
        if (fs.existsSync(absPath)) {
          fs.unlinkSync(absPath);
        }
        this.entries.delete(id);
        cleaned++;
      } catch {
        remaining++;
      }
    }
    if (cleaned > 0) this.persistIndex();
    return { cleaned, remaining };
  }

  transferGuestMediaOwnership(params: {
    guestId: string;
    targetUserId: string;
    targetEmail: string;
    targetTenantId: string;
    allowedMediaIds?: ReadonlySet<string>;
  }): number {
    let transferred = 0;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.ownerClass !== 'guest' || entry.ownerId !== params.guestId) continue;
      if (entry.deletionStatus && entry.deletionStatus !== 'active') continue;
      if (params.allowedMediaIds && !params.allowedMediaIds.has(id)) continue;
      this.entries.set(id, {
        ...entry,
        ownerId: params.targetUserId,
        ownerEmail: params.targetEmail.trim().toLowerCase(),
        ownerClass: 'registered',
        tenantId: params.targetTenantId,
      });
      transferred++;
    }
    if (transferred > 0) this.persistIndex();
    return transferred;
  }

  purgeGuestMedia(guestId: string): number {
    let deleted = 0;
    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.ownerClass === 'guest' && entry.ownerId === guestId) {
        try {
          const absPath = this.resolveSafeMediaPath(entry.relativePath);
          if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
        } catch {
          // ignore cleanup failure
        }
        this.entries.delete(id);
        deleted++;
      }
    }
    if (deleted > 0) this.persistIndex();
    return deleted;
  }
}

export function classifyImageGenerationError(err: unknown): {
  status: number;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 503,
      message:
        'Visual Studio could not reach the free Gemini API with the configured key. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      message:
        'Free-tier visual generation quota is temporarily busy. Please wait a moment and try again.',
    };
  }
  if (lower.includes('safety') || lower.includes('blocked') || lower.includes('prohibited')) {
    return {
      status: 400,
      message:
        'This visual request could not be completed due to content safety guidelines. Try adjusting your prompt.',
    };
  }
  return {
    status: 503,
    message:
      msg.trim() || 'Visual generation service is temporarily unavailable. Please try again.',
  };
}

function buildFreeSvgCreatePrompt(params: {
  prompt: string;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  width: number;
  height: number;
}): string {
  const detailDirective =
    params.quality === 'uhd'
      ? 'UHD 4K ultra-detail craftsmanship: multi-layered depth planes (distant atmosphere, detailed midground, sharp hero foreground), complex multi-stop radial/linear gradients, volumetric light rays & specular rim highlights, ambient bloom/drop-shadow SVG filters, crisp micro-accents/reflections/particles, and gallery-grade composition scaled cleanly across the full 4K canvas.'
      : params.quality === 'hd'
        ? 'HD craftsmanship: rich multi-stop gradients, atmospheric depth glow/shadow filters, fine geometric and organic Bézier paths, specular rim highlights, layered foreground/midground/background composition, and clean shadows.'
        : 'Clean modern vector illustration with balanced color palette, layered shapes, smooth gradients, and crisp visual hierarchy.';

  const tierBadge =
    params.quality === 'uhd' ? 'UHD 4K' : params.quality === 'hd' ? 'HD' : 'Standard';

  return [
    `You are an elite visual designer generating studio-grade ${tierBadge} SVG artwork for OMNI 2.0.`,
    `Task: Create a complete, visually striking SVG illustration for the user's description.`,
    `Aspect ratio: ${params.aspectRatio} | Resolution target: ${tierBadge} (exact canvas size: width="${params.width}" height="${params.height}" viewBox="0 0 ${params.width} ${params.height}").`,
    `Style & craft: ${detailDirective}`,
    `Rules:`,
    `1. Return ONLY valid raw <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${params.width} ${params.height}" width="${params.width}" height="${params.height}">...</svg> markup (no markdown fences, no commentary).`,
    `2. Use <defs> with linearGradient / radialGradient / subtle SVG filters (<feGaussianBlur>, <feDropShadow>) where helpful.`,
    `3. Never use <script>, <foreignObject>, on* event handlers, or external http(s) URLs.`,
    `4. Fill the entire canvas cleanly edge-to-edge with cohesive composition—never return blank or wireframe placeholders.`,
    `User Visual Prompt: ${params.prompt.trim()}`,
  ].join('\n');
}

function buildFreeSvgEditPrompt(params: {
  prompt: string;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  width: number;
  height: number;
  sourceSvgMarkup?: string;
}): string {
  if (params.sourceSvgMarkup) {
    return [
      `You are an elite visual designer editing an existing SVG artwork for OMNI 2.0.`,
      `Canvas target: viewBox="0 0 ${params.width} ${params.height}" width="${params.width}" height="${params.height}" (${params.aspectRatio}, quality: ${params.quality}).`,
      `Apply the user's requested changes thoughtfully while preserving coherent layout, gradients, and crisp vector styling.`,
      `Return ONLY the complete updated raw <svg>...</svg> markup (no markdown fences, no <script>, no external URLs).`,
      `User Edit Instruction: ${params.prompt.trim()}`,
      `Existing SVG Source:`,
      params.sourceSvgMarkup.slice(0, 24000),
    ].join('\n');
  }

  return [
    `You are an elite multimodal visual editor for OMNI 2.0.`,
    `You have been given an attached reference raster image alongside an edit instruction.`,
    `Canvas target: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${params.width} ${params.height}" width="${params.width}" height="${params.height}"> (${params.aspectRatio}).`,
    `How to edit:`,
    `- When preserving, enhancing, color-grading, framing, lighting, annotating, or adding foreground/background graphics onto the uploaded photo, embed it cleanly using:`,
    `  <image href="{{SOURCE_IMAGE}}" x="0" y="0" width="${params.width}" height="${params.height}" preserveAspectRatio="xMidYMid slice" />`,
    `  (optionally referencing an SVG <filter> in <defs> such as feColorMatrix / feComponentTransfer / feDropShadow) and layer rich vector shapes, glowing accents, stickers, atmosphere, or callouts seamlessly over/around it.`,
    `- When the user asks to recreate, stylize, or convert the uploaded image into a pure vector illustration/badge/diagram, inspect the attached image carefully and craft a complete vector <svg> capturing its subject with the requested style.`,
    `Rules:`,
    `1. NEVER fabricate or invent base64 strings; use the exact literal token {{SOURCE_IMAGE}} inside href if embedding the source photo.`,
    `2. NEVER use <script>, <foreignObject>, on* attributes, or external http(s) URLs.`,
    `3. Return ONLY valid raw <svg>...</svg> markup with no markdown fences.`,
    `User Edit Instruction: ${params.prompt.trim()}`,
  ].join('\n');
}

export async function generateOrEditImageWithGemini(params: {
  mode: 'generate' | 'edit';
  prompt: string;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  sourceImageBuffer?: Buffer;
  sourceImageMimeType?: string;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  caption?: string;
  modelUsed: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 120_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const dims = getDimensionsForAspectRatio(params.aspectRatio, params.quality);
  const candidateModels = getFreeImageModelCandidates(params.quality);
  const qualityLabel =
    params.quality === 'uhd' ? 'UHD' : params.quality === 'hd' ? 'HD' : 'Standard';
  const isSvgSource =
    params.mode === 'edit' && params.sourceImageMimeType === 'image/svg+xml';
  const sourceRasterDataUri =
    params.mode === 'edit' &&
    !isSvgSource &&
    params.sourceImageBuffer &&
    params.sourceImageMimeType &&
    ALLOWED_IMAGE_MIME_TYPES.has(params.sourceImageMimeType)
      ? `data:${params.sourceImageMimeType};base64,${params.sourceImageBuffer.toString('base64')}`
      : undefined;

  const parts: Array<
    { text: string } | { inlineData: { data: string; mimeType: string } }
  > = [];

  if (
    params.mode === 'edit' &&
    !isSvgSource &&
    params.sourceImageBuffer &&
    params.sourceImageMimeType &&
    ALLOWED_IMAGE_MIME_TYPES.has(params.sourceImageMimeType)
  ) {
    parts.push({
      inlineData: {
        data: params.sourceImageBuffer.toString('base64'),
        mimeType: params.sourceImageMimeType,
      },
    });
    parts.push({
      text: buildFreeSvgEditPrompt({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        quality: params.quality,
        width: dims.width,
        height: dims.height,
      }),
    });
  } else if (params.mode === 'edit' && isSvgSource && params.sourceImageBuffer) {
    parts.push({
      text: buildFreeSvgEditPrompt({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        quality: params.quality,
        width: dims.width,
        height: dims.height,
        sourceSvgMarkup: params.sourceImageBuffer.toString('utf8'),
      }),
    });
  } else {
    parts.push({
      text: buildFreeSvgCreatePrompt({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        quality: params.quality,
        width: dims.width,
        height: dims.height,
      }),
    });
  }

  let lastError: unknown = null;

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: { parts },
      });
      const textOutput = response.text ?? '';
      const extracted = extractAndSanitizeSvg(textOutput, dims, sourceRasterDataUri, {
        preserveExistingViewBox: isSvgSource,
      });
      if (!extracted) {
        lastError = new Error(
          'The free visual model did not return a valid SVG composition. Please try a clearer visual description.'
        );
        continue;
      }
      return {
        buffer: Buffer.from(extracted.svg, 'utf8'),
        mimeType: 'image/svg+xml',
        caption:
          extracted.caption ||
          `${params.mode === 'edit' ? 'Edited' : 'Generated'} ${params.aspectRatio} ${qualityLabel} (${dims.width}×${dims.height}) visual artwork using free model (${model}).`,
        modelUsed: model,
      };
    } catch (err) {
      lastError = err;
      // Try next free-tier candidate model if available
      continue;
    }
  }

  throw (
    lastError ??
    new Error('Visual generation failed across free-tier Gemini models. Please try again.')
  );
}
