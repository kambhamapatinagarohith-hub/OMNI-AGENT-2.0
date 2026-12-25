import type { ChatImageAttachment, ChatMessage } from '../types/chat';
import type { GeneratedDocumentRecord } from './documentEngineShared';
import {
  stripLargeBinaryForStorage,
  type AttachedDocument,
} from './documents';

export const SESSIONS_STORAGE_KEY = 'omniagent_sessions_v1';
export const ACTIVE_SESSION_STORAGE_KEY = 'omniagent_active_session_v1';
export const PROJECTS_STORAGE_KEY = 'omniagent_projects_v1';
export const LEGACY_CHAT_STORAGE_KEY = 'omniagent_messages_v1';

export interface ChatSessionArtifactRef {
  id: string;
  fileName: string;
  format?: string;
  mimeType: string;
  sizeBytes?: number;
  downloadUrl?: string;
  createdAt: string;
}

export interface ChatSessionAgentActivity {
  stepId: string;
  order: number;
  title: string;
  agentId: string;
  toolName: string;
  status: string;
  summary?: string;
  error?: string;
  updatedAt?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  pinned: boolean;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  conversationType?: 'standard' | 'autonomous' | 'multi_agent';
  linkedTaskId?: string;
  executionState?: 'idle' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'interrupted';
  agentActivities?: ChatSessionAgentActivity[];
  attachedDocuments?: AttachedDocument[];
  generatedDocuments?: GeneratedDocumentRecord[];
  generatedImages?: ChatImageAttachment[];
  artifacts?: ChatSessionArtifactRef[];
  diagnosticError?: string;
  completedAt?: string;
  recoveredFromRestart?: boolean;
  rollingSummary?: string;
  totalMessageCount?: number;
  partiallyHydrated?: boolean;
}

export type ProjectStatus = 'active' | 'completed';

export interface ProjectItem {
  id: string;
  name: string;
  status?: ProjectStatus;
  summary?: string;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string;
  documents?: AttachedDocument[];
  generatedDocuments?: GeneratedDocumentRecord[];
  images?: ChatImageAttachment[];
  artifacts?: ChatSessionArtifactRef[];
}

export interface ProjectAssetSummary {
  uploadedDocuments: AttachedDocument[];
  generatedDocuments: GeneratedDocumentRecord[];
  images: ChatImageAttachment[];
  artifacts: ChatSessionArtifactRef[];
  linkedSessions: ChatSession[];
  uploadCount: number;
  docCount: number;
  generatedDocCount: number;
  imageCount: number;
  artifactCount: number;
  chatCount: number;
  totalCount: number;
  totalAssetCount: number;
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveChatTitle(messages: ChatMessage[]): string {
  const firstUserMsg = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!firstUserMsg) return 'New Chat';
  const cleaned = firstUserMsg.text.trim().replace(/\s+/g, ' ');
  return cleaned.length > 48 ? `${cleaned.slice(0, 45).trimEnd()}...` : cleaned;
}

export function createEmptySession(projectId: string | null = null): ChatSession {
  const now = new Date().toISOString();
  return {
    id: generateId('chat'),
    title: 'New Chat',
    messages: [],
    pinned: false,
    projectId,
    createdAt: now,
    updatedAt: now,
  };
}

export function upsertSessionMessages(
  sessions: ChatSession[],
  sessionId: string,
  messages: ChatMessage[],
  projectId: string | null = null
): ChatSession[] {
  const now = new Date().toISOString();
  const existing = sessions.find((s) => s.id === sessionId);
  if (!existing) {
    const next: ChatSession = {
      id: sessionId,
      title: deriveChatTitle(messages),
      messages,
      pinned: false,
      projectId,
      createdAt: now,
      updatedAt: now,
    };
    return [next, ...sessions];
  }

  const prevDerived = deriveChatTitle(existing.messages);
  const nextTitle =
    messages.length === 0
      ? 'New Chat'
      : existing.title === 'New Chat' ||
          existing.messages.length === 0 ||
          existing.title === prevDerived
        ? deriveChatTitle(messages)
        : existing.title;

  return sessions.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          title: nextTitle,
          messages,
          updatedAt: now,
        }
      : s
  );
}

export function toggleSessionPin(sessions: ChatSession[], sessionId: string): ChatSession[] {
  return sessions.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          pinned: !s.pinned,
          updatedAt: new Date().toISOString(),
        }
      : s
  );
}

export function assignSessionProject(
  sessions: ChatSession[],
  sessionId: string,
  projectId: string | null
): ChatSession[] {
  return sessions.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          projectId,
          updatedAt: new Date().toISOString(),
        }
      : s
  );
}

export function deleteSession(sessions: ChatSession[], sessionId: string): ChatSession[] {
  return sessions.filter((s) => s.id !== sessionId);
}

export function addDocumentsToSession(
  sessions: ChatSession[],
  sessionId: string,
  docsToAdd: AttachedDocument[]
): ChatSession[] {
  if (docsToAdd.length === 0) return sessions;
  const compactIncoming = docsToAdd.map(stripLargeBinaryForStorage);
  return sessions.map((s) => {
    if (s.id !== sessionId) return s;
    const existing = s.attachedDocuments ?? [];
    const byId = new Map(existing.map((d) => [d.id, d]));
    for (const d of compactIncoming) {
      byId.set(d.id, d);
    }
    return {
      ...s,
      attachedDocuments: [...byId.values()],
      updatedAt: new Date().toISOString(),
    };
  });
}

export function removeDocumentFromSession(
  sessions: ChatSession[],
  sessionId: string,
  documentId: string
): ChatSession[] {
  return sessions.map((s) => {
    if (s.id !== sessionId) return s;
    return {
      ...s,
      attachedDocuments: (s.attachedDocuments ?? []).filter((d) => d.id !== documentId),
      updatedAt: new Date().toISOString(),
    };
  });
}

export function removeSessionAssetRef(
  sessions: ChatSession[],
  sessionId: string,
  target: { kind: 'uploaded' | 'artifact' | 'document' | 'image'; id: string }
): ChatSession[] {
  const targetId = target.id.trim();
  if (!targetId) return sessions;
  return sessions.map((s) => {
    if (s.id !== sessionId) return s;
    let touched = false;

    let nextAttached = s.attachedDocuments;
    let nextGenDocs = s.generatedDocuments;
    let nextGenImgs = s.generatedImages;
    let nextArtifacts = s.artifacts;
    let nextMessages = s.messages;

    if (target.kind === 'uploaded') {
      if (s.attachedDocuments?.some((d) => d.id === targetId)) {
        touched = true;
        nextAttached = s.attachedDocuments.filter((d) => d.id !== targetId);
      }
      const msgUpdated = s.messages.map((m) => {
        if (!m.attachedDocuments?.some((d) => d.id === targetId)) return m;
        touched = true;
        const remaining = m.attachedDocuments.filter((d) => d.id !== targetId);
        return {
          ...m,
          attachedDocuments: remaining.length > 0 ? remaining : undefined,
        };
      });
      if (touched) nextMessages = msgUpdated;
    } else if (target.kind === 'artifact') {
      if (s.artifacts?.some((a) => a.id === targetId)) {
        touched = true;
        nextArtifacts = s.artifacts.filter((a) => a.id !== targetId);
      }
    } else if (target.kind === 'document') {
      if (s.generatedDocuments?.some((d) => d.id === targetId)) {
        touched = true;
        nextGenDocs = s.generatedDocuments.filter((d) => d.id !== targetId);
      }
      if (s.artifacts?.some((a) => a.id === targetId)) {
        touched = true;
        nextArtifacts = s.artifacts.filter((a) => a.id !== targetId);
      }
      const msgUpdated = s.messages.map((m) => {
        if (!m.generatedDocuments?.some((d) => d.id === targetId)) return m;
        touched = true;
        const remaining = m.generatedDocuments.filter((d) => d.id !== targetId);
        const noAttachmentsLeft =
          remaining.length === 0 && (!m.images || m.images.length === 0);
        return {
          ...m,
          text: !m.text.trim() && noAttachmentsLeft ? '_Generated document deleted._' : m.text,
          generatedDocuments: remaining.length > 0 ? remaining : undefined,
        };
      });
      if (touched) nextMessages = msgUpdated;
    } else if (target.kind === 'image') {
      if (s.generatedImages?.some((img) => img.id === targetId)) {
        touched = true;
        nextGenImgs = s.generatedImages.filter((img) => img.id !== targetId);
      }
      const msgUpdated = s.messages.map((m) => {
        if (!m.images?.some((img) => img.id === targetId)) return m;
        touched = true;
        const remaining = m.images.filter((img) => img.id !== targetId);
        const noAttachmentsLeft =
          remaining.length === 0 &&
          (!m.generatedDocuments || m.generatedDocuments.length === 0);
        return {
          ...m,
          text: !m.text.trim() && noAttachmentsLeft ? '_Generated image deleted._' : m.text,
          images: remaining.length > 0 ? remaining : undefined,
        };
      });
      if (touched) nextMessages = msgUpdated;
    }

    if (!touched) return s;
    return {
      ...s,
      ...(nextAttached !== undefined ? { attachedDocuments: nextAttached } : {}),
      ...(nextGenDocs !== undefined ? { generatedDocuments: nextGenDocs } : {}),
      ...(nextGenImgs !== undefined ? { generatedImages: nextGenImgs } : {}),
      ...(nextArtifacts !== undefined ? { artifacts: nextArtifacts } : {}),
      messages: nextMessages,
      updatedAt: new Date().toISOString(),
    };
  });
}

export function addGeneratedDocumentsToSession(
  sessions: ChatSession[],
  sessionId: string,
  docsToAdd: GeneratedDocumentRecord[],
  replacedDocumentId?: string
): ChatSession[] {
  if (docsToAdd.length === 0) return sessions;
  return sessions.map((s) => {
    if (s.id !== sessionId) return s;
    const byId = new Map((s.generatedDocuments ?? []).map((d) => [d.id, d]));
    if (replacedDocumentId) byId.delete(replacedDocumentId);
    for (const d of docsToAdd) {
      if (d && d.id) byId.set(d.id, d);
    }
    return {
      ...s,
      generatedDocuments: [...byId.values()],
      updatedAt: new Date().toISOString(),
    };
  });
}

export function addGeneratedImagesToSession(
  sessions: ChatSession[],
  sessionId: string,
  imagesToAdd: ChatImageAttachment[]
): ChatSession[] {
  if (imagesToAdd.length === 0) return sessions;
  return sessions.map((s) => {
    if (s.id !== sessionId) return s;
    const byId = new Map((s.generatedImages ?? []).map((img) => [img.id, img]));
    for (const img of imagesToAdd) {
      if (img && img.id) byId.set(img.id, img);
    }
    return {
      ...s,
      generatedImages: [...byId.values()],
      updatedAt: new Date().toISOString(),
    };
  });
}

export interface SessionAssetSummary {
  uploadedDocuments: AttachedDocument[];
  generatedDocuments: GeneratedDocumentRecord[];
  images: ChatImageAttachment[];
  artifacts: ChatSessionArtifactRef[];
  totalCount: number;
  uploadCount: number;
  docCount: number;
  imageCount: number;
}

export function collectSessionAssets(session: ChatSession | null | undefined): SessionAssetSummary {
  if (!session) {
    return {
      uploadedDocuments: [],
      generatedDocuments: [],
      images: [],
      artifacts: [],
      totalCount: 0,
      uploadCount: 0,
      docCount: 0,
      imageCount: 0,
    };
  }

  const uploadedById = new Map<string, AttachedDocument>();
  for (const doc of session.attachedDocuments ?? []) {
    if (doc && typeof doc.id === 'string' && doc.id) {
      uploadedById.set(doc.id, doc);
    }
  }
  const generatedById = new Map<string, GeneratedDocumentRecord>();
  for (const doc of session.generatedDocuments ?? []) {
    if (doc && typeof doc.id === 'string' && doc.id) {
      generatedById.set(doc.id, doc);
    }
  }
  const imagesById = new Map<string, ChatImageAttachment>();
  for (const img of session.generatedImages ?? []) {
    if (img && typeof img.id === 'string' && img.id) {
      imagesById.set(img.id, img);
    }
  }

  for (const msg of session.messages ?? []) {
    for (const doc of msg.attachedDocuments ?? []) {
      if (doc && typeof doc.id === 'string' && doc.id && !uploadedById.has(doc.id)) {
        uploadedById.set(doc.id, doc);
      }
    }
    for (const doc of msg.generatedDocuments ?? []) {
      if (doc && typeof doc.id === 'string' && doc.id) {
        generatedById.set(doc.id, doc);
      }
    }
    for (const img of msg.images ?? []) {
      if (img && typeof img.id === 'string' && img.id) {
        imagesById.set(img.id, img);
      }
    }
  }

  const seenArtifactKeys = new Set<string>();
  for (const d of generatedById.values()) {
    seenArtifactKeys.add(d.id);
    if (d.fileName) seenArtifactKeys.add(d.fileName.toLowerCase());
  }
  const artifacts: ChatSessionArtifactRef[] = [];
  for (const art of session.artifacts ?? []) {
    if (!art || !art.id) continue;
    if (seenArtifactKeys.has(art.id) || (art.fileName && seenArtifactKeys.has(art.fileName.toLowerCase()))) {
      continue;
    }
    seenArtifactKeys.add(art.id);
    artifacts.push(art);
  }

  const uploadedDocuments = [...uploadedById.values()];
  const generatedDocuments = [...generatedById.values()];
  const images = [...imagesById.values()];
  const uploadCount = uploadedDocuments.length;
  const docCount = generatedDocuments.length + artifacts.length;
  const imageCount = images.length;

  return {
    uploadedDocuments,
    generatedDocuments,
    images,
    artifacts,
    uploadCount,
    docCount,
    imageCount,
    totalCount: uploadCount + docCount + imageCount,
  };
}

export function buildConversationSyncFingerprint(session: ChatSession): string {
  const lastMsg = session.messages[session.messages.length - 1];
  let totalImages = 0;
  let totalGenDocs = 0;
  let totalMsgAttached = 0;
  for (const m of session.messages) {
    totalImages += m.images?.length ?? 0;
    totalGenDocs += m.generatedDocuments?.length ?? 0;
    totalMsgAttached += m.attachedDocuments?.length ?? 0;
  }
  const sessionAttached = session.attachedDocuments?.length ?? 0;
  const sessionGenDocs = session.generatedDocuments?.length ?? 0;
  const sessionGenImgs = session.generatedImages?.length ?? 0;
  const sessionArtifacts = session.artifacts?.length ?? 0;
  return `${session.updatedAt}|${session.messages.length}|${lastMsg?.text.length ?? 0}|i:${totalImages}|si:${sessionGenImgs}|g:${totalGenDocs}|sg:${sessionGenDocs}|ma:${totalMsgAttached}|sa:${sessionAttached}|ar:${sessionArtifacts}|${session.title}|${session.pinned}|${session.projectId ?? ''}`;
}

export function partitionSessions(sessions: ChatSession[]): {
  pinnedChats: ChatSession[];
  recentChats: ChatSession[];
} {
  const sorted = [...sessions]
    .filter((s) => s.messages.length > 0 || s.pinned)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  return {
    pinnedChats: sorted.filter((s) => s.pinned),
    recentChats: sorted.filter((s) => !s.pinned),
  };
}

export function collectProjectAssets(
  project: ProjectItem | null | undefined,
  sessions: ChatSession[] = []
): ProjectAssetSummary {
  if (!project) {
    return {
      uploadedDocuments: [],
      generatedDocuments: [],
      images: [],
      artifacts: [],
      linkedSessions: [],
      uploadCount: 0,
      docCount: 0,
      generatedDocCount: 0,
      imageCount: 0,
      artifactCount: 0,
      chatCount: 0,
      totalCount: 0,
      totalAssetCount: 0,
    };
  }

  const uploadedById = new Map<string, AttachedDocument>();
  for (const doc of project.documents ?? []) {
    if (doc && typeof doc.id === 'string' && doc.id) uploadedById.set(doc.id, doc);
  }
  const generatedById = new Map<string, GeneratedDocumentRecord>();
  for (const doc of project.generatedDocuments ?? []) {
    if (doc && typeof doc.id === 'string' && doc.id) generatedById.set(doc.id, doc);
  }
  const imagesById = new Map<string, ChatImageAttachment>();
  for (const img of project.images ?? []) {
    if (img && typeof img.id === 'string' && img.id) imagesById.set(img.id, img);
  }
  const artifactsByKey = new Map<string, ChatSessionArtifactRef>();
  for (const art of project.artifacts ?? []) {
    if (art && typeof art.id === 'string' && art.id) artifactsByKey.set(art.id, art);
  }

  const linkedSessions = sessions
    .filter((s) => s.projectId === project.id)
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));

  for (const session of linkedSessions) {
    const sAssets = collectSessionAssets(session);
    for (const d of sAssets.uploadedDocuments) {
      if (!uploadedById.has(d.id)) uploadedById.set(d.id, d);
    }
    for (const g of sAssets.generatedDocuments) {
      if (!generatedById.has(g.id)) generatedById.set(g.id, g);
    }
    for (const img of sAssets.images) {
      if (!imagesById.has(img.id)) imagesById.set(img.id, img);
    }
    for (const art of sAssets.artifacts) {
      if (!artifactsByKey.has(art.id)) artifactsByKey.set(art.id, art);
    }
  }

  const seenGenNames = new Set(
    [...generatedById.values()].map((g) => g.fileName?.toLowerCase()).filter(Boolean)
  );
  const artifacts = [...artifactsByKey.values()].filter(
    (a) => !generatedById.has(a.id) && !(a.fileName && seenGenNames.has(a.fileName.toLowerCase()))
  );

  const uploadedDocuments = [...uploadedById.values()];
  const generatedDocuments = [...generatedById.values()];
  const images = [...imagesById.values()];
  const uploadCount = uploadedDocuments.length;
  const docCount = generatedDocuments.length;
  const imageCount = images.length;
  const artifactCount = artifacts.length;

  return {
    uploadedDocuments,
    generatedDocuments,
    images,
    artifacts,
    linkedSessions,
    uploadCount,
    docCount,
    generatedDocCount: docCount,
    imageCount,
    artifactCount,
    chatCount: linkedSessions.length,
    totalCount: uploadCount + docCount + imageCount + artifactCount,
    totalAssetCount: uploadCount + docCount + imageCount + artifactCount,
  };
}

export function snapshotProjectAssets(
  project: ProjectItem,
  sessions: ChatSession[]
): ProjectItem {
  const assets = collectProjectAssets(project, sessions);
  return {
    ...project,
    status: project.status === 'completed' ? 'completed' : 'active',
    updatedAt: project.updatedAt ?? project.createdAt,
    documents: assets.uploadedDocuments.map(stripLargeBinaryForStorage),
    generatedDocuments: assets.generatedDocuments,
    images: assets.images,
    artifacts: assets.artifacts,
  };
}

export function partitionProjects(projects: ProjectItem[]): {
  activeProjects: ProjectItem[];
  recentProjects: ProjectItem[];
} {
  const sortNewest = (a: ProjectItem, b: ProjectItem) =>
    (Date.parse(b.completedAt ?? b.updatedAt ?? b.createdAt) || 0) -
    (Date.parse(a.completedAt ?? a.updatedAt ?? a.createdAt) || 0);
  const activeProjects = projects
    .filter((p) => (p.status ?? 'active') !== 'completed')
    .sort(sortNewest);
  const recentProjects = projects
    .filter((p) => p.status === 'completed')
    .sort(sortNewest);
  return { activeProjects, recentProjects };
}

export function buildProjectSyncFingerprint(project: ProjectItem): string {
  return [
    project.id,
    project.name,
    project.status ?? 'active',
    project.updatedAt ?? project.createdAt,
    project.completedAt ?? '',
    (project.summary ?? '').length,
    project.documents?.length ?? 0,
    project.generatedDocuments?.length ?? 0,
    project.images?.length ?? 0,
    project.artifacts?.length ?? 0,
  ].join('|');
}

export function createProject(
  projects: ProjectItem[],
  name: string,
  initialDocuments: AttachedDocument[] = []
): { projects: ProjectItem[]; project: ProjectItem | null; error?: string } {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { projects, project: null, error: 'Project name is required.' };
  }
  const duplicate = projects.find((p) => p.name.toLowerCase() === trimmed.toLowerCase());
  if (duplicate) {
    if (initialDocuments.length > 0) {
      const updated = addDocumentsToProject(projects, duplicate.id, initialDocuments);
      const updatedDup = updated.find((p) => p.id === duplicate.id) ?? duplicate;
      return { projects: updated, project: updatedDup };
    }
    return { projects, project: duplicate };
  }
  const now = new Date().toISOString();
  const project: ProjectItem = {
    id: generateId('proj'),
    name: trimmed,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    documents: initialDocuments.length > 0 ? [...initialDocuments] : [],
    generatedDocuments: [],
    images: [],
    artifacts: [],
  };
  return { projects: [project, ...projects], project };
}

export function addDocumentsToProject(
  projects: ProjectItem[],
  projectId: string,
  docsToAdd: AttachedDocument[]
): ProjectItem[] {
  if (docsToAdd.length === 0) return projects;
  const now = new Date().toISOString();
  return projects.map((p) => {
    if (p.id !== projectId) return p;
    const existing = p.documents ?? [];
    const existingIds = new Set(existing.map((d) => d.id));
    const fresh = docsToAdd.filter((d) => !existingIds.has(d.id));
    if (fresh.length === 0) return p;
    return {
      ...p,
      updatedAt: now,
      documents: [...existing, ...fresh],
    };
  });
}

export function removeDocumentFromProject(
  projects: ProjectItem[],
  projectId: string,
  documentId: string
): ProjectItem[] {
  const now = new Date().toISOString();
  return projects.map((p) =>
    p.id === projectId
      ? {
          ...p,
          updatedAt: now,
          documents: (p.documents ?? []).filter((d) => d.id !== documentId),
        }
      : p
  );
}

export function completeProject(
  projects: ProjectItem[],
  sessions: ChatSession[],
  projectId: string,
  summary?: string
): ProjectItem[] {
  const now = new Date().toISOString();
  return projects.map((p) => {
    if (p.id !== projectId) return p;
    const snapped = snapshotProjectAssets(p, sessions);
    return {
      ...snapped,
      status: 'completed',
      summary: summary !== undefined ? summary.trim().slice(0, 2000) : snapped.summary,
      updatedAt: now,
      completedAt: now,
    };
  });
}

export function reopenProject(projects: ProjectItem[], projectId: string): ProjectItem[] {
  const now = new Date().toISOString();
  return projects.map((p) =>
    p.id === projectId
      ? {
          ...p,
          status: 'active',
          completedAt: undefined,
          updatedAt: now,
        }
      : p
  );
}

export function updateProjectMeta(
  projects: ProjectItem[],
  projectId: string,
  patch: { name?: string; summary?: string }
): ProjectItem[] {
  const now = new Date().toISOString();
  return projects.map((p) => {
    if (p.id !== projectId) return p;
    const nextName = patch.name?.trim().replace(/\s+/g, ' ');
    return {
      ...p,
      ...(nextName ? { name: nextName.slice(0, 140) } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary.trim().slice(0, 2000) } : {}),
      updatedAt: now,
    };
  });
}

export function deleteProject(
  projects: ProjectItem[],
  sessions: ChatSession[],
  projectId: string
): { projects: ProjectItem[]; sessions: ChatSession[] } {
  return {
    projects: projects.filter((p) => p.id !== projectId),
    sessions: sessions.map((s) =>
      s.projectId === projectId ? { ...s, projectId: null } : s
    ),
  };
}

function isValidMessage(m: unknown): m is ChatMessage {
  if (!m || typeof m !== 'object') return false;
  const candidate = m as Partial<ChatMessage>;
  return (
    typeof candidate.id === 'string' &&
    (candidate.role === 'user' || candidate.role === 'assistant') &&
    typeof candidate.text === 'string' &&
    typeof candidate.createdAt === 'string'
  );
}

function resolveScopedKey(baseKey: string, userScope?: string): string {
  const cleaned = userScope?.trim().toLowerCase().replace(/[^a-z0-9._@-]/g, '_');
  return cleaned ? `${baseKey}__${cleaned}` : baseKey;
}

export function clearScopedSessionsStorage(userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(resolveScopedKey(SESSIONS_STORAGE_KEY, userScope));
    window.localStorage.removeItem(resolveScopedKey(ACTIVE_SESSION_STORAGE_KEY, userScope));
    window.localStorage.removeItem(resolveScopedKey(PROJECTS_STORAGE_KEY, userScope));
  } catch {
    // Ignore storage removal errors gracefully
  }
}

export function loadSessionsFromStorage(userScope?: string): ChatSession[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(resolveScopedKey(SESSIONS_STORAGE_KEY, userScope));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (s): s is ChatSession =>
              Boolean(s) &&
              typeof s.id === 'string' &&
              typeof s.title === 'string' &&
              Array.isArray(s.messages) &&
              typeof s.pinned === 'boolean' &&
              typeof s.createdAt === 'string' &&
              typeof s.updatedAt === 'string'
          )
          .map((s) => ({
            ...s,
            projectId: typeof s.projectId === 'string' ? s.projectId : null,
            messages: s.messages.filter(isValidMessage),
          }));
      }
    }

    // Only migrate legacy unscoped single-chat storage when no userScope is given
    if (userScope) return [];
    const legacyRaw = window.localStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
    if (!legacyRaw) return [];
    const legacyParsed = JSON.parse(legacyRaw);
    if (!Array.isArray(legacyParsed)) return [];
    const legacyMessages = legacyParsed.filter(isValidMessage);
    if (legacyMessages.length === 0) return [];
    const now = new Date().toISOString();
    return [
      {
        id: generateId('chat'),
        title: deriveChatTitle(legacyMessages),
        messages: legacyMessages,
        pinned: false,
        projectId: null,
        createdAt: legacyMessages[0]?.createdAt ?? now,
        updatedAt: legacyMessages[legacyMessages.length - 1]?.createdAt ?? now,
      },
    ];
  } catch {
    return [];
  }
}

function compactAttachedDocForLocalStorage(doc: AttachedDocument, maxTextChars = 2_000): AttachedDocument {
  const stripped = stripLargeBinaryForStorage(doc);
  if (!stripped.textContent || stripped.textContent.length <= maxTextChars) return stripped;
  return {
    ...stripped,
    textContent: stripped.textContent.slice(0, maxTextChars),
  };
}

function normalizePersistentDocumentRef(doc: GeneratedDocumentRecord): GeneratedDocumentRecord {
  const safeId = encodeURIComponent(doc.id);
  const nextDownload =
    !doc.downloadUrl || doc.downloadUrl.startsWith('blob:')
      ? `/api/documents/${safeId}/download`
      : doc.downloadUrl;
  const nextPreview =
    !doc.previewUrl || doc.previewUrl.startsWith('blob:')
      ? `/api/documents/${safeId}/preview`
      : doc.previewUrl;
  if (nextDownload === doc.downloadUrl && nextPreview === doc.previewUrl) return doc;
  return {
    ...doc,
    downloadUrl: nextDownload,
    previewUrl: nextPreview,
    storageReference: doc.storageReference || `vault://documents/${doc.id}`,
  };
}

function normalizePersistentImageRef(img: ChatImageAttachment): ChatImageAttachment {
  if (!img.id) return img;
  const nextUrl =
    !img.url || img.url.startsWith('blob:')
      ? `/api/media/${encodeURIComponent(img.id)}`
      : img.url;
  if (nextUrl === img.url) return img;
  return {
    ...img,
    url: nextUrl,
    storageReference: img.storageReference || `vault://media/${img.id}`,
  };
}

export function sanitizeSessionAssetUrls(session: ChatSession): ChatSession {
  const nextSessionDocs = session.generatedDocuments?.map(normalizePersistentDocumentRef);
  const nextSessionImgs = session.generatedImages?.map(normalizePersistentImageRef);
  const nextMessages = session.messages.map((m) => {
    const hasDocs = Boolean(m.generatedDocuments && m.generatedDocuments.length > 0);
    const hasImgs = Boolean(m.images && m.images.length > 0);
    if (!hasDocs && !hasImgs) return m;
    return {
      ...m,
      ...(hasDocs ? { generatedDocuments: m.generatedDocuments!.map(normalizePersistentDocumentRef) } : {}),
      ...(hasImgs ? { images: m.images!.map(normalizePersistentImageRef) } : {}),
    };
  });
  return {
    ...session,
    ...(nextSessionDocs ? { generatedDocuments: nextSessionDocs } : {}),
    ...(nextSessionImgs ? { generatedImages: nextSessionImgs } : {}),
    messages: nextMessages,
  };
}

function stripHeavyMessageMetadata(msg: ChatMessage): ChatMessage {
  const compactAttached = msg.attachedDocuments?.length
    ? msg.attachedDocuments.map((d) => compactAttachedDocForLocalStorage(d, 0))
    : undefined;
  return {
    id: msg.id,
    role: msg.role,
    text: msg.text,
    createdAt: msg.createdAt,
    ...(msg.editedAt ? { editedAt: msg.editedAt } : {}),
    ...(msg.isError ? { isError: msg.isError } : {}),
    ...(msg.autonomousTaskId ? { autonomousTaskId: msg.autonomousTaskId } : {}),
    // Always preserve references to images, generated documents, and uploaded files in chat history
    ...(msg.images && msg.images.length > 0
      ? { images: msg.images.map(normalizePersistentImageRef) }
      : {}),
    ...(msg.generatedDocuments && msg.generatedDocuments.length > 0
      ? { generatedDocuments: msg.generatedDocuments.map(normalizePersistentDocumentRef) }
      : {}),
    ...(compactAttached ? { attachedDocuments: compactAttached } : {}),
  };
}

export function saveSessionsToStorage(sessions: ChatSession[], userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = resolveScopedKey(SESSIONS_STORAGE_KEY, userScope);
  const sanitizedSessions = sessions.map((raw) => {
    const s = sanitizeSessionAssetUrls(raw);
    return {
      ...s,
      ...(s.attachedDocuments && s.attachedDocuments.length > 0
        ? { attachedDocuments: s.attachedDocuments.map((d) => compactAttachedDocForLocalStorage(d, 16_000)) }
        : {}),
      messages: s.messages.map((m) =>
        m.attachedDocuments && m.attachedDocuments.length > 0
          ? { ...m, attachedDocuments: m.attachedDocuments.map((d) => compactAttachedDocForLocalStorage(d, 4_000)) }
          : m
      ),
    };
  });
  try {
    window.localStorage.setItem(key, JSON.stringify(sanitizedSessions));
    return;
  } catch {
    // Tier 1 fallback: strip bulky trace/citation metadata from older chats while keeping full text & asset references
  }

  const activeId = loadActiveSessionId(userScope);
  const tier1 = sanitizedSessions.map((s) =>
    s.id === activeId
      ? s
      : {
          ...s,
          ...(s.attachedDocuments && s.attachedDocuments.length > 0
            ? { attachedDocuments: s.attachedDocuments.map((d) => compactAttachedDocForLocalStorage(d, 0)) }
            : {}),
          messages: s.messages.map(stripHeavyMessageMetadata),
          agentActivities: undefined,
        }
  );
  try {
    window.localStorage.setItem(key, JSON.stringify(tier1));
    return;
  } catch {
    // Tier 2 fallback: keep recent 150 messages on active session and recent 20 messages + asset-bearing messages on older sessions
  }

  const tier2 = tier1.slice(0, 60).map((s) => {
    const keepCount = s.id === activeId ? 150 : 20;
    if (s.messages.length <= keepCount) return s;
    const recent = s.messages.slice(-keepCount);
    const recentIds = new Set(recent.map((m) => m.id));
    const earlierAssetMsgs =
      s.id === activeId
        ? []
        : s.messages
            .slice(0, -keepCount)
            .filter(
              (m) =>
                !recentIds.has(m.id) &&
                ((m.images && m.images.length > 0) ||
                  (m.generatedDocuments && m.generatedDocuments.length > 0) ||
                  (m.attachedDocuments && m.attachedDocuments.length > 0))
            )
            .slice(-15);
    return {
      ...s,
      totalMessageCount: Math.max(s.totalMessageCount ?? s.messages.length, s.messages.length),
      partiallyHydrated: true,
      messages: [...earlierAssetMsgs, ...recent].map((m) =>
        s.id === activeId
          ? m
          : { ...m, text: m.text.length > 4_000 ? `${m.text.slice(0, 4_000)}…` : m.text }
      ),
    };
  });
  try {
    window.localStorage.setItem(key, JSON.stringify(tier2));
    return;
  } catch {
    // Tier 3 final safety net: save active session window + compact headers so current chat & assets are never lost
  }

  try {
    const tier3 = tier2.slice(0, 15).map((s) =>
      s.id === activeId
        ? { ...s, messages: s.messages.slice(-60) }
        : { ...s, messages: s.messages.slice(-2), partiallyHydrated: true }
    );
    window.localStorage.setItem(key, JSON.stringify(tier3));
  } catch {
    // Server workspace storage + Firestore still retain 100% of full history
  }
}

export function loadActiveSessionId(userScope?: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(
      resolveScopedKey(ACTIVE_SESSION_STORAGE_KEY, userScope)
    );
    return raw && raw.trim().length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function saveActiveSessionId(sessionId: string, userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      resolveScopedKey(ACTIVE_SESSION_STORAGE_KEY, userScope),
      sessionId
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadProjectsFromStorage(userScope?: string): ProjectItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(resolveScopedKey(PROJECTS_STORAGE_KEY, userScope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is ProjectItem =>
          Boolean(p) &&
          typeof p.id === 'string' &&
          typeof p.name === 'string' &&
          typeof p.createdAt === 'string'
      )
      .map((p) => ({
        ...p,
        status: p.status === 'completed' ? 'completed' : 'active',
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : p.createdAt,
        completedAt: typeof p.completedAt === 'string' ? p.completedAt : undefined,
        summary: typeof p.summary === 'string' ? p.summary : undefined,
        documents: Array.isArray(p.documents)
          ? p.documents.filter(
              (d): d is AttachedDocument =>
                Boolean(d) && typeof d.id === 'string' && typeof d.name === 'string'
            )
          : [],
        generatedDocuments: Array.isArray(p.generatedDocuments)
          ? p.generatedDocuments.filter(
              (g): g is GeneratedDocumentRecord =>
                Boolean(g) && typeof g.id === 'string' && typeof g.fileName === 'string'
            )
          : [],
        images: Array.isArray(p.images)
          ? p.images.filter(
              (img): img is ChatImageAttachment =>
                Boolean(img) && typeof img.id === 'string' && typeof img.url === 'string'
            )
          : [],
        artifacts: Array.isArray(p.artifacts)
          ? p.artifacts.filter(
              (a): a is ChatSessionArtifactRef =>
                Boolean(a) && typeof a.id === 'string' && typeof a.fileName === 'string'
            )
          : [],
      }));
  } catch {
    return [];
  }
}

export function saveProjectsToStorage(projects: ProjectItem[], userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = resolveScopedKey(PROJECTS_STORAGE_KEY, userScope);
  const compactProjects = projects.map((p) => ({
    ...p,
    status: p.status === 'completed' ? 'completed' : 'active',
    updatedAt: p.updatedAt ?? p.createdAt,
    documents: (p.documents ?? []).map((d) => compactAttachedDocForLocalStorage(d, 16_000)),
    generatedDocuments: p.generatedDocuments ?? [],
    images: p.images ?? [],
    artifacts: p.artifacts ?? [],
  }));
  try {
    window.localStorage.setItem(key, JSON.stringify(compactProjects));
    return;
  } catch {
    // Tier 1 fallback: shrink document text previews while retaining every asset reference
  }
  const tier1 = compactProjects.map((p) => ({
    ...p,
    documents: (p.documents ?? []).map((d) => compactAttachedDocForLocalStorage(d, 2_000)),
    images: (p.images ?? []).map((img) =>
      img.url.startsWith('data:') && img.url.length > 60_000
        ? { ...img, url: img.url }
        : img
    ),
  }));
  try {
    window.localStorage.setItem(key, JSON.stringify(tier1));
    return;
  } catch {
    // Tier 2 fallback: drop inline document text & huge inline base64 previews while preserving metadata
  }
  const tier2 = tier1.map((p) => ({
    ...p,
    documents: (p.documents ?? []).map((d) => compactAttachedDocForLocalStorage(d, 0)),
    images: (p.images ?? []).filter((img) => !img.url.startsWith('data:') || img.url.length <= 24_000),
  }));
  try {
    window.localStorage.setItem(key, JSON.stringify(tier2));
  } catch {
    // Server workspace storage + Firestore still retain full project asset history
  }
}

export interface SessionSearchMatch {
  session: ChatSession;
  snippet: string;
}

export function searchSessions(
  sessions: ChatSession[],
  query: string
): SessionSearchMatch[] {
  const normalized = query.trim().toLowerCase();
  const nonEmpty = [...sessions]
    .filter((s) => s.messages.length > 0 || s.pinned)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  if (!normalized) {
    return nonEmpty.map((session) => {
      const lastMsg = session.messages[session.messages.length - 1];
      const raw = lastMsg?.text?.trim().replace(/\s+/g, ' ') ?? '';
      return {
        session,
        snippet: raw.length > 90 ? `${raw.slice(0, 87).trimEnd()}...` : raw,
      };
    });
  }

  const results: SessionSearchMatch[] = [];
  for (const session of nonEmpty) {
    const titleMatches = session.title.toLowerCase().includes(normalized);
    const matchingMsg = session.messages.find((m) =>
      m.text.toLowerCase().includes(normalized)
    );
    const assets = collectSessionAssets(session);
    const matchingAssetName =
      assets.uploadedDocuments.find(
        (d) =>
          d.name.toLowerCase().includes(normalized) ||
          d.formatLabel.toLowerCase().includes(normalized)
      )?.name ??
      assets.generatedDocuments.find(
        (d) =>
          d.title.toLowerCase().includes(normalized) ||
          d.fileName.toLowerCase().includes(normalized) ||
          d.format.toLowerCase().includes(normalized)
      )?.fileName ??
      assets.images.find(
        (img) =>
          (img.title?.toLowerCase().includes(normalized) ?? false) ||
          (img.fileName?.toLowerCase().includes(normalized) ?? false) ||
          (img.prompt?.toLowerCase().includes(normalized) ?? false)
      )?.fileName ??
      assets.artifacts.find((a) => a.fileName.toLowerCase().includes(normalized))?.fileName ??
      null;
    if (!titleMatches && !matchingMsg && !matchingAssetName) continue;
    const raw =
      matchingMsg?.text?.trim().replace(/\s+/g, ' ') ||
      (matchingAssetName ? `Asset: ${matchingAssetName}` : '') ||
      session.messages[session.messages.length - 1]?.text?.trim().replace(/\s+/g, ' ') ||
      '';
    results.push({
      session,
      snippet: raw.length > 90 ? `${raw.slice(0, 87).trimEnd()}...` : raw,
    });
  }
  return results;
}

export interface ActivityEntry {
  id: string;
  sessionId: string;
  sessionTitle: string;
  summary: string;
  toolNames: string[];
  timestamp: string;
}

export function getRecentActivity(
  sessions: ChatSession[],
  limit = 12
): ActivityEntry[] {
  const entries: ActivityEntry[] = [];
  for (const session of sessions) {
    for (const msg of session.messages) {
      if (msg.role !== 'user') continue;
      const idx = session.messages.indexOf(msg);
      const nextAssistant =
        idx >= 0 && session.messages[idx + 1]?.role === 'assistant'
          ? session.messages[idx + 1]
          : null;
      const toolNames =
        nextAssistant?.toolCalls?.map((t) => t.name) ?? [];
      const cleaned = msg.text.trim().replace(/\s+/g, ' ');
      entries.push({
        id: `${session.id}_${msg.id}`,
        sessionId: session.id,
        sessionTitle: session.title,
        summary: cleaned.length > 72 ? `${cleaned.slice(0, 69).trimEnd()}...` : cleaned,
        toolNames,
        timestamp: nextAssistant?.createdAt ?? msg.createdAt,
      });
    }
  }
  return entries
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

