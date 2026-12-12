import type { Content } from '@google/genai';
import type { NoteItem } from './notes.ts';

export interface IncomingChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Normalizes incoming chat history for Gemini multi-turn APIs:
 * - Filters out empty/invalid entries
 * - Merges consecutive turns of the same role so user/model roles alternate cleanly
 * - Ensures the conversation begins with a 'user' turn
 */
export function normalizeConversationContents(rawMessages: unknown): Content[] {
  if (!Array.isArray(rawMessages)) return [];

  const cleaned: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { role?: unknown; text?: unknown };
    if (candidate.role !== 'user' && candidate.role !== 'assistant') continue;
    if (typeof candidate.text !== 'string') continue;
    const trimmed = candidate.text.trim();
    if (!trimmed) continue;

    const mappedRole: 'user' | 'model' = candidate.role === 'assistant' ? 'model' : 'user';
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.role === mappedRole) {
      prev.text = `${prev.text}\n\n${trimmed}`;
    } else {
      cleaned.push({ role: mappedRole, text: trimmed });
    }
  }

  if (cleaned.length === 0) return [];

  if (cleaned[0].role === 'model') {
    cleaned.unshift({
      role: 'user',
      text: 'Continue the conversation from the prior assistant context.',
    });
  }

  return cleaned.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));
}

export function sanitizeIncomingNotes(rawNotes: unknown): NoteItem[] {
  if (!Array.isArray(rawNotes)) return [];
  return rawNotes.filter(
    (n): n is NoteItem =>
      Boolean(n) &&
      typeof n === 'object' &&
      typeof (n as NoteItem).id === 'string' &&
      typeof (n as NoteItem).title === 'string' &&
      typeof (n as NoteItem).content === 'string'
  );
}
