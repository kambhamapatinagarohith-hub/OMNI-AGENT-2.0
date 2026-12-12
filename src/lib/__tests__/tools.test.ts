import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExpression } from '../calculator.ts';
import { getCurrentDateTime, isValidTimeZone } from '../datetime.ts';
import {
  upsertNote,
  updateNoteById,
  removeNote,
  filterNotes,
  parseNotesJson,
  type NoteItem,
} from '../notes.ts';

test('calculator evaluates basic arithmetic and operator precedence', () => {
  assert.equal(evaluateExpression('2 + 3 * 4').result, 14);
  assert.equal(evaluateExpression('(2 + 3) * 4').result, 20);
  assert.equal(evaluateExpression('100 - 15 * 2 + 50 / 2').result, 95);
  assert.equal(evaluateExpression('10 % 3').result, 1);
  assert.equal(evaluateExpression('-5 + 12').result, 7);
});

test('calculator supports exponentiation, constants, and math functions', () => {
  assert.equal(evaluateExpression('2 ^ 10').result, 1024);
  assert.equal(evaluateExpression('2 ** 3 ** 2').result, 512);
  assert.equal(evaluateExpression('sqrt(144) + abs(-6)').result, 18);
  assert.equal(evaluateExpression('round(10000 * (1 + 0.075 / 12) ^ 120, 2)').result, 21120.65);
  assert.equal(evaluateExpression('max(3, 9, 1) + min(4, 2)').result, 11);
  assert.ok(Math.abs(evaluateExpression('pi * 2').result - Math.PI * 2) < 1e-9);
});

test('calculator avoids floating point noise and rejects unsafe or invalid input', () => {
  assert.equal(evaluateExpression('0.1 + 0.2').result, 0.3);
  assert.throws(() => evaluateExpression('10 / 0'), /Division by zero/);
  assert.throws(() => evaluateExpression('sqrt(-4)'), /negative/);
  assert.throws(() => evaluateExpression('process.exit(1)'), /Unexpected|Unknown/);
  assert.throws(() => evaluateExpression(''), /Please provide/);
});

test('datetime returns deterministic formatted snapshot for fixed Date and timezone', () => {
  const fixedDate = new Date('2026-06-15T18:30:00.000Z');
  const snap = getCurrentDateTime('America/New_York', fixedDate);

  assert.equal(snap.iso, '2026-06-15T18:30:00.000Z');
  assert.equal(snap.timeZone, 'America/New_York');
  assert.equal(snap.weekday, 'Monday');
  assert.equal(snap.dateFormatted, 'June 15, 2026');
  assert.equal(snap.unixSeconds, Math.floor(fixedDate.getTime() / 1000));
  assert.equal(snap.dayOfYear, 166);
  assert.equal(snap.daysRemainingInYear, 199);
  assert.equal(isValidTimeZone('Invalid/Zone'), false);
});

test('notes CRUD supports create, update-by-title, edit-by-id, search, delete, and serialization', () => {
  let notes: NoteItem[] = [];

  const r1 = upsertNote(
    notes,
    { title: 'Sprint Goals', content: 'Ship OmniAgent MVP', tags: ['Work', 'Planning', 'work'] },
    '2026-11-30T10:00:00.000Z'
  );
  notes = r1.notes;
  assert.equal(r1.action, 'created');
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0].tags, ['work', 'planning']);

  // Upserting same title (case-insensitive) updates existing note
  const r2 = upsertNote(
    notes,
    { title: 'sprint goals', content: 'Ship OmniAgent MVP + run verification' },
    '2026-11-30T11:00:00.000Z'
  );
  notes = r2.notes;
  assert.equal(r2.action, 'updated');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].content, 'Ship OmniAgent MVP + run verification');

  // Add second note and filter
  const r3 = upsertNote(
    notes,
    { title: 'Grocery List', content: 'Apples, Coffee', tags: ['personal'] },
    '2026-11-30T12:00:00.000Z'
  );
  notes = r3.notes;
  assert.equal(notes.length, 2);
  assert.equal(filterNotes(notes, 'coffee').length, 1);
  assert.equal(filterNotes(notes, 'planning').length, 1);

  // Update by ID
  const targetId = notes[0].id;
  notes = updateNoteById(notes, targetId, { title: 'Weekly Groceries', content: 'Apples, Oat Milk' });
  assert.equal(notes[0].title, 'Weekly Groceries');

  // Serialization round-trip
  const parsed = parseNotesJson(JSON.stringify(notes));
  assert.equal(parsed.length, 2);

  // Remove by title
  const rem = removeNote(notes, 'sprint goals');
  assert.equal(rem.removedNote?.title, 'sprint goals');
  assert.equal(rem.notes.length, 1);
});

import {
  buildSystemInstruction,
  resolveAllowedModel,
  resolveChatbotRole,
} from '../prompts.ts';

test('model resolver enforces free-tier models and defaults cleanly', () => {
  assert.equal(resolveAllowedModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveAllowedModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveAllowedModel('gemini-3.1-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveAllowedModel('gemini-4-carbon'), 'gemini-4-hydrogen');
  assert.equal(resolveAllowedModel('gemini-4-neon'), 'gemini-4-hydrogen');
  assert.equal(resolveAllowedModel(undefined), 'gemini-4-hydrogen');
});

test('role resolver and system instruction builder include workflow, enterprise ecosystems, and role directive', () => {
  const coder = resolveChatbotRole('coder');
  assert.equal(coder.id, 'coder');
  assert.equal(resolveChatbotRole('nonexistent').id, 'general');

  const enterprise = resolveChatbotRole('enterprise_architect');
  assert.equal(enterprise.id, 'enterprise_architect');
  const integration = resolveChatbotRole('integration_architect');
  assert.equal(integration.id, 'integration_architect');
  const interview = resolveChatbotRole('interview_coach');
  assert.equal(interview.id, 'interview_coach');

  const instruction = buildSystemInstruction('planner');
  assert.match(instruction, /Rohith OmniAgent 2\.0/);
  assert.match(instruction, /Understand → Plan → Execute → Verify/);
  assert.match(instruction, /Strategic Planner/);
  assert.match(instruction, /Workday HCM/);
  assert.match(instruction, /SAP S\/4HANA/);
  assert.match(instruction, /Oracle Fusion Cloud ERP/);
  assert.match(instruction, /Dynamics 365/);
  assert.match(instruction, /Salesforce/);
  assert.match(instruction, /Reconciliation/);
  assert.match(instruction, /Root-Cause|root causes/i);
});
