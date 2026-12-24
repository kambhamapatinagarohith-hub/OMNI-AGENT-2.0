import type { AutonomousTask, GeneratedOutputArtifact } from './autonomous.ts';
import type { ChatImageAttachment, ChatMessage } from '../types/chat.ts';
import type { ChatSession, ChatSessionArtifactRef } from './sessions.ts';
import {
  isUniversalDocumentFormat,
  type DocumentCategory,
  type GeneratedDocumentRecord,
} from './documentEngineShared.ts';
import type { AttachedDocument, DocumentCategory as UploadDocCategory, DocumentSource } from './documents.ts';

export type PersistedConversationMessage = ChatMessage;

/**
 * ACPRS — Autonomous Conversation Persistence & Recovery System.
 *
 * Guarantees that EVERY standard, multi-agent, and autonomous conversation is
 * durably persisted server-side under strict owner isolation, linked deterministically
 * to autonomous tasks (`linkedTaskId` / `conv_auto_<taskId>`) to prevent duplicates,
 * and recovered safely across reloads and server restarts.
 */

export type ConversationType = 'standard' | 'autonomous' | 'multi_agent';

export type ConversationExecutionState =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'interrupted';

export interface ConversationAgentActivity {
  stepId: string;
  order: number;
  title: string;
  agentId: string;
  toolName: string;
  status: string;
  summary?: string;
  error?: string;
  updatedAt?: string;
}

export type ConversationArtifactRef = ChatSessionArtifactRef;

export interface PersistedConversationRecord {
  id: string;
  ownerEmail: string;
  ownerId: string;
  tenantId?: string;
  title: string;
  conversationType: ConversationType;
  messages: ChatMessage[];
  pinned: boolean;
  projectId: string | null;
  sessionId?: string;
  linkedTaskId?: string;
  idempotencyKey?: string;
  executionState: ConversationExecutionState;
  agentActivities: ConversationAgentActivity[];
  attachedDocuments?: AttachedDocument[];
  generatedDocuments?: GeneratedDocumentRecord[];
  generatedImages?: ChatImageAttachment[];
  artifacts: ConversationArtifactRef[];
  diagnosticError?: string;
  recoveredFromRestart?: boolean;
  rollingSummary?: string;
  totalMessageCount?: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

const MAX_MESSAGES_PER_CONVERSATION = 10_000;
const MAX_MESSAGE_TEXT_CHARS = 120_000;
const MAX_TITLE_CHARS = 120;

export function makeAutonomousConversationId(taskId: string): string {
  const safe = String(taskId ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  return `conv_auto_${safe}`;
}

/**
 * Extracts a clean lowercase owner email from actor identifiers such as
 * "alice@example.com", "alice@example.com#sid123", "scheduler:alice@example.com",
 * or "recovery:scheduler:alice@example.com#abc". Returns null if no valid email exists.
 */
export function normalizeActorOwnerEmail(rawActor: string): string | null {
  if (typeof rawActor !== 'string') return null;
  let cleaned = rawActor.trim();
  // Strip known background/system execution prefixes repeatedly
  for (let i = 0; i < 4; i += 1) {
    const next = cleaned.replace(/^(?:scheduler|recovery|worker|system|auto):/i, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  // Strip optional "#sessionPrefix" suffix
  cleaned = cleaned.split('#')[0].trim().toLowerCase().slice(0, 120);
  if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function mapTaskStatusToExecutionState(
  status: AutonomousTask['status']
): ConversationExecutionState {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
    case 'cancelled':
      return 'failed';
    case 'awaiting_approval':
      return 'awaiting_approval';
    case 'paused':
      return 'interrupted';
    case 'planning':
    case 'pending':
    case 'scheduled':
    case 'running':
      return 'running';
    default:
      return 'idle';
  }
}

function mapArtifact(art: GeneratedOutputArtifact): ConversationArtifactRef {
  return {
    id: art.id,
    fileName: art.fileName,
    format: art.format,
    mimeType: art.mimeType,
    sizeBytes: art.sizeBytes,
    downloadUrl: art.downloadUrl,
    createdAt: art.createdAt,
  };
}

function summarizeStepOutput(output?: Record<string, unknown>): string | undefined {
  if (!output || typeof output !== 'object') return undefined;
  const candidate =
    typeof output.summary === 'string'
      ? output.summary
      : typeof output.message === 'string'
        ? output.message
        : typeof output.fileName === 'string'
          ? `Generated ${output.fileName}`
          : typeof output.formatted === 'string'
            ? `Result: ${output.formatted}`
            : undefined;
  return candidate ? candidate.trim().slice(0, 220) : undefined;
}

function buildAutonomousAssistantMarkdown(task: AutonomousTask): string {
  const sections: string[] = [];

  if (task.status === 'completed' && task.finalSummary?.trim()) {
    sections.push(task.finalSummary.trim());
  } else if (task.status === 'failed') {
    sections.push(
      `### Autonomous Execution Failed\n${task.error?.trim() || 'The autonomous task encountered an error before completion.'}`
    );
  } else if (task.status === 'cancelled') {
    sections.push('### Autonomous Execution Cancelled\nThis task was stopped before completion.');
  } else if (task.status === 'paused') {
    const completedSteps = task.steps.filter((s) => s.status === 'completed').length;
    sections.push(
      `### Autonomous Execution Paused\nExecution paused cleanly with ${completedSteps}/${task.steps.length} step(s) saved. Resume or submit a follow-up objective whenever ready.`
    );
  } else if (task.status === 'awaiting_approval') {
    const waiting = task.steps.find((s) => s.status === 'awaiting_approval');
    sections.push(
      `### Awaiting Operator Approval\nPaused before step **${waiting?.title ?? 'high-impact action'}**. Review and approve in the Autonomous Task Console to continue.`
    );
  } else {
    const completedSteps = task.steps.filter((s) => s.status === 'completed').length;
    sections.push(
      `### Autonomous Task In Progress\nStatus: **${task.status}** (${completedSteps}/${task.steps.length} steps completed).`
    );
  }

  if (task.steps.length > 0) {
    const stepLines = task.steps.map((s, idx) => {
      const statusLabel = s.status.replace(/_/g, ' ');
      const stepSummary = summarizeStepOutput(s.output);
      const detail = s.error
        ? ` — Error: ${s.error.slice(0, 180)}`
        : stepSummary
          ? ` — ${stepSummary}`
          : '';
      return `${idx + 1}. **${s.title}** (${statusLabel})${detail}`;
    });
    sections.push(`#### Agent Execution Log\n${stepLines.join('\n')}`);
  }

  if (task.outputs.length > 0) {
    const artLines = task.outputs.map((a) =>
      a.downloadUrl ? `- [${a.fileName}](${a.downloadUrl})` : `- ${a.fileName}`
    );
    sections.push(`#### Generated Artifacts\n${artLines.join('\n')}`);
  }

  return sections.join('\n\n').slice(0, MAX_MESSAGE_TEXT_CHARS);
}

function toIsoSafe(input: unknown, fallbackIso: string): string {
  if (typeof input === 'string' && Number.isFinite(Date.parse(input))) {
    return new Date(Date.parse(input)).toISOString();
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    return new Date(input).toISOString();
  }
  return fallbackIso;
}

/**
 * Deterministically builds or updates a `PersistedConversationRecord` for an autonomous task.
 * Calling this repeatedly across planning, step completion, recovery, and completion
 * ALWAYS updates the same record (`conv_auto_<task.id>`) and NEVER creates duplicates.
 */
export function buildConversationFromAutonomousTask(params: {
  task: AutonomousTask;
  ownerEmail: string;
  ownerId: string;
  tenantId?: string;
  existing?: PersistedConversationRecord | null;
}): PersistedConversationRecord {
  const { task, ownerEmail, ownerId, tenantId, existing } = params;
  const cleanEmail = ownerEmail.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const createdAt = existing?.createdAt ?? toIsoSafe(task.createdAt, nowIso);
  const taskUpdatedIso = toIsoSafe(task.updatedAt, nowIso);
  const updatedAt =
    existing && Date.parse(existing.updatedAt) > Date.parse(taskUpdatedIso)
      ? existing.updatedAt
      : taskUpdatedIso;
  const completedAt =
    task.completedAt && Number.isFinite(Date.parse(task.completedAt))
      ? toIsoSafe(task.completedAt, updatedAt)
      : task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled'
        ? updatedAt
        : undefined;

  const userMsgId = `auto_user_${task.id}`;
  const assistantMsgId = `auto_asst_${task.id}`;

  const objectiveMsg: ChatMessage = {
    id: userMsgId,
    role: 'user',
    text: task.objective.trim().slice(0, MAX_MESSAGE_TEXT_CHARS),
    createdAt,
    autonomousTaskId: task.id,
  };

  const uniqueAgents = [...new Set(task.steps.map((s) => s.agentId))].filter(
    (id) => id && id !== 'orchestrator'
  );

  const assistantMsg: ChatMessage = {
    id: assistantMsgId,
    role: 'assistant',
    text: buildAutonomousAssistantMarkdown(task),
    createdAt: completedAt ?? updatedAt,
    modelId: task.modelId,
    specialistId: 'orchestrator',
    specialistName: 'Autonomous Multi-Agent Orchestrator',
    ...(uniqueAgents.length > 0 ? { collaboratingAgents: uniqueAgents } : {}),
    isError: task.status === 'failed',
    autonomousTaskId: task.id,
  };

  // Preserve any follow-up conversation messages the user added after the task finished
  const followUpMessages = (existing?.messages ?? []).filter(
    (m) => m.id !== userMsgId && m.id !== assistantMsgId
  );

  const rawTitle = (task.objective || 'Autonomous Task').trim().replace(/\s+/g, ' ');
  const title = rawTitle.length > 64 ? `${rawTitle.slice(0, 61).trimEnd()}...` : rawTitle;

  const agentActivities: ConversationAgentActivity[] = task.steps.map((s, idx) => ({
    stepId: s.id,
    order: s.order || idx + 1,
    title: s.title,
    agentId: s.agentId,
    toolName: s.toolName,
    status: s.status,
    summary: summarizeStepOutput(s.output),
    error: s.error?.slice(0, 300),
    updatedAt: s.finishedAt ?? s.startedAt ?? task.updatedAt,
  }));

  const executionState = mapTaskStatusToExecutionState(task.status);
  const convId = existing?.id ?? makeAutonomousConversationId(task.id);

  return {
    id: convId,
    ownerEmail: existing?.ownerEmail ?? cleanEmail,
    ownerId: existing?.ownerId ?? ownerId,
    tenantId: existing?.tenantId ?? task.tenantId ?? tenantId,
    title: title.slice(0, MAX_TITLE_CHARS),
    conversationType: 'autonomous',
    messages: [objectiveMsg, assistantMsg, ...followUpMessages].slice(-MAX_MESSAGES_PER_CONVERSATION),
    pinned: existing?.pinned ?? false,
    projectId: existing?.projectId ?? null,
    sessionId: existing?.sessionId ?? task.sessionId ?? convId,
    linkedTaskId: task.id,
    idempotencyKey: task.idempotencyKey ? `task:${task.idempotencyKey}` : `task:${task.id}`,
    executionState,
    agentActivities,
    artifacts: (task.outputs ?? []).map(mapArtifact),
    diagnosticError:
      task.status === 'failed'
        ? (task.error?.trim().slice(0, 1000) || 'Autonomous task failed.')
        : undefined,
    recoveredFromRestart:
      task.triggerSource === 'recovery' ? true : existing?.recoveredFromRestart,
    createdAt,
    updatedAt,
    ...(completedAt ? { completedAt } : {}),
  };
}

/**
 * Runs on server startup: any conversation left in `running` state when the process
 * terminated is marked `interrupted` cleanly with `recoveredFromRestart: true`.
 * Completed, failed, idle, and awaiting_approval conversations are preserved intact.
 */
export function markInterruptedConversationsOnBoot(
  records: PersistedConversationRecord[],
  nowIso = new Date().toISOString()
): { records: PersistedConversationRecord[]; interruptedCount: number } {
  let interruptedCount = 0;
  const nowMs = Date.parse(nowIso) || Date.now();
  const updated = records.map((rec) => {
    if (rec.executionState === 'running') {
      interruptedCount += 1;
      const existingMs = Date.parse(rec.updatedAt) || 0;
      return {
        ...rec,
        executionState: 'interrupted' as const,
        recoveredFromRestart: true,
        updatedAt: existingMs > nowMs ? rec.updatedAt : nowIso,
        diagnosticError:
          rec.diagnosticError ??
          'Execution was interrupted by a server restart. Partial progress has been preserved.',
      };
    }
    return rec;
  });
  return { records: updated, interruptedCount };
}

function sanitizeChatImages(raw: unknown): ChatImageAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ChatImageAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const img = item as Partial<ChatImageAttachment>;
    const id = typeof img.id === 'string' ? img.id.trim().slice(0, 80) : '';
    const url = typeof img.url === 'string' ? img.url.trim().slice(0, 220) : '';
    const mimeType = typeof img.mimeType === 'string' ? img.mimeType.trim().slice(0, 48) : '';
    if (!id || !url.startsWith('/api/media/') || !/^image\/(png|jpeg|webp|svg\+xml)$/i.test(mimeType)) {
      continue;
    }
    const aspectRatio =
      img.aspectRatio === '1:1' ||
      img.aspectRatio === '16:9' ||
      img.aspectRatio === '4:3' ||
      img.aspectRatio === '3:4' ||
      img.aspectRatio === '9:16'
        ? img.aspectRatio
        : undefined;
    out.push({
      id,
      url,
      mimeType: mimeType.toLowerCase(),
      ...(typeof img.title === 'string' && img.title.trim()
        ? { title: img.title.trim().slice(0, 140) }
        : {}),
      ...(typeof img.fileName === 'string' && img.fileName.trim()
        ? { fileName: img.fileName.trim().slice(0, 120) }
        : {}),
      ...(typeof img.prompt === 'string' && img.prompt.trim()
        ? { prompt: img.prompt.trim().slice(0, 400) }
        : {}),
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(img.quality === 'uhd' || img.quality === 'hd' || img.quality === 'standard'
        ? { quality: img.quality }
        : {}),
      source:
        img.source === 'generated' || img.source === 'edited' ? img.source : 'uploaded',
      ...(img.sourceStudio === 'ai_chat' ||
      img.sourceStudio === 'document_studio' ||
      img.sourceStudio === 'image_studio'
        ? { sourceStudio: img.sourceStudio }
        : {}),
      ...(img.saveStatus === 'saving' ||
      img.saveStatus === 'saved' ||
      img.saveStatus === 'pending' ||
      img.saveStatus === 'failed'
        ? { saveStatus: img.saveStatus }
        : {}),
      ...(typeof img.version === 'number' && Number.isFinite(img.version)
        ? { version: img.version }
        : {}),
      ...(typeof img.versionId === 'string' && img.versionId.trim()
        ? { versionId: img.versionId.trim().slice(0, 32) }
        : {}),
      ...(typeof img.storageReference === 'string' && img.storageReference.trim()
        ? { storageReference: img.storageReference.trim().slice(0, 120) }
        : {}),
      ...(typeof img.idempotencyKey === 'string' && img.idempotencyKey.trim()
        ? { idempotencyKey: img.idempotencyKey.trim().slice(0, 120) }
        : {}),
      ...(typeof img.revisedFromId === 'string' && img.revisedFromId.trim()
        ? { revisedFromId: img.revisedFromId.trim().slice(0, 80) }
        : {}),
      ...(typeof img.conversationId === 'string' && img.conversationId.trim()
        ? { conversationId: img.conversationId.trim().slice(0, 80) }
        : {}),
      createdAt: toIsoSafe(img.createdAt, new Date().toISOString()),
      ...(typeof img.updatedAt === 'string' && img.updatedAt.trim()
        ? { updatedAt: toIsoSafe(img.updatedAt, new Date().toISOString()) }
        : {}),
    });
    if (out.length >= 24) break;
  }
  return out.length > 0 ? out : undefined;
}

function isAllowedGeneratedDocUrl(url: string): boolean {
  return url.startsWith('/api/documents/') || url.startsWith('/api/astro/report/');
}

function sanitizeChatGeneratedDocs(raw: unknown): GeneratedDocumentRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: GeneratedDocumentRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<GeneratedDocumentRecord>;
    const id = typeof d.id === 'string' ? d.id.trim().slice(0, 80) : '';
    const fileName = typeof d.fileName === 'string' ? d.fileName.trim().slice(0, 140) : '';
    const downloadUrl = typeof d.downloadUrl === 'string' ? d.downloadUrl.trim().slice(0, 220) : '';
    const previewUrl = typeof d.previewUrl === 'string' ? d.previewUrl.trim().slice(0, 220) : '';
    if (!id || !fileName || !isUniversalDocumentFormat(d.format) || !isAllowedGeneratedDocUrl(downloadUrl)) {
      continue;
    }
    out.push({
      id,
      title: typeof d.title === 'string' && d.title.trim() ? d.title.trim().slice(0, 140) : fileName,
      ...(typeof d.subtitle === 'string' && d.subtitle.trim() ? { subtitle: d.subtitle.trim().slice(0, 200) } : {}),
      fileName,
      format: d.format,
      mimeType: typeof d.mimeType === 'string' ? d.mimeType.slice(0, 120) : 'application/octet-stream',
      category: (typeof d.category === 'string' ? d.category : 'general') as DocumentCategory,
      sizeBytes: typeof d.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) ? Math.max(0, Math.round(d.sizeBytes)) : 0,
      verified: Boolean(d.verified),
      verificationSummary: typeof d.verificationSummary === 'string' ? d.verificationSummary.slice(0, 240) : '',
      downloadUrl,
      previewUrl: isAllowedGeneratedDocUrl(previewUrl) ? previewUrl : `/api/documents/${encodeURIComponent(id)}/preview`,
      ...(typeof d.groupId === 'string' && d.groupId.trim() ? { groupId: d.groupId.trim().slice(0, 80) } : {}),
      ...(typeof d.version === 'number' && Number.isFinite(d.version) ? { version: d.version } : {}),
      ...(typeof d.versionId === 'string' && d.versionId.trim() ? { versionId: d.versionId.trim().slice(0, 32) } : {}),
      ...(typeof d.variantLabel === 'string' && d.variantLabel.trim() ? { variantLabel: d.variantLabel.trim().slice(0, 60) } : {}),
      ...(typeof d.sourcePrompt === 'string' && d.sourcePrompt.trim() ? { sourcePrompt: d.sourcePrompt.trim().slice(0, 500) } : {}),
      ...(typeof d.summary === 'string' && d.summary.trim() ? { summary: d.summary.trim().slice(0, 500) } : {}),
      ...(typeof d.conversationId === 'string' && d.conversationId.trim() ? { conversationId: d.conversationId.trim().slice(0, 80) } : {}),
      ...(d.sourceStudio === 'ai_chat' || d.sourceStudio === 'document_studio' || d.sourceStudio === 'image_studio'
        ? { sourceStudio: d.sourceStudio }
        : {}),
      ...(d.saveStatus === 'saving' || d.saveStatus === 'saved' || d.saveStatus === 'pending' || d.saveStatus === 'failed'
        ? { saveStatus: d.saveStatus }
        : {}),
      ...(typeof d.storageReference === 'string' && d.storageReference.trim()
        ? { storageReference: d.storageReference.trim().slice(0, 120) }
        : {}),
      ...(typeof d.idempotencyKey === 'string' && d.idempotencyKey.trim()
        ? { idempotencyKey: d.idempotencyKey.trim().slice(0, 120) }
        : {}),
      ...(typeof d.hasEmbeddedVisuals === 'boolean' ? { hasEmbeddedVisuals: d.hasEmbeddedVisuals } : {}),
      createdAt: toIsoSafe(d.createdAt, new Date().toISOString()),
      ...(typeof d.updatedAt === 'string' && d.updatedAt.trim() ? { updatedAt: toIsoSafe(d.updatedAt, new Date().toISOString()) } : {}),
    });
    if (out.length >= 40) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeChatAttachedDocs(raw: unknown, maxItems = 20, maxTextChars = 24_000): AttachedDocument[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: AttachedDocument[] = [];
  const validSources = new Set<DocumentSource>(['device', 'cloud', 'workspace_note']);
  const validCategories = new Set<UploadDocCategory>([
    'pdf', 'word', 'spreadsheet', 'presentation', 'text', 'code', 'image', 'audio', 'video', 'archive', 'document',
  ]);
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<AttachedDocument>;
    const id = typeof d.id === 'string' ? d.id.trim().slice(0, 100) : '';
    const name = typeof d.name === 'string' ? d.name.trim().slice(0, 160) : '';
    if (!id || !name) continue;
    const source: DocumentSource =
      typeof d.source === 'string' && validSources.has(d.source as DocumentSource)
        ? (d.source as DocumentSource)
        : 'device';
    const category: UploadDocCategory =
      typeof d.category === 'string' && validCategories.has(d.category as UploadDocCategory)
        ? (d.category as UploadDocCategory)
        : 'document';
    const safeCloudUrl =
      typeof d.cloudUrl === 'string' && /^https?:\/\//i.test(d.cloudUrl.trim())
        ? d.cloudUrl.trim().slice(0, 500)
        : undefined;
    out.push({
      id,
      name,
      mimeType: typeof d.mimeType === 'string' && d.mimeType.trim() ? d.mimeType.trim().slice(0, 120) : 'application/octet-stream',
      extension: typeof d.extension === 'string' ? d.extension.trim().slice(0, 20) : '',
      sizeBytes: typeof d.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) ? Math.max(0, Math.round(d.sizeBytes)) : 0,
      source,
      ...(typeof d.cloudProvider === 'string' && d.cloudProvider.trim()
        ? { cloudProvider: d.cloudProvider.trim().slice(0, 40) as AttachedDocument['cloudProvider'] }
        : {}),
      ...(safeCloudUrl ? { cloudUrl: safeCloudUrl } : {}),
      formatLabel: typeof d.formatLabel === 'string' && d.formatLabel.trim() ? d.formatLabel.trim().slice(0, 24) : 'FILE',
      category,
      ...(typeof d.textContent === 'string' && d.textContent.trim()
        ? { textContent: d.textContent.slice(0, maxTextChars) }
        : {}),
      addedAt: toIsoSafe(d.addedAt, new Date().toISOString()),
    });
    if (out.length >= maxItems) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<ChatMessage> & { role?: string };
  const role =
    m.role === 'user' ? 'user' : m.role === 'assistant' || m.role === 'model' ? 'assistant' : null;
  if (!role) return null;
  const id =
    typeof m.id === 'string' && m.id.trim()
      ? m.id.trim().slice(0, 100)
      : `msg_${Math.random().toString(36).slice(2, 10)}`;
  const text = typeof m.text === 'string' ? m.text.slice(0, MAX_MESSAGE_TEXT_CHARS) : '';
  const createdAt = toIsoSafe(m.createdAt, new Date().toISOString());
  const images = sanitizeChatImages(m.images);
  const attachedDocuments = sanitizeChatAttachedDocs(m.attachedDocuments, 12, 6_000);
  const generatedDocuments = sanitizeChatGeneratedDocs(m.generatedDocuments);

  return {
    id,
    role,
    text,
    createdAt,
    ...(images ? { images } : {}),
    ...(attachedDocuments ? { attachedDocuments } : {}),
    ...(generatedDocuments ? { generatedDocuments } : {}),
    ...(typeof m.editedAt === 'string' ? { editedAt: m.editedAt.slice(0, 40) } : {}),
    ...(Array.isArray(m.toolCalls) ? { toolCalls: m.toolCalls.slice(0, 20) } : {}),
    ...(typeof m.isError === 'boolean' ? { isError: m.isError } : {}),
    ...(typeof m.errorId === 'string' ? { errorId: m.errorId.slice(0, 64) } : {}),
    ...(typeof m.retryable === 'boolean' ? { retryable: m.retryable } : {}),
    ...(typeof m.roleLabel === 'string' ? { roleLabel: m.roleLabel.slice(0, 80) } : {}),
    ...(typeof m.domainLabel === 'string' ? { domainLabel: m.domainLabel.slice(0, 80) } : {}),
    ...(typeof m.modelId === 'string' ? { modelId: m.modelId.slice(0, 64) } : {}),
    ...(typeof m.thinkingLabel === 'string' ? { thinkingLabel: m.thinkingLabel.slice(0, 64) } : {}),
    ...(typeof m.searchGrounded === 'boolean' ? { searchGrounded: m.searchGrounded } : {}),
    ...(Array.isArray(m.groundingSources)
      ? { groundingSources: m.groundingSources.slice(0, 15) }
      : {}),
    ...(typeof m.specialistId === 'string' ? { specialistId: m.specialistId.slice(0, 64) } : {}),
    ...(typeof m.specialistName === 'string'
      ? { specialistName: m.specialistName.slice(0, 100) }
      : {}),
    ...(Array.isArray(m.collaboratingAgents)
      ? {
          collaboratingAgents: m.collaboratingAgents
            .filter((x): x is string => typeof x === 'string')
            .slice(0, 10),
        }
      : {}),
    ...(Array.isArray(m.sourceCitations)
      ? { sourceCitations: m.sourceCitations.slice(0, 15) }
      : {}),
    ...(typeof m.promptVersion === 'string' ? { promptVersion: m.promptVersion.slice(0, 48) } : {}),
    ...(typeof m.evaluationId === 'string' ? { evaluationId: m.evaluationId.slice(0, 64) } : {}),
    ...(m.feedbackRating === 'positive' || m.feedbackRating === 'negative'
      ? { feedbackRating: m.feedbackRating }
      : {}),
    ...(typeof m.latencyMs === 'number' && Number.isFinite(m.latencyMs)
      ? { latencyMs: Math.max(0, Math.round(m.latencyMs)) }
      : {}),
    ...(typeof m.autonomousTaskId === 'string'
      ? { autonomousTaskId: m.autonomousTaskId.slice(0, 80) }
      : {}),
  };
}

/**
 * Validates and sanitizes an incoming client conversation upsert payload.
 * Owner email & ID are ALWAYS derived from the verified server auth session — never client input.
 */
export function sanitizeIncomingConversation(params: {
  id: string;
  raw: unknown;
  ownerEmail: string;
  ownerId: string;
  tenantId?: string;
  existing?: PersistedConversationRecord | null;
}): PersistedConversationRecord | null {
  if (!params.raw || typeof params.raw !== 'object') return null;
  const src = params.raw as Partial<PersistedConversationRecord>;
  const cleanId = String(params.id || src.id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 100);
  if (!cleanId) return null;

  const messages: ChatMessage[] = Array.isArray(src.messages)
    ? src.messages
        .map(sanitizeChatMessage)
        .filter((m): m is ChatMessage => m !== null)
        .slice(-MAX_MESSAGES_PER_CONVERSATION)
    : params.existing?.messages ?? [];

  const hasMultiAgent = messages.some(
    (m) => Array.isArray(m.collaboratingAgents) && m.collaboratingAgents.length > 0
  );

  const convType: ConversationType =
    params.existing?.conversationType === 'autonomous' || src.conversationType === 'autonomous'
      ? 'autonomous'
      : src.conversationType === 'multi_agent' || hasMultiAgent
        ? 'multi_agent'
        : 'standard';

  const rawTitle =
    typeof src.title === 'string' && src.title.trim()
      ? src.title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_CHARS)
      : params.existing?.title || 'New Chat';

  const nowIso = new Date().toISOString();
  const createdAt = params.existing?.createdAt ?? toIsoSafe(src.createdAt, nowIso);
  const incomingUpdated = toIsoSafe(src.updatedAt, nowIso);
  const updatedAt =
    Date.parse(incomingUpdated) >= Date.parse(createdAt) ? incomingUpdated : createdAt;

  const validStates: ConversationExecutionState[] = [
    'idle',
    'running',
    'awaiting_approval',
    'completed',
    'failed',
    'interrupted',
  ];
  const executionState: ConversationExecutionState =
    typeof src.executionState === 'string' &&
    validStates.includes(src.executionState as ConversationExecutionState)
      ? (src.executionState as ConversationExecutionState)
      : params.existing?.executionState ?? (messages.length > 0 ? 'completed' : 'idle');

  return {
    id: cleanId,
    ownerEmail: params.ownerEmail.trim().toLowerCase(),
    ownerId: params.ownerId,
    tenantId: params.existing?.tenantId ?? params.tenantId ?? src.tenantId,
    title: rawTitle,
    conversationType: convType,
    messages,
    pinned: typeof src.pinned === 'boolean' ? src.pinned : params.existing?.pinned ?? false,
    projectId:
      typeof src.projectId === 'string' && src.projectId.trim()
        ? src.projectId.trim().slice(0, 80)
        : src.projectId === null
          ? null
          : params.existing?.projectId ?? null,
    sessionId:
      typeof src.sessionId === 'string' && src.sessionId.trim()
        ? src.sessionId.trim().slice(0, 100)
        : params.existing?.sessionId ?? cleanId,
    linkedTaskId:
      params.existing?.linkedTaskId ??
      (typeof src.linkedTaskId === 'string' && src.linkedTaskId.trim()
        ? src.linkedTaskId.trim().slice(0, 80)
        : undefined),
    idempotencyKey:
      params.existing?.idempotencyKey ??
      (typeof src.idempotencyKey === 'string' && src.idempotencyKey.trim()
        ? src.idempotencyKey.trim().slice(0, 120)
        : undefined),
    executionState,
    agentActivities: Array.isArray(src.agentActivities)
      ? src.agentActivities.slice(0, 40)
      : params.existing?.agentActivities ?? [],
    ...(Array.isArray(src.attachedDocuments)
      ? { attachedDocuments: sanitizeChatAttachedDocs(src.attachedDocuments, 40, 40_000) ?? [] }
      : params.existing?.attachedDocuments
        ? { attachedDocuments: params.existing.attachedDocuments }
        : {}),
    ...(Array.isArray(src.generatedDocuments)
      ? { generatedDocuments: sanitizeChatGeneratedDocs(src.generatedDocuments) ?? [] }
      : params.existing?.generatedDocuments
        ? { generatedDocuments: params.existing.generatedDocuments }
        : {}),
    ...(Array.isArray(src.generatedImages)
      ? { generatedImages: sanitizeChatImages(src.generatedImages) ?? [] }
      : params.existing?.generatedImages
        ? { generatedImages: params.existing.generatedImages }
        : {}),
    artifacts: Array.isArray(src.artifacts)
      ? src.artifacts.slice(0, 30)
      : params.existing?.artifacts ?? [],
    diagnosticError:
      typeof src.diagnosticError === 'string'
        ? src.diagnosticError.slice(0, 1000)
        : params.existing?.diagnosticError,
    recoveredFromRestart:
      typeof src.recoveredFromRestart === 'boolean'
        ? src.recoveredFromRestart
        : params.existing?.recoveredFromRestart,
    rollingSummary:
      typeof src.rollingSummary === 'string' && src.rollingSummary.trim()
        ? src.rollingSummary.trim().slice(0, 4000)
        : params.existing?.rollingSummary,
    totalMessageCount: Math.max(
      messages.length,
      typeof src.totalMessageCount === 'number' && Number.isFinite(src.totalMessageCount)
        ? Math.round(src.totalMessageCount)
        : params.existing?.totalMessageCount ?? messages.length
    ),
    createdAt,
    updatedAt,
    ...(typeof src.completedAt === 'string' && Number.isFinite(Date.parse(src.completedAt))
      ? { completedAt: toIsoSafe(src.completedAt, updatedAt) }
      : params.existing?.completedAt
        ? { completedAt: params.existing.completedAt }
        : {}),
  };
}

export function validateConversationIntegrity(record: PersistedConversationRecord): {
  valid: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  if (!record.id || !record.id.trim()) issues.push('Missing conversation id');
  if (!record.ownerEmail || !record.ownerEmail.includes('@')) issues.push('Missing valid ownerEmail');
  if (!Array.isArray(record.messages)) issues.push('Messages must be an array');
  if (!Number.isFinite(Date.parse(record.createdAt)) || !Number.isFinite(Date.parse(record.updatedAt))) {
    issues.push('Invalid ISO timestamps');
  }
  if (record.conversationType === 'autonomous' && !record.linkedTaskId) {
    issues.push('Autonomous conversation missing linkedTaskId');
  }
  return { valid: issues.length === 0, issues };
}

export function toClientChatSession(record: PersistedConversationRecord): ChatSession {
  return {
    id: record.id,
    title: record.title,
    messages: record.messages,
    pinned: record.pinned,
    projectId: record.projectId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    conversationType: record.conversationType,
    linkedTaskId: record.linkedTaskId,
    executionState: record.executionState,
    ...(record.agentActivities?.length ? { agentActivities: record.agentActivities } : {}),
    ...(record.attachedDocuments?.length ? { attachedDocuments: record.attachedDocuments } : {}),
    ...(record.generatedDocuments?.length ? { generatedDocuments: record.generatedDocuments } : {}),
    ...(record.generatedImages?.length ? { generatedImages: record.generatedImages } : {}),
    artifacts: record.artifacts,
    diagnosticError: record.diagnosticError,
    completedAt: record.completedAt,
    recoveredFromRestart: record.recoveredFromRestart,
    ...(record.rollingSummary ? { rollingSummary: record.rollingSummary } : {}),
    totalMessageCount: record.totalMessageCount ?? record.messages.length,
  };
}

/**
 * Merges browser-local `ChatSession[]` with server-persisted `PersistedConversationRecord[]`.
 * Deduplicates by both `id` AND `linkedTaskId` so no conversation ever appears twice.
 * Keeps whichever version is newer / richer (for autonomous conversations, server record
 * always wins on `executionState`, `artifacts`, and `diagnosticError`).
 */
export function mergeClientAndServerConversations(
  localSessions: ChatSession[],
  remoteRecords: PersistedConversationRecord[]
): ChatSession[] {
  const byId = new Map<string, ChatSession>();
  const taskIdToConvId = new Map<string, string>();

  for (const s of localSessions) {
    if (!s?.id) continue;
    byId.set(s.id, s);
    if (s.linkedTaskId) {
      taskIdToConvId.set(s.linkedTaskId, s.id);
    }
  }

  for (const rec of remoteRecords) {
    const remoteSession = toClientChatSession(rec);
    const existingIdByTask = rec.linkedTaskId ? taskIdToConvId.get(rec.linkedTaskId) : undefined;
    const matchKey = byId.has(rec.id) ? rec.id : existingIdByTask;
    const existing = matchKey ? byId.get(matchKey) : undefined;

    if (!existing) {
      byId.set(rec.id, remoteSession);
      if (rec.linkedTaskId) taskIdToConvId.set(rec.linkedTaskId, rec.id);
      continue;
    }

    if (matchKey && matchKey !== rec.id) {
      byId.delete(matchKey);
    }

    const remoteMs = Date.parse(remoteSession.updatedAt) || 0;
    const localMs = Date.parse(existing.updatedAt) || 0;
    const remoteIsNewer = remoteMs >= localMs;
    const isAutonomous = rec.conversationType === 'autonomous';
    const mergeAssetsSafe = <T extends { id: string }>(
      newerList: T[] | undefined,
      olderList: T[] | undefined,
      alwaysUnionIfMissing: boolean
    ): T[] | undefined => {
      if (!newerList?.length && !olderList?.length) return undefined;
      // If the newer side never had the property (undefined, e.g. stripped by older schema/Firestore), restore from older
      if (newerList === undefined) return olderList?.length ? [...olderList] : undefined;
      // If equal timestamps or explicitly requested, union-merge so neither side drops unsynced assets
      if (remoteMs === localMs || alwaysUnionIfMissing) {
        const map = new Map<string, T>();
        for (const item of olderList ?? []) {
          if (item?.id) map.set(item.id, item);
        }
        for (const item of newerList) {
          if (item?.id) map.set(item.id, item);
        }
        return map.size > 0 ? [...map.values()] : undefined;
      }
      // Strictly newer side explicitly holds an array (including empty/filtered after delete): respect it
      return newerList.length > 0 ? [...newerList] : undefined;
    };

    const chosenMessagesRaw = isAutonomous
      ? remoteSession.messages.length >= existing.messages.length || remoteIsNewer
        ? remoteSession.messages
        : existing.messages
      : remoteIsNewer
        ? remoteSession.messages.length > 0 || existing.messages.length === 0
          ? remoteSession.messages
          : existing.messages
        : existing.messages;

    const alternateMessages = chosenMessagesRaw === remoteSession.messages ? existing.messages : remoteSession.messages;
    const altById = new Map(alternateMessages.map((m) => [m.id, m]));
    const chosenMessages = chosenMessagesRaw.map((m) => {
      const alt = altById.get(m.id);
      if (!alt) return m;
      const mergedImages = mergeAssetsSafe(m.images, alt.images, false);
      const mergedAttached = mergeAssetsSafe(m.attachedDocuments, alt.attachedDocuments, true);
      const mergedGenDocs = mergeAssetsSafe(m.generatedDocuments, alt.generatedDocuments, false);
      if (!mergedImages && !mergedAttached && !mergedGenDocs) return m;
      return {
        ...m,
        ...(mergedImages ? { images: mergedImages } : {}),
        ...(mergedAttached ? { attachedDocuments: mergedAttached } : {}),
        ...(mergedGenDocs ? { generatedDocuments: mergedGenDocs } : {}),
      };
    });

    const mergedSessionDocs = mergeAssetsSafe(
      remoteIsNewer ? remoteSession.attachedDocuments : existing.attachedDocuments,
      remoteIsNewer ? existing.attachedDocuments : remoteSession.attachedDocuments,
      true
    );
    const mergedSessionGenDocs = mergeAssetsSafe(
      remoteIsNewer ? remoteSession.generatedDocuments : existing.generatedDocuments,
      remoteIsNewer ? existing.generatedDocuments : remoteSession.generatedDocuments,
      true
    );
    const mergedSessionGenImages = mergeAssetsSafe(
      remoteIsNewer ? remoteSession.generatedImages : existing.generatedImages,
      remoteIsNewer ? existing.generatedImages : remoteSession.generatedImages,
      true
    );
    const mergedArtifacts = mergeAssetsSafe(
      remoteIsNewer ? remoteSession.artifacts : existing.artifacts,
      remoteIsNewer ? existing.artifacts : remoteSession.artifacts,
      false
    );

    const existingCreatedMs = Date.parse(existing.createdAt) || Date.now();
    const remoteCreatedMs = Date.parse(remoteSession.createdAt) || Date.now();

    byId.set(rec.id, {
      ...existing,
      ...remoteSession,
      title: remoteIsNewer || isAutonomous ? remoteSession.title : existing.title,
      messages: chosenMessages,
      ...(mergedSessionDocs ? { attachedDocuments: mergedSessionDocs } : {}),
      ...(mergedSessionGenDocs ? { generatedDocuments: mergedSessionGenDocs } : {}),
      ...(mergedSessionGenImages ? { generatedImages: mergedSessionGenImages } : {}),
      ...(mergedArtifacts ? { artifacts: mergedArtifacts } : {}),
      pinned: remoteIsNewer ? remoteSession.pinned : existing.pinned,
      projectId: remoteIsNewer ? remoteSession.projectId : existing.projectId,
      createdAt:
        existingCreatedMs <= remoteCreatedMs ? existing.createdAt : remoteSession.createdAt,
      updatedAt: remoteMs >= localMs ? remoteSession.updatedAt : existing.updatedAt,
    });
    if (rec.linkedTaskId) taskIdToConvId.set(rec.linkedTaskId, rec.id);
  }

  return [...byId.values()].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
  });
}
