import type { ChatMessage } from '../types/chat';

export type DeleteMessageMode = 'single' | 'turn' | 'from_here';

export interface EditValidationResult {
  valid: boolean;
  trimmed: string;
  error?: string;
  unchanged?: boolean;
}

export interface PromptEditResult {
  ok: boolean;
  error?: string;
  messages: ChatMessage[];
  editedMessage: ChatMessage | null;
  droppedCount: number;
}

export interface DeleteMessageResult {
  messages: ChatMessage[];
  removedMessages: ChatMessage[];
  removedCount: number;
}

export interface PostDeleteSyncPlan {
  /**
   * Clean base conversation before re-streaming any dependent prompts.
   * All deleted entries and stale replies scheduled for refresh are already removed.
   */
  baseMessages: ChatMessage[];
  /**
   * User prompts whose assistant answers should be automatically regenerated
   * sequentially against the cleaned context so no outdated/contaminated answers remain.
   */
  promptsToRefresh: ChatMessage[];
  /** Number of messages removed directly by the delete action. */
  removedCount: number;
  /** True when deletion removed an earlier turn and downstream answers need refresh. */
  refreshesDownstream: boolean;
  /** True if only the conversation after a deletion stayed intact without re-streaming. */
  requiresRefresh: boolean;
}

export const DEFAULT_MAX_AUTO_REFRESH_TURNS = 2;

/**
 * Validates edited user prompt text against emptiness, max length, and no-op edits.
 */
export function validateEditedPrompt(
  rawText: string,
  originalText: string,
  maxChars = 16000
): EditValidationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { valid: false, trimmed: '', error: 'Prompt cannot be empty.' };
  }
  if (trimmed.length > maxChars) {
    return {
      valid: false,
      trimmed,
      error: `Prompt exceeds the ${maxChars.toLocaleString()} character limit.`,
    };
  }
  if (trimmed === originalText.trim()) {
    return { valid: false, trimmed, unchanged: true };
  }
  return { valid: true, trimmed };
}

/**
 * Clean linear prompt editing (no confusing version branches):
 * Replaces the target user prompt text, records `editedAt`, and truncates any
 * outdated replies/turns after it so a fresh, accurate answer can stream immediately.
 */
export function applyPromptEdit(
  messages: ChatMessage[],
  messageId: string,
  newText: string,
  nowIso: string = new Date().toISOString()
): PromptEditResult {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return { ok: false, error: 'Message not found.', messages, editedMessage: null, droppedCount: 0 };
  }
  const target = messages[index];
  if (target.role !== 'user') {
    return {
      ok: false,
      error: 'Only user prompts can be edited.',
      messages,
      editedMessage: null,
      droppedCount: 0,
    };
  }
  const trimmed = newText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Prompt cannot be empty.',
      messages,
      editedMessage: null,
      droppedCount: 0,
    };
  }

  // Strip any legacy branch metadata if present in persisted storage
  const rest: ChatMessage = { ...target };
  delete (rest as unknown as Record<string, unknown>).editVersions;
  delete (rest as unknown as Record<string, unknown>).activeVersionIndex;

  const updatedMessage: ChatMessage = {
    ...rest,
    text: trimmed,
    editedAt: nowIso,
  };

  const droppedCount = Math.max(0, messages.length - index - 1);
  const nextMessages = [...messages.slice(0, index), updatedMessage];
  return {
    ok: true,
    messages: nextMessages,
    editedMessage: updatedMessage,
    droppedCount,
  };
}

/**
 * Deletes a message entry according to mode:
 * - 'single': removes only the targeted message.
 * - 'turn': for a user prompt, removes the prompt and its immediate paired assistant reply (if any).
 *           for an assistant reply, removes only that assistant reply.
 * - 'from_here': removes the targeted message and all subsequent messages in the conversation.
 */
export function deleteMessageEntry(
  messages: ChatMessage[],
  messageId: string,
  mode: DeleteMessageMode = 'turn'
): DeleteMessageResult {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return { messages, removedMessages: [], removedCount: 0 };
  }

  const target = messages[index];

  if (mode === 'from_here') {
    const removed = messages.slice(index);
    return {
      messages: messages.slice(0, index),
      removedMessages: removed,
      removedCount: removed.length,
    };
  }

  if (mode === 'turn' && target.role === 'user') {
    const nextMsg = messages[index + 1];
    const deleteCount = nextMsg && nextMsg.role === 'assistant' ? 2 : 1;
    const removed = messages.slice(index, index + deleteCount);
    const remaining = [...messages.slice(0, index), ...messages.slice(index + deleteCount)];
    return {
      messages: remaining,
      removedMessages: removed,
      removedCount: removed.length,
    };
  }

  const removed = [target];
  const remaining = [...messages.slice(0, index), ...messages.slice(index + 1)];
  return {
    messages: remaining,
    removedMessages: removed,
    removedCount: 1,
  };
}

/**
 * Plans the automated accuracy sync after deleting a prompt or reply:
 * - Deleting the final turn or truncating 'from_here' leaves all remaining answers accurate (no refresh needed).
 * - Deleting an earlier user turn removes its stale influence and automatically queues
 *   downstream user prompts for fresh regeneration against the cleaned history
 *   (up to `maxAutoRefreshTurns` sequentially; if more exist, refreshes the latest turn cleanly).
 * - Deleting a single assistant message removes only that reply (no forced surprise loop).
 */
export function buildPostDeleteSyncPlan(
  messages: ChatMessage[],
  messageId: string,
  mode: DeleteMessageMode = 'turn',
  maxAutoRefreshTurns = DEFAULT_MAX_AUTO_REFRESH_TURNS
): PostDeleteSyncPlan {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return {
      baseMessages: messages,
      promptsToRefresh: [],
      removedCount: 0,
      refreshesDownstream: false,
      requiresRefresh: false,
    };
  }

  const target = messages[index];
  const deleted = deleteMessageEntry(messages, messageId, mode);
  if (deleted.removedCount === 0) {
    return {
      baseMessages: messages,
      promptsToRefresh: [],
      removedCount: 0,
      refreshesDownstream: false,
      requiresRefresh: false,
    };
  }

  // Only auto-refresh when a user prompt turn is removed while later user turns remain
  if (target.role !== 'user' || mode === 'from_here') {
    return {
      baseMessages: deleted.messages,
      promptsToRefresh: [],
      removedCount: deleted.removedCount,
      refreshesDownstream: false,
      requiresRefresh: false,
    };
  }

  const beforeDeleted = deleted.messages.slice(0, index);
  const afterDeleted = deleted.messages.slice(index);
  const downstreamUserPrompts = afterDeleted.filter(
    (m) => m.role === 'user' && m.text.trim().length > 0
  );

  if (downstreamUserPrompts.length === 0) {
    // Drop any orphaned assistant reply that was directly after a single-deleted user prompt
    const cleanRemaining =
      afterDeleted.length > 0 && afterDeleted[0].role === 'assistant'
        ? beforeDeleted
        : deleted.messages;
    return {
      baseMessages: cleanRemaining,
      promptsToRefresh: [],
      removedCount: messages.length - cleanRemaining.length,
      refreshesDownstream: false,
      requiresRefresh: false,
    };
  }

  const cap = Math.max(1, maxAutoRefreshTurns);

  if (downstreamUserPrompts.length <= cap) {
    // Re-evaluate every remaining turn after the deleted entry so zero stale answers survive
    return {
      baseMessages: beforeDeleted,
      promptsToRefresh: downstreamUserPrompts,
      removedCount: deleted.removedCount,
      refreshesDownstream: true,
      requiresRefresh: true,
    };
  }

  // For long threads (> cap trailing turns), keep history before the last prompt and refresh the active latest answer
  const lastUserIdx = findLastUserIndex(deleted.messages);
  if (lastUserIdx === -1) {
    return {
      baseMessages: deleted.messages,
      promptsToRefresh: [],
      removedCount: deleted.removedCount,
      refreshesDownstream: false,
      requiresRefresh: false,
    };
  }

  return {
    baseMessages: deleted.messages.slice(0, lastUserIdx),
    promptsToRefresh: [deleted.messages[lastUserIdx]],
    removedCount: deleted.removedCount,
    refreshesDownstream: true,
    requiresRefresh: true,
  };
}

/**
 * Returns metadata describing whether a user prompt has an immediate reply
 * and whether additional messages/user turns follow that turn (used for clear UI copy).
 */
export function getTurnDeletionScope(messages: ChatMessage[], messageId: string): {
  hasPairedReply: boolean;
  hasLaterTurns: boolean;
  laterUserTurnCount: number;
  trailingCount: number;
} {
  const index = messages.findIndex((m) => m.id === messageId);
  if (index === -1) {
    return { hasPairedReply: false, hasLaterTurns: false, laterUserTurnCount: 0, trailingCount: 0 };
  }
  const target = messages[index];
  if (target.role !== 'user') {
    const trailing = Math.max(0, messages.length - index - 1);
    return {
      hasPairedReply: false,
      hasLaterTurns: trailing > 0,
      laterUserTurnCount: 0,
      trailingCount: trailing,
    };
  }
  const hasPairedReply = messages[index + 1]?.role === 'assistant';
  const afterTurnIndex = index + (hasPairedReply ? 2 : 1);
  const trailing = messages.slice(afterTurnIndex);
  const laterUserTurnCount = trailing.filter(
    (m) => m.role === 'user' && m.text.trim().length > 0
  ).length;
  return {
    hasPairedReply,
    hasLaterTurns: trailing.length > 0,
    laterUserTurnCount,
    trailingCount: trailing.length,
  };
}

/**
 * Finds the history prefix ending at the user prompt preceding an assistant message
 * so the assistant message can be regenerated cleanly.
 */
export function getRegeneratePrefixForAssistant(
  messages: ChatMessage[],
  assistantMessageId: string
): ChatMessage[] | null {
  const index = messages.findIndex((m) => m.id === assistantMessageId);
  if (index <= 0) return null;
  if (messages[index].role !== 'assistant') return null;

  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user' && messages[i].text.trim().length > 0) {
      return messages.slice(0, i + 1);
    }
  }
  return null;
}

/**
 * Computes a comfortable textarea `rows` count without relying on inline styles.
 */
export function computeEditorRows(text: string, charsPerLine = 68, minRows = 2, maxRows = 12): number {
  if (!text) return minRows;
  const safeChars = Math.max(20, charsPerLine);
  const lines = text.split('\n');
  let total = 0;
  for (const line of lines) {
    total += Math.max(1, Math.ceil(line.length / safeChars));
  }
  return Math.max(minRows, Math.min(maxRows, total));
}

/**
 * Reconciles the session title after editing or deleting messages:
 * - Resets to 'New Chat' when the conversation becomes empty.
 * - Updates to the newly derived title if the previous title matched the auto-derived title.
 * - Preserves manually customized titles.
 */
export function reconcileSessionTitle(
  currentTitle: string,
  previousMessages: ChatMessage[],
  nextMessages: ChatMessage[],
  deriveTitle: (msgs: ChatMessage[]) => string
): string {
  if (nextMessages.length === 0) return 'New Chat';
  const prevDerived = deriveTitle(previousMessages);
  if (currentTitle === 'New Chat' || currentTitle === prevDerived) {
    return deriveTitle(nextMessages);
  }
  return currentTitle;
}

function findLastUserIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user' && messages[i].text.trim().length > 0) {
      return i;
    }
  }
  return -1;
}

export const TOUCH_LONG_PRESS_MS = 420;
export const TOUCH_MOVE_CANCEL_PX = 10;

/**
 * Determines whether a touch/pointer drag has exceeded the tap/long-press movement threshold
 * (so normal vertical scrolling never accidentally opens the message action sheet).
 */
export function hasExceededTouchMoveThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = TOUCH_MOVE_CANCEL_PX
): boolean {
  const dx = currentX - startX;
  const dy = currentY - startY;
  return dx * dx + dy * dy > thresholdPx * thresholdPx;
}

export interface TouchTapEvaluationInput {
  pointerType: string;
  moved: boolean;
  longPressTriggered: boolean;
  hasActiveSelection: boolean;
  isBusy: boolean;
}

/**
 * Guard determining whether releasing a touch/pen tap on a user message bubble
 * should open the mobile action sheet.
 */
export function shouldOpenTouchSheetOnTap(input: TouchTapEvaluationInput): boolean {
  if (input.pointerType !== 'touch' && input.pointerType !== 'pen') return false;
  if (input.moved || input.longPressTriggered) return false;
  if (input.hasActiveSelection) return false;
  return true;
}

