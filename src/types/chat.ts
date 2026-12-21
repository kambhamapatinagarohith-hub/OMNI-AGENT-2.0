import type { GroundingSource } from '../lib/intelligenceEngine.ts';
import type { ChatSourceCitation } from '../lib/ragEngine.ts';
import type { GeneratedDocumentRecord } from '../lib/documentEngineShared.ts';
import type { AttachedDocument } from '../lib/documents.ts';

export interface ToolCallRecord {
  id: string;
  name: 'calculate' | 'get_current_datetime' | 'save_note' | 'read_notes' | 'delete_note' | string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  ok: boolean;
}

export interface AgentExecutionTraceItem {
  nodeId: string;
  selectedAgentId: string;
  executingAgentId: string;
  agentName: string;
  role: 'primary' | 'collaborator' | 'fallback';
  status: 'completed' | 'deduplicated' | 'reassigned' | 'failed' | 'timed_out' | 'skipped';
  durationMs: number;
  fallbackUsed: boolean;
  handoffFrom?: string[];
  detail?: string;
}

export type ImageAspectRatio = '1:1' | '16:9' | '4:3' | '3:4' | '9:16';
export type ImageQualityTier = 'standard' | 'hd' | 'uhd';

export interface ChatImageAttachment {
  id: string;
  url: string;
  mimeType: string;
  title?: string;
  fileName?: string;
  prompt?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  source: 'generated' | 'uploaded' | 'edited';
  sourceStudio?: 'ai_chat' | 'document_studio' | 'image_studio';
  saveStatus?: 'saving' | 'saved' | 'pending' | 'failed';
  version?: number;
  versionId?: string;
  storageReference?: string;
  isDeleted?: boolean;
  idempotencyKey?: string;
  revisedFromId?: string;
  conversationId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  editedAt?: string;
  images?: ChatImageAttachment[];
  attachedDocuments?: AttachedDocument[];
  generatedDocuments?: GeneratedDocumentRecord[];
  toolCalls?: ToolCallRecord[];
  isError?: boolean;
  errorId?: string;
  retryable?: boolean;
  statusMessage?: string;
  roleLabel?: string;
  domainLabel?: string;
  modelId?: string;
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
  feedbackRating?: 'positive' | 'negative';
  latencyMs?: number;
  autonomousTaskId?: string;
}

