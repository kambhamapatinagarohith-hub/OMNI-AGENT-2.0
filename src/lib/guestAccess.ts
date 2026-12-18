import type { PersistedConversationMessage, PersistedConversationRecord } from './acprs.ts';
import type { ChatImageAttachment } from '../types/chat.ts';
import {
  isUniversalDocumentFormat,
  type DocumentCategory,
  type GeneratedDocumentRecord,
} from './documentEngineShared.ts';

export const GUEST_TENANT_ID = 'guest_sandbox';

export const GUEST_LANDING_DESCRIPTION =
  'Explore OMNI AGENT 2.0 public overview. Register for free or log in to unlock AI Chat, Document Studio, Image Studio, and Automation.';

export type OmniCapability =
  | 'public_welcome'
  | 'public_overview'
  | 'public_about'
  | 'auth_entry'
  | 'ai_chat'
  | 'document_studio'
  | 'image_studio'
  | 'my_creations'
  | 'automation'
  | 'multi_agent'
  | 'erp_specialist'
  | 'omnimath'
  | 'itsm'
  | 'analytics'
  | 'file_operations'
  | 'personal_workspace'
  | 'account_settings'
  | 'admin';

export const GUEST_PUBLIC_CAPABILITIES: ReadonlySet<string> = new Set<OmniCapability>([
  'public_welcome',
  'public_overview',
  'public_about',
  'auth_entry',
]);

export interface CapabilitySubject {
  role?: string | null;
  identityClass?: string | null;
}

export function isGuestRole(user?: CapabilitySubject | null): boolean {
  if (!user) return false;
  return user.role === 'guest' || user.identityClass === 'guest';
}

/**
 * Centralized default-deny authorization policy:
 * Guests can ONLY access explicitly designated public capabilities.
 * Any current or newly introduced capability defaults to restricted for guests.
 */
export function canAccessCapability(
  user: CapabilitySubject | null | undefined,
  capability: OmniCapability | (string & {})
): boolean {
  if (GUEST_PUBLIC_CAPABILITIES.has(capability)) {
    return true;
  }
  if (!user || isGuestRole(user)) {
    return false;
  }
  if (capability === 'admin') {
    return user.role === 'admin' || user.identityClass === 'super_admin';
  }
  return true;
}

export const GUEST_ACCESS_RESTRICTED_COPY = {
  heading: 'UNLOCK THE COMPLETE OMNI EXPERIENCE',
  message:
    "You're currently exploring OMNI as a guest. Register for free or log in to unlock AI Chat, Document Studio, Automation, and all available productivity capabilities.",
  registerAction: 'REGISTER FOR FREE',
  loginAction: 'LOGIN TO OMNI',
} as const;

export type GuestConversionTrigger =
  | 'general'
  | 'autonomous'
  | 'save_conversations'
  | 'limit_reached'
  | 'account_settings'
  | 'studios'
  | 'ai_chat'
  | 'document_studio'
  | 'image_studio'
  | 'my_creations'
  | 'file_operations';

export type GuestConversionReason = GuestConversionTrigger;

const STANDARD_GUEST_PROMPT = {
  title: GUEST_ACCESS_RESTRICTED_COPY.heading,
  message: GUEST_ACCESS_RESTRICTED_COPY.message,
  ctaLabel: GUEST_ACCESS_RESTRICTED_COPY.registerAction,
};

export const GUEST_CONVERSION_PROMPTS: Record<
  GuestConversionTrigger,
  { title: string; message: string; ctaLabel: string }
> = {
  general: { ...STANDARD_GUEST_PROMPT },
  autonomous: { ...STANDARD_GUEST_PROMPT },
  save_conversations: { ...STANDARD_GUEST_PROMPT },
  limit_reached: { ...STANDARD_GUEST_PROMPT },
  account_settings: { ...STANDARD_GUEST_PROMPT },
  studios: { ...STANDARD_GUEST_PROMPT },
  ai_chat: { ...STANDARD_GUEST_PROMPT },
  document_studio: { ...STANDARD_GUEST_PROMPT },
  image_studio: { ...STANDARD_GUEST_PROMPT },
  my_creations: { ...STANDARD_GUEST_PROMPT },
  file_operations: { ...STANDARD_GUEST_PROMPT },
};

export const GUEST_TRANSFER_COPY = {
  question: 'Would you like to transfer your guest conversation history to your new OMNI account?',
  yesLabel: 'YES, TRANSFER MY CONVERSATIONS.',
  noLabel: 'NO, START FRESH.',
  consentHelper:
    'Only conversations you select from this guest session will move to your new account. Nothing transfers unless you choose YES.',
} as const;

export interface GuestAccessConfig {
  maxMessagesPerSession: number;
  maxConversationsPerSession: number;
  maxMessagesPerConversation: number;
  maxTokenQuotaPerSession: number;
  idleTimeoutMs: number;
  absoluteTtlMs: number;
  accessTokenTtlMs: number;
  maxConcurrentSessionsPerIp: number;
  warningRemainingThreshold: number;
}

function readPositiveIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = typeof process !== 'undefined' ? process.env?.[name] : undefined;
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

export function resolveGuestAccessConfig(overrides?: Partial<GuestAccessConfig>): GuestAccessConfig {
  const base: GuestAccessConfig = {
    maxMessagesPerSession: readPositiveIntEnv('OMNI_GUEST_MAX_MESSAGES', 12, 1, 200),
    maxConversationsPerSession: readPositiveIntEnv('OMNI_GUEST_MAX_CONVERSATIONS', 4, 1, 20),
    maxMessagesPerConversation: readPositiveIntEnv('OMNI_GUEST_MAX_MSGS_PER_CONV', 40, 2, 200),
    maxTokenQuotaPerSession: readPositiveIntEnv('OMNI_GUEST_MAX_TOKENS', 45_000, 1_000, 500_000),
    idleTimeoutMs: readPositiveIntEnv('OMNI_GUEST_IDLE_TIMEOUT_MS', 30 * 60 * 1000, 1_000, 24 * 60 * 60 * 1000),
    absoluteTtlMs: readPositiveIntEnv('OMNI_GUEST_ABSOLUTE_TTL_MS', 4 * 60 * 60 * 1000, 5_000, 7 * 24 * 60 * 60 * 1000),
    accessTokenTtlMs: readPositiveIntEnv('OMNI_GUEST_ACCESS_TOKEN_TTL_MS', 20 * 60 * 1000, 5_000, 60 * 60 * 1000),
    maxConcurrentSessionsPerIp: readPositiveIntEnv('OMNI_GUEST_MAX_SESSIONS_PER_IP', 10, 1, 100),
    warningRemainingThreshold: readPositiveIntEnv('OMNI_GUEST_WARNING_THRESHOLD', 3, 1, 20),
  };
  return { ...base, ...overrides };
}

export interface GuestConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  images?: ChatImageAttachment[];
  generatedDocuments?: GeneratedDocumentRecord[];
  modelId?: string;
  roleLabel?: string;
  domainLabel?: string;
  specialistId?: string;
  specialistName?: string;
  latencyMs?: number;
}

export interface GuestConversationRecord {
  id: string;
  guestId: string;
  title: string;
  messages: GuestConversationMessage[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GuestSessionState {
  guestId: string;
  sessionId: string;
  familyId: string;
  pseudoEmail: string;
  displayName: string;
  role: 'guest';
  identityClass: 'guest';
  tenantId: typeof GUEST_TENANT_ID;
  issuedAt: string;
  expiresAt: string;
  idleExpiresAt: string;
  lastActivityAt: string;
  messageCount: number;
  tokensUsed: number;
  ipPrefix: string;
  userAgentHash?: string;
  refreshTokenSalt: string;
  refreshTokenHash: string;
  previousRefreshTokenSalt?: string;
  previousRefreshTokenHash?: string;
  previousRefreshGraceUntil?: string;
  retiredTokenHashes?: Array<{ salt: string; hash: string }>;
  convertedToUserId?: string;
  convertedAt?: string;
  transferredConversationIds: string[];
  conversations: GuestConversationRecord[];
}

export interface GuestUsageSummary {
  guestId: string;
  sessionId: string;
  messagesUsed: number;
  maxMessages: number;
  remainingMessages: number;
  tokensUsed: number;
  maxTokens: number;
  remainingTokens: number;
  conversationsCount: number;
  maxConversations: number;
  warningThresholdReached: boolean;
  limitReached: boolean;
  expiresAt: string;
  idleExpiresAt: string;
}

export function isGuestIdentityId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith('gst_');
}

export function isGuestPseudoEmail(email?: string | null): boolean {
  return typeof email === 'string' && /^guest_gst_[a-f0-9]+@guest\.omni\.local$/i.test(email.trim());
}

export function buildGuestPseudoEmail(guestId: string): string {
  return `guest_${guestId.toLowerCase()}@guest.omni.local`;
}

export function isGuestSessionExpired(
  session: Pick<GuestSessionState, 'expiresAt' | 'idleExpiresAt' | 'convertedAt'>,
  nowMs = Date.now()
): { expired: boolean; reason?: 'converted' | 'absolute_ttl' | 'idle_timeout' } {
  if (session.convertedAt) {
    return { expired: true, reason: 'converted' };
  }
  const absMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(absMs) || absMs <= nowMs) {
    return { expired: true, reason: 'absolute_ttl' };
  }
  const idleMs = Date.parse(session.idleExpiresAt);
  if (!Number.isFinite(idleMs) || idleMs <= nowMs) {
    return { expired: true, reason: 'idle_timeout' };
  }
  return { expired: false };
}

export function computeGuestUsageSummary(
  session: Pick<
    GuestSessionState,
    | 'guestId'
    | 'sessionId'
    | 'messageCount'
    | 'tokensUsed'
    | 'conversations'
    | 'expiresAt'
    | 'idleExpiresAt'
  >,
  config: GuestAccessConfig
): GuestUsageSummary {
  const messagesUsed = Math.max(0, Math.round(session.messageCount));
  const tokensUsed = Math.max(0, Math.round(session.tokensUsed));
  const remainingMessages = Math.max(0, config.maxMessagesPerSession - messagesUsed);
  const remainingTokens = Math.max(0, config.maxTokenQuotaPerSession - tokensUsed);
  const limitReached = remainingMessages <= 0 || remainingTokens <= 0;
  return {
    guestId: session.guestId,
    sessionId: session.sessionId,
    messagesUsed,
    maxMessages: config.maxMessagesPerSession,
    remainingMessages,
    tokensUsed,
    maxTokens: config.maxTokenQuotaPerSession,
    remainingTokens,
    conversationsCount: session.conversations.filter((c) => c.messages.length > 0).length,
    maxConversations: config.maxConversationsPerSession,
    warningThresholdReached:
      !limitReached && remainingMessages <= config.warningRemainingThreshold,
    limitReached,
    expiresAt: session.expiresAt,
    idleExpiresAt: session.idleExpiresAt,
  };
}

export function checkGuestUsageAllowance(
  session: GuestSessionState,
  config: GuestAccessConfig,
  opts?: { addMessages?: number; estimatedTokens?: number; nowMs?: number }
): {
  allowed: boolean;
  code?: 'GUEST_SESSION_EXPIRED' | 'GUEST_LIMIT_REACHED';
  reason?: string;
  usage: GuestUsageSummary;
} {
  const nowMs = opts?.nowMs ?? Date.now();
  const exp = isGuestSessionExpired(session, nowMs);
  const usage = computeGuestUsageSummary(session, config);
  if (exp.expired) {
    return {
      allowed: false,
      code: 'GUEST_SESSION_EXPIRED',
      reason:
        exp.reason === 'idle_timeout'
          ? 'Your guest session expired due to inactivity. Continue as Guest again or register for free.'
          : 'Your guest preview session has ended. Register for free to unlock your complete AI experience.',
      usage,
    };
  }
  const addMessages = Math.max(0, opts?.addMessages ?? 1);
  if (session.messageCount + addMessages > config.maxMessagesPerSession) {
    return {
      allowed: false,
      code: 'GUEST_LIMIT_REACHED',
      reason: `Guest preview limit reached (${config.maxMessagesPerSession} messages). Enjoying OMNI? Register for free to unlock your complete AI experience.`,
      usage,
    };
  }
  if (session.tokensUsed >= config.maxTokenQuotaPerSession) {
    return {
      allowed: false,
      code: 'GUEST_LIMIT_REACHED',
      reason: 'Guest token allowance reached. Enjoying OMNI? Register for free to unlock your complete AI experience.',
      usage,
    };
  }
  return { allowed: true, usage };
}

function sanitizeGuestTitle(rawTitle: unknown, messages: GuestConversationMessage[]): string {
  if (typeof rawTitle === 'string' && rawTitle.trim() && rawTitle.trim() !== 'New Chat') {
    return rawTitle.trim().slice(0, 120);
  }
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!firstUser) return 'New Chat';
  const compact = firstUser.text.trim().replace(/\s+/g, ' ');
  return compact.length > 48 ? `${compact.slice(0, 45).trimEnd()}...` : compact;
}

function sanitizeGuestMessageImages(raw: unknown): ChatImageAttachment[] | undefined {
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
      ...(typeof img.revisedFromId === 'string' && img.revisedFromId.trim()
        ? { revisedFromId: img.revisedFromId.trim().slice(0, 80) }
        : {}),
      ...(typeof img.conversationId === 'string' && img.conversationId.trim()
        ? { conversationId: img.conversationId.trim().slice(0, 80) }
        : {}),
      createdAt:
        typeof img.createdAt === 'string' && Number.isFinite(Date.parse(img.createdAt))
          ? img.createdAt
          : new Date().toISOString(),
      ...(typeof img.updatedAt === 'string' && Number.isFinite(Date.parse(img.updatedAt))
        ? { updatedAt: img.updatedAt }
        : {}),
    });
    if (out.length >= 6) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeGuestGeneratedDocs(raw: unknown): GeneratedDocumentRecord[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: GeneratedDocumentRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<GeneratedDocumentRecord>;
    const id = typeof d.id === 'string' ? d.id.trim().slice(0, 80) : '';
    const fileName = typeof d.fileName === 'string' ? d.fileName.trim().slice(0, 140) : '';
    const downloadUrl = typeof d.downloadUrl === 'string' ? d.downloadUrl.trim().slice(0, 220) : '';
    const previewUrl = typeof d.previewUrl === 'string' ? d.previewUrl.trim().slice(0, 220) : '';
    if (!id || !fileName || !isUniversalDocumentFormat(d.format) || !downloadUrl.startsWith('/api/documents/')) {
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
      previewUrl: previewUrl.startsWith('/api/documents/') ? previewUrl : `/api/documents/${id}/preview`,
      ...(typeof d.groupId === 'string' && d.groupId.trim() ? { groupId: d.groupId.trim().slice(0, 80) } : {}),
      ...(typeof d.version === 'number' && Number.isFinite(d.version) ? { version: d.version } : {}),
      ...(typeof d.variantLabel === 'string' && d.variantLabel.trim() ? { variantLabel: d.variantLabel.trim().slice(0, 60) } : {}),
      createdAt:
        typeof d.createdAt === 'string' && Number.isFinite(Date.parse(d.createdAt))
          ? d.createdAt
          : new Date().toISOString(),
    });
    if (out.length >= 10) break;
  }
  return out.length > 0 ? out : undefined;
}

export function sanitizeGuestMessages(
  rawMessages: unknown,
  maxMessages = 40
): GuestConversationMessage[] {
  if (!Array.isArray(rawMessages)) return [];
  const out: GuestConversationMessage[] = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Partial<GuestConversationMessage> & { isError?: boolean };
    if (m.isError) continue;
    const role = m.role === 'user' || m.role === 'assistant' ? m.role : null;
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    const images = sanitizeGuestMessageImages(m.images);
    const generatedDocuments = sanitizeGuestGeneratedDocs(m.generatedDocuments);
    if (!role || (!text && !images && !generatedDocuments)) continue;
    const createdAt =
      typeof m.createdAt === 'string' && Number.isFinite(Date.parse(m.createdAt))
        ? m.createdAt
        : new Date().toISOString();
    out.push({
      id: typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 80) : `gmsg_${out.length + 1}`,
      role,
      text: text.slice(0, 16_000),
      createdAt,
      ...(images ? { images } : {}),
      ...(generatedDocuments ? { generatedDocuments } : {}),
      ...(typeof m.modelId === 'string' ? { modelId: m.modelId.slice(0, 64) } : {}),
      ...(typeof m.roleLabel === 'string' ? { roleLabel: m.roleLabel.slice(0, 80) } : {}),
      ...(typeof m.domainLabel === 'string' ? { domainLabel: m.domainLabel.slice(0, 80) } : {}),
      ...(typeof m.specialistId === 'string' ? { specialistId: m.specialistId.slice(0, 64) } : {}),
      ...(typeof m.specialistName === 'string' ? { specialistName: m.specialistName.slice(0, 80) } : {}),
      ...(typeof m.latencyMs === 'number' && Number.isFinite(m.latencyMs)
        ? { latencyMs: Math.max(0, Math.round(m.latencyMs)) }
        : {}),
    });
  }
  return out
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-maxMessages);
}

export function upsertGuestConversationRecord(params: {
  session: GuestSessionState;
  conversationId: string;
  raw: {
    title?: unknown;
    messages?: unknown;
    pinned?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
  };
  config: GuestAccessConfig;
  nowMs?: number;
}):
  | { ok: true; record: GuestConversationRecord }
  | { ok: false; status: 400 | 403; error: string; code: string } {
  const cleanId = params.conversationId.trim().slice(0, 80);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'Conversation ID is required.', code: 'INVALID_CONVERSATION_ID' };
  }
  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  const messages = sanitizeGuestMessages(
    params.raw.messages,
    params.config.maxMessagesPerConversation
  );
  if (messages.length === 0) {
    return { ok: false, status: 400, error: 'Guest conversation has no messages.', code: 'EMPTY_CONVERSATION' };
  }

  const existingIdx = params.session.conversations.findIndex((c) => c.id === cleanId);
  if (
    existingIdx < 0 &&
    params.session.conversations.length >= params.config.maxConversationsPerSession
  ) {
    return {
      ok: false,
      status: 403,
      error: `Guest preview supports up to ${params.config.maxConversationsPerSession} temporary conversations. Register for free to save unlimited conversations.`,
      code: 'GUEST_CONVERSATION_LIMIT',
    };
  }

  const existing = existingIdx >= 0 ? params.session.conversations[existingIdx] : null;
  const createdAt =
    existing?.createdAt ??
    (typeof params.raw.createdAt === 'string' && Number.isFinite(Date.parse(params.raw.createdAt))
      ? params.raw.createdAt
      : nowIso);
  const updatedAt =
    typeof params.raw.updatedAt === 'string' && Number.isFinite(Date.parse(params.raw.updatedAt))
      ? params.raw.updatedAt
      : nowIso;

  const record: GuestConversationRecord = {
    id: cleanId,
    guestId: params.session.guestId,
    title: sanitizeGuestTitle(params.raw.title, messages),
    messages,
    pinned: Boolean(params.raw.pinned),
    createdAt,
    updatedAt,
  };

  if (existingIdx >= 0) {
    params.session.conversations[existingIdx] = record;
  } else {
    params.session.conversations.unshift(record);
  }
  return { ok: true, record };
}

export type GuestConversionDecision = 'transfer' | 'fresh';

export interface GuestConversionPayload {
  guestToken: string;
  decision: GuestConversionDecision;
  consent: boolean;
  conversationIds?: string[];
}

export interface GuestTransferPreparationResult {
  action: 'transferred' | 'fresh';
  recordsToPersist: PersistedConversationRecord[];
  transferredGuestConversationIds: string[];
  skippedDuplicateCount: number;
}

export function prepareGuestConversationTransfer(params: {
  session: GuestSessionState;
  decision: GuestConversionDecision;
  consent: boolean;
  conversationIds?: string[];
  targetUserId: string;
  targetEmail: string;
  targetTenantId: string;
  existingUserConversationIdempotencyKeys?: ReadonlySet<string>;
  nowMs?: number;
}):
  | { ok: true; result: GuestTransferPreparationResult }
  | { ok: false; status: 400 | 403 | 409; code: string; error: string } {
  if (params.session.convertedAt) {
    return {
      ok: false,
      status: 409,
      code: 'GUEST_ALREADY_CONVERTED',
      error: 'This guest session has already been converted and closed.',
    };
  }

  if (params.decision === 'fresh') {
    return {
      ok: true,
      result: {
        action: 'fresh',
        recordsToPersist: [],
        transferredGuestConversationIds: [],
        skippedDuplicateCount: 0,
      },
    };
  }

  if (params.decision !== 'transfer' || params.consent !== true) {
    return {
      ok: false,
      status: 400,
      code: 'EXPLICIT_CONSENT_REQUIRED',
      error: 'Explicit user consent is required before transferring guest conversations.',
    };
  }

  const eligible = params.session.conversations.filter(
    (c) => c.guestId === params.session.guestId && c.messages.length > 0
  );
  const requestedSet = Array.isArray(params.conversationIds)
    ? new Set(
        params.conversationIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      )
    : null;

  const selected = requestedSet
    ? eligible.filter((c) => requestedSet.has(c.id))
    : eligible;

  const alreadyTransferred = new Set(params.session.transferredConversationIds);
  const existingKeys = params.existingUserConversationIdempotencyKeys ?? new Set<string>();

  const recordsToPersist: PersistedConversationRecord[] = [];
  const transferredGuestConversationIds: string[] = [];
  let skippedDuplicateCount = 0;

  for (const conv of selected) {
    const idempotencyKey = `guest_transfer:${params.session.guestId}:${conv.id}`;
    if (alreadyTransferred.has(conv.id) || existingKeys.has(idempotencyKey)) {
      skippedDuplicateCount += 1;
      continue;
    }

    const orderedMessages: PersistedConversationMessage[] = [...conv.messages]
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        createdAt: m.createdAt,
        ...(m.images && m.images.length > 0 ? { images: m.images } : {}),
        ...(m.generatedDocuments && m.generatedDocuments.length > 0
          ? { generatedDocuments: m.generatedDocuments }
          : {}),
        ...(m.modelId ? { modelId: m.modelId } : {}),
        ...(m.roleLabel ? { roleLabel: m.roleLabel } : {}),
        ...(m.domainLabel ? { domainLabel: m.domainLabel } : {}),
        ...(m.specialistId ? { specialistId: m.specialistId } : {}),
        ...(m.specialistName ? { specialistName: m.specialistName } : {}),
        ...(typeof m.latencyMs === 'number' ? { latencyMs: m.latencyMs } : {}),
      }));

    recordsToPersist.push({
      id: `conv_${params.session.guestId}_${conv.id}`.slice(0, 80),
      ownerId: params.targetUserId,
      ownerEmail: params.targetEmail.trim().toLowerCase(),
      tenantId: params.targetTenantId,
      title: conv.title,
      messages: orderedMessages,
      pinned: conv.pinned,
      projectId: null,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      conversationType: 'standard',
      executionState: 'idle',
      agentActivities: [],
      artifacts: [],
      idempotencyKey,
      totalMessageCount: orderedMessages.length,
    });
    transferredGuestConversationIds.push(conv.id);
  }

  return {
    ok: true,
    result: {
      action: 'transferred',
      recordsToPersist,
      transferredGuestConversationIds,
      skippedDuplicateCount,
    },
  };
}
