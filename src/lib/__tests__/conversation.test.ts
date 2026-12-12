import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeConversationContents,
  sanitizeIncomingNotes,
} from '../conversation.ts';

test('normalizeConversationContents merges consecutive same-role messages and ignores blanks', () => {
  const result = normalizeConversationContents([
    { role: 'user', text: 'First prompt' },
    { role: 'user', text: 'Follow-up before reply' },
    { role: 'assistant', text: '   ' },
    { role: 'assistant', text: 'Assistant answer' },
    { role: 'user', text: 'Next question' },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0].role, 'user');
  assert.equal(result[0].parts?.[0]?.text, 'First prompt\n\nFollow-up before reply');
  assert.equal(result[1].role, 'model');
  assert.equal(result[1].parts?.[0]?.text, 'Assistant answer');
  assert.equal(result[2].role, 'user');
  assert.equal(result[2].parts?.[0]?.text, 'Next question');
});

test('normalizeConversationContents prepends user turn if conversation starts with model', () => {
  const result = normalizeConversationContents([
    { role: 'assistant', text: 'Voice greeting first' },
    { role: 'user', text: 'Summarize that' },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0].role, 'user');
  assert.equal(result[1].role, 'model');
  assert.equal(result[2].role, 'user');
});

test('sanitizeIncomingNotes drops malformed entries cleanly', () => {
  const notes = sanitizeIncomingNotes([
    null,
    { id: '1', title: 'Valid', content: 'Body', tags: [], updatedAt: '2026-12-01T00:00:00Z' },
    { id: 123, title: 'Invalid', content: 'Body' },
  ]);

  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Valid');
});
