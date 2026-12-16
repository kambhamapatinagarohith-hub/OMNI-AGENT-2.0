import type { NoteItem } from './notes';
import type { GroundingSource } from './intelligenceEngine';
import type { ChatSourceCitation } from './ragEngine';
import type { GuestConversionReason, GuestUsageSummary } from './guestAccess';
import type { GeneratedDocumentRecord } from './documentEngineShared';
import type { AgentExecutionTraceItem, ChatImageAttachment, ToolCallRecord } from '../types/chat';

export type ChatStreamEvent =
  | {
      type: 'meta';
      model: string;
      roleId: string;
      roleLabel: string;
      domainLabel?: string;
      thinkingLabel?: string;
      searchGrounded?: boolean;
      specialistId?: string;
      specialistName?: string;
      collaboratingAgents?: string[];
      executionLevel?: 1 | 2 | 3;
      sourceCitations?: ChatSourceCitation[];
      promptVersion?: string;
      requestId?: string;
    }
  | { type: 'status'; message: string; model?: string; attempt?: number }
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; toolCall: ToolCallRecord }
  | {
      type: 'done';
      text: string;
      toolCalls: ToolCallRecord[];
      updatedNotes: NoteItem[];
      notesMutated: boolean;
      model: string;
      roleId: string;
      roleLabel: string;
      domainLabel?: string;
      thinkingLabel?: string;
      searchGrounded?: boolean;
      groundingSources?: GroundingSource[];
      specialistId?: string;
      specialistName?: string;
      collaboratingAgents?: string[];
      executionLevel?: 1 | 2 | 3;
      executionTrace?: AgentExecutionTraceItem[];
      orchestratorFallbackUsed?: boolean;
      partialExecution?: boolean;
      sourceCitations?: ChatSourceCitation[];
      promptVersion?: string;
      evaluationId?: string;
      latencyMs?: number;
      requestId?: string;
      guestUsage?: GuestUsageSummary;
      generatedDocuments?: GeneratedDocumentRecord[];
      generatedImages?: ChatImageAttachment[];
      replacedDocumentId?: string;
    }
  | {
      type: 'error';
      error: string;
      errorId?: string;
      requestId?: string;
      retryable?: boolean;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
      guestUsage?: GuestUsageSummary;
    };

/**
 * Parses Server-Sent Events frames separated by blank lines (`\n\n` or `\r\n\r\n`),
 * returning all complete JSON events and any incomplete trailing buffer remainder.
 */
export function parseSseBuffer(buffer: string): {
  events: ChatStreamEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const frames = normalized.split('\n\n');
  const remainder = frames.pop() ?? '';
  const events: ChatStreamEvent[] = [];

  for (const frame of frames) {
    const lines = frame.split('\n');
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) continue;

    const rawJson = dataLines.join('\n').trim();
    if (!rawJson) continue;

    try {
      const parsed = JSON.parse(rawJson) as ChatStreamEvent;
      if (parsed && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed SSE payloads
    }
  }

  return { events, remainder };
}
