import type { AutonomousTask, NotificationItem } from './autonomous.ts';
import type { AttachedDocument } from './documents.ts';
import type { NoteItem } from './notes.ts';
import type { ScheduledAutomation } from './scheduler.ts';
import type { ChatStreamEvent } from './sse.ts';
import type { GroundingSource, ThinkingMode } from './intelligenceEngine.ts';
import type { ChatSourceCitation } from './ragEngine.ts';
import type {
  AgentExecutionTraceItem,
  ChatImageAttachment,
  ToolCallRecord,
} from '../types/chat.ts';
import type { GuestUsageSummary } from './guestAccess.ts';
import type { GeneratedDocumentRecord } from './documentEngineShared.ts';
import { getInMemorySessionToken, GuestRestrictedError } from './autonomousClient.ts';

export interface ChatPayload {
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  notes: NoteItem[];
  documents?: AttachedDocument[];
  mediaIds?: string[];
  timeZone: string;
  roleId: string;
  model: string;
  thinkingMode?: ThinkingMode;
  conversationId?: string;
}

export type AutonomousWsUpdateEvent =
  | {
      type: 'autonomous:task_updated';
      task: AutonomousTask;
      notesMutated?: boolean;
      updatedNotes?: NoteItem[];
    }
  | {
      type: 'autonomous:notification';
      notification: NotificationItem;
    }
  | {
      type: 'autonomous:schedule_updated';
      schedule?: ScheduledAutomation;
    }
  | {
      type: 'chat:recovered';
      conversationId?: string;
      requestId?: string;
      message?: Record<string, unknown>;
    };

export type WsChatServerMessage =
  | { type: 'connected'; ts: number }
  | { type: 'pong'; ts: number }
  | { type: 'auth_ok'; email?: string; role?: string }
  | { type: 'auth_error'; error?: string }
  | AutonomousWsUpdateEvent
  | (ChatStreamEvent & { requestId: string });

export function buildChatWsUrl(locationLike: { protocol: string; host: string }): string {
  const wsProtocol = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${locationLike.host}/ws`;
}

export function getReconnectDelayMs(attempt: number): number {
  const clamped = Math.max(0, Math.min(attempt, 5));
  return Math.min(5000, 500 * Math.pow(2, clamped));
}

export function parseWsChatServerMessage(raw: string): WsChatServerMessage | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as WsChatServerMessage;
    if (!parsed || typeof parsed.type !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface StreamHandlers {
  onMeta?: (data: {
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
  }) => void;
  onStatus?: (data: { message: string; model?: string; attempt?: number }) => void;
  onToolCall?: (toolCall: ToolCallRecord) => void;
  onDelta?: (text: string) => void;
  onDone?: (data: {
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
  }) => void;
}

interface PendingRequest {
  handlers: StreamHandlers;
  resolve: () => void;
  reject: (err: Error) => void;
  hasActivity: boolean;
  settled: boolean;
  watchdogTimer: ReturnType<typeof setTimeout> | null;
}

const WS_STREAM_SILENCE_TIMEOUT_MS = 110_000;

/**
 * Persistent WebSocket chat client with exponential-backoff reconnection,
 * keepalive heartbeats, and automatic rejection handoff so callers can
 * fall back to HTTP SSE if a socket drops before streaming begins.
 */
export class OmniChatSocket {
  private ws: WebSocket | null = null;
  private closedByClient = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pending = new Map<string, PendingRequest>();
  private autonomousListeners = new Set<(event: AutonomousWsUpdateEvent) => void>();

  onAutonomousUpdate(listener: (event: AutonomousWsUpdateEvent) => void): () => void {
    this.autonomousListeners.add(listener);
    return () => {
      this.autonomousListeners.delete(listener);
    };
  }

  connect(): void {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.closedByClient = false;
    const url = buildChatWsUrl(window.location);
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      if (this.closedByClient || this.ws !== socket) {
        try {
          socket.close();
        } catch {
          // Ignore close error
        }
        return;
      }
      this.reconnectAttempt = 0;
      this.syncAuth();
      this.startHeartbeat();
    };

    socket.onmessage = (event) => {
      const msg = parseWsChatServerMessage(typeof event.data === 'string' ? event.data : '');
      if (!msg) return;
      if (
        msg.type === 'connected' ||
        msg.type === 'pong' ||
        msg.type === 'auth_ok' ||
        msg.type === 'auth_error'
      ) {
        return;
      }
      if (
        msg.type === 'autonomous:task_updated' ||
        msg.type === 'autonomous:notification' ||
        msg.type === 'autonomous:schedule_updated' ||
        msg.type === 'chat:recovered'
      ) {
        for (const listener of this.autonomousListeners) {
          listener(msg);
        }
        return;
      }

      const req = this.pending.get(msg.requestId);
      if (!req || req.settled) return;
      this.armRequestWatchdog(msg.requestId, req);

      switch (msg.type) {
        case 'meta':
          req.handlers.onMeta?.({
            model: msg.model,
            roleId: msg.roleId,
            roleLabel: msg.roleLabel,
            domainLabel: msg.domainLabel,
            thinkingLabel: msg.thinkingLabel,
            searchGrounded: msg.searchGrounded,
            specialistId: msg.specialistId,
            specialistName: msg.specialistName,
            collaboratingAgents: msg.collaboratingAgents,
            executionLevel: msg.executionLevel,
            sourceCitations: msg.sourceCitations,
            promptVersion: msg.promptVersion,
            requestId: msg.requestId,
          });
          break;
        case 'status':
          req.handlers.onStatus?.({
            message: msg.message,
            model: msg.model,
            attempt: msg.attempt,
          });
          break;
        case 'tool_call':
          req.hasActivity = true;
          req.handlers.onToolCall?.(msg.toolCall);
          break;
        case 'delta':
          req.hasActivity = true;
          req.handlers.onDelta?.(msg.text);
          break;
        case 'done':
          this.clearRequestWatchdog(req);
          req.settled = true;
          this.pending.delete(msg.requestId);
          req.handlers.onDone?.({
            text: msg.text,
            toolCalls: msg.toolCalls,
            updatedNotes: msg.updatedNotes,
            notesMutated: msg.notesMutated,
            model: msg.model,
            roleId: msg.roleId,
            roleLabel: msg.roleLabel,
            domainLabel: msg.domainLabel,
            thinkingLabel: msg.thinkingLabel,
            searchGrounded: msg.searchGrounded,
            groundingSources: msg.groundingSources,
            specialistId: msg.specialistId,
            specialistName: msg.specialistName,
            collaboratingAgents: msg.collaboratingAgents,
            executionLevel: msg.executionLevel,
            executionTrace: msg.executionTrace,
            orchestratorFallbackUsed: msg.orchestratorFallbackUsed,
            partialExecution: msg.partialExecution,
            sourceCitations: msg.sourceCitations,
            promptVersion: msg.promptVersion,
            evaluationId: msg.evaluationId,
            latencyMs: msg.latencyMs,
            requestId: msg.requestId,
            guestUsage: msg.guestUsage,
            generatedDocuments: msg.generatedDocuments,
            generatedImages: msg.generatedImages,
            replacedDocumentId: msg.replacedDocumentId,
          });
          req.resolve();
          break;
        case 'error': {
          this.clearRequestWatchdog(req);
          req.settled = true;
          this.pending.delete(msg.requestId);
          if (msg.code === 'GUEST_RESTRICTED' || msg.code === 'GUEST_LIMIT_REACHED' || msg.requiresRegistration) {
            req.reject(
              new GuestRestrictedError(
                msg.error ||
                  "You're currently exploring OMNI as a guest. Register for free or log in to unlock AI Chat, Document Studio, Automation, and all available productivity capabilities.",
                msg.conversionReason ?? 'ai_chat',
                msg.guestUsage
              )
            );
            break;
          }
          const errorObj = Object.assign(
            new Error(msg.error || 'We encountered a temporary issue. Your request has not been completed. Please try again.'),
            {
              errorId: msg.errorId,
              retryable: msg.retryable,
              code: msg.code,
              requiresRegistration: msg.requiresRegistration,
              conversionReason: msg.conversionReason,
              guestUsage: msg.guestUsage,
            }
          );
          req.reject(errorObj);
          break;
        }
      }
    };

    socket.onerror = () => {
      // Wait for onclose to handle cleanup & reconnect cleanly
    };

    socket.onclose = () => {
      this.stopHeartbeat();
      if (this.ws === socket) {
        this.ws = null;
      }

      for (const [requestId, req] of this.pending.entries()) {
        if (!req.settled) {
          this.clearRequestWatchdog(req);
          req.settled = true;
          this.pending.delete(requestId);
          const err = new Error(
            req.hasActivity
              ? 'WebSocket connection closed during response.'
              : 'WS_PREFLIGHT_CLOSED'
          );
          req.reject(err);
        }
      }

      if (!this.closedByClient) {
        this.scheduleReconnect();
      }
    };
  }

  private clearRequestWatchdog(req: PendingRequest): void {
    if (req.watchdogTimer) {
      clearTimeout(req.watchdogTimer);
      req.watchdogTimer = null;
    }
  }

  private armRequestWatchdog(requestId: string, req: PendingRequest): void {
    this.clearRequestWatchdog(req);
    req.watchdogTimer = setTimeout(() => {
      if (req.settled) return;
      req.settled = true;
      this.pending.delete(requestId);
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'chat:cancel', requestId }));
        } catch {
          // ignore send errors
        }
      }
      req.reject(
        Object.assign(new Error('Stream connection became unresponsive. Please retry.'), {
          status: 504,
          retryable: true,
        })
      );
    }, WS_STREAM_SILENCE_TIMEOUT_MS);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Ignore send errors
        }
      }
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.closedByClient) return;
    const delay = getReconnectDelayMs(this.reconnectAttempt++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByClient) {
        this.connect();
      }
    }, delay);
  }

  syncAuth(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const token = getInMemorySessionToken();
    try {
      if (token) {
        this.ws.send(JSON.stringify({ type: 'auth', authToken: token }));
      } else {
        this.ws.send(JSON.stringify({ type: 'auth_clear' }));
      }
    } catch {
      // ignore send errors during socket teardown
    }
  }

  isOpen(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  cancelChat(requestId: string): void {
    const req = this.pending.get(requestId);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'chat:cancel', requestId }));
      } catch {
        // Ignore send errors during cancellation
      }
    }
    if (req && !req.settled) {
      this.clearRequestWatchdog(req);
      req.settled = true;
      this.pending.delete(requestId);
      req.reject(Object.assign(new Error('REQUEST_CANCELLED'), { name: 'AbortError' }));
    }
  }

  sendChat(
    requestId: string,
    payload: ChatPayload,
    handlers: StreamHandlers
  ): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.connect();
      return Promise.reject(new Error('WS_NOT_READY'));
    }

    return new Promise<void>((resolve, reject) => {
      const pendingReq: PendingRequest = {
        handlers,
        resolve,
        reject,
        hasActivity: false,
        settled: false,
        watchdogTimer: null,
      };
      this.pending.set(requestId, pendingReq);
      this.armRequestWatchdog(requestId, pendingReq);

      try {
        const authToken = getInMemorySessionToken() ?? undefined;
        this.ws!.send(
          JSON.stringify({
            type: 'chat:send',
            requestId,
            ...(authToken ? { authToken } : {}),
            payload,
          })
        );
      } catch {
        this.clearRequestWatchdog(pendingReq);
        this.pending.delete(requestId);
        reject(new Error('WS_NOT_READY'));
      }
    });
  }

  dispose(): void {
    this.closedByClient = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const [requestId, req] of this.pending.entries()) {
      if (!req.settled) {
        this.clearRequestWatchdog(req);
        req.settled = true;
        this.pending.delete(requestId);
        req.reject(new Error('WebSocket closed.'));
      }
    }
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      if (target.readyState === WebSocket.OPEN) {
        try {
          target.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  }
}
