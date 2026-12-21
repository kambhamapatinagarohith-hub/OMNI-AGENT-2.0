import type { ChatImageAttachment } from '../types/chat';
import type { GeneratedDocumentRecord } from './documentEngineShared';
import { stripLargeBinaryForStorage, type AttachedDocument } from './documents';
import type { ChatSessionArtifactRef, ProjectItem, ProjectStatus } from './sessions';
import { normalizeActorOwnerEmail } from './acprs.ts';
import { normalizeTenantId } from './tenantGovernance.ts';

export interface PersistedProjectRecord {
  id: string;
  ownerEmail: string;
  tenantId: string;
  name: string;
  status: ProjectStatus;
  summary?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  documents: AttachedDocument[];
  generatedDocuments: GeneratedDocumentRecord[];
  images: ChatImageAttachment[];
  artifacts: ChatSessionArtifactRef[];
}

function safeIso(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return fallback;
  return trimmed;
}

function isSafeUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  return (
    s.startsWith('/') ||
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('data:image/')
  );
}

export function sanitizeProjectAttachedDocs(raw: unknown, maxCount = 60): AttachedDocument[] {
  if (!Array.isArray(raw)) return [];
  const out: AttachedDocument[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<AttachedDocument>;
    const id = typeof d.id === 'string' && d.id.trim() ? d.id.trim().slice(0, 120) : '';
    const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 220) : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const cleaned = stripLargeBinaryForStorage({
      ...d,
      id,
      name,
      mimeType: typeof d.mimeType === 'string' ? d.mimeType.slice(0, 120) : 'application/octet-stream',
      sizeBytes: typeof d.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) ? Math.max(0, d.sizeBytes) : 0,
      formatLabel: typeof d.formatLabel === 'string' ? d.formatLabel.slice(0, 40) : 'FILE',
      category: typeof d.category === 'string' ? d.category : 'document',
      source: typeof d.source === 'string' ? d.source : 'device',
      textContent: typeof d.textContent === 'string' ? d.textContent.slice(0, 24_000) : undefined,
      addedAt: typeof d.addedAt === 'string' ? d.addedAt : new Date().toISOString(),
    } as AttachedDocument);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function sanitizeProjectGeneratedDocs(raw: unknown, maxCount = 60): GeneratedDocumentRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: GeneratedDocumentRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const g = item as Partial<GeneratedDocumentRecord>;
    const id = typeof g.id === 'string' && g.id.trim() ? g.id.trim().slice(0, 120) : '';
    const fileName =
      typeof g.fileName === 'string' && g.fileName.trim() ? g.fileName.trim().slice(0, 220) : '';
    if (!id || !fileName || seen.has(id)) continue;
    seen.add(id);
    const downloadUrl = isSafeUrl(g.downloadUrl) ? g.downloadUrl : '';
    out.push({
      id,
      title: typeof g.title === 'string' && g.title.trim() ? g.title.trim().slice(0, 220) : fileName,
      fileName,
      format: (typeof g.format === 'string' ? g.format : 'md') as GeneratedDocumentRecord['format'],
      category: (typeof g.category === 'string' ? g.category : 'report') as GeneratedDocumentRecord['category'],
      mimeType: typeof g.mimeType === 'string' ? g.mimeType.slice(0, 120) : 'application/octet-stream',
      sizeBytes: typeof g.sizeBytes === 'number' && Number.isFinite(g.sizeBytes) ? Math.max(0, g.sizeBytes) : 0,
      downloadUrl,
      previewUrl: isSafeUrl(g.previewUrl) ? g.previewUrl : downloadUrl,
      verified: typeof g.verified === 'boolean' ? g.verified : true,
      verificationSummary:
        typeof g.verificationSummary === 'string' ? g.verificationSummary.slice(0, 240) : 'Verified',
      createdAt: safeIso(g.createdAt, new Date().toISOString()),
      summary: typeof g.summary === 'string' ? g.summary.slice(0, 600) : '',
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

export function sanitizeProjectImages(raw: unknown, maxCount = 60): ChatImageAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatImageAttachment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const img = item as Partial<ChatImageAttachment>;
    const id = typeof img.id === 'string' && img.id.trim() ? img.id.trim().slice(0, 120) : '';
    if (!id || seen.has(id)) continue;
    const rawUrl = typeof img.url === 'string' ? img.url.trim() : '';
    if (!rawUrl || !isSafeUrl(rawUrl) || rawUrl.length > 400_000) continue;
    seen.add(id);
    out.push({
      id,
      url: rawUrl,
      ...(typeof img.mimeType === 'string' ? { mimeType: img.mimeType.slice(0, 80) } : {}),
      ...(typeof img.title === 'string' ? { title: img.title.slice(0, 180) } : {}),
      ...(typeof img.fileName === 'string' ? { fileName: img.fileName.slice(0, 220) } : {}),
      ...(typeof img.prompt === 'string' ? { prompt: img.prompt.slice(0, 400) } : {}),
      ...(typeof img.source === 'string' ? { source: img.source } : {}),
      ...(typeof img.createdAt === 'string' ? { createdAt: img.createdAt.slice(0, 40) } : {}),
    } as ChatImageAttachment);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function sanitizeProjectArtifacts(raw: unknown, maxCount = 60): ChatSessionArtifactRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatSessionArtifactRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Partial<ChatSessionArtifactRef>;
    const id = typeof a.id === 'string' && a.id.trim() ? a.id.trim().slice(0, 120) : '';
    const fileName =
      typeof a.fileName === 'string' && a.fileName.trim() ? a.fileName.trim().slice(0, 220) : '';
    if (!id || !fileName || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      fileName,
      ...(typeof a.format === 'string' ? { format: a.format.slice(0, 40) } : {}),
      mimeType: typeof a.mimeType === 'string' ? a.mimeType.slice(0, 120) : 'application/octet-stream',
      ...(typeof a.sizeBytes === 'number' && Number.isFinite(a.sizeBytes)
        ? { sizeBytes: Math.max(0, a.sizeBytes) }
        : {}),
      ...(isSafeUrl(a.downloadUrl) ? { downloadUrl: a.downloadUrl } : {}),
      createdAt: safeIso(a.createdAt, new Date().toISOString()),
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

export function sanitizeIncomingProject(params: {
  id: string;
  ownerEmail: string;
  tenantId?: string;
  raw: Record<string, unknown>;
  existing?: PersistedProjectRecord | null;
}): PersistedProjectRecord | null {
  const cleanId = params.id.trim().slice(0, 120);
  if (!cleanId) return null;
  const nowIso = new Date().toISOString();
  const rawName = typeof params.raw.name === 'string' ? params.raw.name.trim().replace(/\s+/g, ' ') : '';
  const name = (rawName || params.existing?.name || '').slice(0, 140);
  if (!name) return null;

  const status: ProjectStatus =
    params.raw.status === 'completed'
      ? 'completed'
      : params.raw.status === 'active'
        ? 'active'
        : params.existing?.status === 'completed'
          ? 'completed'
          : 'active';

  const summaryRaw =
    typeof params.raw.summary === 'string'
      ? params.raw.summary.trim().slice(0, 2000)
      : params.existing?.summary;

  const createdAt = safeIso(params.raw.createdAt, params.existing?.createdAt ?? nowIso);
  const updatedAt = safeIso(params.raw.updatedAt, nowIso);
  const completedAt =
    status === 'completed'
      ? safeIso(params.raw.completedAt, params.existing?.completedAt ?? updatedAt)
      : undefined;

  return {
    id: cleanId,
    ownerEmail: normalizeActorOwnerEmail(params.ownerEmail) ?? 'anonymous@local',
    tenantId: normalizeTenantId(params.tenantId),
    name,
    status,
    ...(summaryRaw ? { summary: summaryRaw } : {}),
    createdAt,
    updatedAt,
    ...(completedAt ? { completedAt } : {}),
    documents:
      params.raw.documents !== undefined
        ? sanitizeProjectAttachedDocs(params.raw.documents)
        : params.existing?.documents ?? [],
    generatedDocuments:
      params.raw.generatedDocuments !== undefined
        ? sanitizeProjectGeneratedDocs(params.raw.generatedDocuments)
        : params.existing?.generatedDocuments ?? [],
    images:
      params.raw.images !== undefined
        ? sanitizeProjectImages(params.raw.images)
        : params.existing?.images ?? [],
    artifacts:
      params.raw.artifacts !== undefined
        ? sanitizeProjectArtifacts(params.raw.artifacts)
        : params.existing?.artifacts ?? [],
  };
}

export function toClientProjectItem(record: PersistedProjectRecord): ProjectItem {
  return {
    id: record.id,
    name: record.name,
    status: record.status === 'completed' ? 'completed' : 'active',
    ...(record.summary ? { summary: record.summary } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt || record.createdAt,
    ...(record.completedAt ? { completedAt: record.completedAt } : {}),
    documents: record.documents ?? [],
    generatedDocuments: record.generatedDocuments ?? [],
    images: record.images ?? [],
    artifacts: record.artifacts ?? [],
  };
}

function mergeById<T extends { id: string }>(primary: T[] = [], secondary: T[] = []): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of primary) {
    if (item && item.id) map.set(item.id, item);
  }
  return [...map.values()];
}

export function mergeClientAndServerProjects(
  local: ProjectItem[],
  remote: PersistedProjectRecord[]
): ProjectItem[] {
  const byId = new Map<string, ProjectItem>();
  for (const p of local) {
    byId.set(p.id, {
      ...p,
      status: p.status === 'completed' ? 'completed' : 'active',
      updatedAt: p.updatedAt ?? p.createdAt,
      documents: p.documents ?? [],
      generatedDocuments: p.generatedDocuments ?? [],
      images: p.images ?? [],
      artifacts: p.artifacts ?? [],
    });
  }
  for (const rec of remote) {
    const incoming = toClientProjectItem(rec);
    const existing = byId.get(incoming.id);
    if (!existing) {
      byId.set(incoming.id, incoming);
      continue;
    }
    const existingTs = Date.parse(existing.updatedAt ?? existing.createdAt) || 0;
    const incomingTs = Date.parse(incoming.updatedAt ?? incoming.createdAt) || 0;
    const winner = incomingTs >= existingTs ? incoming : existing;
    const other = incomingTs >= existingTs ? existing : incoming;
    byId.set(incoming.id, {
      ...other,
      ...winner,
      documents: mergeById(winner.documents, other.documents),
      generatedDocuments: mergeById(winner.generatedDocuments, other.generatedDocuments),
      images: mergeById(winner.images, other.images),
      artifacts: mergeById(winner.artifacts, other.artifacts),
    });
  }
  return [...byId.values()].sort(
    (a, b) =>
      (Date.parse(b.completedAt ?? b.updatedAt ?? b.createdAt) || 0) -
      (Date.parse(a.completedAt ?? a.updatedAt ?? a.createdAt) || 0)
  );
}
