import type {
  AgentPerformanceStat,
  AuditLogEntry,
  AutonomousTask,
  GeneratedOutputArtifact,
  MemoryEntry,
  NotificationItem,
  SpecializedAgentProfile,
  ToolUsageStat,
} from './autonomous';
import type { BackgroundWorkerStatus } from './backgroundWorker';
import type { AttachedDocument } from './documents';
import type { NoteItem } from './notes';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from '../types/chat';
import type {
  DocumentCategory,
  DocumentPreviewPayload,
  GeneratedDocumentRecord,
  StructuredDocumentSpec,
  UniversalDocumentFormat,
} from './documentEngineShared';
import type {
  AssetSourceStudio,
  BulkDeleteCreationsResult,
  CreationDeleteItemInput,
  CreationDeleteResult,
  CreationKind,
  CreationRenameResult,
  CreationsDateFilter,
  CreationsFilterCategory,
  CreationsListResponse,
  CreationsSortMode,
  PersistCreationResult,
  UnifiedCreationRecord,
} from './creationsShared';
import type {
  CloudCreationExportBundle,
  CloudRestoreRequestPayload,
} from './creationsCloudSyncShared';
import type { ScheduleFrequency, ScheduledAutomation } from './scheduler';
import type { EnterprisePermission, EnterpriseRole } from './securityGuard';
import type {
  ActiveRoleContext,
  AuditIntegrityReport,
  CustomRoleDefinition,
  IdentityClass,
  RoleDelegationRecord,
  SanitizedSuperAdminIdentity,
  SuperAdminDuplicateReport,
  SuperAdminRemediationRecord,
} from './superAdminGovernance';
import type {
  AdminAnalyticsSummary,
  AdminUserRecord,
  UserAccountStatus,
} from './userAnalytics';
import type { UserThemePreference } from './themeEngine';
import type { UserPersonalityPreference } from './opmie';
import type { PersistedConversationRecord } from './acprs';
import type { ChatSession } from './sessions';
import type { ItmsTelemetrySnapshot } from './itms/types';
import type {
  GuestConversationRecord,
  GuestConversionDecision,
  GuestConversionReason,
  GuestUsageSummary,
} from './guestAccess';
import type {
  ActiveSessionRecord,
  FullUserProfileView,
  RegistrationHealthSnapshot,
  StorageHealthSnapshot,
} from './serverStore';
import {
  deleteConversationFromFirestore,
  signOutFirebaseIfActive,
  syncConversationToFirestore,
  syncProjectToFirestore,
  deleteProjectFromFirestore,
  syncAstroProfileToFirestore,
  deleteAstroProfileFromFirestore,
  updateFirestoreUserProfileFields,
} from './firebaseIdentity';
import type { ProjectItem } from './sessions';
import type { PersistedProjectRecord } from './projectPersistence';
import type {
  AstroBirthInput,
  AstroBirthProfile,
  AstroCalculationResponse,
  AstroComparisonResponse,
  AstroInterpretationFocus,
  AstroLanguageOption,
  AstroRouterTrace,
  AstroTraditionSpec,
} from './astro/types';
import {
  computeNextRefreshDelayMs,
  type SessionActivityState,
  type SessionDeviceInfo,
  type SessionDurationPreset,
  type SessionPolicySummary,
  type UserSessionPreference,
} from './sessionManager';

export interface ClientSessionInfo {
  sessionId?: string;
  expiresAt?: string;
  sessionExpiresAt?: string;
  idleExpiresAt?: string;
  durationPreset?: SessionDurationPreset;
  effectivePreset?: SessionDurationPreset;
  activityState?: SessionActivityState;
  clampedByPolicy?: boolean;
  clampReason?: string | null;
  lastReauthenticatedAt?: string;
  device?: SessionDeviceInfo;
  mfaRequiredByPolicy?: boolean;
}

export interface OperatorUser {
  id?: string;
  email: string;
  displayName: string;
  role: EnterpriseRole;
  identityClass?: IdentityClass;
  originalRole?: EnterpriseRole;
  isAssumingRole?: boolean;
  assumedRole?: EnterpriseRole | null;
  assumedCustomRoleId?: string | null;
  assumedCustomRoleName?: string | null;
  assumedScope?: string | null;
  assumedStartedAt?: string | null;
  activeDelegationId?: string | null;
  activeDelegationScope?: string | null;
  activeDelegationExpiresAt?: string | null;
  effectivePermissions?: EnterprisePermission[];
  status?: UserAccountStatus;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  createdAt?: string;
  actor?: string;
  themePreference?: UserThemePreference | null;
  personalityPreference?: UserPersonalityPreference | null;
  sessionPreference?: UserSessionPreference | null;
}

export interface GovernanceSnapshotResponse {
  generatedAt: string;
  protectedEmails: string[];
  superAdminIdentities: SanitizedSuperAdminIdentity[];
  duplicateReport: SuperAdminDuplicateReport;
  lastRemediationRecord: SuperAdminRemediationRecord | null;
  customRoles: CustomRoleDefinition[];
  delegations: RoleDelegationRecord[];
  eligibleVerifiedUsers: Array<{
    id: string;
    email: string;
    displayName: string;
    baseRole: EnterpriseRole;
    activeDelegationId: string | null;
    activeDelegationRole: string | null;
  }>;
  auditIntegrity: AuditIntegrityReport;
  delegatablePermissions: EnterprisePermission[];
}

export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaChallengeToken: string;
  expiresAt: string;
  email: string;
  displayName: string;
}

export type LoginOperatorResult = OperatorUser | MfaChallengeResponse;

export function isMfaChallengeResponse(
  result: LoginOperatorResult
): result is MfaChallengeResponse {
  return 'mfaRequired' in result && result.mfaRequired === true;
}

export interface MfaSetupResponse {
  secret: string;
  otpAuthUri: string;
  issuer: string;
  accountEmail: string;
}

export interface MfaVerifyResponse {
  enabled: true;
  enabledAt: string;
  recoveryCodes: string[];
}

export type UserProfileView = FullUserProfileView;

export interface ItmsTokensApiResponse extends ItmsTelemetrySnapshot {
  storageHealth?: StorageHealthSnapshot;
  requestId?: string;
}

export interface AuthStatusState {
  initialized: boolean;
  hasAdmin?: boolean;
  envPasscodeConfigured: boolean;
  emailDeliveryConfigured?: boolean;
  firebaseConfigured?: boolean;
  authenticated: boolean;
  hasRefreshCookie?: boolean;
  session?: ClientSessionInfo | null;
  sessionPreference?: UserSessionPreference | null;
  sessionPolicy?: SessionPolicySummary | null;
  guestUsage?: GuestUsageSummary | null;
  user: OperatorUser | null;
}

export interface GuestConversionPayload {
  guestToken?: string;
  decision: GuestConversionDecision;
  consent: boolean;
  conversationIds?: string[];
}

export interface GuestConversionApiResult {
  ok: true;
  action: 'transferred' | 'fresh' | 'no_guest_session';
  transferredCount: number;
  skippedDuplicateCount: number;
  transferredConversations: PersistedConversationRecord[];
  revokedGuestSessionId?: string;
}

export class GuestRestrictedError extends Error {
  readonly status = 403;
  readonly code = 'GUEST_RESTRICTED';
  readonly requiresRegistration = true;
  readonly conversionReason: GuestConversionReason;
  readonly guestUsage?: GuestUsageSummary;
  constructor(
    message: string,
    conversionReason: GuestConversionReason = 'general',
    guestUsage?: GuestUsageSummary
  ) {
    super(message);
    this.name = 'GuestRestrictedError';
    this.conversionReason = conversionReason;
    this.guestUsage = guestUsage;
  }
}

export class GuestLimitError extends Error {
  readonly status = 403;
  readonly code = 'GUEST_LIMIT_REACHED';
  readonly requiresRegistration = true;
  readonly conversionReason: GuestConversionReason = 'limit_reached';
  readonly guestUsage?: GuestUsageSummary;
  constructor(message: string, guestUsage?: GuestUsageSummary) {
    super(message);
    this.name = 'GuestLimitError';
    this.guestUsage = guestUsage;
  }
}

function throwIfGuestRestricted(
  status: number,
  payload: {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
    guestUsage?: GuestUsageSummary | null;
  } | null | undefined,
  fallbackReason: GuestConversionReason = 'general'
): void {
  if (
    status === 403 &&
    payload &&
    (payload.code === 'GUEST_RESTRICTED' ||
      payload.code === 'GUEST_LIMIT_REACHED' ||
      payload.requiresRegistration === true)
  ) {
    throw new GuestRestrictedError(
      payload.error ||
        "You're currently exploring OMNI as a guest. Register for free or log in to unlock AI Chat, Document Studio, Automation, and all available productivity capabilities.",
      payload.conversionReason ?? fallbackReason,
      payload.guestUsage ?? undefined
    );
  }
}

export class ReauthRequiredError extends Error {
  readonly status = 403;
  readonly code = 'REAUTH_REQUIRED';
  readonly reauthWindowMinutes: number;
  constructor(message: string, reauthWindowMinutes = 15) {
    super(message);
    this.name = 'ReauthRequiredError';
    this.reauthWindowMinutes = reauthWindowMinutes;
  }
}

export interface SignupResponse {
  requiresVerification: boolean;
  persistenceVerified: boolean;
  checksumSha256?: string;
  persistedAt?: string;
  idempotentReplay?: boolean;
  user: {
    id: string;
    email: string;
    displayName: string;
    status: UserAccountStatus;
    emailVerified: boolean;
    createdAt: string;
  };
  expiresAt: string;
  ttlMinutes: number;
  deliveryMode: 'email' | 'preview';
  deliveryMessage: string;
  previewVerificationCode?: string;
}

export interface AdminRegistrationHealthResponse extends RegistrationHealthSnapshot {
  firebaseConfigured: boolean;
  firebaseProjectId: string | null;
}

export interface AdminReconcileIdentitiesResponse {
  ok: true;
  repairedProfiles: number;
  purgedVerificationTokens: number;
  purgedResetTokens: number;
  reconciledAdminProfiles: number;
  snapshot: AdminRegistrationHealthResponse;
}

export interface ResendVerificationResponse {
  ok: boolean;
  expiresAt: string;
  ttlMinutes: number;
  deliveryMode: 'email' | 'preview';
  deliveryMessage: string;
  previewVerificationCode?: string;
}

export interface PasswordRecoveryResponse {
  ok: boolean;
  message: string;
  deliveryMode: 'email' | 'preview';
  expiresAt?: string;
  ttlMinutes: number;
  previewResetCode?: string;
}

export interface AdminAnalyticsResponse {
  summary: AdminAnalyticsSummary;
  users: AdminUserRecord[];
  totalUnfilteredUsers: number;
  activeSessionsCount: number;
  emailDeliveryConfigured: boolean;
  encryptionAtRestEnabled: boolean;
}

export type LoginFailureCode =
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_UNVERIFIED'
  | 'ACCOUNT_SUSPENDED'
  | 'SUPER_ADMIN_LOGIN_REQUIRED'
  | 'SUPER_ADMIN_EMAIL_RESERVED'
  | 'NOT_SUPER_ADMIN';

export class LoginFailureError extends Error {
  readonly code?: LoginFailureCode;
  readonly status: number;
  readonly redirectTo?: string;
  constructor(
    message: string,
    status: number,
    code?: LoginFailureCode,
    redirectTo?: string
  ) {
    super(message);
    this.name = 'LoginFailureError';
    this.status = status;
    this.code = code;
    this.redirectTo = redirectTo;
  }
}

export interface DashboardSnapshot {
  tasks: AutonomousTask[];
  schedules: ScheduledAutomation[];
  notifications: NotificationItem[];
  metrics: {
    counts: {
      total: number;
      active: number;
      pending: number;
      scheduled: number;
      awaitingApproval: number;
      completed: number;
      failed: number;
    };
    toolUsage: ToolUsageStat[];
    agentPerformance: AgentPerformanceStat[];
  };
  agents: SpecializedAgentProfile[];
  memories: MemoryEntry[];
  auditLogs: AuditLogEntry[];
  workerStatus?: BackgroundWorkerStatus;
}

export class AuthRequiredError extends Error {
  readonly status = 401;
  constructor(message = 'Operator sign-in required.') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

export type AuthChangeKind = 'login' | 'refresh' | 'logout' | 'updated';

const SESSION_SYNC_CHANNEL = 'omniagent_session_sync';
const MAX_REFRESH_RETRIES = 3;
const HEARTBEAT_INTERVAL_MS = 4 * 60 * 1000;
const INTERACTION_THROTTLE_MS = 15 * 1000;
const ACTIVE_HEARTBEAT_WINDOW_MS = 6 * 60 * 1000;
const VISIBILITY_REFRESH_THRESHOLD_MS = 3 * 60 * 1000;
const TAB_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2, 12)}`;

// Held strictly in JS memory (never written to localStorage or sessionStorage)
let inMemorySessionToken: string | null = null;
let inMemoryTokenExpiryMs = 0;
let inMemoryUser: OperatorUser | null = null;
let inMemorySessionInfo: ClientSessionInfo | null = null;
let inMemorySessionPreference: UserSessionPreference | null = null;
let inMemorySessionPolicy: SessionPolicySummary | null = null;
let inMemoryGuestUsage: GuestUsageSummary | null = null;

let inFlightRefreshPromise: Promise<boolean> | null = null;
let consecutiveRefreshFailures = 0;
let lastUserInteractionMs = Date.now();
let proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatIntervalId: ReturnType<typeof setInterval> | null = null;
let activeEngineRefCount = 0;
let engineDetachListeners: (() => void) | null = null;
let sessionBroadcastChannel: BroadcastChannel | null = null;

const authListeners = new Set<(kind: AuthChangeKind) => void>();

export function subscribeAuthChange(listener: (kind: AuthChangeKind) => void): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

function notifyAuthChange(kind: AuthChangeKind = 'updated'): void {
  for (const listener of authListeners) {
    listener(kind);
  }
}

function broadcastSessionSignal(type: 'login' | 'logout' | 'session_updated'): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    if (!sessionBroadcastChannel) {
      sessionBroadcastChannel = new BroadcastChannel(SESSION_SYNC_CHANNEL);
    }
    // Security rule: NEVER send access/refresh tokens over BroadcastChannel.
    sessionBroadcastChannel.postMessage({ type, senderId: TAB_INSTANCE_ID, at: Date.now() });
  } catch {
    // Ignore restricted/unsupported BroadcastChannel environments
  }
}

function clearProactiveRefreshTimer(): void {
  if (proactiveRefreshTimer !== null) {
    clearTimeout(proactiveRefreshTimer);
    proactiveRefreshTimer = null;
  }
}

function scheduleProactiveRefresh(overrideDelayMs?: number): void {
  clearProactiveRefreshTimer();
  if (typeof window === 'undefined' || activeEngineRefCount <= 0) return;
  if (!inMemorySessionToken || !inMemoryTokenExpiryMs) return;

  const delayMs =
    typeof overrideDelayMs === 'number'
      ? Math.max(5_000, overrideDelayMs)
      : computeNextRefreshDelayMs({
          accessExpiresAtMs: inMemoryTokenExpiryMs,
          nowMs: Date.now(),
          consecutiveFailures: consecutiveRefreshFailures,
        });
  if (!Number.isFinite(delayMs)) return;

  proactiveRefreshTimer = setTimeout(() => {
    proactiveRefreshTimer = null;
    if (!inMemorySessionToken || activeEngineRefCount <= 0) return;
    const recentlyActive = Date.now() - lastUserInteractionMs < ACTIVE_HEARTBEAT_WINDOW_MS;
    void refreshSessionToken({ activeInteraction: recentlyActive, reason: 'proactive' });
  }, delayMs);
}

export function markSessionActivity(): void {
  const now = Date.now();
  if (now - lastUserInteractionMs >= INTERACTION_THROTTLE_MS) {
    lastUserInteractionMs = now;
  }
}

export function hasInMemoryAuthToken(): boolean {
  return Boolean(inMemorySessionToken && Date.now() < inMemoryTokenExpiryMs - 10_000);
}

export function getInMemoryUser(): OperatorUser | null {
  return hasInMemoryAuthToken() ? inMemoryUser : null;
}

export function getInMemorySessionInfo(): ClientSessionInfo | null {
  return inMemorySessionInfo;
}

export function getInMemorySessionPreference(): UserSessionPreference | null {
  return inMemorySessionPreference;
}

export function getInMemorySessionPolicy(): SessionPolicySummary | null {
  return inMemorySessionPolicy;
}

export function getInMemoryGuestUsage(): GuestUsageSummary | null {
  return inMemoryGuestUsage;
}

export function setInMemoryGuestUsage(usage: GuestUsageSummary | null): void {
  inMemoryGuestUsage = usage;
}

interface SessionResponseFields {
  token?: string;
  expiresAt?: string;
  sessionId?: string;
  sessionExpiresAt?: string;
  idleExpiresAt?: string;
  durationPreset?: SessionDurationPreset;
  effectivePreset?: SessionDurationPreset;
  activityState?: SessionActivityState;
  clampedByPolicy?: boolean;
  clampReason?: string | null;
  lastReauthenticatedAt?: string;
  device?: SessionDeviceInfo;
  mfaRequiredByPolicy?: boolean;
  sessionPreference?: UserSessionPreference | null;
  sessionPolicy?: SessionPolicySummary | null;
  themePreference?: UserThemePreference | null;
  personalityPreference?: UserPersonalityPreference | null;
  userId?: string;
  email?: string;
  displayName?: string;
  role?: EnterpriseRole;
  identityClass?: IdentityClass;
  originalRole?: EnterpriseRole;
  isAssumingRole?: boolean;
  assumedRole?: EnterpriseRole | null;
  assumedCustomRoleId?: string | null;
  assumedCustomRoleName?: string | null;
  assumedScope?: string | null;
  assumedStartedAt?: string | null;
  activeDelegationId?: string | null;
  activeDelegationScope?: string | null;
  activeDelegationExpiresAt?: string | null;
  effectivePermissions?: EnterprisePermission[];
  status?: UserAccountStatus;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  createdAt?: string;
  actor?: string;
  guestUsage?: GuestUsageSummary | null;
  resumed?: boolean;
}

function setInMemorySession(
  data: {
    token: string;
    expiresAt: string;
    id?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    identityClass?: IdentityClass;
    originalRole?: EnterpriseRole;
    isAssumingRole?: boolean;
    assumedRole?: EnterpriseRole | null;
    assumedCustomRoleId?: string | null;
    assumedCustomRoleName?: string | null;
    assumedScope?: string | null;
    assumedStartedAt?: string | null;
    activeDelegationId?: string | null;
    activeDelegationScope?: string | null;
    activeDelegationExpiresAt?: string | null;
    effectivePermissions?: EnterprisePermission[];
    status?: UserAccountStatus;
    emailVerified?: boolean;
    mfaEnabled?: boolean;
    createdAt?: string;
    actor?: string;
    themePreference?: UserThemePreference | null;
    personalityPreference?: UserPersonalityPreference | null;
    sessionPreference?: UserSessionPreference | null;
    sessionPolicy?: SessionPolicySummary | null;
    session?: ClientSessionInfo | null;
  },
  opts?: {
    kind?: AuthChangeKind;
    notify?: boolean;
    broadcast?: 'login' | 'session_updated' | null;
  }
): void {
  const wasAuthed = Boolean(inMemorySessionToken);
  inMemorySessionToken = data.token;
  inMemoryTokenExpiryMs = Date.parse(data.expiresAt) || Date.now() + 20 * 60_000;
  inMemoryUser = {
    id: data.id,
    email: data.email,
    displayName: data.displayName,
    role: data.role,
    identityClass: data.identityClass ?? inMemoryUser?.identityClass ?? 'registered_user',
    originalRole: data.originalRole ?? data.role,
    isAssumingRole: Boolean(data.isAssumingRole),
    assumedRole: data.assumedRole ?? null,
    assumedCustomRoleId: data.assumedCustomRoleId ?? null,
    assumedCustomRoleName: data.assumedCustomRoleName ?? null,
    assumedScope: data.assumedScope ?? null,
    assumedStartedAt: data.assumedStartedAt ?? null,
    activeDelegationId: data.activeDelegationId ?? null,
    activeDelegationScope: data.activeDelegationScope ?? null,
    activeDelegationExpiresAt: data.activeDelegationExpiresAt ?? null,
    effectivePermissions: data.effectivePermissions,
    status: data.status ?? 'active',
    emailVerified: data.emailVerified !== false,
    mfaEnabled: data.mfaEnabled ?? inMemoryUser?.mfaEnabled,
    createdAt: data.createdAt,
    actor: data.actor,
    themePreference: data.themePreference ?? inMemoryUser?.themePreference,
    personalityPreference: data.personalityPreference ?? inMemoryUser?.personalityPreference,
    sessionPreference: data.sessionPreference ?? inMemorySessionPreference,
  };
  if (data.session) {
    inMemorySessionInfo = {
      ...data.session,
      expiresAt: data.expiresAt,
    };
  }
  if (data.sessionPreference) {
    inMemorySessionPreference = data.sessionPreference;
  }
  if (data.sessionPolicy) {
    inMemorySessionPolicy = data.sessionPolicy;
  }
  consecutiveRefreshFailures = 0;
  scheduleProactiveRefresh();
  if (opts?.broadcast) {
    broadcastSessionSignal(opts.broadcast);
  }
  if (opts?.notify !== false) {
    notifyAuthChange(opts?.kind ?? (wasAuthed ? 'updated' : 'login'));
  }
}

function clearInMemorySession(opts?: { notify?: boolean; broadcastLogout?: boolean }): void {
  const hadSession = Boolean(inMemorySessionToken || inMemoryUser);
  clearProactiveRefreshTimer();
  inMemorySessionToken = null;
  inMemoryTokenExpiryMs = 0;
  inMemoryUser = null;
  inMemorySessionInfo = null;
  inMemorySessionPreference = null;
  inMemoryGuestUsage = null;
  clearProtectedMediaCache();
  if (opts?.broadcastLogout) {
    broadcastSessionSignal('logout');
  }
  if (opts?.notify !== false && hadSession) {
    notifyAuthChange('logout');
  }
}

function applySessionPayload(
  data: SessionResponseFields,
  opts?: { kind?: AuthChangeKind; notify?: boolean; broadcast?: 'login' | 'session_updated' | null }
): OperatorUser {
  const user: OperatorUser = {
    id: data.userId,
    email: data.email || '',
    displayName: data.displayName || data.email || 'User',
    role: data.role || 'operator',
    identityClass: data.identityClass ?? 'registered_user',
    originalRole: data.originalRole ?? data.role ?? 'operator',
    isAssumingRole: Boolean(data.isAssumingRole),
    assumedRole: data.assumedRole ?? null,
    assumedCustomRoleId: data.assumedCustomRoleId ?? null,
    assumedCustomRoleName: data.assumedCustomRoleName ?? null,
    assumedScope: data.assumedScope ?? null,
    assumedStartedAt: data.assumedStartedAt ?? null,
    activeDelegationId: data.activeDelegationId ?? null,
    activeDelegationScope: data.activeDelegationScope ?? null,
    activeDelegationExpiresAt: data.activeDelegationExpiresAt ?? null,
    effectivePermissions: data.effectivePermissions,
    status: data.status ?? 'active',
    emailVerified: data.emailVerified !== false,
    mfaEnabled: data.mfaEnabled,
    createdAt: data.createdAt,
    actor: data.actor,
    themePreference: data.themePreference ?? null,
    personalityPreference: data.personalityPreference ?? null,
    sessionPreference: data.sessionPreference ?? null,
  };
  if (user.identityClass === 'guest' || user.role === 'guest') {
    inMemoryGuestUsage = data.guestUsage ?? inMemoryGuestUsage;
  } else {
    inMemoryGuestUsage = null;
  }
  setInMemorySession(
    {
      token: data.token || '',
      expiresAt: data.expiresAt || new Date(Date.now() + 20 * 60_000).toISOString(),
      ...user,
      sessionPolicy: data.sessionPolicy ?? inMemorySessionPolicy,
      session: {
        sessionId: data.sessionId,
        expiresAt: data.expiresAt,
        sessionExpiresAt: data.sessionExpiresAt,
        idleExpiresAt: data.idleExpiresAt,
        durationPreset: data.durationPreset,
        effectivePreset: data.effectivePreset,
        activityState: data.activityState ?? 'active',
        clampedByPolicy: Boolean(data.clampedByPolicy),
        clampReason: data.clampReason ?? null,
        lastReauthenticatedAt: data.lastReauthenticatedAt,
        device: data.device,
        mfaRequiredByPolicy: Boolean(data.mfaRequiredByPolicy),
      },
    },
    opts
  );
  return user;
}

export async function refreshSessionToken(opts?: {
  activeInteraction?: boolean;
  reason?: 'proactive' | 'reactive' | 'bootstrap' | 'visibility' | 'online' | 'manual' | 'sync';
}): Promise<boolean> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  const bypassCap =
    opts?.reason === 'bootstrap' ||
    opts?.reason === 'online' ||
    opts?.reason === 'manual' ||
    opts?.reason === 'sync';
  if (!bypassCap && consecutiveRefreshFailures >= MAX_REFRESH_RETRIES) {
    return false;
  }

  const run = async (): Promise<boolean> => {
    const activeInteraction =
      typeof opts?.activeInteraction === 'boolean'
        ? opts.activeInteraction
        : Date.now() - lastUserInteractionMs < ACTIVE_HEARTBEAT_WINDOW_MS;

    for (let raceAttempt = 0; raceAttempt < 2; raceAttempt++) {
      let res: Response;
      try {
        res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ activeInteraction }),
        });
      } catch {
        // Transient offline/network error — preserve state and back off boundedly
        consecutiveRefreshFailures += 1;
        if (consecutiveRefreshFailures < MAX_REFRESH_RETRIES && inMemorySessionToken) {
          const backoffMs = Math.min(120_000, 10_000 * 2 ** (consecutiveRefreshFailures - 1));
          scheduleProactiveRefresh(backoffMs);
        }
        return false;
      }

      if (res.status === 409 && raceAttempt === 0) {
        const errBody = (await res.json().catch(() => ({}))) as { code?: string };
        if (errBody.code === 'REFRESH_RACE_RETRY') {
          const jitterMs = 260 + Math.floor(Math.random() * 160);
          await new Promise((resolve) => setTimeout(resolve, jitterMs));
          continue;
        }
      }

      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as SessionResponseFields;
        if (data.token && data.email) {
          const wasAuthed = Boolean(inMemorySessionToken);
          applySessionPayload(data, {
            kind: wasAuthed ? 'refresh' : 'login',
            notify: opts?.reason !== 'bootstrap',
            broadcast: null,
          });
          return true;
        }
        return false;
      }

      if (res.status === 401 || res.status === 403) {
        consecutiveRefreshFailures = 0;
        clearInMemorySession({ notify: opts?.reason !== 'bootstrap' });
        return false;
      }

      // 429 or 5xx: transient server issue — bounded exponential backoff, never loop
      consecutiveRefreshFailures += 1;
      if (consecutiveRefreshFailures < MAX_REFRESH_RETRIES && inMemorySessionToken) {
        const retryAfterSec = Number(res.headers.get('Retry-After') || '0');
        const backoffMs =
          retryAfterSec > 0
            ? Math.min(120_000, retryAfterSec * 1000)
            : Math.min(120_000, 12_000 * 2 ** (consecutiveRefreshFailures - 1));
        scheduleProactiveRefresh(backoffMs);
      }
      return false;
    }

    return false;
  };

  inFlightRefreshPromise = run().finally(() => {
    inFlightRefreshPromise = null;
  });
  return inFlightRefreshPromise;
}

export async function sendSessionHeartbeat(activeInteraction = true): Promise<ActiveSessionRecord | null> {
  if (!hasInMemoryAuthToken()) return null;
  try {
    const res = await authenticatedFetch('/api/auth/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activeInteraction }),
      timeoutMs: 8_000,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { session?: ActiveSessionRecord };
    if (data.session) {
      inMemorySessionInfo = {
        ...inMemorySessionInfo,
        sessionId: data.session.sessionId,
        sessionExpiresAt: data.session.expiresAt,
        idleExpiresAt: data.session.idleExpiresAt,
        durationPreset: data.session.durationPreset,
        effectivePreset: data.session.effectivePreset,
        activityState: data.session.activityState ?? 'active',
        clampedByPolicy: data.session.clampedByPolicy,
        clampReason: data.session.clampReason,
        lastReauthenticatedAt: data.session.lastReauthenticatedAt,
        device: data.session.device,
      };
      return data.session;
    }
    return null;
  } catch {
    return null;
  }
}

export function startAdaptiveSessionEngine(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  activeEngineRefCount += 1;
  if (activeEngineRefCount === 1) {
    const onActivity = () => {
      markSessionActivity();
    };
    const passiveOpts: AddEventListenerOptions = { passive: true };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'focus'];
    for (const ev of events) {
      window.addEventListener(ev, onActivity, passiveOpts);
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      markSessionActivity();
      if (inMemorySessionToken && inMemoryTokenExpiryMs - Date.now() < VISIBILITY_REFRESH_THRESHOLD_MS) {
        void refreshSessionToken({ activeInteraction: true, reason: 'visibility' });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onOnline = () => {
      consecutiveRefreshFailures = 0;
      if (inMemorySessionToken && inMemoryTokenExpiryMs - Date.now() < VISIBILITY_REFRESH_THRESHOLD_MS + 60_000) {
        void refreshSessionToken({ activeInteraction: true, reason: 'online' });
      } else if (inMemorySessionToken) {
        scheduleProactiveRefresh();
      }
    };
    window.addEventListener('online', onOnline);

    heartbeatIntervalId = setInterval(() => {
      if (!hasInMemoryAuthToken()) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastUserInteractionMs < ACTIVE_HEARTBEAT_WINDOW_MS) {
        void sendSessionHeartbeat(true);
      }
    }, HEARTBEAT_INTERVAL_MS);

    let onChannelMessage: ((ev: MessageEvent) => void) | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        if (!sessionBroadcastChannel) {
          sessionBroadcastChannel = new BroadcastChannel(SESSION_SYNC_CHANNEL);
        }
        onChannelMessage = (ev: MessageEvent) => {
          const msg = ev.data as { type?: string; senderId?: string } | null;
          if (!msg || msg.senderId === TAB_INSTANCE_ID) return;
          if (msg.type === 'logout') {
            clearInMemorySession({ notify: true, broadcastLogout: false });
          } else if (msg.type === 'login' || msg.type === 'session_updated') {
            if (!hasInMemoryAuthToken() || msg.type === 'session_updated') {
              void refreshSessionToken({ activeInteraction: false, reason: 'sync' });
            }
          }
        };
        sessionBroadcastChannel.addEventListener('message', onChannelMessage);
      } catch {
        // Ignore unsupported BroadcastChannel
      }
    }

    if (inMemorySessionToken) {
      scheduleProactiveRefresh();
    }

    engineDetachListeners = () => {
      for (const ev of events) {
        window.removeEventListener(ev, onActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      if (heartbeatIntervalId !== null) {
        clearInterval(heartbeatIntervalId);
        heartbeatIntervalId = null;
      }
      clearProactiveRefreshTimer();
      if (sessionBroadcastChannel && onChannelMessage) {
        try {
          sessionBroadcastChannel.removeEventListener('message', onChannelMessage);
        } catch {
          // ignore
        }
      }
    };
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    activeEngineRefCount = Math.max(0, activeEngineRefCount - 1);
    if (activeEngineRefCount === 0 && engineDetachListeners) {
      engineDetachListeners();
      engineDetachListeners = null;
    }
  };
}

export async function fetchAuthStatus(opts?: { attemptRestore?: boolean }): Promise<AuthStatusState> {
  const attemptRestore = opts?.attemptRestore !== false;
  const headers: Record<string, string> = {};
  if (hasInMemoryAuthToken() && inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  }
  const res = await fetch('/api/auth/status', {
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Could not inspect authentication status.');
  }
  const data = (await res.json()) as AuthStatusState;
  if (data.sessionPolicy) {
    inMemorySessionPolicy = data.sessionPolicy;
  }

  if (data.authenticated && data.user) {
    if (data.session) {
      inMemorySessionInfo = data.session;
    }
    if (data.sessionPreference) {
      inMemorySessionPreference = data.sessionPreference;
    }
    if (data.guestUsage) {
      inMemoryGuestUsage = data.guestUsage;
    } else if (data.user.role !== 'guest' && data.user.identityClass !== 'guest') {
      inMemoryGuestUsage = null;
    }
    if (inMemorySessionToken) {
      scheduleProactiveRefresh();
    }
    return data;
  }

  // Automatic silent restore from HttpOnly refresh cookie (page reload / reopen / server restart)
  if (attemptRestore && data.hasRefreshCookie) {
    const restored = await refreshSessionToken({ activeInteraction: true, reason: 'bootstrap' });
    if (restored && inMemoryUser) {
      return {
        initialized: data.initialized,
        hasAdmin: data.hasAdmin,
        envPasscodeConfigured: data.envPasscodeConfigured,
        emailDeliveryConfigured: data.emailDeliveryConfigured,
        firebaseConfigured: data.firebaseConfigured,
        authenticated: true,
        hasRefreshCookie: true,
        session: inMemorySessionInfo,
        sessionPreference: inMemorySessionPreference,
        sessionPolicy: inMemorySessionPolicy ?? data.sessionPolicy,
        guestUsage: inMemoryGuestUsage,
        user: inMemoryUser,
      };
    }
  }

  if (!data.authenticated && inMemorySessionToken) {
    clearInMemorySession();
  }
  return data;
}

export async function setupInitialOperator(params: {
  email: string;
  password: string;
  displayName?: string;
  privacyConsent?: boolean;
  sessionDurationPreset?: SessionDurationPreset;
}): Promise<OperatorUser> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & { error?: string };
  if (!res.ok || !data.token || !data.email) {
    throw new Error(data.error || 'Could not initialize administrator account.');
  }
  return applySessionPayload(
    { ...data, role: data.role || 'admin' },
    { kind: 'login', broadcast: 'login' }
  );
}

export async function signupPublicUser(params: {
  fullName: string;
  email: string;
  password: string;
  privacyConsent: boolean;
  idempotencyKey?: string;
}): Promise<SignupResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }
  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SignupResponse> & {
    error?: string;
    code?: LoginFailureCode;
    redirectTo?: string;
  };
  if (!res.ok || !data.user || data.persistenceVerified === false) {
    if (data.code === 'SUPER_ADMIN_EMAIL_RESERVED' || data.code === 'SUPER_ADMIN_LOGIN_REQUIRED') {
      throw new LoginFailureError(
        data.error || 'This email address is reserved for administrative access.',
        res.status,
        data.code,
        data.redirectTo || 'super_admin_login'
      );
    }
    throw new Error(
      data.error ||
        'Registration could not be confirmed in the database. Please try again.'
    );
  }
  return {
    ...(data as SignupResponse),
    persistenceVerified: true,
  };
}

export async function continueAsGuest(): Promise<{
  user: OperatorUser;
  resumed: boolean;
  guestUsage: GuestUsageSummary | null;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (hasInMemoryAuthToken() && inMemorySessionToken) {
    headers.Authorization = `Bearer ${inMemorySessionToken}`;
  }
  const res = await fetch('/api/auth/guest', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    error?: string;
  };
  if (!res.ok || !data.token || !data.email) {
    throw new Error(data.error || 'Could not start guest preview session.');
  }
  // Never broadcast guest sessions across registered tabs
  const user = applySessionPayload(data, { kind: 'login', broadcast: null });
  return {
    user,
    resumed: Boolean(data.resumed),
    guestUsage: inMemoryGuestUsage,
  };
}

export async function fetchGuestConversations(): Promise<{
  conversations: GuestConversationRecord[];
  guestUsage: GuestUsageSummary | null;
}> {
  const res = await authenticatedFetch('/api/auth/guest/conversations', { timeoutMs: 8000 });
  const data = (await res.json().catch(() => ({}))) as {
    conversations?: GuestConversationRecord[];
    guestUsage?: GuestUsageSummary | null;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.conversations)) {
    throw new Error(data.error || 'Could not load guest conversation preview.');
  }
  if (data.guestUsage) {
    inMemoryGuestUsage = data.guestUsage;
  }
  return {
    conversations: data.conversations,
    guestUsage: data.guestUsage ?? inMemoryGuestUsage,
  };
}

export async function upsertGuestConversationApi(
  session: ChatSession
): Promise<{
  conversation: GuestConversationRecord;
  guestUsage: GuestUsageSummary | null;
}> {
  const res = await authenticatedFetch(
    `/api/auth/guest/conversations/${encodeURIComponent(session.id)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: session.title,
        messages: session.messages,
        pinned: session.pinned,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      }),
      timeoutMs: 8000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    conversation?: GuestConversationRecord;
    guestUsage?: GuestUsageSummary | null;
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (data.guestUsage) {
    inMemoryGuestUsage = data.guestUsage;
  }
  if (!res.ok || !data.conversation) {
    if (res.status === 403 && data.requiresRegistration) {
      throw new GuestRestrictedError(
        data.error || 'Register for free to save unlimited conversations.',
        data.conversionReason ?? 'save_conversations',
        data.guestUsage ?? undefined
      );
    }
    throw new Error(data.error || 'Could not update temporary guest conversation.');
  }
  return {
    conversation: data.conversation,
    guestUsage: data.guestUsage ?? inMemoryGuestUsage,
  };
}

export async function deleteGuestConversationApi(
  sessionId: string
): Promise<{ deleted: boolean; guestUsage: GuestUsageSummary | null }> {
  const res = await authenticatedFetch(
    `/api/auth/guest/conversations/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
      timeoutMs: 8000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    deleted?: boolean;
    guestUsage?: GuestUsageSummary | null;
    error?: string;
  };
  if (data.guestUsage) {
    inMemoryGuestUsage = data.guestUsage;
  }
  if (!res.ok) {
    throw new Error(data.error || 'Could not clear guest conversation.');
  }
  return {
    deleted: Boolean(data.deleted),
    guestUsage: data.guestUsage ?? inMemoryGuestUsage,
  };
}

export async function convertGuestSessionApi(
  payload: GuestConversionPayload
): Promise<GuestConversionApiResult> {
  const res = await authenticatedFetch('/api/auth/guest/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<GuestConversionApiResult> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not complete guest conversation conversion.');
  }
  if (Array.isArray(data.transferredConversations) && data.transferredConversations.length > 0) {
    for (const conv of data.transferredConversations) {
      void syncConversationToFirestore(conv as unknown as ChatSession).catch(() => {});
    }
  }
  return {
    ok: true,
    action: data.action ?? 'fresh',
    transferredCount: data.transferredCount ?? 0,
    skippedDuplicateCount: data.skippedDuplicateCount ?? 0,
    transferredConversations: data.transferredConversations ?? [],
    revokedGuestSessionId: data.revokedGuestSessionId,
  };
}

export async function exchangeFirebaseIdTokenForSession(params: {
  idToken: string;
  firestoreUserId?: string;
  sessionDurationPreset?: SessionDurationPreset;
  rememberMe?: boolean;
  intent?: 'login' | 'register' | 'super_admin_login';
  channel?: 'user' | 'super_admin';
  guestConversion?: GuestConversionPayload;
}): Promise<{
  user: OperatorUser;
  syncOutcome: 'registered' | 'reconciled' | 'login_synced';
  checksumSha256?: string;
  guestConversion?: GuestConversionApiResult;
}> {
  const EXCHANGE_TIMEOUT_MS = 20_000;
  const MAX_EXCHANGE_ATTEMPTS = 2;
  let res: Response | null = null;
  let lastFetchErr: unknown = null;

  for (let attempt = 1; attempt <= MAX_EXCHANGE_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXCHANGE_TIMEOUT_MS);
    try {
      res = await fetch('/api/auth/firebase-exchange', {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(params),
      });
      if (attempt < MAX_EXCHANGE_ATTEMPTS && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      lastFetchErr = null;
      break;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastFetchErr = isAbort
        ? new Error('Cloud sign-in timed out while connecting to the server. Please try again.')
        : err;
      if (attempt < MAX_EXCHANGE_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (!res) {
    throw lastFetchErr instanceof Error
      ? lastFetchErr
      : new Error('Unable to complete cloud sign-in due to a network timeout. Please retry.');
  }
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    persistenceVerified?: boolean;
    checksumSha256?: string;
    syncOutcome?: 'registered' | 'reconciled' | 'login_synced';
    guestConversion?: GuestConversionApiResult;
    error?: string;
    code?: LoginFailureCode;
    redirectTo?: string;
  };
  if (!res.ok || !data.token || !data.email || data.persistenceVerified === false) {
    if (
      data.code === 'SUPER_ADMIN_LOGIN_REQUIRED' ||
      data.code === 'SUPER_ADMIN_EMAIL_RESERVED' ||
      data.code === 'NOT_SUPER_ADMIN'
    ) {
      throw new LoginFailureError(
        data.error || 'This email address is reserved for administrative access. Please use the Super Admin login.',
        res.status,
        data.code,
        data.redirectTo
      );
    }
    throw new Error(
      data.error || 'Could not synchronize verified cloud account with workspace session.'
    );
  }
  const user = applySessionPayload(data, { kind: 'login', broadcast: 'login' });
  if (
    data.guestConversion?.action === 'transferred' &&
    Array.isArray(data.guestConversion.transferredConversations)
  ) {
    for (const conv of data.guestConversion.transferredConversations) {
      void syncConversationToFirestore(conv as unknown as ChatSession).catch(() => {});
    }
  }
  return {
    user,
    syncOutcome: data.syncOutcome ?? 'login_synced',
    checksumSha256: data.checksumSha256,
    guestConversion: data.guestConversion,
  };
}

export async function verifyEmailCode(params: {
  email: string;
  code: string;
  guestConversion?: GuestConversionPayload;
}): Promise<{
  user: OperatorUser;
  guestConversion?: GuestConversionApiResult;
}> {
  const res = await fetch('/api/auth/verify-email', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    error?: string;
    guestConversion?: GuestConversionApiResult;
  };
  if (!res.ok || !data.token || !data.email) {
    throw new Error(data.error || 'Invalid or expired verification code.');
  }
  const user = applySessionPayload(data, { kind: 'login', broadcast: 'login' });
  return {
    user,
    guestConversion: data.guestConversion,
  };
}

export async function resendEmailVerification(
  email: string
): Promise<ResendVerificationResponse> {
  const res = await fetch('/api/auth/resend-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ResendVerificationResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not resend verification code.');
  }
  return data as ResendVerificationResponse;
}

export async function requestPasswordRecovery(
  email: string
): Promise<PasswordRecoveryResponse> {
  const res = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PasswordRecoveryResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not initiate password recovery.');
  }
  return data as PasswordRecoveryResponse;
}

export async function confirmPasswordReset(params: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not reset password.');
  }
  return {
    ok: true,
    message: data.message || 'Your password has been updated. Please sign in.',
  };
}

export async function loginOperator(params: {
  email: string;
  password: string;
  sessionDurationPreset?: SessionDurationPreset;
  rememberMe?: boolean;
}): Promise<LoginOperatorResult> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    mfaRequired?: boolean;
    mfaChallengeToken?: string;
    code?: LoginFailureCode;
    redirectTo?: string;
    error?: string;
  };
  if (res.ok && data.mfaRequired && data.mfaChallengeToken && data.email) {
    return {
      mfaRequired: true,
      mfaChallengeToken: data.mfaChallengeToken,
      expiresAt: data.expiresAt || new Date(Date.now() + 300_000).toISOString(),
      email: data.email,
      displayName: data.displayName || data.email,
    };
  }
  if (!res.ok || !data.token || !data.email) {
    throw new LoginFailureError(
      data.error || 'Sign-in failed.',
      res.status,
      data.code,
      data.redirectTo
    );
  }
  return applySessionPayload(data, { kind: 'login', broadcast: 'login' });
}

export async function loginSuperAdmin(params: {
  email: string;
  password: string;
  sessionDurationPreset?: SessionDurationPreset;
  rememberMe?: boolean;
}): Promise<LoginOperatorResult> {
  const res = await fetch('/api/auth/super-admin/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    mfaRequired?: boolean;
    mfaChallengeToken?: string;
    code?: LoginFailureCode;
    error?: string;
  };
  if (res.ok && data.mfaRequired && data.mfaChallengeToken && data.email) {
    return {
      mfaRequired: true,
      mfaChallengeToken: data.mfaChallengeToken,
      expiresAt: data.expiresAt || new Date(Date.now() + 300_000).toISOString(),
      email: data.email,
      displayName: data.displayName || data.email,
    };
  }
  if (!res.ok || !data.token || !data.email) {
    throw new LoginFailureError(
      data.error || 'Super Admin sign-in failed.',
      res.status,
      data.code
    );
  }
  return applySessionPayload(data, { kind: 'login', broadcast: 'login' });
}

export async function assumeTemporaryRoleApi(params: {
  targetRole: EnterpriseRole;
  customRoleId?: string;
  scope?: string;
}): Promise<OperatorUser> {
  const res = await authenticatedFetch('/api/admin/role-context/assume', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    user?: OperatorUser | null;
    roleContext?: ActiveRoleContext;
    session?: ActiveSessionRecord;
    error?: string;
  };
  if (res.status === 401) {
    clearInMemorySession({ broadcastLogout: true });
    throw new AuthRequiredError(data.error || 'Your session expired. Please sign in again.');
  }
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Unable to enter temporary role mode.');
  }
  const nextExpiry =
    inMemorySessionInfo?.expiresAt ||
    new Date(Date.now() + 15 * 60_000).toISOString();
  setInMemorySession(
    {
      token: data.token,
      expiresAt: nextExpiry,
      ...data.user,
      session: inMemorySessionInfo,
    },
    { kind: 'updated', broadcast: 'session_updated' }
  );
  return inMemoryUser!;
}

export async function restoreSuperAdminRoleApi(): Promise<OperatorUser> {
  const res = await authenticatedFetch('/api/admin/role-context/restore', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    user?: OperatorUser | null;
    error?: string;
  };
  if (res.status === 401) {
    clearInMemorySession({ broadcastLogout: true });
    throw new AuthRequiredError(
      data.error ||
        'Your original Super Admin session has expired. Please sign in again via Super Admin login.'
    );
  }
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Unable to restore Super Admin authority.');
  }
  const nextExpiry =
    inMemorySessionInfo?.expiresAt ||
    new Date(Date.now() + 15 * 60_000).toISOString();
  setInMemorySession(
    {
      token: data.token,
      expiresAt: nextExpiry,
      ...data.user,
      session: inMemorySessionInfo,
    },
    { kind: 'updated', broadcast: 'session_updated' }
  );
  return inMemoryUser!;
}

export async function fetchGovernanceSnapshotApi(): Promise<GovernanceSnapshotResponse> {
  const res = await authenticatedFetch('/api/admin/governance', { timeoutMs: 10_000 });
  const data = (await res.json().catch(() => ({}))) as GovernanceSnapshotResponse & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load Super Admin governance snapshot.');
  }
  return data;
}

export async function grantRoleDelegationApi(params: {
  userId: string;
  role: EnterpriseRole;
  customRoleId?: string;
  scope: string;
  expiresAt?: string | null;
  note?: string;
}): Promise<RoleDelegationRecord> {
  const res = await authenticatedFetch('/api/admin/delegations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    delegation?: RoleDelegationRecord;
    error?: string;
  };
  if (!res.ok || !data.delegation) {
    throw new Error(data.error || 'Unable to grant delegated role.');
  }
  return data.delegation;
}

export async function revokeRoleDelegationApi(
  delegationId: string,
  reason?: string
): Promise<RoleDelegationRecord> {
  const res = await authenticatedFetch(
    `/api/admin/delegations/${encodeURIComponent(delegationId)}/revoke`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ reason }),
      timeoutMs: 10_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    delegation?: RoleDelegationRecord;
    error?: string;
  };
  if (!res.ok || !data.delegation) {
    throw new Error(data.error || 'Unable to revoke delegated role.');
  }
  return data.delegation;
}

export async function createCustomRoleApi(params: {
  name: string;
  description?: string;
  permissions: EnterprisePermission[];
}): Promise<CustomRoleDefinition> {
  const res = await authenticatedFetch('/api/admin/custom-roles', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    customRole?: CustomRoleDefinition;
    error?: string;
  };
  if (!res.ok || !data.customRole) {
    throw new Error(data.error || 'Unable to create custom role.');
  }
  return data.customRole;
}

export async function deleteCustomRoleApi(
  roleId: string
): Promise<{ deleted: boolean; revokedDelegations: number }> {
  const res = await authenticatedFetch(`/api/admin/custom-roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    deleted?: boolean;
    revokedDelegations?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to delete custom role.');
  }
  return {
    deleted: Boolean(data.deleted),
    revokedDelegations: data.revokedDelegations ?? 0,
  };
}

export async function remediateSuperAdminDuplicatesApi(): Promise<{
  remediated: boolean;
  record: SuperAdminRemediationRecord | null;
  reportAfter: SuperAdminDuplicateReport;
}> {
  const res = await authenticatedFetch('/api/admin/remediate-super-admin', {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    timeoutMs: 15_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    remediated?: boolean;
    record?: SuperAdminRemediationRecord | null;
    reportAfter?: SuperAdminDuplicateReport;
    error?: string;
  };
  if (!res.ok || !data.reportAfter) {
    throw new Error(data.error || 'Unable to remediate duplicate Super Admin records.');
  }
  return {
    remediated: Boolean(data.remediated),
    record: data.record ?? null,
    reportAfter: data.reportAfter,
  };
}

export async function verifyAuditIntegrityApi(): Promise<AuditIntegrityReport> {
  const res = await authenticatedFetch('/api/admin/audit/verify', { timeoutMs: 10_000 });
  const data = (await res.json().catch(() => ({}))) as AuditIntegrityReport & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to verify audit log hash chain.');
  }
  return data;
}

export async function completeMfaLogin(params: {
  mfaChallengeToken: string;
  code: string;
}): Promise<{ user: OperatorUser; mfaMethod?: string; remainingRecoveryCodes?: number }> {
  const res = await fetch('/api/auth/login/mfa', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SessionResponseFields & {
    mfaMethod?: string;
    remainingRecoveryCodes?: number;
    error?: string;
  };
  if (!res.ok || !data.token || !data.email) {
    throw new Error(data.error || 'Two-step verification failed.');
  }
  const user = applySessionPayload(
    { ...data, mfaEnabled: true },
    { kind: 'login', broadcast: 'login' }
  );
  return {
    user,
    mfaMethod: data.mfaMethod,
    remainingRecoveryCodes: data.remainingRecoveryCodes,
  };
}

export async function fetchUserProfile(): Promise<UserProfileView> {
  const res = await authenticatedFetch('/api/auth/profile', { timeoutMs: 8000 });
  const data = (await res.json().catch(() => ({}))) as {
    profile?: UserProfileView;
    error?: string;
  };
  if (!res.ok || !data.profile) {
    throw new Error(data.error || 'Could not load user profile.');
  }
  return data.profile;
}

export async function updateUserProfile(patch: {
  fullName?: string;
  phone?: string;
  jobTitle?: string;
  department?: string;
  organization?: string;
  address?: string;
  bio?: string;
}): Promise<UserProfileView> {
  const res = await authenticatedFetch('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    profile?: UserProfileView;
    error?: string;
  };
  if (!res.ok || !data.profile) {
    throw new Error(data.error || 'Could not update profile.');
  }
  if (inMemoryUser && data.profile.fullName) {
    inMemoryUser = { ...inMemoryUser, displayName: data.profile.fullName };
    notifyAuthChange();
  }
  // Best-effort mirror to Cloud Firestore for Firebase-authenticated users
  if (patch.fullName !== undefined || patch.address !== undefined) {
    void updateFirestoreUserProfileFields({
      ...(patch.fullName !== undefined ? { displayName: data.profile.fullName } : {}),
      ...(patch.address !== undefined ? { address: data.profile.address ?? '' } : {}),
    }).catch(() => {});
  }
  return data.profile;
}

export async function beginMfaSetup(): Promise<MfaSetupResponse> {
  const res = await authenticatedFetch('/api/auth/mfa/setup', {
    method: 'POST',
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MfaSetupResponse> & {
    error?: string;
  };
  if (!res.ok || !data.secret || !data.otpAuthUri) {
    throw new Error(data.error || 'Could not start two-step verification setup.');
  }
  return data as MfaSetupResponse;
}

export async function verifyMfaSetup(code: string): Promise<MfaVerifyResponse> {
  const res = await authenticatedFetch('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<MfaVerifyResponse> & {
    error?: string;
  };
  if (!res.ok || !data.enabled || !Array.isArray(data.recoveryCodes)) {
    throw new Error(data.error || 'Could not verify 6-digit authenticator code.');
  }
  if (inMemoryUser) {
    inMemoryUser = { ...inMemoryUser, mfaEnabled: true };
    notifyAuthChange();
  }
  return data as MfaVerifyResponse;
}

export async function disableMfa(params: {
  password: string;
  code?: string;
}): Promise<{ enabled: false }> {
  const res = await authenticatedFetch('/api/auth/mfa/disable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as { enabled?: boolean; error?: string };
  if (!res.ok || data.enabled !== false) {
    throw new Error(data.error || 'Could not disable two-step verification.');
  }
  if (inMemoryUser) {
    inMemoryUser = { ...inMemoryUser, mfaEnabled: false };
    notifyAuthChange();
  }
  return { enabled: false };
}

export async function fetchCurrentUserProfile(): Promise<AdminUserRecord> {
  const res = await authenticatedFetch('/api/auth/me');
  const data = (await res.json().catch(() => ({}))) as {
    user?: AdminUserRecord;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Could not load account profile.');
  }
  return data.user;
}

export async function fetchUserPreferences(): Promise<{
  themePreference: UserThemePreference | null;
  personalityPreference: UserPersonalityPreference | null;
}> {
  const res = await authenticatedFetch('/api/auth/preferences', { timeoutMs: 8000 });
  const data = (await res.json().catch(() => ({}))) as {
    themePreference?: UserThemePreference | null;
    personalityPreference?: UserPersonalityPreference | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not load user preferences.');
  }
  return {
    themePreference: data.themePreference ?? null,
    personalityPreference: data.personalityPreference ?? null,
  };
}

export async function fetchUserThemePreference(): Promise<UserThemePreference | null> {
  const prefs = await fetchUserPreferences();
  return prefs.themePreference;
}

export async function saveUserThemePreference(
  preference: UserThemePreference
): Promise<UserThemePreference> {
  const res = await authenticatedFetch('/api/auth/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ themePreference: preference }),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    themePreference?: UserThemePreference;
    error?: string;
  };
  if (!res.ok || !data.themePreference) {
    throw new Error(data.error || 'Could not save theme preference.');
  }
  return data.themePreference;
}

export async function saveUserPersonalityPreference(
  preference: UserPersonalityPreference
): Promise<UserPersonalityPreference> {
  const res = await authenticatedFetch('/api/auth/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personalityPreference: preference }),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    personalityPreference?: UserPersonalityPreference;
    error?: string;
  };
  if (!res.ok || !data.personalityPreference) {
    throw new Error(data.error || 'Could not save communication style preference.');
  }
  return data.personalityPreference;
}

export interface SaveSessionPreferenceResult {
  sessionPreference: UserSessionPreference;
  sessionPolicy: SessionPolicySummary;
  effectivePreset: SessionDurationPreset;
  clampedByPolicy: boolean;
  clampReason: string | null;
  updatedSession?: ActiveSessionRecord | null;
}

export async function saveUserSessionPreference(
  durationPreset: SessionDurationPreset
): Promise<SaveSessionPreferenceResult> {
  const res = await authenticatedFetch('/api/auth/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionPreference: { durationPreset } }),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<SaveSessionPreferenceResult> & {
    error?: string;
  };
  if (!res.ok || !data.sessionPreference) {
    throw new Error(data.error || 'Could not update session duration preference.');
  }
  inMemorySessionPreference = data.sessionPreference;
  if (data.sessionPolicy) {
    inMemorySessionPolicy = data.sessionPolicy;
  }
  if (data.updatedSession) {
    inMemorySessionInfo = {
      ...inMemorySessionInfo,
      sessionId: data.updatedSession.sessionId,
      sessionExpiresAt: data.updatedSession.expiresAt,
      idleExpiresAt: data.updatedSession.idleExpiresAt,
      durationPreset: data.updatedSession.durationPreset,
      effectivePreset: data.updatedSession.effectivePreset,
      activityState: data.updatedSession.activityState,
      clampedByPolicy: data.updatedSession.clampedByPolicy,
      clampReason: data.updatedSession.clampReason,
      device: data.updatedSession.device,
    };
  }
  if (inMemoryUser) {
    inMemoryUser = { ...inMemoryUser, sessionPreference: data.sessionPreference };
  }
  broadcastSessionSignal('session_updated');
  notifyAuthChange('updated');
  // Best-effort mirror to Cloud Firestore for Firebase-authenticated users
  void updateFirestoreUserProfileFields({
    sessionDurationPreset: data.sessionPreference.durationPreset,
  }).catch(() => {});
  return {
    sessionPreference: data.sessionPreference,
    sessionPolicy: data.sessionPolicy ?? inMemorySessionPolicy!,
    effectivePreset: data.effectivePreset ?? durationPreset,
    clampedByPolicy: Boolean(data.clampedByPolicy),
    clampReason: data.clampReason ?? null,
    updatedSession: data.updatedSession ?? null,
  };
}

export interface MySessionsResponse {
  sessions: ActiveSessionRecord[];
  currentSessionId?: string;
  sessionPreference: UserSessionPreference;
  sessionPolicy: SessionPolicySummary;
}

export async function fetchMySessions(): Promise<MySessionsResponse> {
  const res = await authenticatedFetch('/api/auth/sessions', { timeoutMs: 8000 });
  const data = (await res.json().catch(() => ({}))) as Partial<MySessionsResponse> & {
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.sessions)) {
    throw new Error(data.error || 'Could not load active device sessions.');
  }
  if (data.sessionPreference) inMemorySessionPreference = data.sessionPreference;
  if (data.sessionPolicy) inMemorySessionPolicy = data.sessionPolicy;
  return {
    sessions: data.sessions,
    currentSessionId: data.currentSessionId,
    sessionPreference: data.sessionPreference ?? { durationPreset: '24h' },
    sessionPolicy: data.sessionPolicy ?? inMemorySessionPolicy!,
  };
}

export async function revokeMySession(
  sessionId: string
): Promise<{ ok: true; revoked: boolean; revokedCurrent: boolean }> {
  const res = await authenticatedFetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    revoked?: boolean;
    revokedCurrent?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not revoke session.');
  }
  if (data.revokedCurrent) {
    clearInMemorySession({ notify: true, broadcastLogout: true });
  }
  return {
    ok: true,
    revoked: Boolean(data.revoked),
    revokedCurrent: Boolean(data.revokedCurrent),
  };
}

export async function logoutAllDevices(
  includeCurrent = true
): Promise<{ ok: true; revokedCount: number; includeCurrent: boolean }> {
  const res = await authenticatedFetch('/api/auth/logout-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeCurrent }),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    revokedCount?: number;
    includeCurrent?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not sign out devices.');
  }
  if (includeCurrent) {
    clearInMemorySession({ notify: true, broadcastLogout: true });
    await signOutFirebaseIfActive();
  }
  return {
    ok: true,
    revokedCount: data.revokedCount ?? 0,
    includeCurrent,
  };
}

export async function reauthenticateSession(params: {
  password: string;
  mfaCode?: string;
}): Promise<{ ok: true; reauthenticatedAt: string; windowMinutes: number }> {
  const res = await authenticatedFetch('/api/auth/reauthenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 8000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reauthenticatedAt?: string;
    windowMinutes?: number;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.reauthenticatedAt) {
    throw new Error(data.error || 'Could not confirm your identity.');
  }
  if (inMemorySessionInfo) {
    inMemorySessionInfo = {
      ...inMemorySessionInfo,
      lastReauthenticatedAt: data.reauthenticatedAt,
    };
  }
  return {
    ok: true,
    reauthenticatedAt: data.reauthenticatedAt,
    windowMinutes: data.windowMinutes ?? 15,
  };
}

export async function changeAccountPassword(params: {
  currentPassword: string;
  newPassword: string;
  keepCurrentSession?: boolean;
}): Promise<{ ok: true; revokedOtherSessions: number; signedOutCurrent: boolean }> {
  const res = await authenticatedFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 10_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    revokedOtherSessions?: number;
    signedOutCurrent?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not change password.');
  }
  if (data.signedOutCurrent) {
    clearInMemorySession({ notify: true, broadcastLogout: true });
  }
  return {
    ok: true,
    revokedOtherSessions: data.revokedOtherSessions ?? 0,
    signedOutCurrent: Boolean(data.signedOutCurrent),
  };
}

// ACPRS: Autonomous Conversation Persistence & Recovery API helpers
export async function fetchPersistedConversations(
  limit = 150
): Promise<{
  conversations: PersistedConversationRecord[];
  count: number;
  recoveredInterruptedCount: number;
}> {
  const res = await authenticatedFetch(`/api/conversations?limit=${encodeURIComponent(String(limit))}`, {
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    conversations?: PersistedConversationRecord[];
    count?: number;
    recoveredInterruptedCount?: number;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.conversations)) {
    throw new Error(data.error || 'Could not load persisted conversations.');
  }
  return {
    conversations: data.conversations,
    count: data.count ?? data.conversations.length,
    recoveredInterruptedCount: data.recoveredInterruptedCount ?? 0,
  };
}

export async function fetchPersistedConversationById(
  sessionId: string
): Promise<PersistedConversationRecord | null> {
  const res = await authenticatedFetch(
    `/api/conversations/${encodeURIComponent(sessionId)}`,
    { timeoutMs: 8_000 }
  );
  if (res.status === 404) return null;
  const data = (await res.json().catch(() => ({}))) as {
    conversation?: PersistedConversationRecord;
    error?: string;
  };
  if (!res.ok || !data.conversation) {
    throw new Error(data.error || 'Could not load conversation details.');
  }
  return data.conversation;
}

export async function upsertPersistedConversation(
  session: ChatSession
): Promise<PersistedConversationRecord> {
  if (inMemoryUser?.role === 'guest' || inMemoryUser?.identityClass === 'guest') {
    throw new GuestRestrictedError(
      'Want to save your conversations? Register and access your personalized OMNI workspace.',
      'save_conversations',
      inMemoryGuestUsage ?? undefined
    );
  }
  const res = await authenticatedFetch(
    `/api/conversations/${encodeURIComponent(session.id)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: session.id,
        title: session.title,
        conversationType: session.conversationType ?? 'standard',
        messages: session.messages.map((m) =>
          m.attachedDocuments?.length
            ? {
                ...m,
                attachedDocuments: m.attachedDocuments.map(({ base64Data: _b64, ...rest }) => rest),
              }
            : m
        ),
        pinned: session.pinned,
        projectId: session.projectId ?? null,
        linkedTaskId: session.linkedTaskId,
        executionState: session.executionState ?? 'idle',
        ...(session.attachedDocuments?.length
          ? {
              attachedDocuments: session.attachedDocuments.map(
                ({ base64Data: _b64, ...rest }) => rest
              ),
            }
          : {}),
        artifacts: session.artifacts,
        diagnosticError: session.diagnosticError,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        completedAt: session.completedAt,
      }),
      timeoutMs: 10_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    conversation?: PersistedConversationRecord;
    confirmed?: boolean;
    persistedAt?: string;
    checksumSha256?: string;
    error?: string;
  };
  if (!res.ok || !data.conversation || data.confirmed === false) {
    throw new Error(data.error || 'Could not confirm durable conversation persistence.');
  }
  // Best-effort mirror to Cloud Firestore for redeploy-proof history
  void syncConversationToFirestore(session).catch(() => {});
  return data.conversation;
}

export async function deletePersistedConversation(sessionId: string): Promise<void> {
  if (inMemoryUser?.role === 'guest' || inMemoryUser?.identityClass === 'guest') {
    await deleteGuestConversationApi(sessionId);
    return;
  }
  const res = await authenticatedFetch(
    `/api/conversations/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
      timeoutMs: 8000,
    }
  );
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete persisted conversation.');
  }
  void deleteConversationFromFirestore(sessionId).catch(() => {});
}

// Project History & Asset Persistence API helpers
export async function fetchPersistedProjects(
  limit = 200
): Promise<{ projects: PersistedProjectRecord[]; count: number }> {
  const res = await authenticatedFetch(`/api/projects?limit=${encodeURIComponent(String(limit))}`, {
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    projects?: PersistedProjectRecord[];
    count?: number;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.projects)) {
    throw new Error(data.error || 'Could not load project history.');
  }
  return { projects: data.projects, count: data.count ?? data.projects.length };
}

export async function upsertPersistedProject(
  project: ProjectItem
): Promise<PersistedProjectRecord> {
  const res = await authenticatedFetch(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: project.id,
      name: project.name,
      status: project.status ?? 'active',
      ...(project.summary ? { summary: project.summary } : {}),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt ?? project.createdAt,
      ...(project.completedAt ? { completedAt: project.completedAt } : {}),
      documents: (project.documents ?? []).map(({ base64Data: _b, ...rest }) => rest),
      generatedDocuments: project.generatedDocuments ?? [],
      images: project.images ?? [],
      artifacts: project.artifacts ?? [],
    }),
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    project?: PersistedProjectRecord;
    error?: string;
  };
  if (!res.ok || !data.project) {
    throw new Error(data.error || 'Could not persist project.');
  }
  void syncProjectToFirestore(project).catch(() => {});
  return data.project;
}

export async function deletePersistedProject(projectId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    timeoutMs: 8_000,
  });
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete persisted project.');
  }
  void deleteProjectFromFirestore(projectId).catch(() => {});
}

// OMNI ASTRO API helpers
export async function fetchAstroCatalog(): Promise<{
  traditions: AstroTraditionSpec[];
  languages: AstroLanguageOption[];
  responsibleUseNotice: string;
}> {
  const res = await authenticatedFetch('/api/astro/catalog', { timeoutMs: 8_000 });
  const data = (await res.json().catch(() => ({}))) as {
    traditions?: AstroTraditionSpec[];
    languages?: AstroLanguageOption[];
    responsibleUseNotice?: string;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.traditions)) {
    throw new Error(data.error || 'Could not load OMNI ASTRO catalog.');
  }
  return {
    traditions: data.traditions,
    languages: data.languages ?? [],
    responsibleUseNotice: data.responsibleUseNotice ?? '',
  };
}

export async function calculateAstroChartApi(params: {
  traditionId: string;
  birthInput: AstroBirthInput;
  prompt?: string;
}): Promise<{ calculation: AstroCalculationResponse; trace: AstroRouterTrace }> {
  const res = await authenticatedFetch('/api/astro/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    calculation?: AstroCalculationResponse;
    trace?: AstroRouterTrace;
    error?: string;
  };
  if (!res.ok || !data.calculation || !data.trace) {
    throw new Error(data.error || 'Astrology calculation failed.');
  }
  return { calculation: data.calculation, trace: data.trace };
}

export async function compareAstroChartsApi(params: {
  traditionAId: string;
  traditionBId: string;
  birthInput: AstroBirthInput;
}): Promise<AstroComparisonResponse> {
  const res = await authenticatedFetch('/api/astro/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 12_000,
  });
  const data = (await res.json().catch(() => ({}))) as AstroComparisonResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Cross-tradition comparison failed.');
  }
  return data;
}

export async function interpretAstroChartApi(params: {
  traditionId: string;
  compareWithTraditionId?: string;
  birthInput: AstroBirthInput;
  languageCode?: string;
  focus?: AstroInterpretationFocus;
  userQuestion?: string;
}): Promise<{
  interpretation: string;
  modelUsed: string;
  fallbackUsed: boolean;
  calculation: AstroCalculationResponse;
  comparison?: AstroComparisonResponse;
  trace: AstroRouterTrace;
}> {
  const res = await authenticatedFetch('/api/astro/interpret', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 22_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    interpretation?: string;
    modelUsed?: string;
    fallbackUsed?: boolean;
    calculation?: AstroCalculationResponse;
    comparison?: AstroComparisonResponse;
    trace?: AstroRouterTrace;
    error?: string;
  };
  if (!res.ok || !data.interpretation || !data.calculation || !data.trace) {
    throw new Error(data.error || 'Interpretation request failed.');
  }
  return {
    interpretation: data.interpretation,
    modelUsed: data.modelUsed ?? 'gemini',
    fallbackUsed: Boolean(data.fallbackUsed),
    calculation: data.calculation,
    comparison: data.comparison,
    trace: data.trace,
  };
}

export async function generateAstroReportApi(params: {
  title: string;
  format: 'md' | 'pdf' | 'docx' | 'html' | 'txt';
  markdownContent: string;
  conversationId?: string;
  idempotencyKey?: string;
}): Promise<{
  document: GeneratedDocumentRecord;
}> {
  const res = await authenticatedFetch('/api/astro/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 30_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    document?: GeneratedDocumentRecord;
    error?: string;
  };
  if (!res.ok || !data.document) {
    throw new Error(data.error || 'Could not generate astrology report.');
  }
  return { document: data.document };
}

export async function fetchAstroProfilesApi(): Promise<AstroBirthProfile[]> {
  const res = await authenticatedFetch('/api/astro/profiles', { timeoutMs: 8_000 });
  const data = (await res.json().catch(() => ({}))) as {
    profiles?: AstroBirthProfile[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.profiles)) {
    throw new Error(data.error || 'Could not load saved astrology profiles.');
  }
  return data.profiles;
}

export async function saveAstroProfileApi(
  profile: Omit<AstroBirthProfile, 'createdAt' | 'updatedAt'>
): Promise<AstroBirthProfile> {
  const res = await authenticatedFetch(`/api/astro/profiles/${encodeURIComponent(profile.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
    timeoutMs: 8_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    profile?: AstroBirthProfile;
    error?: string;
  };
  if (!res.ok || !data.profile) {
    throw new Error(data.error || 'Could not save astrology profile.');
  }
  void syncAstroProfileToFirestore(data.profile).catch(() => {});
  return data.profile;
}

export async function deleteAstroProfileApi(profileId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/astro/profiles/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    timeoutMs: 8_000,
  });
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not delete astrology profile.');
  }
  void deleteAstroProfileFromFirestore(profileId).catch(() => {});
}

export async function recoverPersistedConversation(
  sessionId: string
): Promise<PersistedConversationRecord> {
  const res = await authenticatedFetch(
    `/api/conversations/${encodeURIComponent(sessionId)}/recover`,
    {
      method: 'POST',
      timeoutMs: 10_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    conversation?: PersistedConversationRecord;
    error?: string;
  };
  if (!res.ok || !data.conversation) {
    throw new Error(data.error || 'Could not recover conversation.');
  }
  return data.conversation;
}

export async function fetchItmsTokenAnalytics(limit = 50): Promise<ItmsTokensApiResponse> {
  const res = await authenticatedFetch(
    `/api/system/tokens?limit=${encodeURIComponent(String(limit))}`,
    { timeoutMs: 10_000 }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<ItmsTokensApiResponse> & {
    error?: string;
  };
  if (!res.ok || !data.totals) {
    throw new Error(data.error || 'Could not load token analytics.');
  }
  return data as ItmsTokensApiResponse;
}

export async function deleteOwnAccount(password: string): Promise<void> {
  const res = await authenticatedFetch('/api/auth/account', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not delete account.');
  }
  clearInMemorySession();
}

export async function trackConversationActivity(conversationId: string): Promise<void> {
  if (!conversationId || !hasInMemoryAuthToken()) return;
  try {
    await authenticatedFetch('/api/activity/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId }),
      timeoutMs: 8000,
    });
  } catch {
    // Best-effort analytics call; never interrupt chat interaction
  }
}

export async function fetchAdminAnalytics(params?: {
  search?: string;
  status?: 'all' | UserAccountStatus;
  from?: string;
  to?: string;
  rangeDays?: number;
}): Promise<AdminAnalyticsResponse> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.rangeDays) qs.set('rangeDays', String(params.rangeDays));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await authenticatedFetch(`/api/admin/analytics${suffix}`);
  const data = (await res.json().catch(() => ({}))) as Partial<AdminAnalyticsResponse> & {
    error?: string;
  };
  if (!res.ok || !data.summary) {
    throw new Error(data.error || 'Could not load administrator analytics.');
  }
  return data as AdminAnalyticsResponse;
}

export async function updateAdminUserStatus(
  userId: string,
  status: 'active' | 'suspended'
): Promise<AdminUserRecord> {
  const res = await authenticatedFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    user?: AdminUserRecord;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Could not update user status.');
  }
  return data.user;
}

export async function deleteAdminUser(userId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not remove user account.');
  }
}

export async function downloadAdminAnalyticsCsv(params?: {
  search?: string;
  status?: 'all' | UserAccountStatus;
  from?: string;
  to?: string;
}): Promise<void> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await authenticatedFetch(`/api/admin/analytics/export.csv${suffix}`, {
    method: 'GET',
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || 'Failed to export analytics CSV.');
  }
  const blob = await res.blob();
  const stamp = new Date().toISOString().slice(0, 10);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `omniagent-user-analytics-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export async function registerOperatorAccount(params: {
  email: string;
  password: string;
  displayName?: string;
  role?: EnterpriseRole;
}): Promise<{ email: string; displayName: string; role: EnterpriseRole }> {
  const res = await authenticatedFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: { email: string; displayName: string; role: EnterpriseRole };
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Could not register operator.');
  }
  return data.user;
}

export async function logoutOperator(): Promise<void> {
  const token = inMemorySessionToken;
  clearInMemorySession({ notify: true, broadcastLogout: true });
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  await Promise.all([
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers,
    }).catch(() => {}),
    signOutFirebaseIfActive(),
  ]);
}

export async function fetchAdminRegistrationHealthApi(): Promise<AdminRegistrationHealthResponse> {
  const res = await authenticatedFetch('/api/admin/registration-health', { timeoutMs: 10_000 });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminRegistrationHealthResponse> & {
    error?: string;
  };
  if (!res.ok || typeof data.totalRegisteredUsers !== 'number') {
    throw new Error(data.error || 'Could not load registration and persistence health telemetry.');
  }
  return data as AdminRegistrationHealthResponse;
}

export async function reconcileAdminIdentitiesApi(): Promise<AdminReconcileIdentitiesResponse> {
  const res = await authenticatedFetch('/api/admin/registration-health/reconcile', {
    method: 'POST',
    timeoutMs: 15_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminReconcileIdentitiesResponse> & {
    error?: string;
  };
  if (!res.ok || !data.ok || !data.snapshot) {
    throw new Error(data.error || 'Could not complete identity consistency reconciliation.');
  }
  return data as AdminReconcileIdentitiesResponse;
}

export function getOptionalAuthHeaders(): Record<string, string> {
  if (hasInMemoryAuthToken() && inMemorySessionToken) {
    return { Authorization: `Bearer ${inMemorySessionToken}` };
  }
  return {};
}

export function getInMemorySessionToken(): string | null {
  return hasInMemoryAuthToken() ? inMemorySessionToken : null;
}

export async function authenticatedFetch(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  if (!hasInMemoryAuthToken() || !inMemorySessionToken) {
    const recovered = await refreshSessionToken({ activeInteraction: true, reason: 'reactive' });
    if (!recovered || !inMemorySessionToken) {
      throw new AuthRequiredError('Please sign in to access Automation & Security features.');
    }
  }
  const { timeoutMs = 30_000, signal: externalSignal, ...fetchInit } = init;

  const executeOnce = async (bearer: string): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(2_000, timeoutMs));

    try {
      return await fetch(url, {
        ...fetchInit,
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(fetchInit.headers ?? {}),
          Authorization: `Bearer ${bearer}`,
        },
      });
    } catch (err) {
      if (timedOut) {
        throw new Error(
          'The request took longer than expected. Please check your connection and try again.'
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  let res = await executeOnce(inMemorySessionToken);

  if (res.status === 401) {
    // Transparent single-flight reactive token renewal and one-shot retry
    const refreshed = await refreshSessionToken({ activeInteraction: true, reason: 'reactive' });
    if (refreshed && inMemorySessionToken) {
      res = await executeOnce(inMemorySessionToken);
    }
  }

  if (res.status === 401) {
    clearInMemorySession({ notify: true });
    throw new AuthRequiredError('Session expired. Please sign in again.');
  }
  return res;
}

export async function fetchDashboardSnapshot(): Promise<DashboardSnapshot> {
  const res = await authenticatedFetch('/api/autonomous/dashboard');
  if (!res.ok) {
    throw new Error('Failed to load automation dashboard state.');
  }
  return (await res.json()) as DashboardSnapshot;
}

export async function runAutonomousObjective(params: {
  objective: string;
  sessionId?: string;
  idempotencyKey?: string;
  modelId: string;
  roleId: string;
  timeZone: string;
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}): Promise<AutonomousTask> {
  const res = await authenticatedFetch('/api/autonomous/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Failed to start autonomous workflow.');
  }
  return payload.task;
}

export async function submitStepApproval(params: {
  taskId: string;
  stepId: string;
  decision: 'approved' | 'rejected';
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}): Promise<{ task: AutonomousTask; notesMutated: boolean; updatedNotes?: NoteItem[] }> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(params.taskId)}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stepId: params.stepId,
        decision: params.decision,
        documents: params.documents,
        cloudLibrary: params.cloudLibrary,
        notes: params.notes,
      }),
    }
  );
  const payload = (await res.json()) as {
    task?: AutonomousTask;
    notesMutated?: boolean;
    updatedNotes?: NoteItem[];
    error?: string;
  };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Approval action failed.');
  }
  return {
    task: payload.task,
    notesMutated: Boolean(payload.notesMutated),
    updatedNotes: payload.updatedNotes,
  };
}

export async function resumeAutonomousTask(params: {
  taskId: string;
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}): Promise<AutonomousTask> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(params.taskId)}/resume`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documents: params.documents,
        cloudLibrary: params.cloudLibrary,
        notes: params.notes,
      }),
    }
  );
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Could not resume task.');
  }
  return payload.task;
}

export async function pauseAutonomousTask(taskId: string): Promise<AutonomousTask> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(taskId)}/pause`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }
  );
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Could not pause task.');
  }
  return payload.task;
}

export async function continueAutonomousTask(params: {
  taskId: string;
  followUpObjective: string;
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}): Promise<AutonomousTask> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(params.taskId)}/continue`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        followUpObjective: params.followUpObjective,
        documents: params.documents,
        cloudLibrary: params.cloudLibrary,
        notes: params.notes,
      }),
    }
  );
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Could not continue workflow.');
  }
  return payload.task;
}

export async function cancelAutonomousTask(taskId: string): Promise<AutonomousTask> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(taskId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }
  );
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Could not cancel task.');
  }
  return payload.task;
}

export async function deleteAutonomousTask(taskId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/autonomous/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'X-Confirm-Destructive': 'true',
      },
      body: JSON.stringify({ confirmed: true }),
    }
  );
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Failed to delete task.');
  }
}

export async function createScheduledAutomation(params: {
  name: string;
  objective: string;
  frequency: ScheduleFrequency;
  runAtIso?: string;
  delaySeconds?: number;
  timeOfDay?: string;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  customIntervalMinutes?: number;
  cronExpression?: string;
  timeZone: string;
  modelId: string;
  roleId: string;
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
}): Promise<{ schedule: ScheduledAutomation; task: AutonomousTask | null }> {
  const res = await authenticatedFetch('/api/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    schedule?: ScheduledAutomation;
    task?: AutonomousTask | null;
    error?: string;
  };
  if (!res.ok || !payload.schedule) {
    throw new Error(payload.error || 'Failed to create scheduled automation.');
  }
  return { schedule: payload.schedule, task: payload.task ?? null };
}

export async function toggleScheduledAutomation(
  scheduleId: string,
  enabled: boolean
): Promise<ScheduledAutomation> {
  const res = await authenticatedFetch(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  const payload = (await res.json()) as { schedule?: ScheduledAutomation; error?: string };
  if (!res.ok || !payload.schedule) {
    throw new Error(payload.error || 'Could not update schedule.');
  }
  return payload.schedule;
}

export async function triggerScheduledAutomationNow(
  scheduleId: string
): Promise<AutonomousTask> {
  const res = await authenticatedFetch(
    `/api/schedules/${encodeURIComponent(scheduleId)}/trigger`,
    { method: 'POST' }
  );
  const payload = (await res.json()) as { task?: AutonomousTask; error?: string };
  if (!res.ok || !payload.task) {
    throw new Error(payload.error || 'Could not trigger schedule.');
  }
  return payload.task;
}

export async function deleteScheduledAutomation(scheduleId: string): Promise<void> {
  const res = await authenticatedFetch(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Failed to delete scheduled automation.');
  }
}

export async function markNotificationRead(notificationId: string): Promise<NotificationItem> {
  const res = await authenticatedFetch(
    `/api/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: 'POST' }
  );
  const payload = (await res.json()) as { notification?: NotificationItem; error?: string };
  if (!res.ok || !payload.notification) {
    throw new Error(payload.error || 'Could not mark notification read.');
  }
  return payload.notification;
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await authenticatedFetch('/api/notifications/read-all', { method: 'POST' });
  if (!res.ok) {
    throw new Error('Could not mark notifications read.');
  }
}

export async function deleteNotificationItem(notificationId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/notifications/${encodeURIComponent(notificationId)}`,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    throw new Error('Could not delete notification.');
  }
}

export async function downloadGeneratedArtifact(
  artifact: GeneratedOutputArtifact
): Promise<void> {
  const res = await authenticatedFetch(artifact.downloadUrl, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Failed to download generated artifact.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = artifact.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export async function upsertWorkspaceMemory(params: {
  key: string;
  value: string;
  category: MemoryEntry['category'];
}): Promise<MemoryEntry> {
  const res = await authenticatedFetch('/api/autonomous/memory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as { memory?: MemoryEntry; error?: string };
  if (!res.ok || !payload.memory) {
    throw new Error(payload.error || 'Failed to save memory.');
  }
  return payload.memory;
}

export async function deleteWorkspaceMemory(memoryId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/autonomous/memory/${encodeURIComponent(memoryId)}`,
    {
      method: 'DELETE',
    }
  );
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Failed to delete memory.');
  }
}

export function artifactToCloudDocument(artifact: GeneratedOutputArtifact): AttachedDocument {
  const category =
    artifact.format === 'docx'
      ? 'word'
      : artifact.format === 'xlsx'
        ? 'spreadsheet'
        : artifact.format === 'pptx'
          ? 'presentation'
          : 'text';
  return {
    id: `cloud_art_${artifact.id}`,
    name: artifact.fileName,
    mimeType: artifact.mimeType,
    extension: artifact.format,
    sizeBytes: artifact.sizeBytes,
    source: 'cloud',
    cloudProvider: 'cloud_url',
    cloudUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}${artifact.downloadUrl}`,
    formatLabel: artifact.format.toUpperCase(),
    category,
    textContent: artifact.extractedPreview,
    addedAt: artifact.createdAt,
  };
}

export async function fetchSystemDiagnostics(): Promise<
  import('./systemTelemetry').SystemHealthSnapshot
> {
  const res = await authenticatedFetch('/api/system/diagnostics');
  if (!res.ok) {
    throw new Error('Failed to load system health diagnostics.');
  }
  return (await res.json()) as import('./systemTelemetry').SystemHealthSnapshot;
}

export async function fetchPublicHealth(): Promise<
  import('./systemTelemetry').PublicHealthSummary
> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error('Health endpoint unavailable.');
  }
  return (await res.json()) as import('./systemTelemetry').PublicHealthSummary;
}

export async function verifyAiProviderHealth(): Promise<{
  probe: import('./systemTelemetry').ProviderProbeSnapshot;
  circuitBreakers: import('./resilience').CircuitBreakerSnapshot[];
  diagnostics: import('./systemTelemetry').SystemHealthSnapshot;
  requestId?: string;
}> {
  const res = await authenticatedFetch('/api/system/provider/verify', {
    method: 'POST',
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Failed to verify AI provider connectivity.');
  }
  return (await res.json()) as {
    probe: import('./systemTelemetry').ProviderProbeSnapshot;
    circuitBreakers: import('./resilience').CircuitBreakerSnapshot[];
    diagnostics: import('./systemTelemetry').SystemHealthSnapshot;
    requestId?: string;
  };
}

let lastClientErrorSentAt = 0;

export function reportClientError(payload: {
  component: string;
  summary: string;
  diagnostic?: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  recoveryStatus?: 'recovered' | 'retrying' | 'fallback_used' | 'prevented' | 'failed';
  category?: 'frontend' | 'network' | 'document' | 'validation' | 'auth' | 'ai_model';
}): void {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
  const now = Date.now();
  // Lightweight client-side throttle to avoid reporting storms
  if (now - lastClientErrorSentAt < 1200) return;
  lastClientErrorSentAt = now;

  try {
    void fetch('/api/system/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        component: String(payload.component || 'frontend').slice(0, 80),
        summary: String(payload.summary || 'Client error').slice(0, 200),
        diagnostic: payload.diagnostic ? String(payload.diagnostic).slice(0, 360) : undefined,
        severity: payload.severity ?? 'medium',
        recoveryStatus: payload.recoveryStatus ?? 'recovered',
        category: payload.category ?? 'frontend',
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never throw from telemetry reporting
  }
}

// -------------------- Multimodal Media, Image Studio & Document Export APIs --------------------

const protectedMediaUrlCache = new Map<string, string>();

export function clearProtectedMediaCache(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const objectUrl of protectedMediaUrlCache.values()) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore invalid object URL
      }
    }
  }
  protectedMediaUrlCache.clear();
}

export async function fetchProtectedMediaObjectUrl(url: string): Promise<string> {
  if (!url) throw new Error('Missing media URL.');
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  const cached = protectedMediaUrlCache.get(url);
  if (cached) return cached;

  const res = await authenticatedFetch(url, { timeoutMs: 15_000 });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
    };
    throwIfGuestRestricted(res.status, errPayload, 'file_operations');
    throw new Error(errPayload.error || `Failed to load image (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  protectedMediaUrlCache.set(url, objectUrl);
  return objectUrl;
}

export class ImageGenerationClientError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ImageGenerationClientError';
    this.status = status;
  }
}

export async function uploadMediaImageApi(params: {
  base64Data: string;
  mimeType?: string;
  fileName?: string;
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<ChatImageAttachment> {
  const res = await authenticatedFetch('/api/media/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 25_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    image?: ChatImageAttachment;
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok || !data.image) {
    throwIfGuestRestricted(res.status, data, 'file_operations');
    throw new Error(data.error || 'Could not upload image.');
  }
  return data.image;
}

export interface ImageStudioResult {
  image: ChatImageAttachment;
  caption?: string;
  modelUsed?: string;
  latencyMs?: number;
  guestUsage?: GuestUsageSummary;
}

export async function listImagesApi(): Promise<ChatImageAttachment[]> {
  const res = await authenticatedFetch('/api/images/list', {
    method: 'GET',
    timeoutMs: 15_000,
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
    };
    throwIfGuestRestricted(res.status, errPayload, 'image_studio');
    throw new ImageGenerationClientError(
      errPayload.error || `Failed to load images (HTTP ${res.status}).`,
      res.status
    );
  }
  const data = (await res.json()) as { images?: ChatImageAttachment[] };
  return Array.isArray(data.images) ? data.images : [];
}

export async function generateImageApi(params: {
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<ImageStudioResult> {
  const res = await authenticatedFetch('/api/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 65_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ImageStudioResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (data.guestUsage) {
    setInMemoryGuestUsage(data.guestUsage);
  }
  if (!res.ok || !data.image) {
    throwIfGuestRestricted(res.status, data, 'image_studio');
    throw new ImageGenerationClientError(
      data.error || 'Could not generate image.',
      res.status
    );
  }
  return data as ImageStudioResult;
}

export async function editImageApi(params: {
  prompt: string;
  sourceMediaId?: string;
  sourceBase64?: string;
  sourceMimeType?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<ImageStudioResult> {
  const res = await authenticatedFetch('/api/images/edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 65_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ImageStudioResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (data.guestUsage) {
    setInMemoryGuestUsage(data.guestUsage);
  }
  if (!res.ok || !data.image) {
    throwIfGuestRestricted(res.status, data, 'image_studio');
    throw new ImageGenerationClientError(
      data.error || 'Could not edit image.',
      res.status
    );
  }
  return data as ImageStudioResult;
}

export async function regenerateImageApi(params: {
  sourceMediaId: string;
  prompt?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQualityTier;
  conversationId?: string;
}): Promise<ImageStudioResult> {
  const res = await authenticatedFetch('/api/images/regenerate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 65_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ImageStudioResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (data.guestUsage) {
    setInMemoryGuestUsage(data.guestUsage);
  }
  if (!res.ok || !data.image) {
    throwIfGuestRestricted(res.status, data, 'image_studio');
    throw new ImageGenerationClientError(
      data.error || 'Could not regenerate image.',
      res.status
    );
  }
  return data as ImageStudioResult;
}

export class DocumentGenerationClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DocumentGenerationClientError';
    this.status = status;
  }
}

export async function listUniversalDocumentsApi(): Promise<GeneratedDocumentRecord[]> {
  const res = await authenticatedFetch('/api/documents/list', {
    method: 'GET',
    timeoutMs: 15_000,
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
    };
    throwIfGuestRestricted(res.status, errPayload, 'document_studio');
    throw new DocumentGenerationClientError(
      errPayload.error || `Failed to load documents (HTTP ${res.status}).`,
      res.status
    );
  }
  const data = (await res.json()) as { documents?: GeneratedDocumentRecord[] };
  return Array.isArray(data.documents) ? data.documents : [];
}

export async function generateUniversalDocumentApi(params: {
  prompt: string;
  formats?: UniversalDocumentFormat[];
  category?: DocumentCategory;
  title?: string;
  contextExcerpt?: string;
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<{
  spec: StructuredDocumentSpec;
  documents: GeneratedDocumentRecord[];
  modelUsed: string;
  assistantSummary: string;
  latencyMs: number;
  guestUsage?: GuestUsageSummary;
}> {
  const res = await authenticatedFetch('/api/documents/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 90_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
    guestUsage?: GuestUsageSummary;
    spec?: StructuredDocumentSpec;
    documents?: GeneratedDocumentRecord[];
    modelUsed?: string;
    assistantSummary?: string;
    latencyMs?: number;
  };
  if (!res.ok || !data.documents) {
    throwIfGuestRestricted(res.status, data, 'document_studio');
    throw new DocumentGenerationClientError(
      data.error || 'Could not generate document.',
      res.status
    );
  }
  return {
    spec: data.spec!,
    documents: data.documents,
    modelUsed: data.modelUsed ?? 'gemini-3.5-flash-lite',
    assistantSummary: data.assistantSummary ?? '',
    latencyMs: data.latencyMs ?? 0,
    guestUsage: data.guestUsage,
  };
}

export async function previewUniversalDocumentApi(
  docId: string
): Promise<DocumentPreviewPayload> {
  const res = await authenticatedFetch(
    `/api/documents/${encodeURIComponent(docId)}/preview`,
    {
      method: 'GET',
      timeoutMs: 25_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<DocumentPreviewPayload> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok || !data.document || !data.spec) {
    throwIfGuestRestricted(res.status, data, 'document_studio');
    throw new DocumentGenerationClientError(
      data.error || `Failed to load document preview (HTTP ${res.status}).`,
      res.status
    );
  }
  return {
    document: data.document,
    spec: data.spec,
    extractedText: data.extractedText,
  };
}

export async function performUniversalDocumentActionApi(params: {
  docId: string;
  action: 'edit' | 'convert' | 'regenerate' | 'alternative';
  instruction?: string;
  targetFormat?: UniversalDocumentFormat;
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<DocumentPreviewPayload & { guestUsage?: GuestUsageSummary; modelUsed?: string }> {
  const res = await authenticatedFetch(
    `/api/documents/${encodeURIComponent(params.docId)}/action`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: params.action,
        instruction: params.instruction,
        targetFormat: params.targetFormat,
        conversationId: params.conversationId,
        sourceStudio: params.sourceStudio,
        idempotencyKey: params.idempotencyKey,
      }),
      timeoutMs: 90_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<DocumentPreviewPayload> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
    guestUsage?: GuestUsageSummary;
    modelUsed?: string;
  };
  if (!res.ok || !data.document || !data.spec) {
    throwIfGuestRestricted(res.status, data, 'document_studio');
    throw new DocumentGenerationClientError(
      data.error || `Document action failed (HTTP ${res.status}).`,
      res.status
    );
  }
  return {
    document: data.document,
    spec: data.spec,
    extractedText: data.extractedText,
    guestUsage: data.guestUsage,
    modelUsed: data.modelUsed,
  };
}

export async function downloadUniversalDocumentFile(
  doc: Pick<GeneratedDocumentRecord, 'id' | 'fileName' | 'downloadUrl'>
): Promise<void> {
  const url = doc.downloadUrl || `/api/documents/${encodeURIComponent(doc.id)}/download`;
  const res = await authenticatedFetch(url, {
    method: 'GET',
    timeoutMs: 30_000,
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
    };
    if (!url.startsWith('/api/astro/report/')) {
      throwIfGuestRestricted(res.status, errPayload, 'document_studio');
    }
    throw new DocumentGenerationClientError(
      errPayload.error || `Failed to download ${doc.fileName} (HTTP ${res.status}).`,
      res.status
    );
  }
  const blob = await res.blob();
  if (blob.size === 0) {
    throw new DocumentGenerationClientError(
      `Downloaded file ${doc.fileName} was empty. Please try exporting again.`,
      500
    );
  }
  const headerName = res.headers.get('X-Document-Filename')?.trim();
  const safeFileName = headerName || doc.fileName;
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = safeFileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

export async function listCreationsApi(params?: {
  category?: CreationsFilterCategory;
  query?: string;
  format?: string;
  dateFilter?: CreationsDateFilter;
  sort?: CreationsSortMode;
  limit?: number;
}): Promise<CreationsListResponse> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.query) qs.set('query', params.query);
  if (params?.format) qs.set('format', params.format);
  if (params?.dateFilter) qs.set('dateFilter', params.dateFilter);
  if (params?.sort) qs.set('sort', params.sort);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await authenticatedFetch(`/api/creations${suffix}`, {
    method: 'GET',
    timeoutMs: 15_000,
  });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requiresRegistration?: boolean;
      conversionReason?: GuestConversionReason;
    };
    throwIfGuestRestricted(res.status, errPayload, 'my_creations');
    throw new Error(errPayload.error || `Failed to load creations (HTTP ${res.status}).`);
  }
  return (await res.json()) as CreationsListResponse;
}

export async function persistCreationApi(params: {
  kind: CreationKind;
  assetId?: string;
  idempotencyKey?: string;
  sourceStudio?: AssetSourceStudio;
  conversationId?: string;
  title?: string;
  format?: string;
  category?: string;
  sourcePrompt?: string;
  fallbackTextContent?: string;
  fallbackSvgOrBase64?: string;
  fallbackMimeType?: string;
  aspectRatio?: string;
  quality?: string;
}): Promise<PersistCreationResult> {
  const res = await authenticatedFetch('/api/creations/persist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 30_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PersistCreationResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok || !data.ok || !data.creation) {
    throwIfGuestRestricted(res.status, data, 'my_creations');
    const err = new Error(
      data.error || `Could not save ${params.kind} to your records (HTTP ${res.status}).`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return {
    ok: true,
    creation: data.creation,
    deduplicated: Boolean(data.deduplicated),
    verified: Boolean(data.verified),
  };
}

export async function renameCreationApi(params: {
  kind: CreationKind;
  id: string;
  title: string;
}): Promise<CreationRenameResult> {
  const res = await authenticatedFetch(
    `/api/creations/${encodeURIComponent(params.kind)}/${encodeURIComponent(params.id)}/rename`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: params.title }),
      timeoutMs: 15_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<CreationRenameResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok || !data.ok) {
    throwIfGuestRestricted(res.status, data, 'my_creations');
    throw new Error(data.error || `Could not rename ${params.kind} (HTTP ${res.status}).`);
  }
  return data as CreationRenameResult;
}

export async function deleteCreationApi(params: {
  kind: CreationKind;
  id: string;
}): Promise<CreationDeleteResult> {
  const res = await authenticatedFetch(
    `/api/creations/${encodeURIComponent(params.kind)}/${encodeURIComponent(params.id)}`,
    {
      method: 'DELETE',
      timeoutMs: 20_000,
    }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<CreationDeleteResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok || !data.ok) {
    throwIfGuestRestricted(res.status, data, 'my_creations');
    const err = new Error(
      data.error || `Could not delete ${params.kind} (HTTP ${res.status}).`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as CreationDeleteResult;
}

export async function bulkDeleteCreationsApi(
  items: CreationDeleteItemInput[]
): Promise<BulkDeleteCreationsResult> {
  const res = await authenticatedFetch('/api/creations/bulk-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
    timeoutMs: 30_000,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<BulkDeleteCreationsResult> & {
    error?: string;
    code?: string;
    requiresRegistration?: boolean;
    conversionReason?: GuestConversionReason;
  };
  if (!res.ok) {
    throwIfGuestRestricted(res.status, data, 'my_creations');
    throw new Error(data.error || `Bulk delete failed (HTTP ${res.status}).`);
  }
  return data as BulkDeleteCreationsResult;
}

export async function exportCreationCloudBundleApi(
  kind: CreationKind,
  id: string
): Promise<CloudCreationExportBundle | null> {
  const res = await authenticatedFetch(
    `/api/creations/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/export-cloud-bundle`,
    {
      method: 'GET',
      timeoutMs: 45_000,
    }
  );
  if (res.status === 413 || res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    return null;
  }
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    bundle?: CloudCreationExportBundle;
  } | null;
  return data?.ok && data.bundle ? data.bundle : null;
}

export async function restoreCreationFromCloudApi(
  payload: CloudRestoreRequestPayload
): Promise<{ ok: boolean; restored: boolean; creation: UnifiedCreationRecord }> {
  const res = await authenticatedFetch('/api/creations/restore-from-cloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: 60_000,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    restored?: boolean;
    creation?: UnifiedCreationRecord;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.creation) {
    throw new Error(data.error || `Cloud restore failed (HTTP ${res.status}).`);
  }
  return { ok: true, restored: Boolean(data.restored), creation: data.creation };
}
