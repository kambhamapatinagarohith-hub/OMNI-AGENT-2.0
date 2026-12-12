export interface NoteItem {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export const NOTES_STORAGE_KEY = 'omniagent_notes_v1';

function generateNoteId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export function normalizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const tag of tags) {
    const t = String(tag).trim().toLowerCase();
    if (t && !seen.has(t)) {
      seen.add(t);
      cleaned.push(t);
    }
  }
  return cleaned;
}

export function upsertNote(
  notes: NoteItem[],
  input: { title: string; content: string; tags?: string[] },
  nowIso: string = new Date().toISOString()
): { notes: NoteItem[]; savedNote: NoteItem; action: 'created' | 'updated' } {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title) {
    throw new Error('Note title cannot be empty.');
  }
  if (!content) {
    throw new Error('Note content cannot be empty.');
  }

  const tags = normalizeTags(input.tags);
  const existingIndex = notes.findIndex(
    (n) => n.title.toLowerCase() === title.toLowerCase()
  );

  if (existingIndex >= 0) {
    const existing = notes[existingIndex];
    const updated: NoteItem = {
      ...existing,
      title,
      content,
      tags: tags.length > 0 ? tags : existing.tags,
      updatedAt: nowIso,
    };
    const nextNotes = [
      updated,
      ...notes.slice(0, existingIndex),
      ...notes.slice(existingIndex + 1),
    ];
    return { notes: nextNotes, savedNote: updated, action: 'updated' };
  }

  const created: NoteItem = {
    id: generateNoteId(),
    title,
    content,
    tags,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return { notes: [created, ...notes], savedNote: created, action: 'created' };
}

export function updateNoteById(
  notes: NoteItem[],
  id: string,
  patch: { title: string; content: string; tags?: string[] },
  nowIso: string = new Date().toISOString()
): NoteItem[] {
  const title = patch.title.trim();
  const content = patch.content.trim();
  if (!title) throw new Error('Note title cannot be empty.');
  if (!content) throw new Error('Note content cannot be empty.');

  const idx = notes.findIndex((n) => n.id === id);
  if (idx < 0) throw new Error(`Note "${id}" was not found.`);

  const updated: NoteItem = {
    ...notes[idx],
    title,
    content,
    tags: patch.tags !== undefined ? normalizeTags(patch.tags) : notes[idx].tags,
    updatedAt: nowIso,
  };

  return [
    updated,
    ...notes.slice(0, idx),
    ...notes.slice(idx + 1),
  ];
}

export function removeNote(
  notes: NoteItem[],
  identifier: string
): { notes: NoteItem[]; removedNote: NoteItem | null } {
  const needle = identifier.trim().toLowerCase();
  if (!needle) {
    return { notes, removedNote: null };
  }

  const index = notes.findIndex(
    (n) => n.id.toLowerCase() === needle || n.title.toLowerCase() === needle
  );

  if (index < 0) {
    return { notes, removedNote: null };
  }

  const removedNote = notes[index];
  const nextNotes = [...notes.slice(0, index), ...notes.slice(index + 1)];
  return { notes: nextNotes, removedNote };
}

export function filterNotes(notes: NoteItem[], query?: string): NoteItem[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return notes;
  return notes.filter(
    (n) =>
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      n.tags.some((t) => t.toLowerCase().includes(q))
  );
}

export function parseNotesJson(raw: string | null): NoteItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is NoteItem =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.content === 'string' &&
        Array.isArray(item.tags) &&
        typeof item.createdAt === 'string' &&
        typeof item.updatedAt === 'string'
    );
  } catch {
    return [];
  }
}

function getNotesKey(userScope?: string): string {
  const clean = userScope?.trim();
  return clean ? `${NOTES_STORAGE_KEY}:${clean}` : NOTES_STORAGE_KEY;
}

export function loadNotesFromBrowserStorage(userScope?: string): NoteItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  return parseNotesJson(window.localStorage.getItem(getNotesKey(userScope)));
}

export function saveNotesToBrowserStorage(notes: NoteItem[], userScope?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(getNotesKey(userScope), JSON.stringify(notes));
}

export function clearScopedNotesStorage(userScope: string): void {
  if (typeof window === 'undefined' || !window.localStorage || !userScope.trim()) return;
  window.localStorage.removeItem(getNotesKey(userScope));
}
