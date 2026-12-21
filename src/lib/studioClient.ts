import { auth } from './firebase';
import { getOptionalAuthHeaders, refreshSessionToken } from './autonomousClient';

export interface AnalyzedDocumentResult {
  fileName: string;
  mimeType: string;
  prompt: string;
  summary: string;
  keyPoints: string[];
  modelUsed: string;
}

export interface AudioTranscriptionResult {
  text: string;
  fileName: string;
  mimeType: string;
  modelUsed: string;
}

export interface SavedTranscriptRow {
  id: number;
  title: string;
  mode: 'live' | 'file';
  sourceName: string | null;
  language: string | null;
  text: string;
  createdAt: string;
}

export interface SavedTranslationRow {
  id: number;
  targetLanguage: string;
  voiceName: string;
  sourceText: string;
  translatedText: string;
  createdAt: string;
}

export interface SavedScene3dRow {
  id: number;
  name: string;
  modelPreset: string;
  environmentPreset: string;
  config: {
    wireframe?: boolean;
    autoRotate?: boolean;
    exposure?: number;
    accentColor?: string;
    cameraPosition?: [number, number, number];
  } | null;
  createdAt: string;
}

export interface SqlWorkspaceSummary {
  transcripts: SavedTranscriptRow[];
  translations: SavedTranslationRow[];
  documentAnalyses: Array<{
    id: number;
    fileName: string;
    mimeType: string;
    prompt: string;
    summary: string;
    keyPoints: string[] | null;
    createdAt: string;
  }>;
  scenes: SavedScene3dRow[];
  sessions: Array<{
    id: number;
    externalId: string;
    title: string;
    modelId: string;
    roleId: string;
    updatedAt: string;
  }>;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

async function getFirebaseAuthHeaders(): Promise<Record<string, string> | null> {
  if (!auth) return null;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return null;
  }
}

function extractBearer(headers: Record<string, string>): string | null {
  const bearer = headers.Authorization || headers.authorization;
  if (typeof bearer === 'string' && bearer.startsWith('Bearer ')) {
    const token = bearer.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export async function getWsAuthToken(): Promise<string | null> {
  const existing = extractBearer(getOptionalAuthHeaders());
  if (existing) return existing;

  const refreshed = await refreshSessionToken({ activeInteraction: true, reason: 'reactive' }).catch(
    () => false,
  );
  if (refreshed) {
    const afterRefresh = extractBearer(getOptionalAuthHeaders());
    if (afterRefresh) return afterRefresh;
  }

  const fbHeaders = await getFirebaseAuthHeaders();
  if (fbHeaders) {
    const fbToken = extractBearer(fbHeaders);
    if (fbToken) return fbToken;
  }
  return null;
}

export async function analyzeDocumentFile(
  file: File,
  prompt?: string,
): Promise<AnalyzedDocumentResult> {
  const base64Data = await fileToBase64(file);
  const res = await fetch('/api/docs/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getOptionalAuthHeaders(),
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      base64Data,
      prompt: prompt?.trim() || undefined,
    }),
  });
  const data = (await res.json()) as Partial<AnalyzedDocumentResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Document analysis failed.');
  }
  return data as AnalyzedDocumentResult;
}

export async function transcribeAudioFile(
  file: File,
  languageHint?: string,
): Promise<AudioTranscriptionResult> {
  const base64Data = await fileToBase64(file);
  const res = await fetch('/api/audio/transcribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getOptionalAuthHeaders(),
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      base64Data,
      languageHint: languageHint?.trim() || undefined,
    }),
  });
  const data = (await res.json()) as Partial<AudioTranscriptionResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Audio transcription failed.');
  }
  return data as AudioTranscriptionResult;
}

async function sqlFetch<T>(url: string, init: RequestInit = {}): Promise<T | null> {
  const fbHeaders = await getFirebaseAuthHeaders();
  if (!fbHeaders) return null;
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...fbHeaders,
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function fetchSqlSummary(): Promise<SqlWorkspaceSummary | null> {
  return sqlFetch<SqlWorkspaceSummary>('/api/sql/summary');
}

export async function saveTranscriptToSql(payload: {
  title: string;
  mode: 'live' | 'file';
  sourceName?: string;
  language?: string;
  text: string;
}): Promise<SavedTranscriptRow | null> {
  const res = await sqlFetch<{ transcript: SavedTranscriptRow }>('/api/sql/transcripts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.transcript ?? null;
}

export async function saveTranslationToSql(payload: {
  targetLanguage: string;
  voiceName: string;
  sourceText: string;
  translatedText: string;
}): Promise<SavedTranslationRow | null> {
  const res = await sqlFetch<{ translation: SavedTranslationRow }>('/api/sql/translations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.translation ?? null;
}

export async function saveDocAnalysisToSql(payload: {
  fileName: string;
  mimeType: string;
  prompt: string;
  summary: string;
  keyPoints?: string[];
}): Promise<boolean> {
  const res = await sqlFetch('/api/sql/doc-analyses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res !== null;
}

export async function saveScene3dToSql(payload: {
  name: string;
  modelPreset: string;
  environmentPreset: string;
  config: {
    wireframe?: boolean;
    autoRotate?: boolean;
    exposure?: number;
    accentColor?: string;
    cameraPosition?: [number, number, number];
  };
}): Promise<SavedScene3dRow | null> {
  const res = await sqlFetch<{ scene: SavedScene3dRow }>('/api/sql/scenes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.scene ?? null;
}

export async function deleteScene3dFromSql(sceneId: number): Promise<boolean> {
  const res = await sqlFetch<{ ok: boolean }>(`/api/sql/scenes/${sceneId}`, {
    method: 'DELETE',
  });
  return Boolean(res?.ok);
}

export async function syncChatSessionToSql(payload: {
  externalId: string;
  title: string;
  modelId: string;
  roleId: string;
  userText: string;
  assistantText: string;
}): Promise<boolean> {
  try {
    const res = await sqlFetch('/api/sql/sessions/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res !== null;
  } catch {
    return false;
  }
}
