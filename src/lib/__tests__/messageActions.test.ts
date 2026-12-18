import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../../types/chat';
import {
  applyPromptEdit,
  buildPostDeleteSyncPlan,
  computeEditorRows,
  deleteMessageEntry,
  getRegeneratePrefixForAssistant,
  getTurnDeletionScope,
  hasExceededTouchMoveThreshold,
  reconcileSessionTitle,
  shouldOpenTouchSheetOnTap,
  TOUCH_LONG_PRESS_MS,
  TOUCH_MOVE_CANCEL_PX,
  validateEditedPrompt,
} from '../messageActions';
import { deriveChatTitle, upsertSessionMessages, type ChatSession } from '../sessions';

function makeMsg(
  id: string,
  role: 'user' | 'assistant',
  text: string,
  createdAt = '2026-12-04T10:00:00.000Z'
): ChatMessage {
  return { id, role, text, createdAt };
}

test('validateEditedPrompt rejects empty, unchanged, and oversized edits', () => {
  assert.equal(validateEditedPrompt('   ', 'hello').valid, false);
  assert.equal(validateEditedPrompt('hello  ', 'hello').valid, false);
  assert.equal(validateEditedPrompt('hello  ', 'hello').unchanged, true);
  assert.equal(validateEditedPrompt('a'.repeat(50), 'hello', 20).valid, false);

  const ok = validateEditedPrompt('  updated prompt  ', 'hello', 100);
  assert.equal(ok.valid, true);
  assert.equal(ok.trimmed, 'updated prompt');
});

test('applyPromptEdit performs clean linear replacement without version branches', () => {
  const legacyMsg = {
    ...makeMsg('u1', 'user', 'Expalin SAP BTP'),
    editVersions: [{ text: 'old', createdAt: '2026-12-04T09:00:00.000Z', followingMessages: [] }],
    activeVersionIndex: 0,
  } as unknown as ChatMessage;

  const initial: ChatMessage[] = [
    legacyMsg,
    makeMsg('a1', 'assistant', 'Old stale SAP answer'),
    makeMsg('u2', 'user', 'Follow-up'),
    makeMsg('a2', 'assistant', 'Follow-up answer'),
  ];

  const res = applyPromptEdit(initial, 'u1', 'Explain SAP BTP cleanly', '2026-12-04T10:05:00.000Z');
  assert.equal(res.ok, true);
  assert.equal(res.messages.length, 1);
  assert.equal(res.droppedCount, 3);
  assert.equal(res.messages[0].text, 'Explain SAP BTP cleanly');
  assert.equal(res.messages[0].editedAt, '2026-12-04T10:05:00.000Z');
  assert.equal('editVersions' in res.messages[0], false);
  assert.equal('activeVersionIndex' in res.messages[0], false);

  const rejectAssistant = applyPromptEdit(initial, 'a1', 'Tamper');
  assert.equal(rejectAssistant.ok, false);
});

test('buildPostDeleteSyncPlan skips refresh for final turn or from_here deletion', () => {
  const history: ChatMessage[] = [
    makeMsg('u1', 'user', 'First question'),
    makeMsg('a1', 'assistant', 'First answer'),
    makeMsg('u2', 'user', 'Second question'),
    makeMsg('a2', 'assistant', 'Second answer'),
  ];

  const lastTurn = buildPostDeleteSyncPlan(history, 'u2', 'turn');
  assert.equal(lastTurn.requiresRefresh, false);
  assert.equal(lastTurn.promptsToRefresh.length, 0);
  assert.equal(lastTurn.removedCount, 2);
  assert.deepEqual(
    lastTurn.baseMessages.map((m) => m.id),
    ['u1', 'a1']
  );

  const fromHere = buildPostDeleteSyncPlan(history, 'u1', 'from_here');
  assert.equal(fromHere.requiresRefresh, false);
  assert.equal(fromHere.baseMessages.length, 0);
  assert.equal(fromHere.removedCount, 4);
});

test('buildPostDeleteSyncPlan auto-queues dependent downstream turns when deleting an earlier prompt', () => {
  const twoTurn: ChatMessage[] = [
    makeMsg('u1', 'user', 'Wrong context prompt'),
    makeMsg('a1', 'assistant', 'Wrong context reply'),
    makeMsg('u2', 'user', 'Follow-up needing fresh accurate answer'),
    makeMsg('a2', 'assistant', 'Stale reply contaminated by u1'),
  ];

  const plan1 = buildPostDeleteSyncPlan(twoTurn, 'u1', 'turn');
  assert.equal(plan1.requiresRefresh, true);
  assert.equal(plan1.refreshesDownstream, true);
  assert.equal(plan1.removedCount, 2);
  assert.equal(plan1.baseMessages.length, 0);
  assert.deepEqual(
    plan1.promptsToRefresh.map((m) => m.id),
    ['u2']
  );

  // 3 turns, delete middle u2 -> preserves u1/a1 and refreshes u3
  const threeTurn: ChatMessage[] = [
    makeMsg('u1', 'user', 'Good context'),
    makeMsg('a1', 'assistant', 'Good reply'),
    makeMsg('u2', 'user', 'Mistake'),
    makeMsg('a2', 'assistant', 'Mistake reply'),
    makeMsg('u3', 'user', 'Final question'),
    makeMsg('a3', 'assistant', 'Stale final reply'),
  ];

  const plan2 = buildPostDeleteSyncPlan(threeTurn, 'u2', 'turn');
  assert.equal(plan2.requiresRefresh, true);
  assert.deepEqual(
    plan2.baseMessages.map((m) => m.id),
    ['u1', 'a1']
  );
  assert.deepEqual(
    plan2.promptsToRefresh.map((m) => m.id),
    ['u3']
  );

  // Long thread (> cap of 2 trailing turns): refreshes only the final active prompt
  const longThread: ChatMessage[] = [
    makeMsg('u1', 'user', 'Mistake'),
    makeMsg('a1', 'assistant', 'Mistake reply'),
    makeMsg('u2', 'user', 'Q2'),
    makeMsg('a2', 'assistant', 'A2'),
    makeMsg('u3', 'user', 'Q3'),
    makeMsg('a3', 'assistant', 'A3'),
    makeMsg('u4', 'user', 'Q4'),
    makeMsg('a4', 'assistant', 'A4'),
  ];

  const longPlan = buildPostDeleteSyncPlan(longThread, 'u1', 'turn', 2);
  assert.equal(longPlan.requiresRefresh, true);
  assert.deepEqual(
    longPlan.baseMessages.map((m) => m.id),
    ['u2', 'a2', 'u3', 'a3']
  );
  assert.deepEqual(
    longPlan.promptsToRefresh.map((m) => m.id),
    ['u4']
  );
});

test('buildPostDeleteSyncPlan does not auto-loop when deleting a single assistant reply', () => {
  const history: ChatMessage[] = [
    makeMsg('u1', 'user', 'Q1'),
    makeMsg('a1', 'assistant', 'A1'),
  ];
  const plan = buildPostDeleteSyncPlan(history, 'a1', 'single');
  assert.equal(plan.requiresRefresh, false);
  assert.equal(plan.removedCount, 1);
  assert.deepEqual(
    plan.baseMessages.map((m) => m.id),
    ['u1']
  );
});

test('deleteMessageEntry supports turn, from_here, and single modes cleanly', () => {
  const history: ChatMessage[] = [
    makeMsg('u1', 'user', 'First question'),
    makeMsg('a1', 'assistant', 'First answer'),
    makeMsg('u2', 'user', 'Second question'),
    makeMsg('a2', 'assistant', 'Second answer'),
    makeMsg('u3', 'user', 'Third orphan question'),
  ];

  const turnDel = deleteMessageEntry(history, 'u2', 'turn');
  assert.equal(turnDel.removedCount, 2);
  assert.deepEqual(
    turnDel.messages.map((m) => m.id),
    ['u1', 'a1', 'u3']
  );

  const orphanDel = deleteMessageEntry(history, 'u3', 'turn');
  assert.equal(orphanDel.removedCount, 1);
  assert.equal(orphanDel.messages.length, 4);

  const tailDel = deleteMessageEntry(history, 'u2', 'from_here');
  assert.equal(tailDel.removedCount, 3);
  assert.deepEqual(
    tailDel.messages.map((m) => m.id),
    ['u1', 'a1']
  );

  const replyDel = deleteMessageEntry(history, 'a1', 'single');
  assert.equal(replyDel.removedCount, 1);
  assert.deepEqual(
    replyDel.messages.map((m) => m.id),
    ['u1', 'u2', 'a2', 'u3']
  );
});

test('getTurnDeletionScope and getRegeneratePrefixForAssistant compute accurate bounds', () => {
  const history: ChatMessage[] = [
    makeMsg('u1', 'user', 'Q1'),
    makeMsg('a1', 'assistant', 'A1'),
    makeMsg('u2', 'user', 'Q2'),
    makeMsg('a2', 'assistant', 'A2'),
  ];

  const firstScope = getTurnDeletionScope(history, 'u1');
  assert.equal(firstScope.hasPairedReply, true);
  assert.equal(firstScope.hasLaterTurns, true);
  assert.equal(firstScope.laterUserTurnCount, 1);
  assert.equal(firstScope.trailingCount, 2);

  const lastScope = getTurnDeletionScope(history, 'u2');
  assert.equal(lastScope.hasPairedReply, true);
  assert.equal(lastScope.hasLaterTurns, false);
  assert.equal(lastScope.laterUserTurnCount, 0);
  assert.equal(lastScope.trailingCount, 0);

  const regenPrefix = getRegeneratePrefixForAssistant(history, 'a1');
  assert.ok(regenPrefix);
  assert.deepEqual(
    regenPrefix.map((m) => m.id),
    ['u1']
  );
  assert.equal(getRegeneratePrefixForAssistant(history, 'u1'), null);
});

test('reconcileSessionTitle and upsertSessionMessages sync auto titles while keeping custom titles', () => {
  const prevMsgs = [makeMsg('u1', 'user', 'Original typo qestion')];
  const editedMsgs = [makeMsg('u1', 'user', 'Corrected enterprise question')];

  assert.equal(
    reconcileSessionTitle('Original typo qestion', prevMsgs, editedMsgs, deriveChatTitle),
    'Corrected enterprise question'
  );
  assert.equal(
    reconcileSessionTitle('My Pinned Custom Title', prevMsgs, editedMsgs, deriveChatTitle),
    'My Pinned Custom Title'
  );
  assert.equal(
    reconcileSessionTitle('Original typo qestion', prevMsgs, [], deriveChatTitle),
    'New Chat'
  );

  const sessions: ChatSession[] = [
    {
      id: 'chat_1',
      title: 'Original typo qestion',
      messages: prevMsgs,
      pinned: false,
      projectId: null,
      createdAt: '2026-12-04T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z',
    },
  ];
  const updated = upsertSessionMessages(sessions, 'chat_1', editedMsgs);
  assert.equal(updated[0].title, 'Corrected enterprise question');

  const cleared = upsertSessionMessages(updated, 'chat_1', []);
  assert.equal(cleared[0].title, 'New Chat');
});

test('computeEditorRows clamps line counts cleanly', () => {
  assert.equal(computeEditorRows('short'), 2);
  assert.equal(computeEditorRows('line1\nline2\nline3\nline4'), 4);
  assert.equal(computeEditorRows('x\n'.repeat(40)), 12);
});

test('hasExceededTouchMoveThreshold cancels gestures during scrolling', () => {
  assert.equal(TOUCH_LONG_PRESS_MS >= 300, true);
  assert.equal(TOUCH_MOVE_CANCEL_PX > 0, true);
  assert.equal(hasExceededTouchMoveThreshold(100, 100, 104, 104), false);
  assert.equal(hasExceededTouchMoveThreshold(100, 100, 100, 110), false);
  assert.equal(hasExceededTouchMoveThreshold(100, 100, 100, 111), true);
  assert.equal(hasExceededTouchMoveThreshold(50, 80, 62, 80), true);
});

test('shouldOpenTouchSheetOnTap allows clean touch/pen taps and guards mouse, scroll, and selection', () => {
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'touch',
      moved: false,
      longPressTriggered: false,
      hasActiveSelection: false,
      isBusy: false,
    }),
    true
  );
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'pen',
      moved: false,
      longPressTriggered: false,
      hasActiveSelection: false,
      isBusy: true,
    }),
    true
  );
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'mouse',
      moved: false,
      longPressTriggered: false,
      hasActiveSelection: false,
      isBusy: false,
    }),
    false
  );
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'touch',
      moved: true,
      longPressTriggered: false,
      hasActiveSelection: false,
      isBusy: false,
    }),
    false
  );
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'touch',
      moved: false,
      longPressTriggered: true,
      hasActiveSelection: false,
      isBusy: false,
    }),
    false
  );
  assert.equal(
    shouldOpenTouchSheetOnTap({
      pointerType: 'touch',
      moved: false,
      longPressTriggered: false,
      hasActiveSelection: true,
      isBusy: false,
    }),
    false
  );
});

