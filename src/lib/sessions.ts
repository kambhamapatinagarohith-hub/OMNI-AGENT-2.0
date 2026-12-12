import type { ChatMessage } from '../types/chat';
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
  artifacts?: ChatSessionArtifactRef[];
  diagnosticError?: string;
  completedAt?: string;
  recoveredFromRestart?: boolean;
  rollingSummary?: string;
  totalMessageCount?: number;
  partiallyHydrated?: boolean;
}

export interface ProjectItem {
  id: string;
  name: string;
  createdAt: string;
  documents?: AttachedDocument[];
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
  const project: ProjectItem = {
    id: generateId('proj'),
    name: trimmed,
    createdAt: new Date().toISOString(),
    documents: initialDocuments.length > 0 ? [...initialDocuments] : [],
  };
  return { projects: [project, ...projects], project };
}

export function addDocumentsToProject(
  projects: ProjectItem[],
  projectId: string,
  docsToAdd: AttachedDocument[]
): ProjectItem[] {
  if (docsToAdd.length === 0) return projects;
  return projects.map((p) => {
    if (p.id !== projectId) return p;
    const existing = p.documents ?? [];
    const existingIds = new Set(existing.map((d) => d.id));
    const fresh = docsToAdd.filter((d) => !existingIds.has(d.id));
    return {
      ...p,
      documents: [...existing, ...fresh],
    };
  });
}

export function removeDocumentFromProject(
  projects: ProjectItem[],
  projectId: string,
  documentId: string
): ProjectItem[] {
  return projects.map((p) =>
    p.id === projectId
      ? {
          ...p,
          documents: (p.documents ?? []).filter((d) => d.id !== documentId),
        }
      : p
  );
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

function stripHeavyMessageMetadata(msg: ChatMessage): ChatMessage {
  return {
    id: msg.id,
    role: msg.role,
    text: msg.text,
    createdAt: msg.createdAt,
    ...(msg.editedAt ? { editedAt: msg.editedAt } : {}),
    ...(msg.isError ? { isError: msg.isError } : {}),
    ...(msg.autonomousTaskId ? { autonomousTaskId: msg.autonomousTaskId } : {}),
  };
}

export function saveSessionsToStorage(sessions: ChatSession[], userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = resolveScopedKey(SESSIONS_STORAGE_KEY, userScope);
  try {
    window.localStorage.setItem(key, JSON.stringify(sessions));
    return;
  } catch {
    // Tier 1 fallback: strip bulky trace/citation metadata from older chats while keeping full text
  }

  const activeId = loadActiveSessionId(userScope);
  const tier1 = sessions.map((s) =>
    s.id === activeId
      ? s
      : {
          ...s,
          messages: s.messages.map(stripHeavyMessageMetadata),
          agentActivities: undefined,
        }
  );
  try {
    window.localStorage.setItem(key, JSON.stringify(tier1));
    return;
  } catch {
    // Tier 2 fallback: keep recent 150 messages on active session and recent 20 messages + summary flag on older sessions
  }

  const tier2 = tier1.slice(0, 60).map((s) => {
    const keepCount = s.id === activeId ? 150 : 20;
    if (s.messages.length <= keepCount) return s;
    return {
      ...s,
      totalMessageCount: Math.max(s.totalMessageCount ?? s.messages.length, s.messages.length),
      partiallyHydrated: true,
      messages: s.messages.slice(-keepCount).map((m) =>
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
    // Tier 3 final safety net: save active session window + compact headers so current chat is never lost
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
        documents: Array.isArray(p.documents)
          ? p.documents.filter(
              (d): d is AttachedDocument =>
                Boolean(d) && typeof d.id === 'string' && typeof d.name === 'string'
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
    documents: (p.documents ?? []).map(stripLargeBinaryForStorage),
  }));
  try {
    window.localStorage.setItem(key, JSON.stringify(compactProjects));
  } catch {
    const trimmed = compactProjects.map((p) => ({
      ...p,
      documents: (p.documents ?? []).map((d) => ({
        ...d,
        textContent: d.textContent ? d.textContent.slice(0, 6000) : undefined,
      })),
    }));
    try {
      window.localStorage.setItem(key, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota overflow gracefully
    }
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
    if (!titleMatches && !matchingMsg) continue;
    const raw =
      matchingMsg?.text?.trim().replace(/\s+/g, ' ') ??
      session.messages[session.messages.length - 1]?.text?.trim().replace(/\s+/g, ' ') ??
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

