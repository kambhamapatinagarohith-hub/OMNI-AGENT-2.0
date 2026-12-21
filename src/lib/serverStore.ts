import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  SPECIALIZED_AGENTS,
  appendTaskExecutionLog,
  prepareTaskForResume,
  type AuditLogEntry,
  type AutonomousTask,
  type MemoryEntry,
  type NotificationItem,
} from './autonomous.ts';
import { ENTERPRISE_SPECIALIST_AGENTS } from './multiAgentRouter.ts';
import type { AgentExecutionLogInput } from './masterOrchestrator.ts';
import type { AttachedDocument } from './documents.ts';
import type { NoteItem } from './notes.ts';
import type { ScheduledAutomation } from './scheduler.ts';
import {
  buildInitialReferenceKnowledgeDocs,
  type KnowledgeDocumentRecord,
} from './ragEngine.ts';
import {
  DEFAULT_SECURITY_POLICY,
  ROLE_DEFINITIONS,
  decryptAtRest,
  decryptAtRestWithKeyRing,
  encryptAtRest,
  encryptAtRestWithKeyRing,
  isEncryptedEnvelope,
  normalizeEnterpriseRole,
  parseEncryptionKeyRingFromEnv,
  type EncryptionKeyRing,
  type EnterprisePermission,
  type EnterpriseRole,
  type SecurityPolicyConfig,
} from './securityGuard.ts';
import {
  AUDIT_GENESIS_HASH,
  SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE,
  SUPER_ADMIN_REGISTRATION_BLOCKED_MESSAGE,
  canonicalizeIdentityEmail,
  computeAuditEntryHash,
  isDelegationCurrentlyActive,
  isProtectedSuperAdminEmail,
  parseConfiguredSuperAdminEmails,
  resolveEffectivePermissions,
  sanitizeDelegatablePermissions,
  sanitizeSuperAdminIdentity,
  slugifyRoleName,
  verifyAuditHashChain,
  type ActiveRoleContext,
  type AuditIntegrityReport,
  type AuthChannel,
  type CustomRoleDefinition,
  type IdentityClass,
  type ProtectedSuperAdminIdentity,
  type RoleDelegationRecord,
  type SanitizedSuperAdminIdentity,
  type SuperAdminDuplicateCandidate,
  type SuperAdminDuplicateReport,
  type SuperAdminRemediationRecord,
} from './superAdminGovernance.ts';
import type {
  ImprovementProposal,
  RegressionRunSummary,
  ResponseQualityEvaluation,
  UserFeedbackEntry,
} from './aiEvaluation.ts';
import type { GeneratedDeliverableRecord } from './deliverables.ts';
import {
  buildInitialAuditDefects,
  type AgentReliabilityRun,
  type DefectRecord,
  type ProductionReadinessRun,
} from './qualityControl.ts';
import type {
  AdminUserRecord,
  UserAccountStatus,
  UserActivityEvent,
  UserActivityEventType,
} from './userAnalytics.ts';
import {
  sanitizeThemePreference,
  type UserThemePreference,
} from './themeEngine.ts';
import {
  sanitizePersonalityPreference,
  type UserPersonalityPreference,
} from './opmie.ts';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyRecoveryCodeHash,
  verifyTotpCode,
  type HashedRecoveryCode,
} from './mfa.ts';
import {
  buildConversationFromAutonomousTask,
  markInterruptedConversationsOnBoot,
  normalizeActorOwnerEmail,
  sanitizeIncomingConversation,
  type PersistedConversationRecord,
} from './acprs.ts';
import {
  sanitizeIncomingProject,
  type PersistedProjectRecord,
} from './projectPersistence.ts';
import type { AstroBirthProfile } from './astro/types.ts';
import type { PersistedItmsState } from './itms/types.ts';
import {
  MAX_RECOVERABLE_PROMPTS_STORED,
  type RecoverableAiPromptRecord,
} from './aiRecoveryStore.ts';
import {
  classifySessionActivity,
  DEFAULT_USER_SESSION_PREFERENCE,
  HEARTBEAT_PERSIST_THROTTLE_MS,
  isValidSessionDurationPreset,
  normalizeSessionGovernancePolicy,
  parseDeviceInfoFromHeaders,
  REFRESH_TOKEN_RACE_GRACE_MS,
  resolveEffectiveSessionBounds,
  sanitizeUserSessionPreference,
  type SessionActivityState,
  type SessionDeviceInfo,
  type SessionDurationPreset,
  type SessionPolicySummary,
  type UserSessionPreference,
} from './sessionManager.ts';
import {
  DEFAULT_TENANT_ID,
  computeProfileChecksum,
  createDefaultTenantRecord,
  normalizeTenantId,
  scanDatabaseIntegrity,
  slugifyTenantName,
  validateImmutableProfileFields,
  type DatabaseIntegrityIncident,
  type ProactiveIntegrityReport,
  type TenantRecord,
  type TenantStatus,
} from './tenantGovernance.ts';
import {
  GUEST_TENANT_ID,
  buildGuestPseudoEmail,
  checkGuestUsageAllowance,
  computeGuestUsageSummary,
  isGuestIdentityId,
  isGuestPseudoEmail,
  isGuestSessionExpired,
  prepareGuestConversationTransfer,
  resolveGuestAccessConfig,
  upsertGuestConversationRecord,
  type GuestAccessConfig,
  type GuestConversionDecision,
  type GuestConversationRecord,
  type GuestSessionState,
  type GuestUsageSummary,
} from './guestAccess.ts';

export interface UserProfileInfo {
  phone?: string;
  jobTitle?: string;
  department?: string;
  organization?: string;
  /** Optional physical/mailing address */
  address?: string;
  bio?: string;
  updatedAt?: string;
}

export interface StoredMfaConfig {
  enabled: boolean;
  secret?: string;
  enabledAt?: string;
  recoveryCodeHashes?: HashedRecoveryCode[];
  pendingSecret?: string;
  pendingCreatedAt?: string;
}

export interface FullUserProfileView {
  id: string;
  fullName: string;
  email: string;
  role: EnterpriseRole;
  tenantId: string;
  profileRevision?: number;
  identityClass?: IdentityClass;
  originalRole?: EnterpriseRole;
  status: UserAccountStatus;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  mfaEnabled: boolean;
  mfaEnabledAt?: string;
  recoveryCodesRemaining: number;
  accountCreatedAt: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  phone?: string;
  jobTitle?: string;
  department?: string;
  organization?: string;
  address?: string;
  bio?: string;
  themePreference?: UserThemePreference | null;
  personalityPreference?: UserPersonalityPreference | null;
  profileUpdatedAt?: string;
}

export interface RecoverySnapshotMetadata {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  reason: 'manual' | 'pre_rollback' | 'auto_checkpoint';
  sizeBytes: number;
  encrypted: boolean;
  checksumSha256: string;
  totalUsers: number;
  totalConversations: number;
  totalTasks: number;
}

export interface StorageEncryptionAuditResult {
  envFlagEnabled: boolean;
  keyConfigured: boolean;
  weakKeyWarning: boolean;
  encryptionActive: boolean;
  misconfigured: boolean;
  keyId: string | null;
  stateFileExists: boolean;
  stateFileEncrypted: boolean;
  stateEnvelopeFormat: 'enc:v2' | 'enc:v1' | 'plaintext' | 'missing';
  backupFileExists: boolean;
  backupFileEncrypted: boolean;
  backupEnvelopeFormat: 'enc:v2' | 'enc:v1' | 'plaintext' | 'missing';
  plaintextLeakDetected: boolean;
  roundTripVerified: boolean;
  failureReason: string | null;
}

export interface StorageHealthSnapshot {
  stateFileExists: boolean;
  backupFileExists: boolean;
  encryptionAtRest: boolean;
  encryptionKeyId?: string | null;
  encryptionFlagEnabled?: boolean;
  encryptionMisconfigured?: boolean;
  encryptionVerifiedOnDisk?: boolean;
  recoveredFromBackup: boolean;
  recoveredInterruptedTasks: number;
  recoveredInterruptedConversations: number;
  stateSizeBytes: number;
  lastBackupAt: string | null;
  totalUsers: number;
  totalConversations: number;
  totalTasks: number;
  integrityChecksumSha256: string | null;
  snapshotCount?: number;
  latestSnapshotAt?: string | null;
  persistedWrites?: number;
  skippedRedundantWrites?: number;
  batchedTransactions?: number;
  failedWrites?: number;
}

export interface StoredCodeToken {
  email: string;
  userId: string;
  codeSalt: string;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
  attempts: number;
}

export interface StoredUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: EnterpriseRole;
  tenantId?: string;
  profileRevision?: number;
  profileChecksum?: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  status?: UserAccountStatus;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  privacyConsentAt?: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  totalSessions?: number;
  totalConversations?: number;
  totalQueries?: number;
  automationExecutions?: number;
  knownConversationIds?: string[];
  themePreference?: UserThemePreference;
  personalityPreference?: UserPersonalityPreference;
  sessionPreference?: UserSessionPreference;
  profile?: UserProfileInfo;
  mfa?: StoredMfaConfig;
  authUid?: string;
  authProvider?: 'local' | 'google' | 'password';
  idempotencyKey?: string;
}

export type RegistrationTelemetryEventType =
  | 'registered'
  | 'verified'
  | 'reconciled'
  | 'login_synced'
  | 'idempotent_replay'
  | 'duplicate_blocked'
  | 'validation_failed'
  | 'reserved_email_blocked'
  | 'auth_db_sync_failed'
  | 'db_write_failed';

export interface RegistrationTelemetryEvent {
  id: string;
  timestamp: string;
  eventType: RegistrationTelemetryEventType;
  emailMasked: string;
  authProvider: 'local' | 'google' | 'password';
  userId?: string;
  detail: string;
}

export interface RegistrationTelemetryState {
  successfulRegistrations: number;
  verifiedRegistrations: number;
  failedRegistrations: number;
  duplicateAttempts: number;
  authDbSyncFailures: number;
  dbWriteFailures: number;
  recoveredIdentities: number;
  idempotentReplays: number;
  lastRegistrationAt: string | null;
  lastFailureAt: string | null;
  lastReconciledAt: string | null;
  recentEvents: RegistrationTelemetryEvent[];
}

export interface IdentityConsistencyIssue {
  code:
    | 'DUPLICATE_EMAIL'
    | 'DUPLICATE_AUTH_UID'
    | 'MISSING_USER_ID'
    | 'INVALID_EMAIL'
    | 'INCOMPLETE_PROFILE'
    | 'ORPHANED_VERIFICATION_TOKEN'
    | 'ORPHANED_PASSWORD_RESET_TOKEN'
    | 'ORPHANED_SESSION'
    | 'EXPIRED_VERIFICATION_TOKEN'
    | 'SUPER_ADMIN_IN_USER_TABLE';
  severity: 'critical' | 'warning';
  referenceId: string;
  detail: string;
  autoFixable: boolean;
}

export interface IdentityConsistencyReport {
  checkedAt: string;
  healthy: boolean;
  totalUsersScanned: number;
  missingOrIncompleteProfiles: number;
  duplicateEmailsCount: number;
  duplicateAuthUidsCount: number;
  orphanedVerificationTokens: number;
  orphanedResetTokens: number;
  orphanedSessions: number;
  expiredVerificationTokens: number;
  issues: IdentityConsistencyIssue[];
}

export interface RegistrationHealthSnapshot {
  generatedAt: string;
  totalRegisteredUsers: number;
  verifiedUsers: number;
  pendingVerificationUsers: number;
  suspendedUsers: number;
  cloudLinkedUsers: number;
  localOnlyUsers: number;
  activeSessionsCount: number;
  counters: {
    successfulRegistrations: number;
    verifiedRegistrations: number;
    failedRegistrations: number;
    duplicateAttempts: number;
    authDbSyncFailures: number;
    dbWriteFailures: number;
    recoveredIdentities: number;
    idempotentReplays: number;
    transientWriteRetries: number;
  };
  storage: {
    stateFileExists: boolean;
    backupFileExists: boolean;
    encryptionAtRest: boolean;
    recoveredFromBackup: boolean;
    stateSizeBytes: number;
    lastPersistedAt: string | null;
    lastBackupAt: string | null;
    integrityChecksumSha256: string | null;
  };
  consistency: IdentityConsistencyReport;
  lastRegistrationAt: string | null;
  lastFailureAt: string | null;
  lastReconciledAt: string | null;
  recentEvents: RegistrationTelemetryEvent[];
}

export type SanitizedUserRecord = AdminUserRecord;

export interface ActiveSessionRecord {
  sessionId: string;
  familyId?: string;
  userId?: string;
  tenantId?: string;
  actor: string;
  email: string;
  displayName: string;
  role: EnterpriseRole;
  issuedAt: string;
  /** Absolute session expiration ISO timestamp. */
  expiresAt: string;
  /** Short-lived access token expiration ISO timestamp. */
  accessExpiresAt?: string;
  /** Rolling inactivity expiration ISO timestamp (absent if idle cutoff disabled). */
  idleExpiresAt?: string;
  inactivityTimeoutMs?: number;
  lastActivityAt?: string;
  lastRefreshAt?: string;
  lastReauthenticatedAt?: string;
  durationPreset?: SessionDurationPreset;
  effectivePreset?: SessionDurationPreset;
  clampedByPolicy?: boolean;
  clampReason?: string | null;
  activityState?: SessionActivityState;
  device?: SessionDeviceInfo;
  suspicious?: boolean;
  suspiciousReasons?: string[];
  mfaVerified?: boolean;
  isCurrent?: boolean;
  identityClass?: IdentityClass;
  originalRole?: EnterpriseRole;
  isAssumingRole?: boolean;
  assumedRole?: EnterpriseRole | null;
  assumedCustomRoleId?: string | null;
  assumedCustomRoleName?: string | null;
  assumedPermissions?: EnterprisePermission[] | null;
  assumedScope?: string | null;
  assumedStartedAt?: string | null;
  activeDelegationId?: string | null;
  activeDelegationScope?: string | null;
  activeDelegationExpiresAt?: string | null;
  effectivePermissions?: EnterprisePermission[];
}

interface HashedTokenEntry {
  salt: string;
  hash: string;
}

export interface PersistedSessionRecord extends ActiveSessionRecord {
  familyId: string;
  refreshTokenSalt: string;
  refreshTokenHash: string;
  previousRefreshTokenSalt?: string;
  previousRefreshTokenHash?: string;
  previousRefreshGraceUntil?: string;
  retiredTokenHashes?: HashedTokenEntry[];
  userAgentHash?: string;
}

export interface StoredTaskRuntimeSnapshot {
  documents: AttachedDocument[];
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
  timeZone?: string;
  actor: string;
}

export interface WorkspacePersistedState {
  tasks: AutonomousTask[];
  schedules: ScheduledAutomation[];
  notifications: NotificationItem[];
  memories: MemoryEntry[];
  auditLogs: AuditLogEntry[];
  users: StoredUserRecord[];
  taskRuntimes: Record<string, StoredTaskRuntimeSnapshot>;
  knowledgeDocs: KnowledgeDocumentRecord[];
  knowledgeSeeded: boolean;
  deliverables: GeneratedDeliverableRecord[];
  evaluations: ResponseQualityEvaluation[];
  feedback: UserFeedbackEntry[];
  proposals: ImprovementProposal[];
  regressionRuns: RegressionRunSummary[];
  securityPolicy: SecurityPolicyConfig;
  revokedSessions?: Array<{ sessionId: string; expiresAt: string }>;
  sessions?: PersistedSessionRecord[];
  defects?: DefectRecord[];
  defectsSeeded?: boolean;
  readinessRuns?: ProductionReadinessRun[];
  agentReliabilityRuns?: AgentReliabilityRun[];
  verificationTokens?: StoredCodeToken[];
  passwordResetTokens?: StoredCodeToken[];
  userActivityEvents?: UserActivityEvent[];
  envAdminThemePreference?: UserThemePreference;
  envAdminPersonalityPreference?: UserPersonalityPreference;
  envAdminSessionPreference?: UserSessionPreference;
  conversations?: PersistedConversationRecord[];
  projects?: PersistedProjectRecord[];
  astroProfiles?: Array<AstroBirthProfile & { ownerEmail: string; tenantId: string }>;
  itmsState?: PersistedItmsState;
  registrationTelemetry?: RegistrationTelemetryState;
  superAdminIdentities?: ProtectedSuperAdminIdentity[];
  protectedSuperAdminEmails?: string[];
  customRoles?: CustomRoleDefinition[];
  roleDelegations?: RoleDelegationRecord[];
  lastRemediationRecord?: SuperAdminRemediationRecord;
  pendingAiRecovery?: RecoverableAiPromptRecord[];
  agentConfigs?: PersistedAgentConfigRecord[];
  agentExecutionLogs?: PersistedAgentExecutionLog[];
  tenants?: TenantRecord[];
  integrityIncidents?: DatabaseIntegrityIncident[];
}

export interface PersistedAgentConfigRecord {
  agentId: string;
  name: string;
  shortName: string;
  category: 'specialist' | 'autonomous';
  platform: string;
  domainGroup: string;
  mission: string;
  keyModules: string[];
  allowedTools: string[];
  enabled: boolean;
  maxConcurrent: number;
  updatedAt: string;
}

export interface PersistedAgentExecutionLog {
  executionId: string;
  requestId: string;
  conversationId?: string;
  ownerEmail?: string;
  tenantId?: string;
  executionLevel: 1 | 2 | 3;
  orchestratorAgentId: string;
  selectedAgentId: string;
  executingAgentId: string;
  agentName: string;
  role: 'primary' | 'collaborator' | 'fallback';
  delegatedBy: string;
  handoffFrom: string[];
  status: 'completed' | 'deduplicated' | 'reassigned' | 'failed' | 'timed_out' | 'skipped';
  attempt: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  fallbackUsed: boolean;
  fallbackOrRecoveryDetail?: string;
  modelUsed?: string;
  timestamp: string;
}

const MAX_REGISTRATION_TELEMETRY_EVENTS = 120;
const TRANSIENT_FS_ERROR_CODES = new Set(['EAGAIN', 'EBUSY', 'EMFILE', 'EPERM']);
const MAX_PERSIST_RETRIES = 3;

function createEmptyRegistrationTelemetry(): RegistrationTelemetryState {
  return {
    successfulRegistrations: 0,
    verifiedRegistrations: 0,
    failedRegistrations: 0,
    duplicateAttempts: 0,
    authDbSyncFailures: 0,
    dbWriteFailures: 0,
    recoveredIdentities: 0,
    idempotentReplays: 0,
    lastRegistrationAt: null,
    lastFailureAt: null,
    lastReconciledAt: null,
    recentEvents: [],
  };
}

function maskEmailForAudit(email: string): string {
  const clean = email.trim().toLowerCase().slice(0, 120);
  const at = clean.indexOf('@');
  if (at <= 0) return 'unknown@domain';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`.slice(0, 120);
}

function sanitizeLoadedTelemetry(raw: unknown): RegistrationTelemetryState {
  const empty = createEmptyRegistrationTelemetry();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const r = raw as Partial<RegistrationTelemetryState>;
  const safeCount = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const safeIso = (v: unknown) =>
    typeof v === 'string' && v.length > 0 && v.length <= 40 ? v : null;
  const events: RegistrationTelemetryEvent[] = Array.isArray(r.recentEvents)
    ? r.recentEvents
        .filter((e): e is RegistrationTelemetryEvent => Boolean(e && typeof e === 'object'))
        .slice(-MAX_REGISTRATION_TELEMETRY_EVENTS)
        .map((e) => ({
          id: typeof e.id === 'string' ? e.id.slice(0, 64) : `reg_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: typeof e.timestamp === 'string' ? e.timestamp.slice(0, 40) : new Date().toISOString(),
          eventType: e.eventType || 'registered',
          emailMasked:
            typeof e.emailMasked === 'string' ? e.emailMasked.slice(0, 120) : 'u***@domain',
          authProvider:
            e.authProvider === 'google' || e.authProvider === 'password' ? e.authProvider : 'local',
          ...(typeof e.userId === 'string' && e.userId ? { userId: e.userId.slice(0, 64) } : {}),
          detail: typeof e.detail === 'string' ? e.detail.slice(0, 240) : '',
        }))
    : [];
  return {
    successfulRegistrations: safeCount(r.successfulRegistrations),
    verifiedRegistrations: safeCount(r.verifiedRegistrations),
    failedRegistrations: safeCount(r.failedRegistrations),
    duplicateAttempts: safeCount(r.duplicateAttempts),
    authDbSyncFailures: safeCount(r.authDbSyncFailures),
    dbWriteFailures: safeCount(r.dbWriteFailures),
    recoveredIdentities: safeCount(r.recoveredIdentities),
    idempotentReplays: safeCount(r.idempotentReplays),
    lastRegistrationAt: safeIso(r.lastRegistrationAt),
    lastFailureAt: safeIso(r.lastFailureAt),
    lastReconciledAt: safeIso(r.lastReconciledAt),
    recentEvents: events,
  };
}

function makeDatabaseWriteError(message: string): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = 503;
  err.code = 'DATABASE_WRITE_FAILED';
  return err;
}

const MAX_TASKS_STORED = 200;
const MAX_SCHEDULES_STORED = 60;
const MAX_NOTIFICATIONS_STORED = 200;
const MAX_MEMORIES_STORED = 200;
const MAX_AUDIT_LOGS_STORED = 500;
const MAX_DELIVERABLES_STORED = 80;
const MAX_EVALUATIONS_STORED = 150;
const MAX_FEEDBACK_STORED = 200;
const MAX_PROPOSALS_STORED = 100;
const MAX_REGRESSION_RUNS_STORED = 30;
const MAX_KNOWLEDGE_DOCS_STORED = 120;
const MAX_REVOKED_SESSIONS_STORED = 500;
const MAX_ACTIVE_SESSIONS_STORED = 250;
const MAX_RETIRED_REFRESH_HASHES = 10;
const MAX_DEFECTS_STORED = 200;
const MAX_READINESS_RUNS_STORED = 30;
const MAX_AGENT_RELIABILITY_RUNS_STORED = 30;
const MAX_ACTIVITY_EVENTS_STORED = 5000;
const MAX_KNOWN_CONVERSATIONS_PER_USER = 500;
const MAX_CONVERSATIONS_STORED = 2000;
const MAX_PROJECTS_STORED = 1000;
const MAX_ASTRO_PROFILES_PER_USER = 30;
const MAX_ASTRO_PROFILES_STORED = 2000;

const PRIORITY_TASK_STATUSES = new Set<string>([
  'running',
  'planning',
  'pending',
  'paused',
  'awaiting_approval',
  'scheduled',
]);

/**
 * Retains active/paused/pending/scheduled tasks ahead of terminal tasks,
 * breaking ties by most recent activity timestamp descending.
 */
export function retainPriorityTasks(
  tasks: AutonomousTask[],
  max: number = MAX_TASKS_STORED
): AutonomousTask[] {
  const limit = Math.max(1, max);
  const scored = [...tasks].sort((a, b) => {
    const aActive = PRIORITY_TASK_STATUSES.has(a.status) ? 1 : 0;
    const bActive = PRIORITY_TASK_STATUSES.has(b.status) ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aTs = Date.parse(a.updatedAt || a.createdAt) || 0;
    const bTs = Date.parse(b.updatedAt || b.createdAt) || 0;
    return bTs - aTs;
  });
  return scored.slice(0, limit);
}

/**
 * Retains conversations fairly across all owners so one heavy user cannot evict
 * other users' recent or pinned chats, always prioritizing pinned threads.
 */
export function retainFairConversations(
  conversations: PersistedConversationRecord[],
  max: number = MAX_CONVERSATIONS_STORED
): PersistedConversationRecord[] {
  const limit = Math.max(1, max);
  if (conversations.length <= limit) {
    return [...conversations].sort(
      (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
    );
  }

  const byOwner = new Map<string, PersistedConversationRecord[]>();
  for (const conv of conversations) {
    const ownerKey = (conv.ownerEmail || '_anonymous').trim().toLowerCase();
    const bucket = byOwner.get(ownerKey);
    if (bucket) bucket.push(conv);
    else byOwner.set(ownerKey, [conv]);
  }

  const ownersCount = Math.max(1, byOwner.size);
  const perUserFloor = Math.max(10, Math.floor(limit / (ownersCount * 2)));
  const selectedIds = new Set<string>();
  const selected: PersistedConversationRecord[] = [];
  const overflow: PersistedConversationRecord[] = [];

  for (const bucket of byOwner.values()) {
    bucket.sort((a, b) => {
      const aPin = a.pinned ? 1 : 0;
      const bPin = b.pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
    });
    for (let i = 0; i < bucket.length; i += 1) {
      if (i < perUserFloor) {
        selected.push(bucket[i]);
        selectedIds.add(bucket[i].id);
      } else {
        overflow.push(bucket[i]);
      }
    }
  }

  // If total reserved seats already exceed limit (many users), keep pinned + newest globally
  if (selected.length >= limit) {
    selected.sort((a, b) => {
      const aPin = a.pinned ? 1 : 0;
      const bPin = b.pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
    });
    return selected
      .slice(0, limit)
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  }

  overflow.sort((a, b) => {
    const aPin = a.pinned ? 1 : 0;
    const bPin = b.pinned ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
  });

  for (const item of overflow) {
    if (selected.length >= limit) break;
    if (!selectedIds.has(item.id)) {
      selected.push(item);
      selectedIds.add(item.id);
    }
  }

  return selected.sort(
    (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  );
}
const MAX_AGENT_EXECUTION_LOGS_STORED = 500;
const MAX_RECOVERY_SNAPSHOTS = 15;
const SAFE_SNAPSHOT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const CODE_TOKEN_TTL_MINUTES = 15;
const MAX_CODE_VERIFY_ATTEMPTS = 5;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hashShortCode(code: string, saltHex: string): string {
  return crypto
    .createHmac('sha256', Buffer.from(saltHex, 'hex'))
    .update(code.trim())
    .digest('hex');
}

function verifyShortCode(code: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const derived = Buffer.from(hashShortCode(code, saltHex), 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

function hashPasswordScrypt(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function verifyPasswordScrypt(password: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashOpaqueToken(token: string, saltHex: string): string {
  return crypto
    .createHmac('sha256', Buffer.from(saltHex, 'hex'))
    .update(token)
    .digest('hex');
}

function verifyOpaqueToken(token: string, saltHex: string, expectedHashHex: string): boolean {
  if (!token || !saltHex || !expectedHashHex) return false;
  try {
    const derived = Buffer.from(hashOpaqueToken(token, saltHex), 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length === 0 || derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export class ServerWorkspaceStore {
  private readonly dataDir: string;
  private readonly outputsDir: string;
  private readonly snapshotsDir: string;
  private readonly stateFilePath: string;
  private readonly backupFilePath: string;
  private readonly sessionSecret: Buffer;
  private readonly encryptionSecret: string | null;
  private readonly encryptionKeyId: string;
  private readonly encryptionKeyRing: EncryptionKeyRing | null;
  private readonly encryptionEnabled: boolean;
  private readonly encryptionFlagEnabled: boolean;
  private readonly encryptionMisconfigured: boolean;
  private readonly encryptionWeakKeyWarning: boolean;
  private knowledgeVersion = 1;
  private readonly revokedSessionIds = new Set<string>();
  private readonly activeSessions = new Map<string, PersistedSessionRecord>();
  private readonly lastSessionActivityPersistMs = new Map<string, number>();
  private readonly guestSessions = new Map<string, GuestSessionState>();
  private guestConfig: GuestAccessConfig = resolveGuestAccessConfig();
  private state: WorkspacePersistedState;
  private recoveredInterruptedCount = 0;
  private recoveredInterruptedConversationsCount = 0;
  private recoveredFromBackup = false;
  private lastIntegrityChecksum: string | null = null;
  private lastBackupAt: string | null = null;
  private lastPersistedAt: string | null = null;
  private transientWriteRetries = 0;
  private persistedWrites = 0;
  private skippedRedundantWrites = 0;
  private batchedTransactions = 0;
  private failedWrites = 0;
  private transactionDepth = 0;
  private transactionDirty = false;

  constructor(baseDir = path.resolve(process.cwd(), '.omniagent_data')) {
    this.dataDir = path.resolve(baseDir);
    this.outputsDir = path.resolve(this.dataDir, 'outputs');
    this.snapshotsDir = path.resolve(this.dataDir, 'snapshots');
    this.stateFilePath = path.resolve(this.dataDir, 'workspace-state.json');
    this.backupFilePath = path.resolve(this.dataDir, 'workspace-state.json.bak');

    const envSecret = process.env.OMNIAGENT_SESSION_SECRET || process.env.SESSION_SECRET;
    this.sessionSecret = envSecret
      ? crypto.createHash('sha256').update(envSecret).digest()
      : crypto.randomBytes(32);

    const encConfig = parseEncryptionKeyRingFromEnv(process.env);
    this.encryptionKeyRing = encConfig.keyRing;
    this.encryptionKeyId = encConfig.primaryKeyId;
    this.encryptionSecret = encConfig.enabled && encConfig.keyRing ? encConfig.keyRing.primarySecret : null;
    this.encryptionEnabled = encConfig.enabled && Boolean(this.encryptionSecret);
    this.encryptionFlagEnabled = encConfig.flagExplicitlyEnabled;
    this.encryptionMisconfigured = encConfig.misconfigured;
    this.encryptionWeakKeyWarning = encConfig.weakKeyWarning;

    fs.mkdirSync(this.outputsDir, { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    const hadStateFile = fs.existsSync(this.stateFilePath);
    this.state = this.loadStateFromDisk();

    if (this.encryptionMisconfigured) {
      this.recordWriteFailureIntegrityIncident(
        'encryption.misconfigured',
        new Error('ENCRYPTION_AT_REST is enabled but OMNIAGENT_DATA_ENCRYPTION_KEY is missing.')
      );
    }

    const bootReport = this.runProactiveDatabaseIntegrityMonitor({
      autoRepair: true,
      autoRepairOrphanTokens: false,
      actor: 'system_boot',
      persistIfChanged: false,
    });

    let needsEncryptionUpgrade = false;
    if (this.encryptionEnabled) {
      try {
        const rawPrimary = hadStateFile ? fs.readFileSync(this.stateFilePath, 'utf8').trim() : '';
        if (!hadStateFile || !rawPrimary.startsWith(`enc:v2:${this.encryptionKeyId}:`)) {
          needsEncryptionUpgrade = true;
        }
        if (fs.existsSync(this.backupFilePath)) {
          const rawBak = fs.readFileSync(this.backupFilePath, 'utf8').trim();
          if (rawBak && !rawBak.startsWith(`enc:v2:${this.encryptionKeyId}:`)) {
            needsEncryptionUpgrade = true;
          }
        }
      } catch {
        needsEncryptionUpgrade = true;
      }
    }

    if (
      this.recoveredInterruptedCount > 0 ||
      this.recoveredInterruptedConversationsCount > 0 ||
      this.recoveredFromBackup ||
      bootReport.autoRepairedCount > 0 ||
      !hadStateFile ||
      needsEncryptionUpgrade
    ) {
      this.persist(needsEncryptionUpgrade);
    }
  }

  isEncryptionAtRestEnabled(): boolean {
    if (!this.encryptionEnabled || !this.encryptionSecret) return false;
    try {
      if (!fs.existsSync(this.stateFilePath)) return false;
      const head = fs.readFileSync(this.stateFilePath, 'utf8').slice(0, 64).trim();
      return isEncryptedEnvelope(head);
    } catch {
      return false;
    }
  }

  verifyStorageEncryptionAtRest(): StorageEncryptionAuditResult {
    const inspectFile = (
      filePath: string
    ): { exists: boolean; format: 'enc:v2' | 'enc:v1' | 'plaintext' | 'missing'; raw: string } => {
      if (!fs.existsSync(filePath)) {
        return { exists: false, format: 'missing', raw: '' };
      }
      const raw = fs.readFileSync(filePath, 'utf8').trim();
      if (raw.startsWith('enc:v2:')) return { exists: true, format: 'enc:v2', raw };
      if (raw.startsWith('enc:v1:')) return { exists: true, format: 'enc:v1', raw };
      return { exists: true, format: 'plaintext', raw };
    };

    const primary = inspectFile(this.stateFilePath);
    const backup = inspectFile(this.backupFilePath);
    const stateFileEncrypted = primary.exists && (primary.format === 'enc:v2' || primary.format === 'enc:v1');
    const backupFileEncrypted =
      !backup.exists || backup.format === 'enc:v2' || backup.format === 'enc:v1';

    const plaintextMarkersRe = /"(users|conversations|passwordHash|messages|verificationTokens)"\s*:/;
    const plaintextLeakDetected =
      (primary.exists && (!stateFileEncrypted || plaintextMarkersRe.test(primary.raw))) ||
      (backup.exists && (!backupFileEncrypted || plaintextMarkersRe.test(backup.raw)));

    let roundTripVerified = false;
    let failureReason: string | null = null;
    if (this.encryptionMisconfigured) {
      failureReason = 'ENCRYPTION_AT_REST=true without OMNIAGENT_DATA_ENCRYPTION_KEY configured.';
    } else if (!this.encryptionEnabled || !this.encryptionSecret) {
      failureReason = 'Encryption key not configured; storage remains unencrypted on disk.';
    } else if (!primary.exists) {
      failureReason = 'Primary state file does not exist on disk yet.';
    } else if (!stateFileEncrypted || !backupFileEncrypted || plaintextLeakDetected) {
      failureReason = 'Plaintext storage bytes or unencrypted backup detected on disk.';
    } else {
      const parsed = this.tryReadParsedState(this.stateFilePath);
      if (!parsed) {
        failureReason = 'Encrypted state file failed authenticated decryption or JSON parsing.';
      } else {
        roundTripVerified = true;
      }
    }

    return {
      envFlagEnabled: this.encryptionFlagEnabled,
      keyConfigured: Boolean(this.encryptionSecret),
      weakKeyWarning: this.encryptionWeakKeyWarning,
      encryptionActive: this.isEncryptionAtRestEnabled(),
      misconfigured: this.encryptionMisconfigured,
      keyId: this.encryptionEnabled ? this.encryptionKeyId : null,
      stateFileExists: primary.exists,
      stateFileEncrypted,
      stateEnvelopeFormat: primary.format,
      backupFileExists: backup.exists,
      backupFileEncrypted,
      backupEnvelopeFormat: backup.format,
      plaintextLeakDetected,
      roundTripVerified,
      failureReason,
    };
  }

  getRecoveredInterruptedCount(): number {
    return this.recoveredInterruptedCount;
  }

  getRecoveredInterruptedConversationsCount(): number {
    return this.recoveredInterruptedConversationsCount;
  }

  getStorageHealth(): StorageHealthSnapshot {
    let stateSizeBytes = 0;
    const stateFileExists = fs.existsSync(this.stateFilePath);
    if (stateFileExists) {
      try {
        stateSizeBytes = fs.statSync(this.stateFilePath).size;
      } catch {
        stateSizeBytes = 0;
      }
    }
    const backupFileExists = fs.existsSync(this.backupFilePath);
    let lastBackupAt = this.lastBackupAt;
    if (!lastBackupAt && backupFileExists) {
      try {
        lastBackupAt = fs.statSync(this.backupFilePath).mtime.toISOString();
      } catch {
        lastBackupAt = null;
      }
    }
    const snaps = this.listRecoverySnapshots();
    const encAudit = this.verifyStorageEncryptionAtRest();
    return {
      stateFileExists,
      backupFileExists,
      encryptionAtRest: encAudit.encryptionActive && encAudit.roundTripVerified,
      encryptionKeyId: encAudit.keyId,
      encryptionFlagEnabled: encAudit.envFlagEnabled,
      encryptionMisconfigured: encAudit.misconfigured,
      encryptionVerifiedOnDisk: encAudit.roundTripVerified,
      recoveredFromBackup: this.recoveredFromBackup,
      recoveredInterruptedTasks: this.recoveredInterruptedCount,
      recoveredInterruptedConversations: this.recoveredInterruptedConversationsCount,
      stateSizeBytes,
      lastBackupAt,
      totalUsers: this.state.users.length,
      totalConversations: (this.state.conversations ?? []).length,
      totalTasks: this.state.tasks.length,
      integrityChecksumSha256: this.lastIntegrityChecksum,
      snapshotCount: snaps.length,
      latestSnapshotAt: snaps[0]?.createdAt ?? null,
      persistedWrites: this.persistedWrites,
      skippedRedundantWrites: this.skippedRedundantWrites,
      batchedTransactions: this.batchedTransactions,
      failedWrites: this.failedWrites,
    };
  }

  /**
   * Batches multiple orchestration mutations into a single atomic fsync write.
   * Nested transactions are coalesced into the outermost commit.
   * If either `fn()` or the final disk write fails, in-memory orchestration collections
   * are rolled back cleanly so existing users, sessions, and workspace state stay intact.
   */
  runInTransaction<T>(fn: () => T): T {
    const isOutermost = this.transactionDepth === 0;
    const rollbackSnapshot = isOutermost
      ? {
          tasks: structuredClone(this.state.tasks),
          schedules: structuredClone(this.state.schedules),
          notifications: structuredClone(this.state.notifications),
          memories: structuredClone(this.state.memories),
          auditLogs: structuredClone(this.state.auditLogs),
          taskRuntimes: structuredClone(this.state.taskRuntimes),
          evaluations: structuredClone(this.state.evaluations),
          tenants: structuredClone(this.state.tenants ?? []),
        }
      : null;

    this.transactionDepth += 1;
    let result: T;
    try {
      result = fn();
    } catch (err) {
      this.transactionDepth = Math.max(0, this.transactionDepth - 1);
      if (isOutermost && rollbackSnapshot) {
        this.state.tasks = rollbackSnapshot.tasks;
        this.state.schedules = rollbackSnapshot.schedules;
        this.state.notifications = rollbackSnapshot.notifications;
        this.state.memories = rollbackSnapshot.memories;
        this.state.auditLogs = rollbackSnapshot.auditLogs;
        this.state.taskRuntimes = rollbackSnapshot.taskRuntimes;
        this.state.evaluations = rollbackSnapshot.evaluations;
        this.state.tenants = rollbackSnapshot.tenants;
        this.transactionDirty = false;
        this.recordWriteFailureIntegrityIncident('runInTransaction', err);
      }
      throw err;
    }

    this.transactionDepth = Math.max(0, this.transactionDepth - 1);
    if (isOutermost && this.transactionDirty) {
      this.transactionDirty = false;
      try {
        this.batchedTransactions += 1;
        this.persist();
      } catch (persistErr) {
        if (rollbackSnapshot) {
          this.state.tasks = rollbackSnapshot.tasks;
          this.state.schedules = rollbackSnapshot.schedules;
          this.state.notifications = rollbackSnapshot.notifications;
          this.state.memories = rollbackSnapshot.memories;
          this.state.auditLogs = rollbackSnapshot.auditLogs;
          this.state.taskRuntimes = rollbackSnapshot.taskRuntimes;
          this.state.evaluations = rollbackSnapshot.evaluations;
          this.state.tenants = rollbackSnapshot.tenants;
        }
        this.recordWriteFailureIntegrityIncident('runInTransaction.persist', persistErr);
        throw persistErr;
      }
    }
    return result;
  }

  private resolveSafeSnapshotPath(snapshotId: string, ext: '.snap' | '.meta.json'): string | null {
    if (!SAFE_SNAPSHOT_ID_RE.test(snapshotId)) return null;
    const resolved = path.resolve(this.snapshotsDir, `${snapshotId}${ext}`);
    const baseWithSep = this.snapshotsDir.endsWith(path.sep)
      ? this.snapshotsDir
      : `${this.snapshotsDir}${path.sep}`;
    if (!resolved.startsWith(baseWithSep)) return null;
    return resolved;
  }

  private pruneOldRecoverySnapshots(): void {
    const all = this.listRecoverySnapshots();
    if (all.length <= MAX_RECOVERY_SNAPSHOTS) return;
    const toRemove = all.slice(MAX_RECOVERY_SNAPSHOTS);
    for (const meta of toRemove) {
      const dataPath = this.resolveSafeSnapshotPath(meta.id, '.snap');
      const metaPath = this.resolveSafeSnapshotPath(meta.id, '.meta.json');
      try {
        if (dataPath && fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      } catch {
        // best-effort pruning
      }
      try {
        if (metaPath && fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      } catch {
        // best-effort pruning
      }
    }
  }

  /**
   * Creates an immutable, SHA-256 checksummed recovery snapshot of the current
   * persisted workspace state inside `.omniagent_data/snapshots/`.
   */
  createRecoverySnapshot(params: {
    label?: string;
    createdBy: string;
    reason?: RecoverySnapshotMetadata['reason'];
  }): RecoverySnapshotMetadata {
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    // Flush latest in-memory state cleanly to disk first
    this.persist();
    const rawDisk = fs.readFileSync(this.stateFilePath, 'utf8');
    const checksumSha256 = crypto.createHash('sha256').update(rawDisk).digest('hex');
    const nowIso = new Date().toISOString();
    const reason = params.reason ?? 'manual';
    const stamp = nowIso.replace(/[-:T.Z]/g, '').slice(0, 14);
    const id = `snap_${stamp}_${crypto.randomBytes(3).toString('hex')}`;
    const label =
      typeof params.label === 'string' && params.label.trim()
        ? params.label.trim().replace(/\s+/g, ' ').slice(0, 100)
        : reason === 'pre_rollback'
          ? 'Automatic pre-rollback safety checkpoint'
          : `Recovery snapshot (${stamp})`;

    const dataPath = this.resolveSafeSnapshotPath(id, '.snap');
    const metaPath = this.resolveSafeSnapshotPath(id, '.meta.json');
    if (!dataPath || !metaPath) {
      throw new Error('Could not resolve safe recovery snapshot path.');
    }

    const tmpData = `${dataPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpData, rawDisk, 'utf8');
    fs.renameSync(tmpData, dataPath);

    const metadata: RecoverySnapshotMetadata = {
      id,
      label,
      createdAt: nowIso,
      createdBy: params.createdBy.trim().slice(0, 120) || 'system',
      reason,
      sizeBytes: Buffer.byteLength(rawDisk, 'utf8'),
      encrypted: isEncryptedEnvelope(rawDisk),
      checksumSha256,
      totalUsers: this.state.users.length,
      totalConversations: (this.state.conversations ?? []).length,
      totalTasks: this.state.tasks.length,
    };

    const tmpMeta = `${metaPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpMeta, JSON.stringify(metadata, null, 2), 'utf8');
    fs.renameSync(tmpMeta, metaPath);

    this.pruneOldRecoverySnapshots();
    return metadata;
  }

  listRecoverySnapshots(): RecoverySnapshotMetadata[] {
    try {
      if (!fs.existsSync(this.snapshotsDir)) return [];
      const entries = fs.readdirSync(this.snapshotsDir);
      const metas: RecoverySnapshotMetadata[] = [];
      for (const name of entries) {
        if (!name.endsWith('.meta.json')) continue;
        const id = name.slice(0, -'.meta.json'.length);
        const metaPath = this.resolveSafeSnapshotPath(id, '.meta.json');
        const dataPath = this.resolveSafeSnapshotPath(id, '.snap');
        if (!metaPath || !dataPath || !fs.existsSync(dataPath)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<RecoverySnapshotMetadata>;
          if (parsed && typeof parsed.id === 'string' && typeof parsed.checksumSha256 === 'string') {
            metas.push({
              id: parsed.id,
              label: typeof parsed.label === 'string' ? parsed.label : parsed.id,
              createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date(0).toISOString(),
              createdBy: typeof parsed.createdBy === 'string' ? parsed.createdBy : 'system',
              reason:
                parsed.reason === 'pre_rollback' || parsed.reason === 'auto_checkpoint'
                  ? parsed.reason
                  : 'manual',
              sizeBytes: Number(parsed.sizeBytes) || 0,
              encrypted: Boolean(parsed.encrypted),
              checksumSha256: parsed.checksumSha256,
              totalUsers: Number(parsed.totalUsers) || 0,
              totalConversations: Number(parsed.totalConversations) || 0,
              totalTasks: Number(parsed.totalTasks) || 0,
            });
          }
        } catch {
          // Skip malformed metadata entry cleanly
        }
      }
      return metas.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    } catch {
      return [];
    }
  }

  verifyRecoverySnapshot(snapshotId: string): {
    valid: boolean;
    error?: string;
    metadata?: RecoverySnapshotMetadata;
  } {
    const dataPath = this.resolveSafeSnapshotPath(snapshotId, '.snap');
    const metaPath = this.resolveSafeSnapshotPath(snapshotId, '.meta.json');
    if (!dataPath || !metaPath) {
      return { valid: false, error: 'Invalid snapshot identifier.' };
    }
    if (!fs.existsSync(dataPath) || !fs.existsSync(metaPath)) {
      return { valid: false, error: 'Recovery snapshot not found.' };
    }
    try {
      const metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as RecoverySnapshotMetadata;
      const rawDisk = fs.readFileSync(dataPath, 'utf8');
      const actualHash = crypto.createHash('sha256').update(rawDisk).digest('hex');
      if (actualHash !== metadata.checksumSha256) {
        return { valid: false, error: 'Snapshot SHA-256 integrity checksum mismatch (file corrupted or modified).' };
      }
      const parsed = this.tryReadParsedState(dataPath);
      if (!parsed) {
        return {
          valid: false,
          error: isEncryptedEnvelope(rawDisk)
            ? 'Encrypted snapshot cannot be decrypted with the current OMNIAGENT_DATA_ENCRYPTION_KEY.'
            : 'Snapshot payload failed JSON structural validation.',
        };
      }
      return { valid: true, metadata };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Unable to verify recovery snapshot.',
      };
    }
  }

  /**
   * Atomically rolls back workspace state to a verified recovery snapshot.
   * Always writes a pre-rollback safety checkpoint first so rollback is reversible.
   */
  restoreRecoverySnapshot(params: {
    snapshotId: string;
    actor: string;
  }): {
    restored: RecoverySnapshotMetadata;
    preRollbackSnapshot: RecoverySnapshotMetadata;
  } {
    const verification = this.verifyRecoverySnapshot(params.snapshotId);
    if (!verification.valid || !verification.metadata) {
      throw new Error(verification.error || 'Snapshot verification failed; rollback aborted.');
    }
    const dataPath = this.resolveSafeSnapshotPath(params.snapshotId, '.snap')!;
    const rawSnapshot = fs.readFileSync(dataPath, 'utf8');
    const preRollbackSnapshot = this.createRecoverySnapshot({
      label: `Pre-rollback checkpoint before ${params.snapshotId}`,
      createdBy: params.actor,
      reason: 'pre_rollback',
    });

    const tmpPath = `${this.stateFilePath}.${process.pid}.restore.tmp`;
    fs.writeFileSync(tmpPath, rawSnapshot, 'utf8');
    fs.renameSync(tmpPath, this.stateFilePath);

    // Reload in-memory state cleanly from the restored primary file
    this.revokedSessionIds.clear();
    this.activeSessions.clear();
    this.lastSessionActivityPersistMs.clear();
    this.recoveredFromBackup = false;
    this.state = this.loadStateFromDisk();
    this.recordAudit({
      actor: params.actor,
      action: 'storage.snapshot_restored',
      category: 'security',
      resource: params.snapshotId,
      outcome: 'completed',
      detail: `Restored workspace state from verified snapshot ${params.snapshotId} (pre-rollback backup: ${preRollbackSnapshot.id}).`,
    });

    return {
      restored: verification.metadata,
      preRollbackSnapshot,
    };
  }

  private tryReadParsedState(filePath: string): Partial<WorkspacePersistedState> | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      const rawFile = fs.readFileSync(filePath, 'utf8').trim();
      if (!rawFile) return null;

      let jsonText = rawFile;
      if (isEncryptedEnvelope(rawFile)) {
        if (this.encryptionKeyRing) {
          jsonText = decryptAtRestWithKeyRing(rawFile, this.encryptionKeyRing);
        } else if (this.encryptionSecret) {
          jsonText = decryptAtRest(rawFile, this.encryptionSecret);
        } else {
          return null;
        }
      }

      const parsed = JSON.parse(jsonText) as Partial<WorkspacePersistedState> | null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      this.lastIntegrityChecksum = crypto.createHash('sha256').update(jsonText).digest('hex');
      return parsed;
    } catch {
      return null;
    }
  }

  private createInitialState(): WorkspacePersistedState {
    return {
      tasks: [],
      schedules: [],
      notifications: [],
      memories: [],
      auditLogs: [],
      users: [],
      taskRuntimes: {},
      knowledgeDocs: buildInitialReferenceKnowledgeDocs(),
      knowledgeSeeded: true,
      deliverables: [],
      evaluations: [],
      feedback: [],
      proposals: [],
      regressionRuns: [],
      securityPolicy: { ...DEFAULT_SECURITY_POLICY },
      revokedSessions: [],
      defects: buildInitialAuditDefects(),
      defectsSeeded: true,
      readinessRuns: [],
      agentReliabilityRuns: [],
      verificationTokens: [],
      passwordResetTokens: [],
      userActivityEvents: [],
      conversations: [],
      projects: [],
      astroProfiles: [],
      registrationTelemetry: createEmptyRegistrationTelemetry(),
      superAdminIdentities: [],
      protectedSuperAdminEmails: parseConfiguredSuperAdminEmails(
        process.env.OMNIAGENT_SUPER_ADMIN_EMAIL,
        process.env.OMNIAGENT_PROTECTED_ADMIN_EMAILS
      ),
      customRoles: [],
      roleDelegations: [],
      pendingAiRecovery: [],
      agentConfigs: buildDefaultPersistedAgentConfigs(new Date().toISOString()),
      agentExecutionLogs: [],
      tenants: [createDefaultTenantRecord()],
      integrityIncidents: [],
    };
  }

  private loadStateFromDisk(): WorkspacePersistedState {
    const initial = this.createInitialState();

    try {
      let parsed = this.tryReadParsedState(this.stateFilePath);
      if (!parsed) {
        const backupParsed = this.tryReadParsedState(this.backupFilePath);
        if (backupParsed) {
          parsed = backupParsed;
          this.recoveredFromBackup = true;
        } else {
          return initial;
        }
      }
      const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
      const nowIso = new Date().toISOString();

      // Recover any background tasks interrupted mid-flight so the persistent worker resumes them automatically
      let recoveredCount = 0;
      const recoveredTasks: AutonomousTask[] = tasks.map((t) => {
        if (t.status === 'running' || t.status === 'planning') {
          recoveredCount++;
          if (t.steps && t.steps.length > 0) {
            const resumed = prepareTaskForResume(t, nowIso, 'pending');
            return {
              ...resumed,
              triggerSource: 'recovery',
              executionLogs: appendTaskExecutionLog(resumed.executionLogs, {
                level: 'warn',
                message: 'Server restarted mid-execution; queued for automatic recovery from last completed step.',
                timestamp: nowIso,
              }),
            };
          }
          return {
            ...t,
            status: 'pending',
            triggerSource: 'recovery',
            workerLockId: undefined,
            leaseExpiresAt: undefined,
            error: undefined,
            updatedAt: nowIso,
            executionLogs: appendTaskExecutionLog(t.executionLogs, {
              level: 'warn',
              message: 'Server restarted during planning; re-queued automatically.',
              timestamp: nowIso,
            }),
          };
        }
        return t.workerLockId ? { ...t, workerLockId: undefined, leaseExpiresAt: undefined } : t;
      });

      this.recoveredInterruptedCount = recoveredCount;

      const taskMap = new Map(recoveredTasks.map((t) => [t.id, t]));
      const rawSchedules = Array.isArray(parsed.schedules) ? parsed.schedules : [];
      const cleanedSchedules: ScheduledAutomation[] = rawSchedules.map((s) => {
        if (s.activeRunTaskId) {
          const activeTask = taskMap.get(s.activeRunTaskId);
          if (
            !activeTask ||
            activeTask.status === 'completed' ||
            activeTask.status === 'failed' ||
            activeTask.status === 'cancelled'
          ) {
            return { ...s, activeRunTaskId: undefined };
          }
        }
        return s;
      });

      const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
      if (recoveredCount > 0) {
        auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          timestamp: nowIso,
          actor: 'background_worker',
          action: 'worker.recovery_enqueued',
          category: 'execution',
          outcome: 'allowed',
          detail: `Recovered ${recoveredCount} interrupted background task(s) on startup.`,
        });
      }

      const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
      const normalizedUsers: StoredUserRecord[] = rawUsers.map((u) => {
        const emailVerified = typeof u.emailVerified === 'boolean' ? u.emailVerified : true;
        const status: UserAccountStatus =
          u.status === 'active' || u.status === 'pending_verification' || u.status === 'suspended'
            ? u.status
            : emailVerified
              ? 'active'
              : 'pending_verification';
        const resolvedTenantId =
          typeof u.tenantId === 'string' && u.tenantId.trim().length > 0
            ? normalizeTenantId(u.tenantId)
            : DEFAULT_TENANT_ID;
        const resolvedRevision =
          typeof u.profileRevision === 'number' && Number.isFinite(u.profileRevision) && u.profileRevision >= 1
            ? Math.floor(u.profileRevision)
            : 1;
        return {
          ...u,
          role: normalizeEnterpriseRole(u.role),
          tenantId: resolvedTenantId,
          profileRevision: resolvedRevision,
          emailVerified,
          status,
          totalSessions: Math.max(0, Number(u.totalSessions) || 0),
          totalConversations: Math.max(0, Number(u.totalConversations) || 0),
          totalQueries: Math.max(0, Number(u.totalQueries) || 0),
          automationExecutions: Math.max(0, Number(u.automationExecutions) || 0),
          knownConversationIds: Array.isArray(u.knownConversationIds)
            ? u.knownConversationIds.filter((c): c is string => typeof c === 'string').slice(-MAX_KNOWN_CONVERSATIONS_PER_USER)
            : [],
          ...(u.themePreference
            ? (() => {
                const cleanPref = sanitizeThemePreference(u.themePreference);
                return cleanPref ? { themePreference: cleanPref } : {};
              })()
            : {}),
          ...(u.sessionPreference
            ? { sessionPreference: sanitizeUserSessionPreference(u.sessionPreference) }
            : {}),
        };
      });

      const hasSeededFlag = typeof parsed.knowledgeSeeded === 'boolean';
      const parsedKnowledge = Array.isArray(parsed.knowledgeDocs) ? parsed.knowledgeDocs : [];
      const shouldSeedKnowledge = !hasSeededFlag && parsedKnowledge.length === 0;

      const rawPolicyInput =
        parsed.securityPolicy && typeof parsed.securityPolicy === 'object'
          ? parsed.securityPolicy
          : {};
      const normalizedGovernance = normalizeSessionGovernancePolicy(rawPolicyInput);
      const mergedPolicy: SecurityPolicyConfig = {
        ...DEFAULT_SECURITY_POLICY,
        ...rawPolicyInput,
        ...normalizedGovernance,
      };

      const nowMs = Date.now();
      const loadedRevoked = Array.isArray(parsed.revokedSessions)
        ? parsed.revokedSessions.filter(
            (r): r is { sessionId: string; expiresAt: string } =>
              Boolean(r) &&
              typeof r.sessionId === 'string' &&
              r.sessionId.trim().length > 0 &&
              typeof r.expiresAt === 'string' &&
              Date.parse(r.expiresAt) > nowMs
          )
        : [];
      for (const r of loadedRevoked) {
        this.revokedSessionIds.add(r.sessionId);
      }

      const loadedSessions = Array.isArray(parsed.sessions)
        ? parsed.sessions
            .filter(
              (s): s is PersistedSessionRecord =>
                Boolean(s) &&
                typeof s.sessionId === 'string' &&
                s.sessionId.trim().length > 0 &&
                !this.revokedSessionIds.has(s.sessionId) &&
                typeof s.email === 'string' &&
                typeof s.expiresAt === 'string' &&
                Date.parse(s.expiresAt) > nowMs &&
                (!s.idleExpiresAt || Date.parse(s.idleExpiresAt) > nowMs) &&
                typeof s.refreshTokenHash === 'string' &&
                typeof s.refreshTokenSalt === 'string'
            )
            .slice(-MAX_ACTIVE_SESSIONS_STORED)
        : [];
      this.activeSessions.clear();
      for (const s of loadedSessions) {
        this.activeSessions.set(s.sessionId, s);
      }

      const hasDefectsSeededFlag = typeof parsed.defectsSeeded === 'boolean';
      const parsedDefects = Array.isArray(parsed.defects) ? parsed.defects : [];
      const shouldSeedDefects = !hasDefectsSeededFlag && parsedDefects.length === 0;

      const rawConversations = Array.isArray(parsed.conversations)
        ? parsed.conversations.filter(
            (c): c is PersistedConversationRecord =>
              Boolean(c) &&
              typeof c.id === 'string' &&
              typeof c.ownerEmail === 'string' &&
              Array.isArray(c.messages)
          )
        : [];
      const convRecovery = markInterruptedConversationsOnBoot(rawConversations, nowIso);
      this.recoveredInterruptedConversationsCount = convRecovery.interruptedCount;
      if (convRecovery.interruptedCount > 0) {
        auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          timestamp: nowIso,
          actor: 'acprs_recovery',
          action: 'acprs.conversations_recovered',
          category: 'execution',
          outcome: 'allowed',
          detail: `Preserved ${convRecovery.interruptedCount} interrupted conversation(s) on startup.`,
        });
      }
      if (this.recoveredFromBackup) {
        auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          timestamp: nowIso,
          actor: 'storage_engine',
          action: 'storage.backup_restored',
          category: 'security',
          outcome: 'allowed',
          detail: 'Primary state file was unreadable; restored last known good rolling backup automatically.',
        });
      }

      return {
        tasks: recoveredTasks,
        schedules: cleanedSchedules,
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        auditLogs,
        users: normalizedUsers,
        taskRuntimes:
          parsed.taskRuntimes && typeof parsed.taskRuntimes === 'object' ? parsed.taskRuntimes : {},
        knowledgeDocs: shouldSeedKnowledge ? buildInitialReferenceKnowledgeDocs() : parsedKnowledge,
        knowledgeSeeded: true,
        deliverables: Array.isArray(parsed.deliverables) ? parsed.deliverables : [],
        evaluations: Array.isArray(parsed.evaluations) ? parsed.evaluations : [],
        feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [],
        proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
        regressionRuns: Array.isArray(parsed.regressionRuns) ? parsed.regressionRuns : [],
        securityPolicy: mergedPolicy,
        revokedSessions: loadedRevoked.slice(-MAX_REVOKED_SESSIONS_STORED),
        sessions: loadedSessions,
        defects: shouldSeedDefects ? buildInitialAuditDefects() : parsedDefects,
        defectsSeeded: true,
        readinessRuns: Array.isArray(parsed.readinessRuns) ? parsed.readinessRuns : [],
        agentReliabilityRuns: Array.isArray(parsed.agentReliabilityRuns)
          ? parsed.agentReliabilityRuns
          : [],
        verificationTokens: Array.isArray(parsed.verificationTokens)
          ? parsed.verificationTokens.filter((t) => t && Date.parse(t.expiresAt) > nowMs)
          : [],
        passwordResetTokens: Array.isArray(parsed.passwordResetTokens)
          ? parsed.passwordResetTokens.filter((t) => t && Date.parse(t.expiresAt) > nowMs)
          : [],
        userActivityEvents: Array.isArray(parsed.userActivityEvents)
          ? parsed.userActivityEvents.slice(-MAX_ACTIVITY_EVENTS_STORED)
          : [],
        agentConfigs: mergeSyncedAgentConfigs(
          Array.isArray(parsed.agentConfigs) ? parsed.agentConfigs : [],
          nowIso
        ),
        agentExecutionLogs: Array.isArray(parsed.agentExecutionLogs)
          ? parsed.agentExecutionLogs.slice(-MAX_AGENT_EXECUTION_LOGS_STORED)
          : [],
        ...(parsed.envAdminThemePreference
          ? (() => {
              const cleanEnvPref = sanitizeThemePreference(parsed.envAdminThemePreference);
              return cleanEnvPref ? { envAdminThemePreference: cleanEnvPref } : {};
            })()
          : {}),
        ...(parsed.envAdminPersonalityPreference
          ? (() => {
              const cleanPersPref = sanitizePersonalityPreference(parsed.envAdminPersonalityPreference);
              return cleanPersPref ? { envAdminPersonalityPreference: cleanPersPref } : {};
            })()
          : {}),
        ...(parsed.envAdminSessionPreference
          ? {
              envAdminSessionPreference: sanitizeUserSessionPreference(
                parsed.envAdminSessionPreference
              ),
            }
          : {}),
        conversations: retainFairConversations(convRecovery.records, MAX_CONVERSATIONS_STORED),
        projects: Array.isArray(parsed.projects)
          ? parsed.projects
              .filter(
                (p): p is PersistedProjectRecord =>
                  Boolean(p) &&
                  typeof p.id === 'string' &&
                  typeof p.ownerEmail === 'string' &&
                  typeof p.name === 'string'
              )
              .slice(0, MAX_PROJECTS_STORED)
          : [],
        astroProfiles: Array.isArray(parsed.astroProfiles)
          ? parsed.astroProfiles
              .filter(
                (ap) =>
                  Boolean(ap) &&
                  typeof ap.id === 'string' &&
                  typeof ap.ownerEmail === 'string' &&
                  typeof ap.birthDate === 'string'
              )
              .slice(0, MAX_ASTRO_PROFILES_STORED)
          : [],
        ...(parsed.itmsState && typeof parsed.itmsState === 'object' && parsed.itmsState.version === 1
          ? { itmsState: parsed.itmsState }
          : {}),
        registrationTelemetry: sanitizeLoadedTelemetry(parsed.registrationTelemetry),
        superAdminIdentities: Array.isArray(parsed.superAdminIdentities)
          ? parsed.superAdminIdentities
              .filter(
                (a): a is ProtectedSuperAdminIdentity =>
                  Boolean(a) && typeof a.id === 'string' && typeof a.email === 'string'
              )
              .map((a) => ({
                ...a,
                email: a.email.trim().toLowerCase().slice(0, 120),
                canonicalEmail: canonicalizeIdentityEmail(a.email),
                displayName:
                  typeof a.displayName === 'string' && a.displayName.trim().length >= 2
                    ? a.displayName.trim().slice(0, 80)
                    : 'Super Admin',
                role: 'admin' as const,
                identityClass: 'super_admin' as const,
                status: 'active' as const,
                emailVerified: true as const,
                totalSessions: Math.max(0, Number(a.totalSessions) || 0),
                protectedReason:
                  typeof a.protectedReason === 'string' && a.protectedReason.trim()
                    ? a.protectedReason.trim().slice(0, 200)
                    : 'Authoritative platform owner identity',
                ...(a.themePreference
                  ? (() => {
                      const cleanPref = sanitizeThemePreference(a.themePreference);
                      return cleanPref ? { themePreference: cleanPref } : {};
                    })()
                  : {}),
                ...(a.personalityPreference
                  ? (() => {
                      const cleanPers = sanitizePersonalityPreference(a.personalityPreference);
                      return cleanPers ? { personalityPreference: cleanPers } : {};
                    })()
                  : {}),
                ...(a.sessionPreference
                  ? { sessionPreference: sanitizeUserSessionPreference(a.sessionPreference) }
                  : {}),
              }))
          : [],
        protectedSuperAdminEmails: Array.from(
          new Set([
            ...parseConfiguredSuperAdminEmails(
              process.env.OMNIAGENT_SUPER_ADMIN_EMAIL,
              process.env.OMNIAGENT_PROTECTED_ADMIN_EMAILS
            ),
            ...(Array.isArray(parsed.protectedSuperAdminEmails)
              ? parsed.protectedSuperAdminEmails
                  .filter((e): e is string => typeof e === 'string' && e.includes('@'))
                  .map((e) => e.trim().toLowerCase().slice(0, 120))
              : []),
          ])
        ),
        customRoles: Array.isArray(parsed.customRoles)
          ? parsed.customRoles
              .filter(
                (r): r is CustomRoleDefinition =>
                  Boolean(r) && typeof r.id === 'string' && typeof r.name === 'string'
              )
              .map((r) => ({
                ...r,
                permissions: sanitizeDelegatablePermissions(r.permissions),
                active: r.active !== false,
              }))
          : [],
        roleDelegations: Array.isArray(parsed.roleDelegations)
          ? parsed.roleDelegations
              .filter(
                (d): d is RoleDelegationRecord =>
                  Boolean(d) && typeof d.id === 'string' && typeof d.userId === 'string'
              )
              .map((d) => ({
                ...d,
                role: normalizeEnterpriseRole(d.role) === 'admin' ? 'operator' : normalizeEnterpriseRole(d.role),
                permissions: sanitizeDelegatablePermissions(d.permissions),
              }))
          : [],
        ...(parsed.lastRemediationRecord && typeof parsed.lastRemediationRecord === 'object'
          ? { lastRemediationRecord: parsed.lastRemediationRecord }
          : {}),
        pendingAiRecovery: Array.isArray(parsed.pendingAiRecovery)
          ? parsed.pendingAiRecovery
              .filter(
                (r): r is RecoverableAiPromptRecord =>
                  Boolean(r) &&
                  typeof r.id === 'string' &&
                  typeof r.requestId === 'string' &&
                  typeof r.ownerEmail === 'string' &&
                  typeof r.promptText === 'string'
              )
              .slice(0, MAX_RECOVERABLE_PROMPTS_STORED)
          : [],
        tenants: (() => {
          const rawTenants = Array.isArray(parsed.tenants)
            ? parsed.tenants.filter(
                (t): t is TenantRecord =>
                  Boolean(t) && typeof t.id === 'string' && typeof t.name === 'string'
              )
            : [];
          const normalizedTenants = rawTenants.map((t) => ({
            ...t,
            id: normalizeTenantId(t.id),
            slug: slugifyTenantName(t.slug || t.name || t.id),
            status: (t.status === 'suspended' || t.status === 'archived' ? t.status : 'active') as TenantStatus,
          }));
          if (!normalizedTenants.some((t) => t.id === DEFAULT_TENANT_ID)) {
            normalizedTenants.unshift(createDefaultTenantRecord(nowIso));
          }
          return normalizedTenants;
        })(),
        integrityIncidents: Array.isArray(parsed.integrityIncidents)
          ? parsed.integrityIncidents.slice(-200)
          : [],
      };
    } catch {
      return initial;
    }
  }

  private persist(forceWrite = false): void {
    if (this.transactionDepth > 0 && !forceWrite) {
      this.transactionDirty = true;
      return;
    }
    // Keep only runtime snapshots referenced by retained active/recent tasks
    const retainedTasks = retainPriorityTasks(this.state.tasks, MAX_TASKS_STORED);
    this.state.tasks = retainedTasks;
    const validTaskIds = new Set(retainedTasks.map((t) => t.id));
    const prunedRuntimes: Record<string, StoredTaskRuntimeSnapshot> = {};
    for (const [taskId, rt] of Object.entries(this.state.taskRuntimes)) {
      if (validTaskIds.has(taskId)) {
        prunedRuntimes[taskId] = rt;
      }
    }
    this.state.taskRuntimes = prunedRuntimes;

    const nowMs = Date.now();
    const activeRevoked = (this.state.revokedSessions ?? [])
      .filter((r) => Date.parse(r.expiresAt) > nowMs)
      .slice(-MAX_REVOKED_SESSIONS_STORED);
    this.state.revokedSessions = activeRevoked;

    this.pruneExpiredSessions(nowMs);
    const activeSessionsList = [...this.activeSessions.values()]
      .sort((a, b) => Date.parse(b.lastActivityAt ?? b.issuedAt) - Date.parse(a.lastActivityAt ?? a.issuedAt))
      .slice(0, MAX_ACTIVE_SESSIONS_STORED);
    this.state.sessions = activeSessionsList;

    const retainedConversations = retainFairConversations(
      this.state.conversations ?? [],
      MAX_CONVERSATIONS_STORED
    );
    this.state.conversations = retainedConversations;

    const payload: WorkspacePersistedState = {
      tasks: retainedTasks,
      schedules: this.state.schedules.slice(0, MAX_SCHEDULES_STORED),
      notifications: this.state.notifications.slice(0, MAX_NOTIFICATIONS_STORED),
      memories: this.state.memories.slice(0, MAX_MEMORIES_STORED),
      auditLogs: this.state.auditLogs.slice(0, MAX_AUDIT_LOGS_STORED),
      users: this.state.users,
      taskRuntimes: prunedRuntimes,
      knowledgeDocs: this.state.knowledgeDocs.slice(0, MAX_KNOWLEDGE_DOCS_STORED),
      knowledgeSeeded: true,
      deliverables: this.state.deliverables.slice(0, MAX_DELIVERABLES_STORED),
      evaluations: this.state.evaluations.slice(0, MAX_EVALUATIONS_STORED),
      feedback: this.state.feedback.slice(0, MAX_FEEDBACK_STORED),
      proposals: this.state.proposals.slice(0, MAX_PROPOSALS_STORED),
      regressionRuns: this.state.regressionRuns.slice(0, MAX_REGRESSION_RUNS_STORED),
      securityPolicy: this.state.securityPolicy,
      revokedSessions: activeRevoked,
      sessions: activeSessionsList,
      defects: (this.state.defects ?? []).slice(0, MAX_DEFECTS_STORED),
      defectsSeeded: true,
      readinessRuns: (this.state.readinessRuns ?? []).slice(0, MAX_READINESS_RUNS_STORED),
      agentReliabilityRuns: (this.state.agentReliabilityRuns ?? []).slice(
        0,
        MAX_AGENT_RELIABILITY_RUNS_STORED
      ),
      verificationTokens: (this.state.verificationTokens ?? []).filter(
        (t) => Date.parse(t.expiresAt) > nowMs
      ),
      passwordResetTokens: (this.state.passwordResetTokens ?? []).filter(
        (t) => Date.parse(t.expiresAt) > nowMs
      ),
      userActivityEvents: (this.state.userActivityEvents ?? []).slice(-MAX_ACTIVITY_EVENTS_STORED),
      ...(this.state.envAdminThemePreference
        ? { envAdminThemePreference: this.state.envAdminThemePreference }
        : {}),
      ...(this.state.envAdminPersonalityPreference
        ? { envAdminPersonalityPreference: this.state.envAdminPersonalityPreference }
        : {}),
      ...(this.state.envAdminSessionPreference
        ? { envAdminSessionPreference: this.state.envAdminSessionPreference }
        : {}),
      conversations: retainedConversations,
      ...(this.state.itmsState ? { itmsState: this.state.itmsState } : {}),
      registrationTelemetry: this.ensureTelemetryState(),
      superAdminIdentities: this.state.superAdminIdentities ?? [],
      protectedSuperAdminEmails: this.getProtectedSuperAdminEmails(),
      customRoles: this.state.customRoles ?? [],
      roleDelegations: this.state.roleDelegations ?? [],
      ...(this.state.lastRemediationRecord
        ? { lastRemediationRecord: this.state.lastRemediationRecord }
        : {}),
      pendingAiRecovery: (this.state.pendingAiRecovery ?? []).slice(0, MAX_RECOVERABLE_PROMPTS_STORED),
      agentConfigs: this.state.agentConfigs ?? [],
      agentExecutionLogs: (this.state.agentExecutionLogs ?? []).slice(
        -MAX_AGENT_EXECUTION_LOGS_STORED
      ),
      tenants:
        this.state.tenants && this.state.tenants.length > 0
          ? this.state.tenants
          : [createDefaultTenantRecord()],
      integrityIncidents: (this.state.integrityIncidents ?? []).slice(-200),
    };

    const serialized = JSON.stringify(payload, null, 2);
    const nextChecksum = crypto.createHash('sha256').update(serialized).digest('hex');
    if (!forceWrite && this.lastIntegrityChecksum === nextChecksum && fs.existsSync(this.stateFilePath)) {
      this.skippedRedundantWrites += 1;
      return;
    }
    const diskContent =
      this.encryptionEnabled && this.encryptionSecret
        ? encryptAtRestWithKeyRing(serialized, {
            secret: this.encryptionSecret,
            keyId: this.encryptionKeyId,
          })
        : serialized;

    const tmpPath = `${this.stateFilePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    let lastErr: unknown = null;

    for (let attempt = 1; attempt <= MAX_PERSIST_RETRIES; attempt += 1) {
      let fd: number | null = null;
      try {
        fd = fs.openSync(tmpPath, 'w', 0o600);
        fs.writeFileSync(fd, diskContent, 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = null;

        // Maintain an encrypted rolling backup of the previous valid state file for crash/corruption recovery
        if (fs.existsSync(this.stateFilePath)) {
          try {
            const prevRaw = fs.readFileSync(this.stateFilePath, 'utf8').trim();
            let bakContent = prevRaw;
            if (this.encryptionEnabled && this.encryptionSecret) {
              if (!prevRaw.startsWith(`enc:v2:${this.encryptionKeyId}:`)) {
                const prevParsed = this.tryReadParsedState(this.stateFilePath);
                const prevPlain = prevParsed ? JSON.stringify(prevParsed, null, 2) : serialized;
                bakContent = encryptAtRestWithKeyRing(prevPlain, {
                  secret: this.encryptionSecret,
                  keyId: this.encryptionKeyId,
                });
              }
            }
            const bakTmp = `${this.backupFilePath}.${process.pid}.tmp`;
            const bakFd = fs.openSync(bakTmp, 'w', 0o600);
            fs.writeFileSync(bakFd, bakContent, 'utf8');
            fs.fsyncSync(bakFd);
            fs.closeSync(bakFd);
            fs.renameSync(bakTmp, this.backupFilePath);
            this.lastBackupAt = new Date().toISOString();
          } catch {
            // Backup failure must not block atomic primary rename
          }
        }

        fs.renameSync(tmpPath, this.stateFilePath);
        this.lastIntegrityChecksum = nextChecksum;
        this.lastPersistedAt = new Date().toISOString();
        this.persistedWrites += 1;
        return;
      } catch (err) {
        lastErr = err;
        if (fd !== null) {
          try {
            fs.closeSync(fd);
          } catch {
            // ignore close error on failure path
          }
        }
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup error
        }
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (attempt < MAX_PERSIST_RETRIES && TRANSIENT_FS_ERROR_CODES.has(code)) {
          this.transientWriteRetries += 1;
          // Brief synchronous backoff before retrying atomic rename/write
          const waitUntil = Date.now() + 20 * attempt;
          while (Date.now() < waitUntil) {
            // intentional short spin for sync persistence retry
          }
          continue;
        }
        break;
      }
    }

    this.failedWrites += 1;
    const telemetry = this.ensureTelemetryState();
    telemetry.dbWriteFailures += 1;
    telemetry.lastFailureAt = new Date().toISOString();
    throw makeDatabaseWriteError(
      `Failed to persist workspace state reliably: ${lastErr instanceof Error ? lastErr.message : 'unknown I/O error'}`
    );
  }

  private ensureTelemetryState(): RegistrationTelemetryState {
    if (!this.state.registrationTelemetry) {
      this.state.registrationTelemetry = createEmptyRegistrationTelemetry();
    }
    return this.state.registrationTelemetry;
  }

  private appendRegistrationTelemetryEvent(params: {
    eventType: RegistrationTelemetryEventType;
    email: string;
    authProvider?: 'local' | 'google' | 'password';
    userId?: string;
    detail: string;
    increment?:
      | 'successfulRegistrations'
      | 'verifiedRegistrations'
      | 'failedRegistrations'
      | 'duplicateAttempts'
      | 'authDbSyncFailures'
      | 'dbWriteFailures'
      | 'recoveredIdentities'
      | 'idempotentReplays';
    persistBestEffort?: boolean;
  }): void {
    const t = this.ensureTelemetryState();
    const nowIso = new Date().toISOString();
    if (params.increment) {
      t[params.increment] += 1;
    }
    if (params.eventType === 'registered') {
      t.lastRegistrationAt = nowIso;
    }
    if (
      params.eventType === 'db_write_failed' ||
      params.eventType === 'auth_db_sync_failed' ||
      params.eventType === 'validation_failed'
    ) {
      t.lastFailureAt = nowIso;
    }
    if (params.eventType === 'reconciled') {
      t.lastReconciledAt = nowIso;
    }
    t.recentEvents.push({
      id: `regevt_${crypto.randomBytes(5).toString('hex')}`,
      timestamp: nowIso,
      eventType: params.eventType,
      emailMasked: maskEmailForAudit(params.email),
      authProvider: params.authProvider ?? 'local',
      ...(params.userId ? { userId: params.userId } : {}),
      detail: params.detail.trim().slice(0, 240),
    });
    if (t.recentEvents.length > MAX_REGISTRATION_TELEMETRY_EVENTS) {
      t.recentEvents = t.recentEvents.slice(-MAX_REGISTRATION_TELEMETRY_EVENTS);
    }
    if (params.persistBestEffort) {
      try {
        this.persist();
      } catch {
        // Telemetry write failure must never mask the primary error response
      }
    }
  }

  /**
   * Reads back the primary persisted state file from disk and verifies the
   * expected user identity record actually exists and matches key invariants.
   */
  private verifyPersistedUserOnDisk(
    userId: string,
    email: string,
    expectations?: {
      emailVerified?: boolean;
      status?: UserAccountStatus;
      authUid?: string;
      tenantId?: string;
    }
  ): { checksumSha256: string; persistedAt: string } {
    const cleanEmail = this.normalizeEmail(email);
    const prevChecksum = this.lastIntegrityChecksum;
    const parsed = this.tryReadParsedState(this.stateFilePath);
    if (!parsed || !Array.isArray(parsed.users)) {
      this.lastIntegrityChecksum = prevChecksum;
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted state could not be read back from storage.'
      );
    }
    const found = parsed.users.find(
      (u) => u && u.id === userId && this.normalizeEmail(String(u.email || '')) === cleanEmail
    );
    if (!found) {
      throw makeDatabaseWriteError(
        'Database write verification failed: newly written user profile was not found in persisted storage.'
      );
    }
    if (
      expectations?.emailVerified !== undefined &&
      Boolean(found.emailVerified) !== expectations.emailVerified
    ) {
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted email verification flag mismatch.'
      );
    }
    if (expectations?.status !== undefined && found.status !== expectations.status) {
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted account status mismatch.'
      );
    }
    if (expectations?.authUid !== undefined && found.authUid !== expectations.authUid) {
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted authentication UID mapping mismatch.'
      );
    }
    if (
      expectations?.tenantId !== undefined &&
      normalizeTenantId(found.tenantId) !== normalizeTenantId(expectations.tenantId)
    ) {
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted workspace tenant mapping mismatch.'
      );
    }
    return {
      checksumSha256: this.lastIntegrityChecksum ?? '',
      persistedAt: this.lastPersistedAt ?? new Date().toISOString(),
    };
  }

  // -------------------- Authentication, RBAC & Active Sessions --------------------

  isEnvPasscodeConfigured(): boolean {
    const passcode = process.env.OMNIAGENT_OPERATOR_PASSCODE;
    return typeof passcode === 'string' && passcode.trim().length > 0;
  }

  isAuthInitialized(): boolean {
    return (
      this.isEnvPasscodeConfigured() ||
      this.state.users.length > 0 ||
      (this.state.superAdminIdentities?.some((a) => Boolean(a.hasLocalPassword && a.passwordHash)) ??
        false)
    );
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase().slice(0, 120);
  }

  /**
   * Returns the single authoritative primary reserved Super Admin email address.
   * Configured via OMNIAGENT_SUPER_ADMIN_EMAIL or defaults to the verified platform owner.
   */
  getReservedSuperAdminEmail(): string {
    const raw = process.env.OMNIAGENT_SUPER_ADMIN_EMAIL || 'kambhamapatinagarohith@gmail.com';
    return this.normalizeEmail(raw);
  }

  /**
   * Returns the complete authoritative protected Super Admin identity email registry
   * merged from environment configuration, persisted registry, and stored Super Admin records.
   */
  getProtectedSuperAdminEmails(): string[] {
    const set = new Set<string>(
      parseConfiguredSuperAdminEmails(
        process.env.OMNIAGENT_SUPER_ADMIN_EMAIL,
        process.env.OMNIAGENT_PROTECTED_ADMIN_EMAILS
      )
    );
    for (const e of this.state?.protectedSuperAdminEmails ?? []) {
      const clean = this.normalizeEmail(e);
      if (clean && clean.includes('@')) set.add(clean);
    }
    for (const a of this.state?.superAdminIdentities ?? []) {
      const clean = this.normalizeEmail(a.email);
      if (clean && clean.includes('@')) set.add(clean);
    }
    return [...set];
  }

  /**
   * True when the submitted email (exact normalized or Gmail/Googlemail canonical alias)
   * belongs to the authoritative protected Super Admin identity registry.
   */
  isSuperAdminEmail(email: string): boolean {
    return isProtectedSuperAdminEmail(email, this.getProtectedSuperAdminEmails());
  }

  private findSuperAdminIdentity(emailOrId: string): ProtectedSuperAdminIdentity | undefined {
    const list = this.state.superAdminIdentities ?? [];
    const trimmed = typeof emailOrId === 'string' ? emailOrId.trim() : '';
    if (!trimmed) return undefined;
    const byId = list.find((a) => a.id === trimmed);
    if (byId) return byId;
    const clean = this.normalizeEmail(trimmed);
    const canonical = canonicalizeIdentityEmail(clean);
    return list.find(
      (a) => this.normalizeEmail(a.email) === clean || canonicalizeIdentityEmail(a.email) === canonical
    );
  }

  listSuperAdminIdentities(): SanitizedSuperAdminIdentity[] {
    return (this.state.superAdminIdentities ?? []).map(sanitizeSuperAdminIdentity);
  }

  getSuperAdminIdentity(email?: string): SanitizedSuperAdminIdentity | null {
    const targetEmail = email ? this.normalizeEmail(email) : this.getReservedSuperAdminEmail();
    const matched = this.findSuperAdminIdentity(targetEmail);
    return matched ? sanitizeSuperAdminIdentity(matched) : null;
  }

  private generateUniqueSuperAdminId(): string {
    const list = this.state.superAdminIdentities ?? [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = `adm_${crypto.randomBytes(8).toString('hex')}`;
      if (!list.some((a) => a.id === candidate)) {
        return candidate;
      }
    }
    return `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  private assertNotSuperAdminEmailForRegistration(email: string, context: string): void {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !this.isSuperAdminEmail(cleanEmail)) return;
    this.appendRegistrationTelemetryEvent({
      eventType: 'reserved_email_blocked',
      email: cleanEmail,
      detail: `Blocked normal user registration/workflow (${context}) on protected Super Admin email.`,
      increment: 'failedRegistrations',
      persistBestEffort: true,
    });
    const reservedErr = new Error(SUPER_ADMIN_REGISTRATION_BLOCKED_MESSAGE);
    (reservedErr as Error & { statusCode?: number; code?: string; redirectTo?: string }).statusCode = 403;
    (reservedErr as Error & { statusCode?: number; code?: string; redirectTo?: string }).code =
      'SUPER_ADMIN_EMAIL_RESERVED';
    (reservedErr as Error & { statusCode?: number; code?: string; redirectTo?: string }).redirectTo =
      'super_admin_login';
    throw reservedErr;
  }

  /**
   * Idempotently creates or updates an isolated permanent Super Admin identity inside
   * `superAdminIdentities` (`adm_...`). NEVER inserts into the registered `users` table.
   */
  ensureSuperAdminIdentity(params: {
    email: string;
    displayName?: string;
    authUid?: string;
    authProvider?: 'local' | 'google' | 'password';
    password?: string;
    passwordSalt?: string;
    passwordHash?: string;
    hasLocalPassword?: boolean;
    themePreference?: UserThemePreference;
    personalityPreference?: UserPersonalityPreference;
    sessionPreference?: UserSessionPreference;
    profile?: UserProfileInfo;
    mfa?: StoredMfaConfig;
    protectedReason?: string;
    remediatedFromUserId?: string;
    skipPersist?: boolean;
  }): ProtectedSuperAdminIdentity {
    const cleanEmail = this.normalizeEmail(params.email);
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      throw new Error('A valid Super Admin email address is required.');
    }
    if (!this.isSuperAdminEmail(cleanEmail)) {
      const err = new Error('This email address is not registered in the Super Admin identity registry.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'NOT_SUPER_ADMIN';
      throw err;
    }

    const list = this.state.superAdminIdentities ?? [];
    const canonical = canonicalizeIdentityEmail(cleanEmail);
    const existingIdx = list.findIndex(
      (a) => this.normalizeEmail(a.email) === cleanEmail || canonicalizeIdentityEmail(a.email) === canonical
    );
    const nowIso = new Date().toISOString();

    if (params.authUid) {
      const conflictUser = this.state.users.find(
        (u) => u.authUid === params.authUid && !this.isSuperAdminEmail(u.email)
      );
      if (conflictUser) {
        const err = new Error(
          'Identity conflict: this authentication UID is already bound to a different account.'
        );
        (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
        (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
        throw err;
      }
      const conflictAdmin = list.find(
        (a, i) => i !== existingIdx && a.authUid === params.authUid
      );
      if (conflictAdmin) {
        const err = new Error(
          'Identity conflict: this authentication UID is already bound to another Super Admin identity.'
        );
        (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
        (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
        throw err;
      }
    }

    if (existingIdx >= 0) {
      const cur = list[existingIdx];
      let nextSalt = cur.passwordSalt;
      let nextHash = cur.passwordHash;
      let nextHasLocal = cur.hasLocalPassword;
      if (params.password && params.password.length >= 6) {
        nextSalt = crypto.randomBytes(16).toString('hex');
        nextHash = hashPasswordScrypt(params.password, nextSalt);
        nextHasLocal = true;
      } else if (params.passwordSalt && params.passwordHash && params.hasLocalPassword) {
        nextSalt = params.passwordSalt;
        nextHash = params.passwordHash;
        nextHasLocal = true;
      }
      const updated: ProtectedSuperAdminIdentity = {
        ...cur,
        displayName:
          params.displayName && params.displayName.trim().length >= 2 && cur.displayName === 'Super Admin'
            ? params.displayName.trim().slice(0, 80)
            : cur.displayName,
        role: 'admin',
        identityClass: 'super_admin',
        status: 'active',
        emailVerified: true,
        emailVerifiedAt: cur.emailVerifiedAt ?? nowIso,
        ...(params.authUid ? { authUid: params.authUid } : {}),
        authProvider: params.authProvider ?? cur.authProvider ?? 'local',
        ...(nextSalt && nextHash ? { passwordSalt: nextSalt, passwordHash: nextHash } : {}),
        hasLocalPassword: Boolean(nextHasLocal && nextSalt && nextHash),
        ...(params.themePreference && !cur.themePreference
          ? { themePreference: params.themePreference }
          : {}),
        ...(params.personalityPreference && !cur.personalityPreference
          ? { personalityPreference: params.personalityPreference }
          : {}),
        ...(params.sessionPreference && !cur.sessionPreference
          ? { sessionPreference: params.sessionPreference }
          : {}),
        ...(params.profile && !cur.profile ? { profile: params.profile } : {}),
        ...(params.mfa?.enabled && !cur.mfa?.enabled ? { mfa: params.mfa } : {}),
        ...(params.remediatedFromUserId && !cur.remediatedFromUserId
          ? { remediatedFromUserId: params.remediatedFromUserId }
          : {}),
        updatedAt: nowIso,
      };
      list[existingIdx] = updated;
      this.state.superAdminIdentities = list;
      if (!params.skipPersist) this.persist();
      return updated;
    }

    // Check canonical email to preserve primary configured email address
    const canonicalOwnerEmail =
      this.getProtectedSuperAdminEmails().find(
        (reg) => canonicalizeIdentityEmail(reg) === canonical
      ) || cleanEmail;

    let passwordSalt: string | undefined;
    let passwordHash: string | undefined;
    let hasLocalPassword = false;
    if (params.password && params.password.length >= 6) {
      passwordSalt = crypto.randomBytes(16).toString('hex');
      passwordHash = hashPasswordScrypt(params.password, passwordSalt);
      hasLocalPassword = true;
    } else if (params.passwordSalt && params.passwordHash && params.hasLocalPassword) {
      passwordSalt = params.passwordSalt;
      passwordHash = params.passwordHash;
      hasLocalPassword = true;
    }

    const displayName =
      params.displayName && params.displayName.trim().length >= 2
        ? params.displayName.trim().slice(0, 80)
        : canonicalOwnerEmail === 'kambhamapatinagarohith@gmail.com'
          ? 'K. Naga Rohith'
          : canonicalOwnerEmail.split('@')[0]?.slice(0, 80) || 'Super Admin';

    const created: ProtectedSuperAdminIdentity = {
      id: this.generateUniqueSuperAdminId(),
      email: canonicalOwnerEmail,
      canonicalEmail: canonical,
      displayName,
      role: 'admin',
      identityClass: 'super_admin',
      status: 'active',
      emailVerified: true,
      emailVerifiedAt: nowIso,
      ...(params.authUid ? { authUid: params.authUid } : {}),
      authProvider: params.authProvider ?? 'local',
      ...(passwordSalt && passwordHash ? { passwordSalt, passwordHash } : {}),
      hasLocalPassword,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso,
      lastActiveAt: nowIso,
      totalSessions: 0,
      ...(params.themePreference ? { themePreference: params.themePreference } : {}),
      ...(params.personalityPreference ? { personalityPreference: params.personalityPreference } : {}),
      ...(params.sessionPreference ? { sessionPreference: params.sessionPreference } : {}),
      ...(params.profile ? { profile: params.profile } : {}),
      ...(params.mfa ? { mfa: params.mfa } : {}),
      protectedReason:
        params.protectedReason?.trim().slice(0, 200) ||
        'Authoritative permanent Super Admin identity',
      ...(params.remediatedFromUserId ? { remediatedFromUserId: params.remediatedFromUserId } : {}),
    };

    list.push(created);
    this.state.superAdminIdentities = list;
    this.state.protectedSuperAdminEmails = this.getProtectedSuperAdminEmails();
    if (!params.skipPersist) this.persist();
    return created;
  }

  private verifyPersistedSuperAdminOnDisk(
    adminId: string,
    email: string,
    expectations?: { authUid?: string }
  ): { checksumSha256: string; persistedAt: string } {
    const cleanCanonical = canonicalizeIdentityEmail(email);
    const prevChecksum = this.lastIntegrityChecksum;
    const parsed = this.tryReadParsedState(this.stateFilePath);
    if (!parsed || !Array.isArray(parsed.superAdminIdentities)) {
      this.lastIntegrityChecksum = prevChecksum;
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted Super Admin identity store could not be read back.'
      );
    }
    const found = parsed.superAdminIdentities.find(
      (a) =>
        a &&
        a.id === adminId &&
        canonicalizeIdentityEmail(String(a.email || '')) === cleanCanonical &&
        a.role === 'admin' &&
        a.identityClass === 'super_admin'
    );
    if (!found) {
      throw makeDatabaseWriteError(
        'Database write verification failed: persisted Super Admin identity was not found on disk.'
      );
    }
    if (expectations?.authUid !== undefined && found.authUid !== expectations.authUid) {
      throw makeDatabaseWriteError(
        'Database write verification failed: Super Admin authentication UID mismatch.'
      );
    }
    return {
      checksumSha256: this.lastIntegrityChecksum ?? '',
      persistedAt: this.lastPersistedAt ?? new Date().toISOString(),
    };
  }

  /**
   * Database-level identity constraint enforcement executed before every transactional persist:
   * 1. Rejects any NEW normal-user record matching a protected Super Admin email (exact or Gmail alias).
   * 2. Enforces unique normalized email addresses across registered users.
   * 3. Enforces unique canonical emails across Super Admin identities.
   * 4. Enforces 1:1 unique authUid mappings across both tables combined.
   */
  private assertDatabaseIdentityInvariants(prevUsers: StoredUserRecord[]): void {
    const prevLegacyUserIds = new Set(
      prevUsers.filter((u) => this.isSuperAdminEmail(u.email)).map((u) => u.id)
    );
    const seenUserIds = new Set<string>();
    const seenUserEmails = new Set<string>();
    const seenAuthUids = new Map<string, string>();
    const knownTenantIds = new Set(
      (this.state.tenants && this.state.tenants.length > 0
        ? this.state.tenants
        : [createDefaultTenantRecord()]
      ).map((t) => t.id)
    );

    for (const u of this.state.users) {
      if (!u.id || typeof u.id !== 'string' || u.id.trim().length === 0) {
        const err = new Error('Database constraint violation: user account requires an immutable User ID.');
        (err as Error & { statusCode?: number; code?: string }).statusCode = 400;
        (err as Error & { statusCode?: number; code?: string }).code = 'MISSING_USER_ID';
        throw err;
      }
      if (seenUserIds.has(u.id)) {
        const err = new Error('Database constraint violation: duplicate User ID detected.');
        (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
        (err as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_USER_ID';
        throw err;
      }
      seenUserIds.add(u.id);

      const effectiveTenantId = u.tenantId ? normalizeTenantId(u.tenantId) : DEFAULT_TENANT_ID;
      if (!knownTenantIds.has(effectiveTenantId)) {
        const err = new Error(`Database constraint violation: unknown tenant "${effectiveTenantId}".`);
        (err as Error & { statusCode?: number; code?: string }).statusCode = 400;
        (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_TENANT_REFERENCE';
        throw err;
      }

      const cleanEmail = this.normalizeEmail(u.email || '');
      if (this.isSuperAdminEmail(cleanEmail) && !prevLegacyUserIds.has(u.id)) {
        const err = new Error(SUPER_ADMIN_REGISTRATION_BLOCKED_MESSAGE);
        (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
        (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_EMAIL_RESERVED';
        throw err;
      }
      if (cleanEmail) {
        if (seenUserEmails.has(cleanEmail)) {
          const err = new Error('Database constraint violation: duplicate user email address.');
          (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
          (err as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_EMAIL';
          throw err;
        }
        seenUserEmails.add(cleanEmail);
      }
      if (u.authUid) {
        const prevOwner = seenAuthUids.get(u.authUid);
        if (prevOwner && prevOwner !== u.id) {
          const err = new Error('Database constraint violation: duplicate authentication UID.');
          (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
          (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
          throw err;
        }
        seenAuthUids.set(u.authUid, u.id);
      }
    }

    const seenAdminCanonical = new Set<string>();
    for (const a of this.state.superAdminIdentities ?? []) {
      const canonical = canonicalizeIdentityEmail(a.email || '');
      if (canonical) {
        if (seenAdminCanonical.has(canonical)) {
          const err = new Error('Database constraint violation: duplicate Super Admin identity.');
          (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
          (err as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_SUPER_ADMIN';
          throw err;
        }
        seenAdminCanonical.add(canonical);
      }
      if (a.role !== 'admin' || a.identityClass !== 'super_admin') {
        const err = new Error('Database constraint violation: Super Admin authority is immutable.');
        (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
        (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
        throw err;
      }
      if (a.authUid) {
        const prevOwner = seenAuthUids.get(a.authUid);
        if (prevOwner && prevOwner !== a.id) {
          const err = new Error(
            'Database constraint violation: authentication UID already assigned to another identity.'
          );
          (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
          (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
          throw err;
        }
        seenAuthUids.set(a.authUid, a.id);
      }
    }
  }

  private generateUniqueUserId(): string {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = `usr_${crypto.randomBytes(8).toString('hex')}`;
      if (!this.state.users.some((u) => u.id === candidate)) {
        return candidate;
      }
    }
    return `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  private computeUserChecksum(u: StoredUserRecord): string {
    return computeProfileChecksum({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      createdAt: u.createdAt,
      tenantId: u.tenantId ?? DEFAULT_TENANT_ID,
      role: normalizeEnterpriseRole(u.role),
      authUid: u.authUid,
      organization: u.profile?.organization,
      jobTitle: u.profile?.jobTitle,
      department: u.profile?.department,
      phone: u.profile?.phone,
      profileRevision: u.profileRevision ?? 1,
    });
  }

  private ensureDefaultTenant(): TenantRecord {
    const list = this.state.tenants ?? [];
    let existing = list.find((t) => t.id === DEFAULT_TENANT_ID);
    if (!existing) {
      existing = createDefaultTenantRecord();
      list.unshift(existing);
      this.state.tenants = list;
    }
    return existing;
  }

  private resolveValidTenantId(requested?: string | null): string {
    this.ensureDefaultTenant();
    if (!requested || !requested.trim()) {
      return DEFAULT_TENANT_ID;
    }
    const clean = normalizeTenantId(requested);
    const slugMatch = slugifyTenantName(requested);
    const matched = (this.state.tenants ?? []).find(
      (t) => t.id === clean || t.slug === clean || t.slug === slugMatch
    );
    if (!matched) {
      const err = new Error(`Workspace tenant "${requested.trim()}" was not found.`);
      (err as Error & { statusCode?: number; code?: string }).statusCode = 400;
      (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_TENANT_ID';
      throw err;
    }
    if (matched.status !== 'active') {
      const err = new Error(`Workspace tenant "${matched.name}" is currently ${matched.status}.`);
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'TENANT_SUSPENDED';
      throw err;
    }
    return matched.id;
  }

  listTenants(options?: { tenantId?: string }): TenantRecord[] {
    this.ensureDefaultTenant();
    const list = this.state.tenants ?? [];
    const filtered = options?.tenantId
      ? list.filter((t) => t.id === normalizeTenantId(options.tenantId))
      : list;
    return filtered.map((t) => ({ ...t }));
  }

  getTenant(tenantId: string): TenantRecord | null {
    this.ensureDefaultTenant();
    const clean = normalizeTenantId(tenantId);
    const matched = (this.state.tenants ?? []).find((t) => t.id === clean || t.slug === clean);
    return matched ? { ...matched } : null;
  }

  createTenant(params: {
    id?: string;
    name: string;
    slug?: string;
    plan?: 'standard' | 'enterprise';
    domain?: string;
    maxUsers?: number;
    actor: string;
  }): TenantRecord {
    this.ensureDefaultTenant();
    const cleanName = typeof params.name === 'string' ? params.name.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
    if (!cleanName || cleanName.length < 2) {
      throw new Error('Tenant organization name must be at least 2 characters.');
    }
    const slug = slugifyTenantName(params.slug || cleanName);
    const id = params.id ? normalizeTenantId(params.id) : normalizeTenantId(`tenant_${slug.replace(/-/g, '_')}`);
    const list = this.state.tenants ?? [];
    if (list.some((t) => t.id === id || t.slug === slug)) {
      const err = new Error(`A workspace tenant with id "${id}" or slug "${slug}" already exists.`);
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_TENANT';
      throw err;
    }
    const nowIso = new Date().toISOString();
    const record: TenantRecord = {
      id,
      slug,
      name: cleanName,
      status: 'active',
      plan: params.plan === 'standard' ? 'standard' : 'enterprise',
      ...(params.domain?.trim() ? { domain: params.domain.trim().toLowerCase().slice(0, 120) } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: this.normalizeEmail(params.actor) || 'super_admin',
      ...(typeof params.maxUsers === 'number' && Number.isFinite(params.maxUsers) && params.maxUsers > 0
        ? { maxUsers: Math.floor(params.maxUsers) }
        : {}),
    };
    list.push(record);
    this.state.tenants = list;
    this.persist();
    this.recordAudit({
      actor: params.actor,
      action: 'tenant.created',
      category: 'security',
      resource: record.id,
      outcome: 'allowed',
      detail: `Created isolated workspace tenant "${record.name}" (${record.id}).`,
    });
    return { ...record };
  }

  assignUserTenant(params: {
    userId: string;
    tenantId: string;
    actor: string;
  }): { user: SanitizedUserRecord; revokedSessions: number } {
    if (this.findSuperAdminIdentity(params.userId)) {
      const err = new Error('Super Admin identity retains global governance context and cannot be bound to a restricted tenant.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    const idx = this.state.users.findIndex((u) => u.id === params.userId);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const target = this.state.users[idx];
    if (this.isSuperAdminEmail(target.email)) {
      const err = new Error('Protected Super Admin identity cannot be reassigned.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    const nextTenantId = this.resolveValidTenantId(params.tenantId);
    const updatedUser: StoredUserRecord = {
      ...target,
      tenantId: nextTenantId,
      profileRevision: (target.profileRevision ?? 1) + 1,
    };
    updatedUser.profileChecksum = this.computeUserChecksum(updatedUser);
    this.state.users[idx] = updatedUser;
    const revokedSessions = this.revokeAllSessionsForEmail(target.email);
    this.persist();
    this.recordAudit({
      actor: params.actor,
      action: 'tenant.user_assigned',
      category: 'security',
      resource: `${target.id}->${nextTenantId}`,
      outcome: 'allowed',
      detail: `Assigned account ${target.id} to tenant ${nextTenantId} (revoked ${revokedSessions} existing session(s)).`,
    });
    return { user: this.sanitizeUser(updatedUser), revokedSessions };
  }

  private recordWriteFailureIntegrityIncident(operation: string, err: unknown): void {
    const message = err instanceof Error ? err.message : 'Database transaction or write failure.';
    const incident: DatabaseIntegrityIncident = {
      id: `inc_${crypto.randomBytes(6).toString('hex')}`,
      code: 'DB_WRITE_FAILURE',
      severity: 'critical',
      entityType: 'database',
      entityId: operation.slice(0, 64),
      message: `${operation}: ${message}`.slice(0, 240),
      autoRepaired: true,
      repairAction: 'Transaction rolled back safely; existing persisted records preserved.',
      detectedAt: new Date().toISOString(),
    };
    const list = this.state.integrityIncidents ?? [];
    list.push(incident);
    this.state.integrityIncidents = list.slice(-200);
  }

  listIntegrityIncidents(limit = 50): DatabaseIntegrityIncident[] {
    const all = this.state.integrityIncidents ?? [];
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    return all.slice(-safeLimit).reverse();
  }

  runProactiveDatabaseIntegrityMonitor(opts?: {
    autoRepair?: boolean;
    autoRepairOrphanTokens?: boolean;
    actor?: string;
    persistIfChanged?: boolean;
  }): ProactiveIntegrityReport {
    const nowIso = new Date().toISOString();
    const autoRepair = opts?.autoRepair !== false;
    const autoRepairOrphanTokens = opts?.autoRepairOrphanTokens !== false;
    let mutated = false;

    if (!Array.isArray(this.state.tenants) || !this.state.tenants.some((t) => t.id === DEFAULT_TENANT_ID)) {
      this.ensureDefaultTenant();
      mutated = true;
    }

    const report = scanDatabaseIntegrity(
      {
        superAdminEmail: this.getReservedSuperAdminEmail(),
        superAdminId: this.findSuperAdminIdentity(this.getReservedSuperAdminEmail())?.id,
        tenants: this.state.tenants ?? [],
        users: this.state.users.map((u) => ({
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          role: u.role,
          status: u.status ?? 'active',
          createdAt: u.createdAt,
          tenantId: u.tenantId,
          authUid: u.authUid,
          organization: u.profile?.organization,
          jobTitle: u.profile?.jobTitle,
          department: u.profile?.department,
          phone: u.profile?.phone,
          profileRevision: u.profileRevision,
          profileChecksum: u.profileChecksum,
        })),
        verificationTokens: (this.state.verificationTokens ?? []).map((t) => ({
          tokenHash: t.codeHash,
          userId: t.userId,
          email: t.email,
        })),
        activeSessions: [...this.activeSessions.values()].map((s) => ({
          sessionId: s.sessionId,
          userId: s.userId ?? '',
          email: s.email,
          tenantId: s.tenantId,
          identityClass: s.identityClass,
        })),
        tasks: this.state.tasks.map((t) => ({
          id: t.id,
          tenantId: t.tenantId,
          ownerEmail: t.ownerEmail,
        })),
        conversations: (this.state.conversations ?? []).map((c) => ({
          id: c.id,
          tenantId: c.tenantId,
          ownerEmail: c.ownerEmail,
        })),
      },
      { nowIso }
    );

    if (autoRepair && report.issuesFound.length > 0) {
      const validUserIds = new Set(this.state.users.map((u) => u.id));
      for (const issue of report.issuesFound) {
        if (
          issue.entityType === 'session' &&
          (issue.code === 'SESSION_USER_MISSING' ||
            issue.code === 'SESSION_EMAIL_MISMATCH' ||
            issue.code === 'SESSION_TENANT_MISMATCH')
        ) {
          const sid = issue.entityId;
          const existing = this.activeSessions.get(sid);
          if (existing) {
            this.activeSessions.delete(sid);
            this.lastSessionActivityPersistMs.delete(sid);
            this.revokedSessionIds.add(sid);
            const rev = this.state.revokedSessions ?? [];
            if (!rev.some((r) => r.sessionId === sid)) {
              rev.push({
                sessionId: sid,
                expiresAt: existing.expiresAt || new Date(Date.now() + 7 * 86400_000).toISOString(),
              });
              this.state.revokedSessions = rev.slice(-MAX_REVOKED_SESSIONS_STORED);
            }
            mutated = true;
          }
          issue.autoRepaired = true;
          issue.repairAction = 'Quarantined and revoked inconsistent session safely.';
        } else if (issue.code === 'ORPHANED_VERIFICATION_TOKEN' && autoRepairOrphanTokens) {
          const beforeLen = (this.state.verificationTokens ?? []).length;
          this.state.verificationTokens = (this.state.verificationTokens ?? []).filter((t) =>
            validUserIds.has(t.userId)
          );
          if ((this.state.verificationTokens ?? []).length !== beforeLen) {
            mutated = true;
          }
          issue.autoRepaired = true;
          issue.repairAction = 'Purged orphaned verification token without affecting active accounts.';
        } else if (issue.code === 'MISSING_PROFILE_FIELDS') {
          const uIdx = this.state.users.findIndex((u) => u.id === issue.entityId);
          if (uIdx >= 0) {
            const cur = this.state.users[uIdx];
            const repaired: StoredUserRecord = {
              ...cur,
              displayName:
                cur.displayName && cur.displayName.trim().length > 0
                  ? cur.displayName
                  : cur.email.split('@')[0]?.slice(0, 80) || 'Workspace User',
              createdAt: cur.createdAt && cur.createdAt.trim().length > 0 ? cur.createdAt : nowIso,
            };
            repaired.profileChecksum = this.computeUserChecksum(repaired);
            this.state.users[uIdx] = repaired;
            mutated = true;
            issue.autoRepaired = true;
            issue.repairAction = 'Restored missing profile metadata safely.';
          }
        }
      }
      report.autoRepairedCount = report.issuesFound.filter((i) => i.autoRepaired).length;
      report.unresolvedCriticalCount = report.issuesFound.filter(
        (i) => i.severity === 'critical' && !i.autoRepaired
      ).length;
    }

    if (report.issuesFound.length > 0) {
      const existingInc = this.state.integrityIncidents ?? [];
      this.state.integrityIncidents = [...existingInc, ...report.issuesFound].slice(-200);
      const actor = opts?.actor || 'integrity_monitor';
      if (actor !== 'system_boot_quiet') {
        const criticalCount = report.issuesFound.filter((i) => i.severity === 'critical').length;
        if (criticalCount > 0) {
          this.state.notifications.unshift({
            id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
            type: 'important_finding',
            title: 'Database Integrity Monitor Alert',
            message: `Detected ${report.issuesFound.length} integrity issue(s) (${report.autoRepairedCount} auto-repaired, ${report.unresolvedCriticalCount} unresolved critical).`,
            createdAt: nowIso,
            read: false,
          });
          this.state.notifications = this.state.notifications.slice(0, MAX_NOTIFICATIONS_STORED);
        }
        const resolvedPrevHash =
          (this.state.auditLogs.length > 0 ? this.state.auditLogs[0].entryHash : undefined) ??
          AUDIT_GENESIS_HASH;
        const audId = `aud_${crypto.randomBytes(6).toString('hex')}`;
        const detail = `Integrity scan checked ${report.checkedCounts.users} user(s) & ${report.checkedCounts.sessions} session(s): ${report.issuesFound.length} issue(s), ${report.autoRepairedCount} auto-repaired.`;
        const baseAudit = {
          id: audId,
          timestamp: nowIso,
          actor,
          action: 'database.proactive_integrity_scan',
          category: 'security' as const,
          outcome: (report.unresolvedCriticalCount > 0 ? 'blocked' : 'allowed') as 'blocked' | 'allowed',
          detail,
        };
        this.state.auditLogs.unshift({
          ...baseAudit,
          prevHash: resolvedPrevHash,
          entryHash: computeAuditEntryHash(resolvedPrevHash, baseAudit),
        });
        this.state.auditLogs = this.state.auditLogs.slice(0, MAX_AUDIT_LOGS_STORED);
      }
      if (opts?.persistIfChanged !== false) {
        this.persist();
      }
    } else if (mutated && opts?.persistIfChanged !== false) {
      this.persist();
    }

    return report;
  }

  /**
   * Executes an identity mutation transactionally in memory, enforces database-level
   * identity invariants, and rolls back if validation or atomic disk persistence throws.
   */
  private runIdentityTransaction<T>(
    mutate: () => T,
    verifyAfterPersist?: (result: T) => void
  ): T {
    const prevUsers = this.state.users.map((u) => ({ ...u }));
    const prevAdmins = (this.state.superAdminIdentities ?? []).map((a) => ({ ...a }));
    const prevTenants = (this.state.tenants ?? []).map((t) => ({ ...t }));
    const prevVerificationTokens = (this.state.verificationTokens ?? []).map((t) => ({ ...t }));
    const prevActivityEvents = (this.state.userActivityEvents ?? []).slice();
    const prevTelemetry = sanitizeLoadedTelemetry(this.state.registrationTelemetry);
    let prevDiskContent: string | null = null;
    try {
      if (fs.existsSync(this.stateFilePath)) {
        prevDiskContent = fs.readFileSync(this.stateFilePath, 'utf8');
      }
    } catch {
      prevDiskContent = null;
    }

    try {
      const result = mutate();
      this.assertDatabaseIdentityInvariants(prevUsers);
      this.persist();
      if (verifyAfterPersist) {
        verifyAfterPersist(result);
      }
      return result;
    } catch (err) {
      const dbWriteFailureDelta = Math.max(
        0,
        (this.state.registrationTelemetry?.dbWriteFailures ?? 0) - prevTelemetry.dbWriteFailures
      );
      this.state.users = prevUsers;
      this.state.superAdminIdentities = prevAdmins;
      this.state.tenants = prevTenants;
      this.state.verificationTokens = prevVerificationTokens;
      this.state.userActivityEvents = prevActivityEvents;
      this.state.registrationTelemetry = {
        ...prevTelemetry,
        dbWriteFailures: prevTelemetry.dbWriteFailures + dbWriteFailureDelta,
        failedRegistrations: prevTelemetry.failedRegistrations + 1,
        lastFailureAt: new Date().toISOString(),
      };
      this.recordWriteFailureIntegrityIncident('runIdentityTransaction', err);
      // If persist wrote partial/unverified bytes, roll back the disk file cleanly
      if (prevDiskContent !== null) {
        try {
          const rbTmp = `${this.stateFilePath}.${process.pid}.rb.tmp`;
          fs.writeFileSync(rbTmp, prevDiskContent, 'utf8');
          fs.renameSync(rbTmp, this.stateFilePath);
        } catch {
          // Disk remains unwritable; in-memory rollback already succeeded
        }
      }
      throw err;
    }
  }

  private sanitizeUser(u: StoredUserRecord): SanitizedUserRecord {
    const emailVerified = typeof u.emailVerified === 'boolean' ? u.emailVerified : true;
    const status: UserAccountStatus =
      u.status === 'active' || u.status === 'pending_verification' || u.status === 'suspended'
        ? u.status
        : emailVerified
          ? 'active'
          : 'pending_verification';
    return {
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      role: normalizeEnterpriseRole(u.role),
      tenantId: u.tenantId ? normalizeTenantId(u.tenantId) : DEFAULT_TENANT_ID,
      profileRevision: u.profileRevision ?? 1,
      status,
      emailVerified,
      emailVerifiedAt: u.emailVerifiedAt,
      mfaEnabled: Boolean(u.mfa?.enabled && u.mfa?.secret),
      ...(u.profile?.organization ? { organization: u.profile.organization } : {}),
      ...(u.profile?.jobTitle ? { jobTitle: u.profile.jobTitle } : {}),
      ...(u.profile?.department ? { department: u.profile.department } : {}),
      ...(u.profile?.phone ? { phone: u.profile.phone } : {}),
      privacyConsentAt: u.privacyConsentAt,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      lastActiveAt: u.lastActiveAt,
      totalSessions: Math.max(0, Number(u.totalSessions) || 0),
      totalConversations: Math.max(0, Number(u.totalConversations) || 0),
      totalQueries: Math.max(0, Number(u.totalQueries) || 0),
      automationExecutions: Math.max(0, Number(u.automationExecutions) || 0),
    };
  }

  private appendActivityEvent(
    userId: string,
    type: UserActivityEventType,
    detail?: string,
    timestampIso?: string
  ): void {
    const list = this.state.userActivityEvents ?? [];
    list.push({
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      type,
      timestamp: timestampIso ?? new Date().toISOString(),
      detail: detail ? detail.slice(0, 120) : undefined,
    });
    this.state.userActivityEvents = list.slice(-MAX_ACTIVITY_EVENTS_STORED);
  }

  private revokeAllSessionsForEmail(
    email: string,
    exceptSessionId?: string
  ): number {
    const cleanEmail = this.normalizeEmail(email);
    const nowExp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const list = this.state.revokedSessions ?? [];
    let revokedCount = 0;
    for (const [sid, session] of this.activeSessions.entries()) {
      if (session.email === cleanEmail && sid !== exceptSessionId) {
        this.activeSessions.delete(sid);
        this.lastSessionActivityPersistMs.delete(sid);
        this.revokedSessionIds.add(sid);
        revokedCount += 1;
        if (!list.some((r) => r.sessionId === sid)) {
          list.push({ sessionId: sid, expiresAt: session.expiresAt || nowExp });
        }
      }
    }
    this.state.revokedSessions = list.slice(-MAX_REVOKED_SESSIONS_STORED);
    return revokedCount;
  }

  revokeAllSessionsForUser(
    email: string,
    opts?: { exceptSessionId?: string }
  ): number {
    const count = this.revokeAllSessionsForEmail(email, opts?.exceptSessionId);
    if (count > 0) {
      this.persist();
    }
    return count;
  }

  revokeAllSessionsForUserId(userId: string): { email: string; revokedCount: number } {
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) {
      throw new Error('User account not found.');
    }
    const revokedCount = this.revokeAllSessionsForEmail(user.email);
    this.persist();
    return { email: user.email, revokedCount };
  }

  private revokeSessionFamily(familyId: string): number {
    const nowExp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const list = this.state.revokedSessions ?? [];
    let revokedCount = 0;
    for (const [sid, session] of this.activeSessions.entries()) {
      if (session.familyId === familyId) {
        this.activeSessions.delete(sid);
        this.lastSessionActivityPersistMs.delete(sid);
        this.revokedSessionIds.add(sid);
        revokedCount += 1;
        if (!list.some((r) => r.sessionId === sid)) {
          list.push({ sessionId: sid, expiresAt: session.expiresAt || nowExp });
        }
      }
    }
    this.state.revokedSessions = list.slice(-MAX_REVOKED_SESSIONS_STORED);
    return revokedCount;
  }

  changeUserPassword(params: {
    email: string;
    currentPassword: string;
    newPassword: string;
    currentSessionId?: string;
    keepCurrentSession?: boolean;
  }): { revokedOtherSessions: number } {
    const cleanEmail = this.normalizeEmail(params.email);
    const adminRec = this.findSuperAdminIdentity(cleanEmail);
    if (adminRec) {
      if (!adminRec.hasLocalPassword || !adminRec.passwordSalt || !adminRec.passwordHash) {
        throw new Error(
          'Super Admin credentials are managed via the environment passcode or federated provider.'
        );
      }
      if (
        !params.currentPassword ||
        !verifyPasswordScrypt(params.currentPassword, adminRec.passwordSalt, adminRec.passwordHash)
      ) {
        throw new Error('Current password is incorrect.');
      }
      if (!params.newPassword || params.newPassword.length < 8) {
        throw new Error('New password must be at least 8 characters long.');
      }
      if (params.newPassword.length > 128) {
        throw new Error('New password must be 128 characters or fewer.');
      }
      if (params.newPassword === params.currentPassword) {
        throw new Error('New password must be different from your current password.');
      }
      const saltHex = crypto.randomBytes(16).toString('hex');
      const hashHex = hashPasswordScrypt(params.newPassword, saltHex);
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          passwordSalt: saltHex,
          passwordHash: hashHex,
          hasLocalPassword: true,
          updatedAt: new Date().toISOString(),
        };
        this.state.superAdminIdentities = list;
      }
      const gov = this.getSessionGovernanceSummary();
      let revokedOtherSessions = 0;
      if (gov.revokeSessionsOnPasswordChange) {
        const keepSid = params.keepCurrentSession === true ? params.currentSessionId : undefined;
        revokedOtherSessions = this.revokeAllSessionsForEmail(adminRec.email, keepSid);
      }
      this.persist();
      return { revokedOtherSessions };
    }

    const idx = this.state.users.findIndex((u) => u.email === cleanEmail);
    if (idx < 0) {
      throw new Error('Password changes are only available for registered user accounts.');
    }
    const user = this.state.users[idx];
    if (!params.currentPassword || !verifyPasswordScrypt(params.currentPassword, user.passwordSalt, user.passwordHash)) {
      throw new Error('Current password is incorrect.');
    }
    if (!params.newPassword || params.newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }
    if (params.newPassword.length > 128) {
      throw new Error('New password must be 128 characters or fewer.');
    }
    if (params.newPassword === params.currentPassword) {
      throw new Error('New password must be different from your current password.');
    }

    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(params.newPassword, saltHex);
    this.state.users[idx] = {
      ...user,
      passwordSalt: saltHex,
      passwordHash: hashHex,
    };

    const gov = this.getSessionGovernanceSummary();
    let revokedOtherSessions = 0;
    if (gov.revokeSessionsOnPasswordChange) {
      const keepSid = params.keepCurrentSession === true ? params.currentSessionId : undefined;
      revokedOtherSessions = this.revokeAllSessionsForEmail(cleanEmail, keepSid);
    }
    this.persist();
    return { revokedOtherSessions };
  }

  listUsers(options?: { tenantId?: string }): SanitizedUserRecord[] {
    const filtered = options?.tenantId
      ? this.state.users.filter(
          (u) => normalizeTenantId(u.tenantId) === normalizeTenantId(options.tenantId)
        )
      : this.state.users;
    return filtered.map((u) => this.sanitizeUser(u));
  }

  getUserByEmail(email: string): SanitizedUserRecord | null {
    const clean = this.normalizeEmail(email);
    const matched = this.state.users.find((u) => u.email === clean);
    return matched ? this.sanitizeUser(matched) : null;
  }

  getUserById(userId: string): SanitizedUserRecord | null {
    const matched = this.state.users.find((u) => u.id === userId);
    return matched ? this.sanitizeUser(matched) : null;
  }

  getUserThemePreference(email: string): UserThemePreference | null {
    const clean = this.normalizeEmail(email);
    if (!clean) return null;
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec?.themePreference) {
      return sanitizeThemePreference(adminRec.themePreference);
    }
    const matched = this.state.users.find((u) => u.email === clean);
    if (matched) {
      return matched.themePreference ? sanitizeThemePreference(matched.themePreference) : null;
    }
    if ((adminRec || this.isEnvPasscodeConfigured()) && this.state.envAdminThemePreference) {
      return sanitizeThemePreference(this.state.envAdminThemePreference);
    }
    return null;
  }

  updateUserThemePreference(email: string, rawPreference: unknown): UserThemePreference {
    const clean = this.normalizeEmail(email);
    const sanitized = sanitizeThemePreference(rawPreference);
    if (!sanitized) {
      throw new Error('Invalid theme preference payload.');
    }
    const stamped: UserThemePreference = {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = { ...adminRec, themePreference: stamped, updatedAt: stamped.updatedAt! };
        this.state.superAdminIdentities = list;
      }
      this.persist();
      return stamped;
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx >= 0) {
      this.state.users[idx] = {
        ...this.state.users[idx],
        themePreference: stamped,
      };
      this.persist();
      return stamped;
    }
    if (this.isEnvPasscodeConfigured() && clean) {
      this.state.envAdminThemePreference = stamped;
      this.persist();
      return stamped;
    }
    throw new Error('User account not found.');
  }

  listUserActivityEvents(): UserActivityEvent[] {
    return [...(this.state.userActivityEvents ?? [])];
  }

  hasAdminUser(): boolean {
    return (
      (this.state.superAdminIdentities?.length ?? 0) > 0 ||
      this.state.users.some((u) => u.role === 'admin' && u.status !== 'suspended')
    );
  }

  updateUserRole(userId: string, nextRole: EnterpriseRole): SanitizedUserRecord {
    if (this.findSuperAdminIdentity(userId)) {
      const err = new Error('Super Admin administrative authority is permanent and cannot be modified.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    const normalized = normalizeEnterpriseRole(nextRole);
    const idx = this.state.users.findIndex((u) => u.id === userId);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const target = this.state.users[idx];
    if (this.isSuperAdminEmail(target.email)) {
      const err = new Error(
        'Protected Super Admin identity cannot be demoted or altered via user management. Use temporary role assumption instead.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    if (target.role === 'admin' && normalized !== 'admin') {
      const adminCount = this.state.users.filter((u) => u.role === 'admin').length;
      if (adminCount <= 1 && !this.isEnvPasscodeConfigured() && (this.state.superAdminIdentities?.length ?? 0) === 0) {
        throw new Error('Cannot demote the last workspace Administrator.');
      }
    }
    this.state.users[idx] = { ...target, role: normalized };
    this.persist();
    for (const [sid, session] of this.activeSessions.entries()) {
      if (session.email === target.email && session.identityClass !== 'super_admin') {
        const activeDeleg = this.getActiveDelegationForUser(target.id);
        if (!activeDeleg) {
          this.activeSessions.set(sid, { ...session, role: normalized, originalRole: normalized });
        }
      }
    }
    return this.sanitizeUser(this.state.users[idx]);
  }

  updateUserStatus(userId: string, nextStatus: 'active' | 'suspended'): SanitizedUserRecord {
    if (this.findSuperAdminIdentity(userId)) {
      const err = new Error('Super Admin identity is permanent and cannot be suspended.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    const idx = this.state.users.findIndex((u) => u.id === userId);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const target = this.state.users[idx];
    if (this.isSuperAdminEmail(target.email)) {
      const err = new Error('Protected Super Admin identity cannot be suspended.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    if (target.role === 'admin' && nextStatus === 'suspended') {
      const activeAdmins = this.state.users.filter(
        (u) => u.role === 'admin' && u.status !== 'suspended'
      ).length;
      if (activeAdmins <= 1 && !this.isEnvPasscodeConfigured() && (this.state.superAdminIdentities?.length ?? 0) === 0) {
        throw new Error('Cannot suspend the last active Administrator.');
      }
    }
    const updated: StoredUserRecord = {
      ...target,
      status: nextStatus,
      ...(nextStatus === 'active' && !target.emailVerified
        ? { emailVerified: true, emailVerifiedAt: new Date().toISOString() }
        : {}),
    };
    this.state.users[idx] = updated;
    if (nextStatus === 'suspended') {
      this.revokeAllSessionsForEmail(target.email);
    }
    this.persist();
    return this.sanitizeUser(updated);
  }

  deleteUserAccount(params: {
    userId?: string;
    email?: string;
    requirePassword?: string;
  }): { deleted: SanitizedUserRecord } {
    if (
      (params.userId && this.findSuperAdminIdentity(params.userId)) ||
      (params.email && this.isSuperAdminEmail(params.email))
    ) {
      const err = new Error('Super Admin identity is permanently protected and cannot be deleted.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    const idx = params.userId
      ? this.state.users.findIndex((u) => u.id === params.userId)
      : params.email
        ? this.state.users.findIndex((u) => u.email === this.normalizeEmail(params.email!))
        : -1;
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const target = this.state.users[idx];
    if (this.isSuperAdminEmail(target.email)) {
      const err = new Error(
        'Protected Super Admin record cannot be deleted directly. Use duplicate remediation with verified backup.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    if (params.requirePassword !== undefined) {
      if (!verifyPasswordScrypt(params.requirePassword, target.passwordSalt, target.passwordHash)) {
        throw new Error('Current password is incorrect.');
      }
    }
    if (target.role === 'admin') {
      const adminCount = this.state.users.filter((u) => u.role === 'admin').length;
      if (adminCount <= 1 && !this.isEnvPasscodeConfigured() && (this.state.superAdminIdentities?.length ?? 0) === 0) {
        throw new Error('Cannot delete the last Administrator account.');
      }
    }
    const snapshot = this.sanitizeUser(target);
    this.state.users.splice(idx, 1);
    this.state.verificationTokens = (this.state.verificationTokens ?? []).filter(
      (t) => t.userId !== target.id && t.email !== target.email
    );
    this.state.passwordResetTokens = (this.state.passwordResetTokens ?? []).filter(
      (t) => t.userId !== target.id && t.email !== target.email
    );
    // Revoke any active delegations belonging to the deleted user
    const nowIso = new Date().toISOString();
    this.state.roleDelegations = (this.state.roleDelegations ?? []).map((d) =>
      d.userId === target.id && d.status === 'active'
        ? { ...d, status: 'revoked' as const, revokedAt: nowIso, revokedBy: 'account_deleted' }
        : d
    );
    // Remove user's isolated persisted conversations on account deletion
    this.state.conversations = (this.state.conversations ?? []).filter(
      (c) => c.ownerEmail !== target.email && c.ownerId !== target.id
    );
    this.revokeAllSessionsForEmail(target.email);
    this.persist();
    return { deleted: snapshot };
  }

  setupInitialAdmin(params: {
    email: string;
    password: string;
    displayName?: string;
    privacyConsent?: boolean;
  }): SanitizedUserRecord {
    if (this.isAuthInitialized()) {
      throw new Error('Administrator account is already initialized. Please sign in or register.');
    }
    const cleanEmail = this.normalizeEmail(params.email);
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      throw new Error('A valid administrator email address is required.');
    }
    if (!params.password || params.password.length < 8) {
      if (!params.password || params.password.length < 6) {
        throw new Error('Password must be at least 6 characters.');
      }
    }

    const nowIso = new Date().toISOString();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(params.password, saltHex);
    const displayName =
      params.displayName?.trim().slice(0, 80) || cleanEmail.split('@')[0] || 'Administrator';

    // Reserved Super Admin email is provisioned exclusively in the isolated superAdminIdentities table
    if (this.isSuperAdminEmail(cleanEmail)) {
      return this.runIdentityTransaction(() => {
        const adm = this.ensureSuperAdminIdentity({
          email: cleanEmail,
          displayName,
          password: params.password,
          authProvider: 'local',
          skipPersist: true,
        });
        return {
          id: adm.id,
          email: adm.email,
          displayName: adm.displayName,
          role: 'admin' as const,
          status: 'active' as const,
          emailVerified: true,
          emailVerifiedAt: adm.emailVerifiedAt,
          mfaEnabled: Boolean(adm.mfa?.enabled && adm.mfa?.secret),
          createdAt: adm.createdAt,
          lastLoginAt: adm.lastLoginAt,
          lastActiveAt: adm.lastActiveAt,
          totalSessions: adm.totalSessions,
          totalConversations: 0,
          totalQueries: 0,
          automationExecutions: 0,
        };
      });
    }

    const record: StoredUserRecord = {
      id: this.generateUniqueUserId(),
      email: cleanEmail,
      displayName,
      role: 'admin',
      tenantId: DEFAULT_TENANT_ID,
      profileRevision: 1,
      status: 'active',
      emailVerified: true,
      emailVerifiedAt: nowIso,
      privacyConsentAt: nowIso,
      passwordSalt: saltHex,
      passwordHash: hashHex,
      createdAt: nowIso,
      lastLoginAt: nowIso,
      lastActiveAt: nowIso,
      totalSessions: 0,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
      knownConversationIds: [],
    };
    record.profileChecksum = this.computeUserChecksum(record);
    return this.runIdentityTransaction(() => {
      this.ensureDefaultTenant();
      this.state.users.push(record);
      this.appendActivityEvent(record.id, 'registration', 'Initial administrator initialized', nowIso);
      return this.sanitizeUser(record);
    });
  }

  /**
   * Public self-registration for OMNI AGENT 2.0.
   * Always assigns standard user workspace role ('operator') — never accepts a caller-supplied role.
   * Prevents duplicate verified accounts on the same email address.
   */
  registerPublicUser(params: {
    email: string;
    password: string;
    fullName: string;
    privacyConsent: boolean;
    tenantId?: string;
    idempotencyKey?: string;
  }): {
    user: SanitizedUserRecord;
    verificationCode: string;
    expiresAt: string;
    ttlMinutes: number;
    idempotentReplay: boolean;
    persistenceVerified: true;
    checksumSha256: string;
    persistedAt: string;
  } {
    const cleanEmail = this.normalizeEmail(params.email);
    const fullName = params.fullName.trim().replace(/\s+/g, ' ').slice(0, 80);
    const cleanIdempotencyKey =
      typeof params.idempotencyKey === 'string' &&
      /^[a-zA-Z0-9_\-:.]{8,128}$/.test(params.idempotencyKey.trim())
        ? params.idempotencyKey.trim()
        : undefined;

    if (!fullName || fullName.length < 2) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'validation_failed',
        email: cleanEmail || 'invalid',
        detail: 'Rejected registration: full name shorter than 2 characters.',
        increment: 'failedRegistrations',
      });
      throw new Error('Please enter your full name (at least 2 characters).');
    }
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'validation_failed',
        email: cleanEmail || 'invalid',
        detail: 'Rejected registration: invalid email format.',
        increment: 'failedRegistrations',
      });
      throw new Error('Please enter a valid email address.');
    }
    if (!params.password || params.password.length < 8) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'validation_failed',
        email: cleanEmail,
        detail: 'Rejected registration: password shorter than 8 characters.',
        increment: 'failedRegistrations',
      });
      throw new Error('Password must be at least 8 characters long.');
    }
    if (params.password.length > 128) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'validation_failed',
        email: cleanEmail,
        detail: 'Rejected registration: password exceeded 128 characters.',
        increment: 'failedRegistrations',
      });
      throw new Error('Password must be 128 characters or fewer.');
    }
    if (!params.privacyConsent) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'validation_failed',
        email: cleanEmail,
        detail: 'Rejected registration: privacy consent not accepted.',
        increment: 'failedRegistrations',
      });
      throw new Error('Please accept the Privacy Notice and Terms to create your account.');
    }

    // Protect all authoritative Super Admin identities (including canonical Gmail/Googlemail aliases)
    this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'public_registration');

    const resolvedTenantId = this.resolveValidTenantId(params.tenantId);

    const existingIdx = this.state.users.findIndex((u) => this.normalizeEmail(u.email) === cleanEmail);
    if (existingIdx >= 0) {
      const existing = this.state.users[existingIdx];
      if (existing.emailVerified !== false) {
        this.appendRegistrationTelemetryEvent({
          eventType: 'duplicate_blocked',
          email: cleanEmail,
          userId: existing.id,
          detail: 'Blocked duplicate registration attempt for an already verified email.',
          increment: 'duplicateAttempts',
          persistBestEffort: true,
        });
        const dupErr = new Error(
          'An account with this email address already exists. Please sign in or use password recovery.'
        );
        (dupErr as Error & { statusCode?: number; code?: string }).statusCode = 409;
        (dupErr as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_EMAIL';
        throw dupErr;
      }

      // Idempotent retry: same email + matching idempotencyKey while pending token is still valid
      if (cleanIdempotencyKey && existing.idempotencyKey === cleanIdempotencyKey) {
        const activeToken = (this.state.verificationTokens ?? []).find(
          (t) => t.email === cleanEmail && Date.parse(t.expiresAt) > Date.now()
        );
        if (activeToken) {
          const verified = this.verifyPersistedUserOnDisk(existing.id, cleanEmail);
          this.appendRegistrationTelemetryEvent({
            eventType: 'idempotent_replay',
            email: cleanEmail,
            userId: existing.id,
            detail: `Handled idempotent registration retry (${existing.id}) without rotating active OTP or creating duplicates.`,
            increment: 'idempotentReplays',
            persistBestEffort: true,
          });
          return {
            user: this.sanitizeUser(existing),
            verificationCode: '',
            expiresAt: activeToken.expiresAt,
            ttlMinutes: CODE_TOKEN_TTL_MINUTES,
            idempotentReplay: true,
            persistenceVerified: true,
            checksumSha256: verified.checksumSha256,
            persistedAt: verified.persistedAt,
          };
        }
      }

      // Existing account is unverified — refresh password/name and rotate single-use code transactionally without creating a duplicate row
      const saltHex = crypto.randomBytes(16).toString('hex');
      const hashHex = hashPasswordScrypt(params.password, saltHex);
      const nowIso = new Date().toISOString();
      let receipt = { checksumSha256: '', persistedAt: nowIso };
      const txResult = this.runIdentityTransaction(
        () => {
          const updatedPending: StoredUserRecord = {
            ...existing,
            email: cleanEmail,
            displayName: fullName,
            tenantId: existing.tenantId ? normalizeTenantId(existing.tenantId) : resolvedTenantId,
            profileRevision: existing.profileRevision ?? 1,
            passwordSalt: saltHex,
            passwordHash: hashHex,
            privacyConsentAt: nowIso,
            authProvider: existing.authProvider ?? 'local',
            ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
          };
          updatedPending.profileChecksum = this.computeUserChecksum(updatedPending);
          this.state.users[existingIdx] = updatedPending;
          const issuedCode = this.createVerificationToken(existing.id, cleanEmail);
          this.appendRegistrationTelemetryEvent({
            eventType: 'reconciled',
            email: cleanEmail,
            authProvider: existing.authProvider ?? 'local',
            userId: existing.id,
            detail: `Refreshed unverified pending registration (${existing.id}) without duplicate row.`,
            increment: 'recoveredIdentities',
          });
          return {
            user: this.sanitizeUser(this.state.users[existingIdx]),
            verificationCode: issuedCode.code,
            expiresAt: issuedCode.expiresAt,
            ttlMinutes: CODE_TOKEN_TTL_MINUTES,
            idempotentReplay: false,
          };
        },
        (res) => {
          receipt = this.verifyPersistedUserOnDisk(res.user.id, cleanEmail, {
            emailVerified: false,
            status: 'pending_verification',
            tenantId: res.user.tenantId,
          });
        }
      );
      return {
        ...txResult,
        persistenceVerified: true,
        checksumSha256: receipt.checksumSha256,
        persistedAt: receipt.persistedAt,
      };
    }

    const nowIso = new Date().toISOString();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(params.password, saltHex);

    const record: StoredUserRecord = {
      id: this.generateUniqueUserId(),
      email: cleanEmail,
      displayName: fullName,
      role: 'operator',
      tenantId: resolvedTenantId,
      profileRevision: 1,
      status: 'pending_verification',
      emailVerified: false,
      authProvider: 'local',
      ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
      privacyConsentAt: nowIso,
      passwordSalt: saltHex,
      passwordHash: hashHex,
      createdAt: nowIso,
      totalSessions: 0,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
      knownConversationIds: [],
    };
    record.profileChecksum = this.computeUserChecksum(record);
    let receipt = { checksumSha256: '', persistedAt: nowIso };
    const txResult = this.runIdentityTransaction(
      () => {
        this.state.users.push(record);
        this.appendActivityEvent(record.id, 'registration', 'Public user registration', nowIso);
        const issuedCode = this.createVerificationToken(record.id, cleanEmail);
        this.appendRegistrationTelemetryEvent({
          eventType: 'registered',
          email: cleanEmail,
          authProvider: 'local',
          userId: record.id,
          detail: `Created pending local user account (${record.id}) in tenant ${resolvedTenantId}.`,
          increment: 'successfulRegistrations',
        });
        return {
          user: this.sanitizeUser(record),
          verificationCode: issuedCode.code,
          expiresAt: issuedCode.expiresAt,
          ttlMinutes: CODE_TOKEN_TTL_MINUTES,
          idempotentReplay: false,
        };
      },
      (res) => {
        receipt = this.verifyPersistedUserOnDisk(res.user.id, cleanEmail, {
          emailVerified: false,
          status: 'pending_verification',
          tenantId: resolvedTenantId,
        });
      }
    );
    return {
      ...txResult,
      persistenceVerified: true,
      checksumSha256: receipt.checksumSha256,
      persistedAt: receipt.persistedAt,
    };
  }

  private createVerificationToken(userId: string, email: string): { code: string; expiresAt: string } {
    const cleanEmail = this.normalizeEmail(email);
    const code = generateSixDigitCode();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const nowMs = Date.now();
    const expiresAt = new Date(nowMs + CODE_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
    const filtered = (this.state.verificationTokens ?? []).filter(
      (t) => t.email !== cleanEmail && Date.parse(t.expiresAt) > nowMs
    );
    filtered.push({
      email: cleanEmail,
      userId,
      codeSalt: saltHex,
      codeHash: hashShortCode(code, saltHex),
      createdAt: new Date(nowMs).toISOString(),
      expiresAt,
      attempts: 0,
    });
    this.state.verificationTokens = filtered;
    return { code, expiresAt };
  }

  resendVerificationCode(email: string): {
    user: SanitizedUserRecord;
    verificationCode: string;
    expiresAt: string;
    ttlMinutes: number;
  } {
    const cleanEmail = this.normalizeEmail(email);
    this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'resend_verification');
    const matched = this.state.users.find((u) => u.email === cleanEmail);
    if (!matched) {
      throw new Error('No pending registration was found for that email address.');
    }
    if (matched.emailVerified !== false && matched.status === 'active') {
      throw new Error('This email address is already verified. You can sign in now.');
    }
    if (matched.status === 'suspended') {
      throw new Error('This account has been suspended. Contact the administrator.');
    }
    const issued = this.createVerificationToken(matched.id, cleanEmail);
    this.persist();
    return {
      user: this.sanitizeUser(matched),
      verificationCode: issued.code,
      expiresAt: issued.expiresAt,
      ttlMinutes: CODE_TOKEN_TTL_MINUTES,
    };
  }

  verifyUserEmail(params: { email: string; code: string }): SanitizedUserRecord {
    const cleanEmail = this.normalizeEmail(params.email);
    this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'verify_email');
    const cleanCode = params.code.replace(/\s+/g, '').trim();
    if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
      throw new Error('Please enter the 6-digit verification code.');
    }
    const userIdx = this.state.users.findIndex((u) => u.email === cleanEmail);
    if (userIdx < 0) {
      throw new Error('Invalid or expired verification code.');
    }
    const user = this.state.users[userIdx];
    if (user.status === 'suspended') {
      throw new Error('This account has been suspended. Contact the administrator.');
    }
    if (user.emailVerified === true && user.status === 'active') {
      return this.sanitizeUser(user);
    }

    const tokens = this.state.verificationTokens ?? [];
    const tokIdx = tokens.findIndex((t) => t.email === cleanEmail);
    if (tokIdx < 0) {
      throw new Error('Verification code expired or not found. Please request a new code.');
    }
    const token = tokens[tokIdx];
    if (Date.parse(token.expiresAt) <= Date.now()) {
      tokens.splice(tokIdx, 1);
      this.state.verificationTokens = tokens;
      this.persist();
      throw new Error('Verification code has expired. Please request a new code.');
    }
    if (token.attempts >= MAX_CODE_VERIFY_ATTEMPTS) {
      tokens.splice(tokIdx, 1);
      this.state.verificationTokens = tokens;
      this.persist();
      throw new Error('Too many incorrect verification attempts. Please request a new code.');
    }
    if (!verifyShortCode(cleanCode, token.codeSalt, token.codeHash)) {
      tokens[tokIdx] = { ...token, attempts: token.attempts + 1 };
      this.state.verificationTokens = tokens;
      this.persist();
      const remaining = Math.max(0, MAX_CODE_VERIFY_ATTEMPTS - tokens[tokIdx].attempts);
      throw new Error(
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many incorrect verification attempts. Please request a new code.'
      );
    }

    // Consume single-use token and activate account atomically with post-write verification
    const nowIso = new Date().toISOString();
    return this.runIdentityTransaction(
      () => {
        const nextTokens = (this.state.verificationTokens ?? []).filter(
          (t) => t.email !== cleanEmail
        );
        this.state.verificationTokens = nextTokens;
        this.state.users[userIdx] = {
          ...user,
          emailVerified: true,
          emailVerifiedAt: nowIso,
          status: 'active',
        };
        this.appendRegistrationTelemetryEvent({
          eventType: 'verified',
          email: cleanEmail,
          authProvider: user.authProvider ?? 'local',
          userId: user.id,
          detail: `Verified email and activated account (${user.id}).`,
          increment: 'verifiedRegistrations',
        });
        return this.sanitizeUser(this.state.users[userIdx]);
      },
      (verified) => {
        this.verifyPersistedUserOnDisk(verified.id, cleanEmail, {
          emailVerified: true,
          status: 'active',
        });
      }
    );
  }

  requestPasswordReset(email: string): {
    found: boolean;
    user?: SanitizedUserRecord;
    resetCode?: string;
    expiresAt?: string;
    ttlMinutes: number;
  } {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (this.isSuperAdminEmail(cleanEmail)) {
      return { found: false, ttlMinutes: CODE_TOKEN_TTL_MINUTES };
    }
    const matched = this.state.users.find((u) => u.email === cleanEmail);
    if (!matched || matched.status === 'suspended') {
      return { found: false, ttlMinutes: CODE_TOKEN_TTL_MINUTES };
    }
    const code = generateSixDigitCode();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const nowMs = Date.now();
    const expiresAt = new Date(nowMs + CODE_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
    const filtered = (this.state.passwordResetTokens ?? []).filter(
      (t) => t.email !== cleanEmail && Date.parse(t.expiresAt) > nowMs
    );
    filtered.push({
      email: cleanEmail,
      userId: matched.id,
      codeSalt: saltHex,
      codeHash: hashShortCode(code, saltHex),
      createdAt: new Date(nowMs).toISOString(),
      expiresAt,
      attempts: 0,
    });
    this.state.passwordResetTokens = filtered;
    this.persist();
    return {
      found: true,
      user: this.sanitizeUser(matched),
      resetCode: code,
      expiresAt,
      ttlMinutes: CODE_TOKEN_TTL_MINUTES,
    };
  }

  resetPasswordWithCode(params: {
    email: string;
    code: string;
    newPassword: string;
  }): SanitizedUserRecord {
    const cleanEmail = this.normalizeEmail(params.email);
    this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'reset_password');
    const cleanCode = params.code.replace(/\s+/g, '').trim();
    if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
      throw new Error('Please enter your email and the 6-digit recovery code.');
    }
    if (!params.newPassword || params.newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }
    if (params.newPassword.length > 128) {
      throw new Error('New password must be 128 characters or fewer.');
    }

    const tokens = this.state.passwordResetTokens ?? [];
    const tokIdx = tokens.findIndex((t) => t.email === cleanEmail);
    if (tokIdx < 0) {
      throw new Error('Invalid or expired recovery code.');
    }
    const token = tokens[tokIdx];
    if (Date.parse(token.expiresAt) <= Date.now()) {
      tokens.splice(tokIdx, 1);
      this.state.passwordResetTokens = tokens;
      this.persist();
      throw new Error('Recovery code has expired. Please request a new one.');
    }
    if (token.attempts >= MAX_CODE_VERIFY_ATTEMPTS) {
      tokens.splice(tokIdx, 1);
      this.state.passwordResetTokens = tokens;
      this.persist();
      throw new Error('Too many incorrect recovery attempts. Please request a new code.');
    }
    if (!verifyShortCode(cleanCode, token.codeSalt, token.codeHash)) {
      tokens[tokIdx] = { ...token, attempts: token.attempts + 1 };
      this.state.passwordResetTokens = tokens;
      this.persist();
      throw new Error('Invalid recovery code. Please double-check and try again.');
    }

    const userIdx = this.state.users.findIndex((u) => u.email === cleanEmail);
    if (userIdx < 0) {
      throw new Error('Account not found.');
    }
    const user = this.state.users[userIdx];
    if (user.status === 'suspended') {
      throw new Error('This account has been suspended. Contact the administrator.');
    }

    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(params.newPassword, saltHex);
    const nowIso = new Date().toISOString();
    this.state.users[userIdx] = {
      ...user,
      passwordSalt: saltHex,
      passwordHash: hashHex,
      emailVerified: true,
      emailVerifiedAt: user.emailVerifiedAt ?? nowIso,
      status: 'active',
    };
    tokens.splice(tokIdx, 1);
    this.state.passwordResetTokens = tokens;
    // Invalidate all previously active sessions for this account
    this.revokeAllSessionsForEmail(cleanEmail);
    this.persist();
    return this.sanitizeUser(this.state.users[userIdx]);
  }

  /**
   * Dedicated Super Admin authentication gateway.
   * Only authorized emails in the protected Super Admin identity registry may authenticate here.
   * Never inserts or duplicates a record inside the normal registered `users` table.
   */
  authenticateSuperAdmin(params: {
    email: string;
    password: string;
  }):
    | {
        ok: true;
        user: {
          id: string;
          email: string;
          displayName: string;
          role: 'admin';
          identityClass: 'super_admin';
          originalRole: 'admin';
        };
      }
    | {
        ok: false;
        code: 'INVALID_CREDENTIALS' | 'NOT_SUPER_ADMIN';
        message: string;
      } {
    const cleanEmail = this.normalizeEmail(params.email);
    const password = typeof params.password === 'string' ? params.password : '';
    if (!cleanEmail || !password) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Email and password are required.' };
    }
    if (!this.isSuperAdminEmail(cleanEmail)) {
      return {
        ok: false,
        code: 'NOT_SUPER_ADMIN',
        message: 'This login gateway is reserved exclusively for authorized Super Admin accounts.',
      };
    }

    let authenticated = false;
    const envPasscode = process.env.OMNIAGENT_OPERATOR_PASSCODE?.trim();
    if (envPasscode) {
      const a = crypto.createHash('sha256').update(password).digest();
      const b = crypto.createHash('sha256').update(envPasscode).digest();
      if (crypto.timingSafeEqual(a, b)) {
        authenticated = true;
      }
    }

    const existingAdmin = this.findSuperAdminIdentity(cleanEmail);
    if (
      !authenticated &&
      existingAdmin?.hasLocalPassword &&
      existingAdmin.passwordSalt &&
      existingAdmin.passwordHash &&
      verifyPasswordScrypt(password, existingAdmin.passwordSalt, existingAdmin.passwordHash)
    ) {
      authenticated = true;
    }

    // Support legacy pre-remediation local password lookup (read-only) so an owner isn't locked out before remediation
    const legacyRow = this.state.users.find(
      (u) => canonicalizeIdentityEmail(u.email) === canonicalizeIdentityEmail(cleanEmail)
    );
    if (
      !authenticated &&
      legacyRow?.passwordSalt &&
      legacyRow?.passwordHash &&
      verifyPasswordScrypt(password, legacyRow.passwordSalt, legacyRow.passwordHash)
    ) {
      authenticated = true;
    }

    if (!authenticated) {
      return {
        ok: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid Super Admin email address or credentials.',
      };
    }

    const adm = this.ensureSuperAdminIdentity({
      email: cleanEmail,
      displayName: existingAdmin?.displayName || legacyRow?.displayName,
      authProvider: existingAdmin?.authProvider ?? 'local',
    });

    return {
      ok: true,
      user: {
        id: adm.id,
        email: adm.email,
        displayName: adm.displayName,
        role: 'admin',
        identityClass: 'super_admin',
        originalRole: 'admin',
      },
    };
  }

  authenticateOperatorWithReason(params: {
    email: string;
    password: string;
    channel?: AuthChannel;
  }):
    | {
        ok: true;
        user: {
          id?: string;
          email: string;
          displayName: string;
          role: EnterpriseRole;
          identityClass?: IdentityClass;
          originalRole?: EnterpriseRole;
        };
      }
    | {
        ok: false;
        code:
          | 'INVALID_CREDENTIALS'
          | 'EMAIL_UNVERIFIED'
          | 'ACCOUNT_SUSPENDED'
          | 'SUPER_ADMIN_LOGIN_REQUIRED'
          | 'NOT_SUPER_ADMIN';
        message: string;
        redirectTo?: 'super_admin_login';
      } {
    const channel: AuthChannel = params.channel === 'super_admin' ? 'super_admin' : 'user';
    if (channel === 'super_admin') {
      return this.authenticateSuperAdmin({ email: params.email, password: params.password });
    }

    const cleanEmail = this.normalizeEmail(params.email);
    const password = typeof params.password === 'string' ? params.password : '';

    // Absolute identity separation: Super Admin emails MUST authenticate through the Super Admin gateway,
    // never through the normal user login flow or creating a duplicate user row.
    if (cleanEmail && this.isSuperAdminEmail(cleanEmail)) {
      return {
        ok: false,
        code: 'SUPER_ADMIN_LOGIN_REQUIRED',
        redirectTo: 'super_admin_login',
        message: SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE,
      };
    }

    if (!cleanEmail || !password) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Email and password are required.' };
    }

    // Configured env passcode works for non-reserved operator override when specified in tests/ops
    const envPasscode = process.env.OMNIAGENT_OPERATOR_PASSCODE?.trim();
    if (envPasscode) {
      const a = crypto.createHash('sha256').update(password).digest();
      const b = crypto.createHash('sha256').update(envPasscode).digest();
      if (crypto.timingSafeEqual(a, b)) {
        const existing = this.state.users.find((u) => this.normalizeEmail(u.email) === cleanEmail);
        return {
          ok: true,
          user: {
            id: existing?.id,
            email: cleanEmail,
            displayName: existing?.displayName || cleanEmail.split('@')[0] || 'Administrator',
            role: 'admin',
            identityClass: 'registered_user',
            originalRole: 'admin',
          },
        };
      }
    }

    const matched = this.state.users.find((u) => u.email === cleanEmail);
    if (!matched || !verifyPasswordScrypt(password, matched.passwordSalt, matched.passwordHash)) {
      return {
        ok: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email address or password.',
      };
    }
    if (matched.status === 'suspended') {
      return {
        ok: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account has been suspended. Please contact the platform administrator.',
      };
    }
    if (matched.emailVerified === false || matched.status === 'pending_verification') {
      return {
        ok: false,
        code: 'EMAIL_UNVERIFIED',
        message: 'Please verify your email address before signing in.',
      };
    }
    const baseRole = normalizeEnterpriseRole(matched.role);
    const activeDeleg = this.getActiveDelegationForUser(matched.id);
    return {
      ok: true,
      user: {
        id: matched.id,
        email: matched.email,
        displayName: matched.displayName,
        role: activeDeleg ? activeDeleg.role : baseRole,
        identityClass: 'registered_user',
        originalRole: baseRole,
      },
    };
  }

  authenticateOperator(params: {
    email: string;
    password: string;
    channel?: AuthChannel;
  }): {
    id?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    identityClass?: IdentityClass;
    originalRole?: EnterpriseRole;
  } | null {
    const result = this.authenticateOperatorWithReason(params);
    return result.ok ? result.user : null;
  }

  /**
   * Atomically synchronizes a cryptographically verified Firebase Auth identity
   * (1:1 authUid <-> userId <-> normalized email) into the workspace store with
   * strict conflict checks and post-write disk read-back verification.
   */
  syncFirebaseIdentity(params: {
    authUid: string;
    email: string;
    displayName?: string;
    emailVerified: boolean;
    authProvider?: 'google' | 'password';
    firestoreUserId?: string;
    tenantId?: string;
    channel?: AuthChannel;
    intent?: 'login' | 'register' | 'super_admin_login';
  }): {
    user: SanitizedUserRecord;
    identityClass: IdentityClass;
    outcome: 'registered' | 'reconciled' | 'login_synced';
    persistenceVerified: true;
    checksumSha256: string;
    persistedAt: string;
    authUid: string;
  } {
    const cleanUid = typeof params.authUid === 'string' ? params.authUid.trim() : '';
    const cleanEmail = this.normalizeEmail(params.email || '');
    const provider: 'google' | 'password' =
      params.authProvider === 'password' ? 'password' : 'google';

    if (!cleanUid || !/^[a-zA-Z0-9_\-]{1,128}$/.test(cleanUid)) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail || 'invalid',
        authProvider: provider,
        detail: 'Rejected Firebase sync: invalid authentication UID.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      throw new Error('Invalid Firebase authentication UID.');
    }
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail || 'invalid',
        authProvider: provider,
        detail: 'Rejected Firebase sync: missing or invalid email address.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      throw new Error('A valid email address is required to synchronize your account.');
    }
    if (params.emailVerified !== true) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail,
        authProvider: provider,
        detail: 'Rejected Firebase sync: unverified email claim.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      const err = new Error('Please verify your email address before signing in.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'EMAIL_UNVERIFIED';
      throw err;
    }

    const isReservedOwner = this.isSuperAdminEmail(cleanEmail);
    const isSuperAdminGateway =
      params.intent === 'super_admin_login' || params.channel === 'super_admin';

    // Non-Super-Admin accounts cannot use the dedicated Super Admin gateway
    if (isSuperAdminGateway && !isReservedOwner) {
      const err = new Error(
        'This login gateway is reserved exclusively for authorized Super Admin accounts.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'NOT_SUPER_ADMIN';
      throw err;
    }

    // Strict Super Admin separation on Firebase Auth exchange
    if (isReservedOwner) {
      if (params.intent === 'register') {
        this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'firebase_register');
      }
      if (!isSuperAdminGateway) {
        const err = new Error(SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE);
        (err as Error & { statusCode?: number; code?: string; redirectTo?: string }).statusCode = 403;
        (err as Error & { statusCode?: number; code?: string; redirectTo?: string }).code =
          'SUPER_ADMIN_LOGIN_REQUIRED';
        (err as Error & { statusCode?: number; code?: string; redirectTo?: string }).redirectTo =
          'super_admin_login';
        throw err;
      }

      const existingAdmin = this.findSuperAdminIdentity(cleanEmail);
      if (existingAdmin?.authUid && existingAdmin.authUid !== cleanUid) {
        this.appendRegistrationTelemetryEvent({
          eventType: 'auth_db_sync_failed',
          email: cleanEmail,
          authProvider: provider,
          userId: existingAdmin.id,
          detail: 'Identity conflict: Super Admin email already bound to a different auth UID.',
          increment: 'authDbSyncFailures',
          persistBestEffort: true,
        });
        const err = new Error(
          'Identity conflict: this Super Admin identity is already linked to a different authentication UID.'
        );
        (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
        (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
        throw err;
      }

      const nowIso = new Date().toISOString();
      let receipt = { checksumSha256: '', persistedAt: nowIso };
      const outcome: 'reconciled' | 'login_synced' = existingAdmin?.authUid
        ? 'login_synced'
        : 'reconciled';
      const syncedAdmin = this.runIdentityTransaction(
        () => {
          const adm = this.ensureSuperAdminIdentity({
            email: cleanEmail,
            displayName: params.displayName,
            authUid: cleanUid,
            authProvider: provider,
            skipPersist: true,
          });
          adm.lastLoginAt = nowIso;
          adm.lastActiveAt = nowIso;
          this.appendRegistrationTelemetryEvent({
            eventType: outcome,
            email: cleanEmail,
            authProvider: provider,
            userId: adm.id,
            detail: `Synchronized permanent Super Admin identity (${adm.id}) outside registered user table.`,
            ...(outcome === 'reconciled' ? { increment: 'recoveredIdentities' as const } : {}),
          });
          return adm;
        },
        (saved) => {
          receipt = this.verifyPersistedSuperAdminOnDisk(saved.id, saved.email, {
            authUid: cleanUid,
          });
        }
      );

      return {
        user: {
          id: syncedAdmin.id,
          email: syncedAdmin.email,
          displayName: syncedAdmin.displayName,
          role: 'admin',
          status: 'active',
          emailVerified: true,
          emailVerifiedAt: syncedAdmin.emailVerifiedAt,
          mfaEnabled: Boolean(syncedAdmin.mfa?.enabled && syncedAdmin.mfa?.secret),
          createdAt: syncedAdmin.createdAt,
          lastLoginAt: syncedAdmin.lastLoginAt,
          lastActiveAt: syncedAdmin.lastActiveAt,
          totalSessions: syncedAdmin.totalSessions,
          totalConversations: 0,
          totalQueries: 0,
          automationExecutions: 0,
        },
        identityClass: 'super_admin',
        outcome,
        persistenceVerified: true,
        checksumSha256: receipt.checksumSha256,
        persistedAt: receipt.persistedAt,
        authUid: cleanUid,
      };
    }

    // Check authUid conflict against isolated Super Admin identities too
    const adminUidOwner = (this.state.superAdminIdentities ?? []).find((a) => a.authUid === cleanUid);
    if (adminUidOwner) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail,
        authProvider: provider,
        userId: adminUidOwner.id,
        detail: 'Identity conflict: authentication UID is bound to a protected Super Admin identity.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      const err = new Error(
        'Identity conflict: this authentication UID is linked to a different account email.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
      throw err;
    }

    const byUidIdx = this.state.users.findIndex((u) => u.authUid === cleanUid);
    const byEmailIdx = this.state.users.findIndex(
      (u) => this.normalizeEmail(u.email) === cleanEmail
    );

    if (byUidIdx >= 0 && this.normalizeEmail(this.state.users[byUidIdx].email) !== cleanEmail) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail,
        authProvider: provider,
        userId: this.state.users[byUidIdx].id,
        detail: 'Identity conflict: authentication UID is already bound to a different email.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      const err = new Error(
        'Identity conflict: this authentication UID is linked to a different account email.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
      throw err;
    }

    if (
      byEmailIdx >= 0 &&
      this.state.users[byEmailIdx].authUid &&
      this.state.users[byEmailIdx].authUid !== cleanUid
    ) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'auth_db_sync_failed',
        email: cleanEmail,
        authProvider: provider,
        userId: this.state.users[byEmailIdx].id,
        detail: 'Identity conflict: account email is already bound to a different authentication UID.',
        increment: 'authDbSyncFailures',
        persistBestEffort: true,
      });
      const err = new Error(
        'Identity conflict: this email address is already linked to a different authentication identity.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'AUTH_UID_CONFLICT';
      throw err;
    }

    const rawName = (params.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const fallbackName = cleanEmail.split('@')[0]?.slice(0, 80) || 'OMNI 2.0 User';
    const cleanName =
      rawName.length >= 2 ? rawName : fallbackName.length >= 2 ? fallbackName : 'OMNI 2.0 User';
    const nowIso = new Date().toISOString();

    const matchedIdx = byUidIdx >= 0 ? byUidIdx : byEmailIdx;
    let receipt = { checksumSha256: '', persistedAt: nowIso };

    if (matchedIdx >= 0) {
      const existing = this.state.users[matchedIdx];
      if (existing.status === 'suspended') {
        const err = new Error(
          'This account has been suspended. Please contact the platform administrator.'
        );
        (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
        (err as Error & { statusCode?: number; code?: string }).code = 'ACCOUNT_SUSPENDED';
        throw err;
      }
      const needsUidLink = !existing.authUid || existing.emailVerified === false;
      const outcome: 'reconciled' | 'login_synced' = needsUidLink ? 'reconciled' : 'login_synced';
      const nextRole: EnterpriseRole = normalizeEnterpriseRole(existing.role);

      const syncedUser = this.runIdentityTransaction(
        () => {
          const updatedRecord: StoredUserRecord = {
            ...existing,
            email: cleanEmail,
            displayName: existing.displayName?.trim().length >= 2 ? existing.displayName : cleanName,
            role: nextRole,
            tenantId: existing.tenantId ? normalizeTenantId(existing.tenantId) : DEFAULT_TENANT_ID,
            profileRevision: existing.profileRevision ?? 1,
            status: 'active',
            emailVerified: true,
            emailVerifiedAt: existing.emailVerifiedAt ?? nowIso,
            authUid: cleanUid,
            authProvider: provider,
            lastLoginAt: nowIso,
            lastActiveAt: nowIso,
          };
          updatedRecord.profileChecksum = this.computeUserChecksum(updatedRecord);
          this.state.users[matchedIdx] = updatedRecord;
          // Purge any stale pending verification token now that email is verified via Firebase
          this.state.verificationTokens = (this.state.verificationTokens ?? []).filter(
            (t) => t.email !== cleanEmail
          );
          this.appendRegistrationTelemetryEvent({
            eventType: outcome,
            email: cleanEmail,
            authProvider: provider,
            userId: existing.id,
            detail:
              outcome === 'reconciled'
                ? `Linked and verified existing profile (${existing.id}) to Firebase UID.`
                : `Synchronized returning cloud user login (${existing.id}).`,
            ...(outcome === 'reconciled' ? { increment: 'recoveredIdentities' as const } : {}),
          });
          return this.sanitizeUser(this.state.users[matchedIdx]);
        },
        (saved) => {
          receipt = this.verifyPersistedUserOnDisk(saved.id, cleanEmail, {
            emailVerified: true,
            status: 'active',
            authUid: cleanUid,
            tenantId: saved.tenantId,
          });
        }
      );

      return {
        user: syncedUser,
        identityClass: 'registered_user',
        outcome,
        persistenceVerified: true,
        checksumSha256: receipt.checksumSha256,
        persistedAt: receipt.persistedAt,
        authUid: cleanUid,
      };
    }

    const resolvedTenantId = this.resolveValidTenantId(params.tenantId);

    const candidateUserId =
      typeof params.firestoreUserId === 'string' &&
      /^usr_[a-zA-Z0-9_\-]{6,48}$/.test(params.firestoreUserId.trim()) &&
      !this.state.users.some((u) => u.id === params.firestoreUserId!.trim())
        ? params.firestoreUserId.trim()
        : this.generateUniqueUserId();

    const randomSalt = crypto.randomBytes(16).toString('hex');
    const randomUnusableSecret = crypto.randomBytes(32).toString('hex');
    const record: StoredUserRecord = {
      id: candidateUserId,
      email: cleanEmail,
      displayName: cleanName,
      role: 'operator',
      tenantId: resolvedTenantId,
      profileRevision: 1,
      status: 'active',
      emailVerified: true,
      emailVerifiedAt: nowIso,
      privacyConsentAt: nowIso,
      authUid: cleanUid,
      authProvider: provider,
      passwordSalt: randomSalt,
      passwordHash: hashPasswordScrypt(randomUnusableSecret, randomSalt),
      createdAt: nowIso,
      lastLoginAt: nowIso,
      lastActiveAt: nowIso,
      totalSessions: 0,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
      knownConversationIds: [],
    };
    record.profileChecksum = this.computeUserChecksum(record);

    const createdUser = this.runIdentityTransaction(
      () => {
        this.state.users.push(record);
        this.appendActivityEvent(
          record.id,
          'registration',
          `Cloud-verified registration (${provider})`,
          nowIso
        );
        this.appendRegistrationTelemetryEvent({
          eventType: 'registered',
          email: cleanEmail,
          authProvider: provider,
          userId: record.id,
          detail: `Created and synchronized cloud-verified account (${record.id}) in tenant ${resolvedTenantId}.`,
          increment: 'successfulRegistrations',
        });
        return this.sanitizeUser(record);
      },
      (saved) => {
        receipt = this.verifyPersistedUserOnDisk(saved.id, cleanEmail, {
          emailVerified: true,
          status: 'active',
          authUid: cleanUid,
          tenantId: resolvedTenantId,
        });
      }
    );

    return {
      user: createdUser,
      identityClass: 'registered_user',
      outcome: 'registered',
      persistenceVerified: true,
      checksumSha256: receipt.checksumSha256,
      persistedAt: receipt.persistedAt,
      authUid: cleanUid,
    };
  }

  /**
   * Scans users, verification/reset tokens, and active sessions for integrity issues
   * without mutating state. Never exposes passwords, hashes, or raw tokens.
   */
  runIdentityConsistencyCheck(): IdentityConsistencyReport {
    const nowMs = Date.now();
    const checkedAt = new Date(nowMs).toISOString();
    const issues: IdentityConsistencyIssue[] = [];

    const emailCounts = new Map<string, string[]>();
    const uidCounts = new Map<string, string[]>();
    const userIds = new Set<string>();
    const userEmails = new Set<string>();
    let missingOrIncompleteProfiles = 0;

    for (const u of this.state.users) {
      const refId = u.id || 'missing-id';
      if (!u.id || typeof u.id !== 'string' || u.id.trim().length === 0) {
        missingOrIncompleteProfiles += 1;
        issues.push({
          code: 'MISSING_USER_ID',
          severity: 'critical',
          referenceId: maskEmailForAudit(u.email || 'unknown'),
          detail: 'User record is missing a unique identifier.',
          autoFixable: true,
        });
      } else {
        userIds.add(u.id);
      }

      const normEmail = this.normalizeEmail(u.email || '');
      if (!normEmail || !EMAIL_FORMAT_RE.test(normEmail)) {
        missingOrIncompleteProfiles += 1;
        issues.push({
          code: 'INVALID_EMAIL',
          severity: 'critical',
          referenceId: refId,
          detail: 'User record has a missing or malformed email address.',
          autoFixable: false,
        });
      } else {
        userEmails.add(normEmail);
        const list = emailCounts.get(normEmail) ?? [];
        list.push(refId);
        emailCounts.set(normEmail, list);
        if (this.isSuperAdminEmail(normEmail)) {
          issues.push({
            code: 'SUPER_ADMIN_IN_USER_TABLE',
            severity: 'critical',
            referenceId: refId,
            detail: `Protected Super Admin email ${maskEmailForAudit(normEmail)} exists inside the normal registered users table (role: ${u.role}). Run verified backup remediation.`,
            autoFixable: false,
          });
        }
      }

      if (!u.displayName || u.displayName.trim().length < 2 || !u.createdAt) {
        missingOrIncompleteProfiles += 1;
        issues.push({
          code: 'INCOMPLETE_PROFILE',
          severity: 'warning',
          referenceId: refId,
          detail: `User profile ${refId} is missing display name or creation timestamp.`,
          autoFixable: true,
        });
      }

      if (u.authUid) {
        const list = uidCounts.get(u.authUid) ?? [];
        list.push(refId);
        uidCounts.set(u.authUid, list);
      }
    }

    let duplicateEmailsCount = 0;
    for (const [normEmail, ids] of emailCounts.entries()) {
      if (ids.length > 1) {
        duplicateEmailsCount += ids.length - 1;
        issues.push({
          code: 'DUPLICATE_EMAIL',
          severity: 'critical',
          referenceId: maskEmailForAudit(normEmail),
          detail: `${ids.length} user records share normalized email ${maskEmailForAudit(normEmail)}.`,
          autoFixable: false,
        });
      }
    }

    let duplicateAuthUidsCount = 0;
    for (const [uid, ids] of uidCounts.entries()) {
      if (ids.length > 1) {
        duplicateAuthUidsCount += ids.length - 1;
        issues.push({
          code: 'DUPLICATE_AUTH_UID',
          severity: 'critical',
          referenceId: `${uid.slice(0, 8)}...`,
          detail: `${ids.length} user records reference the same authentication UID.`,
          autoFixable: false,
        });
      }
    }

    let orphanedVerificationTokens = 0;
    let expiredVerificationTokens = 0;
    for (const tok of this.state.verificationTokens ?? []) {
      const tokEmail = this.normalizeEmail(tok.email || '');
      if (Date.parse(tok.expiresAt) <= nowMs) {
        expiredVerificationTokens += 1;
        issues.push({
          code: 'EXPIRED_VERIFICATION_TOKEN',
          severity: 'warning',
          referenceId: maskEmailForAudit(tokEmail),
          detail: 'Expired email verification token pending cleanup.',
          autoFixable: true,
        });
      } else if (!userEmails.has(tokEmail) || (tok.userId && !userIds.has(tok.userId))) {
        orphanedVerificationTokens += 1;
        issues.push({
          code: 'ORPHANED_VERIFICATION_TOKEN',
          severity: 'warning',
          referenceId: maskEmailForAudit(tokEmail),
          detail: 'Verification token does not match any persisted user record.',
          autoFixable: true,
        });
      }
    }

    let orphanedResetTokens = 0;
    for (const tok of this.state.passwordResetTokens ?? []) {
      const tokEmail = this.normalizeEmail(tok.email || '');
      if (
        Date.parse(tok.expiresAt) <= nowMs ||
        !userEmails.has(tokEmail) ||
        (tok.userId && !userIds.has(tok.userId))
      ) {
        orphanedResetTokens += 1;
        issues.push({
          code: 'ORPHANED_PASSWORD_RESET_TOKEN',
          severity: 'warning',
          referenceId: maskEmailForAudit(tokEmail),
          detail: 'Password reset token is expired or orphaned from any user account.',
          autoFixable: true,
        });
      }
    }

    let orphanedSessions = 0;
    const reservedOwner = this.getReservedSuperAdminEmail();
    const superAdminIds = new Set((this.state.superAdminIdentities ?? []).map((a) => a.id));
    for (const sess of this.activeSessions.values()) {
      const sessEmail = this.normalizeEmail(sess.email || '');
      const hasSuperAdmin =
        (sess.userId ? superAdminIds.has(sess.userId) : false) ||
        Boolean(this.findSuperAdminIdentity(sessEmail));
      const hasUser =
        hasSuperAdmin ||
        userEmails.has(sessEmail) ||
        (sess.userId ? userIds.has(sess.userId) : false);
      if (!hasUser) {
        orphanedSessions += 1;
        issues.push({
          code: 'ORPHANED_SESSION',
          severity: this.isSuperAdminEmail(sessEmail) ? 'warning' : 'critical',
          referenceId: sess.sessionId.slice(0, 8),
          detail: `Active session for ${maskEmailForAudit(sessEmail)} has no corresponding persisted identity.`,
          autoFixable: sessEmail === reservedOwner || this.isSuperAdminEmail(sessEmail),
        });
      }
    }

    return {
      checkedAt,
      healthy: issues.length === 0,
      totalUsersScanned: this.state.users.length,
      missingOrIncompleteProfiles,
      duplicateEmailsCount,
      duplicateAuthUidsCount,
      orphanedVerificationTokens,
      orphanedResetTokens,
      orphanedSessions,
      expiredVerificationTokens,
      issues,
    };
  }

  /**
   * Safely reconciles auto-fixable identity hygiene issues (backfills missing IDs/displayNames,
   * purges orphaned/expired verification & reset tokens, reconciles reserved Super Admin session)
   * without deleting or downgrading any active user or administrator account.
   */
  reconcileIncompleteIdentities(): {
    repairedProfiles: number;
    purgedVerificationTokens: number;
    purgedResetTokens: number;
    reconciledAdminProfiles: number;
    snapshot: RegistrationHealthSnapshot;
  } {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let repairedProfiles = 0;
    let reconciledAdminProfiles = 0;

    for (let i = 0; i < this.state.users.length; i += 1) {
      const u = this.state.users[i];
      let changed = false;
      const next: StoredUserRecord = { ...u };
      if (!next.id || typeof next.id !== 'string' || next.id.trim().length === 0) {
        next.id = this.generateUniqueUserId();
        changed = true;
      }
      if (!next.displayName || next.displayName.trim().length < 2) {
        const localPart = this.normalizeEmail(next.email || '').split('@')[0] || 'User';
        next.displayName = localPart.length >= 2 ? localPart.slice(0, 80) : 'OMNI 2.0 User';
        changed = true;
      }
      if (!next.createdAt) {
        next.createdAt = nowIso;
        changed = true;
      }
      if (changed) {
        this.state.users[i] = next;
        repairedProfiles += 1;
      }
    }

    // Reconcile reserved Super Admin inside the isolated superAdminIdentities table (NEVER users table)
    const reservedOwner = this.getReservedSuperAdminEmail();
    const hasOwnerSession = [...this.activeSessions.values()].some((s) =>
      this.isSuperAdminEmail(s.email)
    );
    if (hasOwnerSession && !this.findSuperAdminIdentity(reservedOwner)) {
      const created = this.ensureSuperAdminIdentity({
        email: reservedOwner,
        authProvider: 'local',
      });
      if (created) {
        reconciledAdminProfiles += 1;
      }
    }

    const userIds = new Set(this.state.users.map((u) => u.id));
    const userEmails = new Set(this.state.users.map((u) => this.normalizeEmail(u.email)));

    const prevVerify = this.state.verificationTokens ?? [];
    const nextVerify = prevVerify.filter((t) => {
      const e = this.normalizeEmail(t.email || '');
      return (
        Date.parse(t.expiresAt) > nowMs &&
        userEmails.has(e) &&
        (!t.userId || userIds.has(t.userId))
      );
    });
    const purgedVerificationTokens = prevVerify.length - nextVerify.length;
    this.state.verificationTokens = nextVerify;

    const prevReset = this.state.passwordResetTokens ?? [];
    const nextReset = prevReset.filter((t) => {
      const e = this.normalizeEmail(t.email || '');
      return (
        Date.parse(t.expiresAt) > nowMs &&
        userEmails.has(e) &&
        (!t.userId || userIds.has(t.userId))
      );
    });
    const purgedResetTokens = prevReset.length - nextReset.length;
    this.state.passwordResetTokens = nextReset;

    const telemetry = this.ensureTelemetryState();
    telemetry.lastReconciledAt = nowIso;
    if (repairedProfiles > 0) {
      telemetry.recoveredIdentities += repairedProfiles;
    }

    if (repairedProfiles > 0 || purgedVerificationTokens > 0 || purgedResetTokens > 0) {
      this.appendRegistrationTelemetryEvent({
        eventType: 'reconciled',
        email: reservedOwner,
        detail: `Consistency reconcile repaired ${repairedProfiles} profile(s), removed ${purgedVerificationTokens} stale verification token(s) and ${purgedResetTokens} stale reset token(s).`,
      });
    }
    this.persist();

    return {
      repairedProfiles,
      purgedVerificationTokens,
      purgedResetTokens,
      reconciledAdminProfiles,
      snapshot: this.getRegistrationHealthSnapshot(),
    };
  }

  /**
   * Returns sanitized administrator-only registration and persistence monitoring telemetry.
   * Zero passwords, hashes, verification codes, or session tokens are ever included.
   */
  getRegistrationHealthSnapshot(): RegistrationHealthSnapshot {
    const telemetry = this.ensureTelemetryState();
    const storageHealth = this.getStorageHealth();
    const consistency = this.runIdentityConsistencyCheck();
    let verifiedUsers = 0;
    let pendingVerificationUsers = 0;
    let suspendedUsers = 0;
    let cloudLinkedUsers = 0;

    for (const u of this.state.users) {
      if (u.status === 'suspended') suspendedUsers += 1;
      else if (u.emailVerified === false || u.status === 'pending_verification')
        pendingVerificationUsers += 1;
      else verifiedUsers += 1;
      if (u.authUid) cloudLinkedUsers += 1;
    }

    return {
      generatedAt: new Date().toISOString(),
      totalRegisteredUsers: this.state.users.length,
      verifiedUsers,
      pendingVerificationUsers,
      suspendedUsers,
      cloudLinkedUsers,
      localOnlyUsers: Math.max(0, this.state.users.length - cloudLinkedUsers),
      activeSessionsCount: this.activeSessions.size,
      counters: {
        successfulRegistrations: telemetry.successfulRegistrations,
        verifiedRegistrations: telemetry.verifiedRegistrations,
        failedRegistrations: telemetry.failedRegistrations,
        duplicateAttempts: telemetry.duplicateAttempts,
        authDbSyncFailures: telemetry.authDbSyncFailures,
        dbWriteFailures: telemetry.dbWriteFailures,
        recoveredIdentities: telemetry.recoveredIdentities,
        idempotentReplays: telemetry.idempotentReplays,
        transientWriteRetries: this.transientWriteRetries,
      },
      storage: {
        stateFileExists: storageHealth.stateFileExists,
        backupFileExists: storageHealth.backupFileExists,
        encryptionAtRest: storageHealth.encryptionAtRest,
        recoveredFromBackup: storageHealth.recoveredFromBackup,
        stateSizeBytes: storageHealth.stateSizeBytes,
        lastPersistedAt: this.lastPersistedAt,
        lastBackupAt: storageHealth.lastBackupAt,
        integrityChecksumSha256: storageHealth.integrityChecksumSha256,
      },
      consistency,
      lastRegistrationAt: telemetry.lastRegistrationAt,
      lastFailureAt: telemetry.lastFailureAt,
      lastReconciledAt: telemetry.lastReconciledAt,
      recentEvents: [...telemetry.recentEvents].reverse().slice(0, 60),
    };
  }

  registerOperator(params: {
    email: string;
    password: string;
    displayName?: string;
    role?: EnterpriseRole;
    tenantId?: string;
  }): SanitizedUserRecord {
    const cleanEmail = this.normalizeEmail(params.email);
    if (!cleanEmail || !EMAIL_FORMAT_RE.test(cleanEmail)) {
      throw new Error('A valid email address is required.');
    }
    this.assertNotSuperAdminEmailForRegistration(cleanEmail, 'admin_operator_registration');
    if (!params.password || params.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    if (this.state.users.some((u) => this.normalizeEmail(u.email) === cleanEmail)) {
      throw new Error('An account with this email already exists.');
    }
    const resolvedTenantId = this.resolveValidTenantId(params.tenantId);
    const role: EnterpriseRole =
      this.state.users.length === 0 && (this.state.superAdminIdentities?.length ?? 0) === 0
        ? 'admin'
        : params.role
          ? normalizeEnterpriseRole(params.role)
          : 'operator';
    const nowIso = new Date().toISOString();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(params.password, saltHex);
    const displayName =
      params.displayName?.trim().slice(0, 80) || cleanEmail.split('@')[0] || 'User';
    const record: StoredUserRecord = {
      id: this.generateUniqueUserId(),
      email: cleanEmail,
      displayName,
      role,
      tenantId: resolvedTenantId,
      profileRevision: 1,
      status: 'active',
      emailVerified: true,
      emailVerifiedAt: nowIso,
      privacyConsentAt: nowIso,
      passwordSalt: saltHex,
      passwordHash: hashHex,
      createdAt: nowIso,
      totalSessions: 0,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
      knownConversationIds: [],
    };
    record.profileChecksum = this.computeUserChecksum(record);
    return this.runIdentityTransaction(() => {
      this.state.users.push(record);
      this.appendActivityEvent(record.id, 'registration', `Admin created (${role}, tenant: ${resolvedTenantId})`, nowIso);
      return this.sanitizeUser(record);
    });
  }

  /**
   * Records persistent per-user activity without double-counting repeated logins as registrations.
   */
  recordUserActivity(params: {
    email?: string;
    userId?: string;
    type: Exclude<UserActivityEventType, 'registration'>;
    conversationId?: string;
    detail?: string;
  }): void {
    if (isGuestIdentityId(params.userId) || isGuestPseudoEmail(params.email)) {
      return;
    }
    const adminRec =
      (params.userId ? this.findSuperAdminIdentity(params.userId) : undefined) ||
      (params.email ? this.findSuperAdminIdentity(params.email) : undefined);
    if (adminRec) {
      const nowIso = new Date().toISOString();
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          lastActiveAt: nowIso,
          ...(params.type === 'login' || params.type === 'session'
            ? {
                lastLoginAt: nowIso,
                totalSessions: (Number(adminRec.totalSessions) || 0) + 1,
              }
            : {}),
          updatedAt: nowIso,
        };
        this.state.superAdminIdentities = list;
        this.persist();
      }
      return;
    }

    const idx = params.userId
      ? this.state.users.findIndex((u) => u.id === params.userId)
      : params.email
        ? this.state.users.findIndex((u) => u.email === this.normalizeEmail(params.email!))
        : -1;
    if (idx < 0) return;

    const nowIso = new Date().toISOString();
    const user = this.state.users[idx];
    const updated: StoredUserRecord = {
      ...user,
      lastActiveAt: nowIso,
      knownConversationIds: [...(user.knownConversationIds ?? [])],
    };

    if (params.type === 'login' || params.type === 'session') {
      updated.lastLoginAt = nowIso;
      updated.totalSessions = (Number(user.totalSessions) || 0) + 1;
      this.appendActivityEvent(user.id, params.type, params.detail, nowIso);
    } else if (params.type === 'query') {
      updated.totalQueries = (Number(user.totalQueries) || 0) + 1;
      if (params.conversationId) {
        const cleanConv = params.conversationId.trim().slice(0, 80);
        if (cleanConv && !updated.knownConversationIds!.includes(cleanConv)) {
          updated.knownConversationIds!.push(cleanConv);
          updated.knownConversationIds = updated.knownConversationIds!.slice(
            -MAX_KNOWN_CONVERSATIONS_PER_USER
          );
          updated.totalConversations = (Number(user.totalConversations) || 0) + 1;
          this.appendActivityEvent(user.id, 'conversation', cleanConv, nowIso);
        }
      }
      this.appendActivityEvent(user.id, 'query', params.detail, nowIso);
    } else if (params.type === 'conversation') {
      const cleanConv = params.conversationId?.trim().slice(0, 80);
      if (cleanConv) {
        if (updated.knownConversationIds!.includes(cleanConv)) {
          this.state.users[idx] = updated;
          return;
        }
        updated.knownConversationIds!.push(cleanConv);
        updated.knownConversationIds = updated.knownConversationIds!.slice(
          -MAX_KNOWN_CONVERSATIONS_PER_USER
        );
      }
      updated.totalConversations = (Number(user.totalConversations) || 0) + 1;
      this.appendActivityEvent(user.id, 'conversation', cleanConv || params.detail, nowIso);
    } else if (params.type === 'automation') {
      updated.automationExecutions = (Number(user.automationExecutions) || 0) + 1;
      this.appendActivityEvent(user.id, 'automation', params.detail, nowIso);
    }

    this.state.users[idx] = updated;
    this.persist();
  }

  private sanitizeSessionRecord(
    rec: PersistedSessionRecord,
    currentSessionId?: string,
    nowMs = Date.now()
  ): ActiveSessionRecord {
    const lastActivityAtMs = Date.parse(rec.lastActivityAt ?? rec.issuedAt) || nowMs;
    const expiresAtMs = Date.parse(rec.expiresAt) || nowMs;
    const activityState = classifySessionActivity({
      lastActivityAtMs,
      nowMs,
      inactivityTimeoutMs: rec.inactivityTimeoutMs ?? 0,
      expiresAtMs,
      suspiciousReasons: rec.suspiciousReasons,
    });
    return {
      sessionId: rec.sessionId,
      familyId: rec.familyId,
      userId: rec.userId,
      tenantId: rec.tenantId ? normalizeTenantId(rec.tenantId) : DEFAULT_TENANT_ID,
      actor: rec.actor,
      email: rec.email,
      displayName: rec.displayName,
      role: rec.role,
      issuedAt: rec.issuedAt,
      expiresAt: rec.expiresAt,
      accessExpiresAt: rec.accessExpiresAt,
      idleExpiresAt: rec.idleExpiresAt,
      inactivityTimeoutMs: rec.inactivityTimeoutMs,
      lastActivityAt: rec.lastActivityAt ?? rec.issuedAt,
      lastRefreshAt: rec.lastRefreshAt,
      lastReauthenticatedAt: rec.lastReauthenticatedAt,
      durationPreset: rec.durationPreset,
      effectivePreset: rec.effectivePreset,
      clampedByPolicy: rec.clampedByPolicy,
      clampReason: rec.clampReason ?? null,
      activityState,
      device: rec.device ? { ...rec.device } : undefined,
      suspicious: Boolean(rec.suspicious || (rec.suspiciousReasons && rec.suspiciousReasons.length > 0)),
      suspiciousReasons: rec.suspiciousReasons ? [...rec.suspiciousReasons] : undefined,
      mfaVerified: rec.mfaVerified,
      ...(currentSessionId ? { isCurrent: rec.sessionId === currentSessionId } : {}),
      identityClass: rec.identityClass ?? (this.isSuperAdminEmail(rec.email) ? 'super_admin' : 'registered_user'),
      originalRole: rec.originalRole ?? (this.isSuperAdminEmail(rec.email) ? 'admin' : rec.role),
      isAssumingRole: Boolean(rec.isAssumingRole && rec.assumedRole),
      assumedRole: rec.isAssumingRole && rec.assumedRole ? rec.assumedRole : null,
      assumedCustomRoleId: rec.isAssumingRole ? rec.assumedCustomRoleId ?? null : null,
      assumedCustomRoleName: rec.isAssumingRole ? rec.assumedCustomRoleName ?? null : null,
      assumedScope: rec.isAssumingRole ? rec.assumedScope ?? null : null,
      assumedStartedAt: rec.isAssumingRole ? rec.assumedStartedAt ?? null : null,
      activeDelegationId: rec.activeDelegationId ?? null,
      activeDelegationScope: rec.activeDelegationScope ?? null,
      activeDelegationExpiresAt: rec.activeDelegationExpiresAt ?? null,
    };
  }

  /**
   * Computes the authoritative active role context & effective permissions for a session,
   * strictly separating Identity Ownership, Administrative Authority, Temporary Role Context,
   * and Verified Delegated Permissions.
   */
  private resolveSessionAccessContext(params: {
    email: string;
    activeRec?: PersistedSessionRecord;
    adminRec?: ProtectedSuperAdminIdentity;
    storedUser?: StoredUserRecord;
    fallbackRole?: EnterpriseRole;
    nowMs?: number;
  }): ActiveRoleContext {
    const nowMs = params.nowMs ?? Date.now();
    const isSuperAdmin = Boolean(
      params.adminRec ||
        params.activeRec?.identityClass === 'super_admin' ||
        this.isSuperAdminEmail(params.email)
    );

    if (isSuperAdmin) {
      const rec = params.activeRec;
      if (rec?.isAssumingRole && rec.assumedRole && rec.assumedRole !== 'admin') {
        const assumedRole = normalizeEnterpriseRole(rec.assumedRole);
        const effectivePermissions = resolveEffectivePermissions({
          identityClass: 'super_admin',
          originalRole: 'admin',
          activeRole: assumedRole,
          isAssumingRole: true,
          assumedPermissions: rec.assumedPermissions ?? null,
        });
        return {
          identityClass: 'super_admin',
          originalRole: 'admin',
          activeRole: assumedRole,
          isAssumingRole: true,
          assumedRole,
          assumedCustomRoleId: rec.assumedCustomRoleId ?? null,
          assumedCustomRoleName: rec.assumedCustomRoleName ?? null,
          assumedScope: rec.assumedScope ?? null,
          assumedStartedAt: rec.assumedStartedAt ?? null,
          activeDelegationId: null,
          activeDelegationScope: null,
          activeDelegationExpiresAt: null,
          effectivePermissions,
        };
      }
      return {
        identityClass: 'super_admin',
        originalRole: 'admin',
        activeRole: 'admin',
        isAssumingRole: false,
        assumedRole: null,
        assumedCustomRoleId: null,
        assumedCustomRoleName: null,
        assumedScope: null,
        assumedStartedAt: null,
        activeDelegationId: null,
        activeDelegationScope: null,
        activeDelegationExpiresAt: null,
        effectivePermissions: resolveEffectivePermissions({
          identityClass: 'super_admin',
          originalRole: 'admin',
          activeRole: 'admin',
          isAssumingRole: false,
        }),
      };
    }

    const baseRole = params.storedUser
      ? normalizeEnterpriseRole(params.storedUser.role)
      : normalizeEnterpriseRole(params.fallbackRole ?? params.activeRec?.role);

    const activeDeleg = params.storedUser
      ? this.getActiveDelegationForUser(params.storedUser.id, nowMs)
      : null;

    if (activeDeleg) {
      const delegatedRole =
        activeDeleg.role === 'admin' ? baseRole : normalizeEnterpriseRole(activeDeleg.role);
      return {
        identityClass: 'registered_user',
        originalRole: baseRole,
        activeRole: delegatedRole,
        isAssumingRole: false,
        assumedRole: null,
        assumedCustomRoleId: activeDeleg.customRoleId ?? null,
        assumedCustomRoleName: activeDeleg.customRoleName ?? null,
        assumedScope: null,
        assumedStartedAt: null,
        activeDelegationId: activeDeleg.id,
        activeDelegationScope: activeDeleg.scope,
        activeDelegationExpiresAt: activeDeleg.expiresAt ?? null,
        effectivePermissions: resolveEffectivePermissions({
          identityClass: 'registered_user',
          originalRole: baseRole,
          activeRole: delegatedRole,
          isAssumingRole: false,
          delegatedPermissions: activeDeleg.permissions,
        }),
      };
    }

    return {
      identityClass: 'registered_user',
      originalRole: baseRole,
      activeRole: baseRole,
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: null,
      assumedCustomRoleName: null,
      assumedScope: null,
      assumedStartedAt: null,
      activeDelegationId: null,
      activeDelegationScope: null,
      activeDelegationExpiresAt: null,
      effectivePermissions: resolveEffectivePermissions({
        identityClass: 'registered_user',
        originalRole: baseRole,
        activeRole: baseRole,
        isAssumingRole: false,
      }),
    };
  }

  private signAccessToken(params: {
    userId?: string;
    tenantId?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    identityClass?: IdentityClass;
    sessionId: string;
    expMs: number;
  }): string {
    const payload = Buffer.from(
      JSON.stringify({
        uid: params.userId,
        tid: params.tenantId ? normalizeTenantId(params.tenantId) : DEFAULT_TENANT_ID,
        email: params.email,
        name: params.displayName,
        role: params.role,
        cls: params.identityClass ?? (params.role === 'guest' ? 'guest' : 'registered_user'),
        sid: params.sessionId,
        exp: params.expMs,
      }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private pruneExpiredSessions(nowMs = Date.now()): void {
    for (const [sid, rec] of this.activeSessions.entries()) {
      const absExpired = Date.parse(rec.expiresAt) <= nowMs;
      const idleExpired = Boolean(rec.idleExpiresAt && Date.parse(rec.idleExpiresAt) <= nowMs);
      if (this.revokedSessionIds.has(sid) || absExpired || idleExpired) {
        this.activeSessions.delete(sid);
        this.lastSessionActivityPersistMs.delete(sid);
      }
    }
  }

  getSessionGovernanceSummary(): SessionPolicySummary {
    return normalizeSessionGovernancePolicy(this.state.securityPolicy ?? DEFAULT_SECURITY_POLICY);
  }

  getUserSessionPreference(email: string): UserSessionPreference {
    const clean = this.normalizeEmail(email);
    const gov = this.getSessionGovernanceSummary();
    if (!clean) {
      return { durationPreset: gov.defaultSessionPreset };
    }
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec?.sessionPreference) {
      return sanitizeUserSessionPreference(adminRec.sessionPreference, gov.defaultSessionPreset);
    }
    const matched = this.state.users.find((u) => u.email === clean);
    if (matched?.sessionPreference) {
      return sanitizeUserSessionPreference(matched.sessionPreference, gov.defaultSessionPreset);
    }
    if ((adminRec || (!matched && this.isEnvPasscodeConfigured())) && this.state.envAdminSessionPreference) {
      return sanitizeUserSessionPreference(
        this.state.envAdminSessionPreference,
        gov.defaultSessionPreset
      );
    }
    return {
      durationPreset: gov.defaultSessionPreset ?? DEFAULT_USER_SESSION_PREFERENCE.durationPreset,
    };
  }

  updateUserSessionPreference(
    email: string,
    rawPreference: unknown,
    currentSessionId?: string
  ): {
    preference: UserSessionPreference;
    effectivePreset: SessionDurationPreset;
    clampedByPolicy: boolean;
    clampReason: string | null;
    updatedSession?: ActiveSessionRecord;
  } {
    const clean = this.normalizeEmail(email);
    const rawObj =
      rawPreference && typeof rawPreference === 'object'
        ? (rawPreference as Record<string, unknown>)
        : {};
    if (!isValidSessionDurationPreset(rawObj.durationPreset)) {
      throw new Error(
        'Invalid session duration preference. Choose 30m, 1h, 4h, 8h, 24h, 7d, or manual.'
      );
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const pref: UserSessionPreference = {
      durationPreset: rawObj.durationPreset,
      updatedAt: nowIso,
    };

    const adminRec = this.findSuperAdminIdentity(clean);
    const userIdx = adminRec ? -1 : this.state.users.findIndex((u) => u.email === clean);
    if (adminRec) {
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = { ...adminRec, sessionPreference: pref, updatedAt: nowIso };
        this.state.superAdminIdentities = list;
      }
    } else if (userIdx >= 0) {
      this.state.users[userIdx] = {
        ...this.state.users[userIdx],
        sessionPreference: pref,
      };
    } else if (this.isEnvPasscodeConfigured()) {
      this.state.envAdminSessionPreference = pref;
    } else {
      throw new Error('User account not found.');
    }

    const gov = this.getSessionGovernanceSummary();
    const bounds = resolveEffectiveSessionBounds({
      requestedPreset: pref.durationPreset,
      userPreset: pref.durationPreset,
      policy: gov,
    });

    let updatedSession: ActiveSessionRecord | undefined;
    if (currentSessionId) {
      const existing = this.activeSessions.get(currentSessionId);
      if (existing && existing.email === clean) {
        const nextAbsMs = nowMs + bounds.absoluteLifetimeMs;
        const nextIdleMs =
          bounds.inactivityTimeoutMs > 0 ? nowMs + bounds.inactivityTimeoutMs : undefined;
        const nextRec: PersistedSessionRecord = {
          ...existing,
          durationPreset: pref.durationPreset,
          effectivePreset: bounds.effectivePreset,
          clampedByPolicy: bounds.clampedByPolicy,
          clampReason: bounds.clampReason,
          inactivityTimeoutMs: bounds.inactivityTimeoutMs,
          expiresAt: new Date(nextAbsMs).toISOString(),
          idleExpiresAt: nextIdleMs ? new Date(nextIdleMs).toISOString() : undefined,
          lastActivityAt: nowIso,
        };
        this.activeSessions.set(currentSessionId, nextRec);
        updatedSession = this.sanitizeSessionRecord(nextRec, currentSessionId, nowMs);
      }
    }

    this.persist();
    return {
      preference: pref,
      effectivePreset: bounds.effectivePreset,
      clampedByPolicy: bounds.clampedByPolicy,
      clampReason: bounds.clampReason,
      updatedSession,
    };
  }

  listActiveSessions(
    currentSessionId?: string,
    options?: { tenantId?: string }
  ): ActiveSessionRecord[] {
    const nowMs = Date.now();
    this.pruneExpiredSessions(nowMs);
    const filterTid = options?.tenantId ? normalizeTenantId(options.tenantId) : null;
    return [...this.activeSessions.values()]
      .filter((rec) => !filterTid || normalizeTenantId(rec.tenantId) === filterTid)
      .map((rec) => this.sanitizeSessionRecord(rec, currentSessionId, nowMs))
      .sort(
        (a, b) =>
          Date.parse(b.lastActivityAt ?? b.issuedAt) - Date.parse(a.lastActivityAt ?? a.issuedAt)
      );
  }

  listUserSessions(email: string, currentSessionId?: string): ActiveSessionRecord[] {
    const clean = this.normalizeEmail(email);
    const nowMs = Date.now();
    this.pruneExpiredSessions(nowMs);
    return [...this.activeSessions.values()]
      .filter((rec) => rec.email === clean)
      .map((rec) => this.sanitizeSessionRecord(rec, currentSessionId, nowMs))
      .sort((a, b) => {
        if (a.isCurrent && !b.isCurrent) return -1;
        if (!a.isCurrent && b.isCurrent) return 1;
        return (
          Date.parse(b.lastActivityAt ?? b.issuedAt) - Date.parse(a.lastActivityAt ?? a.issuedAt)
        );
      });
  }

  getSessionMetadata(sessionId: string | undefined): ActiveSessionRecord | null {
    if (!sessionId) return null;
    const nowMs = Date.now();
    this.pruneExpiredSessions(nowMs);
    const rec = this.activeSessions.get(sessionId);
    if (!rec) return null;
    return this.sanitizeSessionRecord(rec, sessionId, nowMs);
  }

  private recordRevokedSession(sessionId: string, expiresAtIso?: string): void {
    const clean = sessionId.trim();
    if (!clean) return;
    const defaultExp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const exp =
      expiresAtIso && Number.isFinite(Date.parse(expiresAtIso)) ? expiresAtIso : defaultExp;
    this.revokedSessionIds.add(clean);
    const list = this.state.revokedSessions ?? [];
    if (!list.some((r) => r.sessionId === clean)) {
      list.push({ sessionId: clean, expiresAt: exp });
      this.state.revokedSessions = list.slice(-MAX_REVOKED_SESSIONS_STORED);
    }
    this.persist();
  }

  revokeSessionById(sessionId: string): boolean {
    const clean = sessionId.trim();
    if (!clean) return false;
    const guestRec = this.guestSessions.get(clean);
    if (guestRec) {
      this.guestSessions.delete(clean);
      this.recordRevokedSession(clean, guestRec.expiresAt);
      return true;
    }
    const existing = this.activeSessions.get(clean);
    const removed = this.activeSessions.delete(clean);
    this.lastSessionActivityPersistMs.delete(clean);
    this.recordRevokedSession(clean, existing?.expiresAt);
    return removed;
  }

  revokeSessionByRefreshToken(refreshToken: string | undefined): {
    revoked: boolean;
    sessionId?: string;
    email?: string;
  } {
    if (!refreshToken || typeof refreshToken !== 'string') return { revoked: false };
    const cleanToken = refreshToken.trim();
    if (!cleanToken) return { revoked: false };
    for (const [sid, rec] of this.guestSessions.entries()) {
      const matchesCurrent = verifyOpaqueToken(cleanToken, rec.refreshTokenSalt, rec.refreshTokenHash);
      const matchesPrev =
        Boolean(rec.previousRefreshTokenSalt && rec.previousRefreshTokenHash) &&
        verifyOpaqueToken(cleanToken, rec.previousRefreshTokenSalt!, rec.previousRefreshTokenHash!);
      if (matchesCurrent || matchesPrev) {
        this.guestSessions.delete(sid);
        this.recordRevokedSession(sid, rec.expiresAt);
        return { revoked: true, sessionId: sid, email: rec.pseudoEmail };
      }
    }
    for (const [sid, rec] of this.activeSessions.entries()) {
      const matchesCurrent = verifyOpaqueToken(cleanToken, rec.refreshTokenSalt, rec.refreshTokenHash);
      const matchesPrev =
        Boolean(rec.previousRefreshTokenSalt && rec.previousRefreshTokenHash) &&
        verifyOpaqueToken(cleanToken, rec.previousRefreshTokenSalt!, rec.previousRefreshTokenHash!);
      if (matchesCurrent || matchesPrev) {
        this.activeSessions.delete(sid);
        this.lastSessionActivityPersistMs.delete(sid);
        this.recordRevokedSession(sid, rec.expiresAt);
        return { revoked: true, sessionId: sid, email: rec.email };
      }
    }
    return { revoked: false };
  }

  issueSessionToken(params: {
    id?: string;
    tenantId?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    trackLogin?: boolean;
    requestedPreset?: SessionDurationPreset | null;
    userAgent?: string | null;
    ipAddress?: string | null;
    deviceLabel?: string | null;
    mfaVerified?: boolean;
    identityClass?: IdentityClass;
    nowMs?: number;
  }): {
    token: string;
    refreshToken: string;
    userId?: string;
    tenantId: string;
    actor: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    identityClass: IdentityClass;
    originalRole: EnterpriseRole;
    isAssumingRole: boolean;
    assumedRole: EnterpriseRole | null;
    assumedCustomRoleId: string | null;
    assumedCustomRoleName: string | null;
    assumedScope: string | null;
    assumedStartedAt: string | null;
    activeDelegationId: string | null;
    activeDelegationScope: string | null;
    activeDelegationExpiresAt: string | null;
    effectivePermissions: EnterprisePermission[];
    status: UserAccountStatus;
    emailVerified: boolean;
    createdAt?: string;
    sessionId: string;
    expiresAt: string;
    sessionExpiresAt: string;
    idleExpiresAt?: string;
    inactivityTimeoutMs: number;
    durationPreset: SessionDurationPreset;
    effectivePreset: SessionDurationPreset;
    clampedByPolicy: boolean;
    clampReason: string | null;
    activityState: SessionActivityState;
    device: SessionDeviceInfo;
    lastReauthenticatedAt: string;
    mfaRequiredByPolicy: boolean;
    evictedSessionIds: string[];
    suspicious: boolean;
    suspiciousReasons: string[];
  } {
    const cleanEmail = this.normalizeEmail(params.email) || 'operator@omniagent.local';
    const cleanName = params.displayName.trim().slice(0, 64) || 'User';
    const role = normalizeEnterpriseRole(params.role);
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const isSuperAdmin =
      params.identityClass === 'super_admin' ||
      Boolean(params.id?.startsWith('adm_')) ||
      this.isSuperAdminEmail(cleanEmail);
    const adminRec = isSuperAdmin
      ? this.findSuperAdminIdentity(params.id || cleanEmail) ??
        (this.isSuperAdminEmail(cleanEmail)
          ? this.ensureSuperAdminIdentity({ email: cleanEmail, displayName: cleanName, skipPersist: true })
          : undefined)
      : undefined;
    const matched = adminRec ? undefined : this.state.users.find((u) => u.email === cleanEmail);
    const tenantId = adminRec
      ? DEFAULT_TENANT_ID
      : normalizeTenantId(matched?.tenantId ?? params.tenantId ?? DEFAULT_TENANT_ID);
    const roleCtx = this.resolveSessionAccessContext({
      email: adminRec?.email ?? cleanEmail,
      adminRec,
      storedUser: matched,
      fallbackRole: role,
      nowMs,
    });
    const canonicalEmail = adminRec?.email ?? cleanEmail;
    const effectiveRole = roleCtx.activeRole;
    const effectiveDisplayName = adminRec?.displayName ?? matched?.displayName ?? cleanName;
    const userId = adminRec?.id ?? params.id ?? matched?.id;
    const sessionId = crypto.randomBytes(12).toString('hex');
    const familyId = `fam_${crypto.randomBytes(10).toString('hex')}`;

    const gov = this.getSessionGovernanceSummary();
    const savedPref = this.getUserSessionPreference(canonicalEmail);
    const bounds = resolveEffectiveSessionBounds({
      requestedPreset: params.requestedPreset,
      userPreset: savedPref.durationPreset,
      policy: gov,
    });

    const accessExpMs = nowMs + bounds.accessTokenTtlMs;
    const sessionExpMs = nowMs + bounds.absoluteLifetimeMs;
    const idleExpMs =
      bounds.inactivityTimeoutMs > 0 ? nowMs + bounds.inactivityTimeoutMs : undefined;

    const token = this.signAccessToken({
      userId,
      tenantId,
      email: canonicalEmail,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      sessionId,
      expMs: accessExpMs,
    });

    const refreshToken = crypto.randomBytes(32).toString('base64url');
    const refreshTokenSalt = crypto.randomBytes(16).toString('hex');
    const refreshTokenHash = hashOpaqueToken(refreshToken, refreshTokenSalt);

    const device = parseDeviceInfoFromHeaders({
      userAgent: params.userAgent,
      ipAddress: params.ipAddress,
      customLabel: params.deviceLabel,
    });
    const userAgentHash = params.userAgent
      ? crypto.createHash('sha256').update(params.userAgent.slice(0, 400)).digest('hex').slice(0, 16)
      : undefined;

    this.pruneExpiredSessions(nowMs);

    // Detect suspicious concurrent logins from distinct non-localhost network prefixes within 5 minutes
    const existingForUser = [...this.activeSessions.values()].filter(
      (s) => s.email === cleanEmail
    );
    const suspiciousReasons: string[] = [];
    if (device.ipPrefix !== 'localhost' && device.ipPrefix !== 'unknown') {
      const recentDistinctIps = new Set(
        existingForUser
          .filter(
            (s) =>
              s.device?.ipPrefix &&
              s.device.ipPrefix !== 'localhost' &&
              s.device.ipPrefix !== 'unknown' &&
              s.device.ipPrefix !== device.ipPrefix &&
              nowMs - (Date.parse(s.lastActivityAt ?? s.issuedAt) || 0) <= 5 * 60 * 1000
          )
          .map((s) => s.device!.ipPrefix)
      );
      if (recentDistinctIps.size >= 1) {
        suspiciousReasons.push(
          `Concurrent sign-in from new network prefix (${device.ipPrefix}) alongside active session(s).`
        );
      }
    }

    // Enforce admin concurrent session limit cleanly (evict oldest sessions first)
    const evictedSessionIds: string[] = [];
    const maxConcurrent = Math.max(1, gov.maxConcurrentSessions);
    if (existingForUser.length >= maxConcurrent) {
      const sortedOldest = [...existingForUser].sort(
        (a, b) =>
          Date.parse(a.lastActivityAt ?? a.issuedAt) - Date.parse(b.lastActivityAt ?? b.issuedAt)
      );
      const excessCount = existingForUser.length - maxConcurrent + 1;
      const revList = this.state.revokedSessions ?? [];
      for (let i = 0; i < excessCount && i < sortedOldest.length; i += 1) {
        const victim = sortedOldest[i];
        this.activeSessions.delete(victim.sessionId);
        this.lastSessionActivityPersistMs.delete(victim.sessionId);
        this.revokedSessionIds.add(victim.sessionId);
        evictedSessionIds.push(victim.sessionId);
        if (!revList.some((r) => r.sessionId === victim.sessionId)) {
          revList.push({ sessionId: victim.sessionId, expiresAt: victim.expiresAt });
        }
      }
      this.state.revokedSessions = revList.slice(-MAX_REVOKED_SESSIONS_STORED);
    }

    const actor = `${canonicalEmail}#${sessionId.slice(0, 6)}`;
    const accessExpiresAt = new Date(accessExpMs).toISOString();
    const sessionExpiresAt = new Date(sessionExpMs).toISOString();
    const idleExpiresAt = idleExpMs ? new Date(idleExpMs).toISOString() : undefined;

    const record: PersistedSessionRecord = {
      sessionId,
      familyId,
      userId,
      tenantId,
      actor,
      email: canonicalEmail,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      identityClass: roleCtx.identityClass,
      originalRole: roleCtx.originalRole,
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: null,
      assumedCustomRoleName: null,
      assumedPermissions: null,
      assumedScope: null,
      assumedStartedAt: null,
      activeDelegationId: roleCtx.activeDelegationId,
      activeDelegationScope: roleCtx.activeDelegationScope,
      activeDelegationExpiresAt: roleCtx.activeDelegationExpiresAt,
      issuedAt: nowIso,
      expiresAt: sessionExpiresAt,
      accessExpiresAt,
      idleExpiresAt,
      inactivityTimeoutMs: bounds.inactivityTimeoutMs,
      lastActivityAt: nowIso,
      lastRefreshAt: nowIso,
      lastReauthenticatedAt: nowIso,
      durationPreset: bounds.requestedPreset,
      effectivePreset: bounds.effectivePreset,
      clampedByPolicy: bounds.clampedByPolicy,
      clampReason: bounds.clampReason,
      device,
      suspicious: suspiciousReasons.length > 0,
      ...(suspiciousReasons.length > 0 ? { suspiciousReasons } : {}),
      mfaVerified: Boolean(params.mfaVerified),
      refreshTokenSalt,
      refreshTokenHash,
      retiredTokenHashes: [],
      userAgentHash,
    };

    this.activeSessions.set(sessionId, record);

    if (params.trackLogin !== false && (adminRec || matched)) {
      this.recordUserActivity({
        userId: adminRec?.id ?? matched!.id,
        type: 'login',
        detail: `Session ${sessionId.slice(0, 6)} (${device.label}, ${bounds.effectivePreset})`,
      });
    } else {
      this.persist();
    }

    const mfaEnabled = Boolean(
      (adminRec?.mfa?.enabled && adminRec.mfa.secret) ||
        (matched?.mfa?.enabled && matched.mfa.secret)
    );
    const mfaRequiredByPolicy =
      !mfaEnabled &&
      (gov.requireMfaForAllUsers || (gov.requireMfaForAdmins && roleCtx.originalRole === 'admin'));

    return {
      token,
      refreshToken,
      userId,
      tenantId,
      actor,
      email: canonicalEmail,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      identityClass: roleCtx.identityClass,
      originalRole: roleCtx.originalRole,
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: roleCtx.assumedCustomRoleId,
      assumedCustomRoleName: roleCtx.assumedCustomRoleName,
      assumedScope: null,
      assumedStartedAt: null,
      activeDelegationId: roleCtx.activeDelegationId,
      activeDelegationScope: roleCtx.activeDelegationScope,
      activeDelegationExpiresAt: roleCtx.activeDelegationExpiresAt,
      effectivePermissions: roleCtx.effectivePermissions,
      status: adminRec ? 'active' : matched?.status ?? 'active',
      emailVerified: adminRec ? true : matched ? matched.emailVerified !== false : true,
      createdAt: adminRec?.createdAt ?? matched?.createdAt,
      sessionId,
      expiresAt: accessExpiresAt,
      sessionExpiresAt,
      idleExpiresAt,
      inactivityTimeoutMs: bounds.inactivityTimeoutMs,
      durationPreset: bounds.requestedPreset,
      effectivePreset: bounds.effectivePreset,
      clampedByPolicy: bounds.clampedByPolicy,
      clampReason: bounds.clampReason,
      activityState: suspiciousReasons.length > 0 ? 'suspicious' : 'active',
      device,
      lastReauthenticatedAt: nowIso,
      mfaRequiredByPolicy,
      evictedSessionIds,
      suspicious: suspiciousReasons.length > 0,
      suspiciousReasons,
    };
  }

  /**
   * Validates an opaque refresh token, detects rotated token reuse, enforces
   * absolute + rolling inactivity expiration and account status, rotates the
   * refresh token (salted SHA-256), and issues a fresh short-lived access token.
   */
  refreshSessionWithToken(params: {
    refreshToken: string | undefined;
    userAgent?: string | null;
    ipAddress?: string | null;
    activeInteraction?: boolean;
    nowMs?: number;
  }):
    | {
        ok: true;
        token: string;
        refreshToken: string;
        userId?: string;
        tenantId: string;
        actor: string;
        email: string;
        displayName: string;
        role: EnterpriseRole;
        identityClass: IdentityClass;
        originalRole: EnterpriseRole;
        isAssumingRole: boolean;
        assumedRole: EnterpriseRole | null;
        assumedCustomRoleId: string | null;
        assumedCustomRoleName: string | null;
        assumedScope: string | null;
        assumedStartedAt: string | null;
        activeDelegationId: string | null;
        activeDelegationScope: string | null;
        activeDelegationExpiresAt: string | null;
        effectivePermissions: EnterprisePermission[];
        status: UserAccountStatus;
        emailVerified: boolean;
        createdAt?: string;
        sessionId: string;
        expiresAt: string;
        sessionExpiresAt: string;
        idleExpiresAt?: string;
        inactivityTimeoutMs: number;
        durationPreset: SessionDurationPreset;
        effectivePreset: SessionDurationPreset;
        clampedByPolicy: boolean;
        clampReason: string | null;
        activityState: SessionActivityState;
        device?: SessionDeviceInfo;
        lastReauthenticatedAt?: string;
        mfaEnabled: boolean;
        mfaRequiredByPolicy: boolean;
        suspicious: boolean;
        suspiciousReasons: string[];
      }
    | {
        ok: false;
        code:
          | 'MISSING_TOKEN'
          | 'INVALID_TOKEN'
          | 'SESSION_EXPIRED'
          | 'SESSION_IDLE_EXPIRED'
          | 'ACCOUNT_RESTRICTED'
          | 'REFRESH_RACE_RETRY'
          | 'TOKEN_REUSE_DETECTED'
          | 'SUSPICIOUS_SESSION_REVOKED';
        message: string;
        retryable?: boolean;
        affectedEmail?: string;
        revokedCount?: number;
      } {
    const cleanToken = typeof params.refreshToken === 'string' ? params.refreshToken.trim() : '';
    if (!cleanToken || cleanToken.length < 16) {
      return { ok: false, code: 'MISSING_TOKEN', message: 'No active refresh session found.' };
    }

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const gov = this.getSessionGovernanceSummary();

    const guestRefreshResult = this.tryRefreshGuestSession(cleanToken, {
      userAgent: params.userAgent,
      activeInteraction: params.activeInteraction,
      nowMs,
    });
    if (guestRefreshResult !== null) {
      return guestRefreshResult;
    }

    let matchedRecord: PersistedSessionRecord | null = null;
    let matchKind: 'current' | 'previous_grace' | 'reuse' | null = null;

    for (const rec of this.activeSessions.values()) {
      if (this.revokedSessionIds.has(rec.sessionId)) continue;
      if (verifyOpaqueToken(cleanToken, rec.refreshTokenSalt, rec.refreshTokenHash)) {
        matchedRecord = rec;
        matchKind = 'current';
        break;
      }
      if (
        rec.previousRefreshTokenSalt &&
        rec.previousRefreshTokenHash &&
        verifyOpaqueToken(cleanToken, rec.previousRefreshTokenSalt, rec.previousRefreshTokenHash)
      ) {
        const graceUntilMs = rec.previousRefreshGraceUntil
          ? Date.parse(rec.previousRefreshGraceUntil)
          : 0;
        const incomingUaHash = params.userAgent
          ? crypto.createHash('sha256').update(params.userAgent.slice(0, 400)).digest('hex').slice(0, 16)
          : undefined;
        const sameDeviceUa = !rec.userAgentHash || !incomingUaHash || rec.userAgentHash === incomingUaHash;
        if (sameDeviceUa && graceUntilMs > nowMs) {
          matchedRecord = rec;
          matchKind = 'previous_grace';
        } else {
          matchedRecord = rec;
          matchKind = 'reuse';
        }
        break;
      }
      if (
        Array.isArray(rec.retiredTokenHashes) &&
        rec.retiredTokenHashes.some((entry) => verifyOpaqueToken(cleanToken, entry.salt, entry.hash))
      ) {
        matchedRecord = rec;
        matchKind = 'reuse';
        break;
      }
    }

    if (!matchedRecord || !matchKind) {
      return {
        ok: false,
        code: 'INVALID_TOKEN',
        message: 'Your session is no longer valid. Please sign in again.',
      };
    }

    if (matchKind === 'previous_grace') {
      return {
        ok: false,
        code: 'REFRESH_RACE_RETRY',
        message: 'Session refresh already completed in another tab. Retrying.',
        retryable: true,
      };
    }

    if (matchKind === 'reuse') {
      let revokedCount = this.revokeSessionFamily(matchedRecord.familyId);
      if (gov.suspiciousSessionAction === 'revoke_all_user_sessions') {
        revokedCount += this.revokeAllSessionsForEmail(matchedRecord.email);
      }
      this.persist();
      return {
        ok: false,
        code: 'TOKEN_REUSE_DETECTED',
        message:
          'Security notice: a previously rotated session token was reused. The session has been terminated for your protection.',
        affectedEmail: matchedRecord.email,
        revokedCount,
      };
    }

    // Absolute expiration check
    if (Date.parse(matchedRecord.expiresAt) <= nowMs) {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.lastSessionActivityPersistMs.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'SESSION_EXPIRED',
        message: 'Your login session reached its configured duration. Please sign in again.',
      };
    }

    // Rolling inactivity expiration check
    if (matchedRecord.idleExpiresAt && Date.parse(matchedRecord.idleExpiresAt) <= nowMs) {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.lastSessionActivityPersistMs.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'SESSION_IDLE_EXPIRED',
        message: 'Your session expired due to prolonged inactivity. Please sign in again.',
      };
    }

    // Verify account status live (checking isolated superAdminIdentities for Super Admin sessions)
    const isSuperAdminSession =
      matchedRecord.identityClass === 'super_admin' ||
      Boolean(matchedRecord.userId?.startsWith('adm_')) ||
      this.isSuperAdminEmail(matchedRecord.email);
    const adminRec = isSuperAdminSession
      ? this.findSuperAdminIdentity(matchedRecord.userId || matchedRecord.email)
      : undefined;
    const storedUser = adminRec
      ? undefined
      : this.state.users.find((u) => u.email === matchedRecord!.email);

    if (matchedRecord.userId && !adminRec && !storedUser) {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'ACCOUNT_RESTRICTED',
        message: 'Account not found. Please sign in again.',
      };
    }
    if (storedUser && (storedUser.status === 'suspended' || storedUser.emailVerified === false)) {
      this.revokeAllSessionsForEmail(storedUser.email);
      this.persist();
      return {
        ok: false,
        code: 'ACCOUNT_RESTRICTED',
        message: 'Your account is currently restricted. Contact an administrator.',
      };
    }

    const expectedTenantId = adminRec
      ? DEFAULT_TENANT_ID
      : normalizeTenantId(storedUser?.tenantId ?? matchedRecord.tenantId);
    if (
      !adminRec &&
      storedUser &&
      matchedRecord.tenantId &&
      normalizeTenantId(matchedRecord.tenantId) !== expectedTenantId
    ) {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.lastSessionActivityPersistMs.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'ACCOUNT_RESTRICTED',
        message: 'Workspace tenant assignment changed. Please sign in again.',
      };
    }

    // Suspicious mid-session context change detection
    const incomingDevice = parseDeviceInfoFromHeaders({
      userAgent: params.userAgent,
      ipAddress: params.ipAddress,
    });
    const suspiciousReasons = [...(matchedRecord.suspiciousReasons ?? [])];
    const prevOs = matchedRecord.device?.os;
    if (
      prevOs &&
      prevOs !== 'Unknown OS' &&
      prevOs !== 'CLI' &&
      incomingDevice.os !== 'Unknown OS' &&
      incomingDevice.os !== 'CLI' &&
      prevOs !== incomingDevice.os
    ) {
      const note = `Operating system changed mid-session (${prevOs} → ${incomingDevice.os}).`;
      if (!suspiciousReasons.includes(note)) {
        suspiciousReasons.push(note);
      }
    }
    const prevIp = matchedRecord.device?.ipPrefix;
    if (
      prevIp &&
      prevIp !== 'localhost' &&
      prevIp !== 'unknown' &&
      incomingDevice.ipPrefix !== 'localhost' &&
      incomingDevice.ipPrefix !== 'unknown' &&
      prevIp !== incomingDevice.ipPrefix
    ) {
      const note = `Network prefix changed during active session (${prevIp} → ${incomingDevice.ipPrefix}).`;
      if (!suspiciousReasons.includes(note)) {
        suspiciousReasons.push(note);
      }
    }

    const newlySuspicious = suspiciousReasons.length > (matchedRecord.suspiciousReasons?.length ?? 0);
    if (newlySuspicious && gov.suspiciousSessionAction === 'revoke_session') {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'SUSPICIOUS_SESSION_REVOKED',
        message: 'Session ended due to unexpected device or network change. Please sign in again.',
        affectedEmail: matchedRecord.email,
        revokedCount: 1,
      };
    }
    if (newlySuspicious && gov.suspiciousSessionAction === 'revoke_all_user_sessions') {
      const revokedCount = this.revokeAllSessionsForEmail(matchedRecord.email);
      this.persist();
      return {
        ok: false,
        code: 'SUSPICIOUS_SESSION_REVOKED',
        message:
          'All sessions were ended due to suspicious authentication activity. Please sign in again.',
        affectedEmail: matchedRecord.email,
        revokedCount,
      };
    }

    // Re-check role context (preserving active Super Admin temporary assumption & live delegation expiry)
    const roleCtx = this.resolveSessionAccessContext({
      email: adminRec?.email ?? matchedRecord.email,
      activeRec: matchedRecord,
      adminRec,
      storedUser,
      fallbackRole: normalizeEnterpriseRole(matchedRecord.role),
      nowMs,
    });
    const effectiveRole = roleCtx.activeRole;
    const effectiveDisplayName =
      adminRec?.displayName ?? storedUser?.displayName ?? matchedRecord.displayName;
    const savedPref = this.getUserSessionPreference(adminRec?.email ?? matchedRecord.email);
    const bounds = resolveEffectiveSessionBounds({
      requestedPreset: matchedRecord.durationPreset ?? savedPref.durationPreset,
      userPreset: savedPref.durationPreset,
      policy: gov,
    });

    const issuedMs = Date.parse(matchedRecord.issuedAt) || nowMs;
    const policyCapAbsMs = issuedMs + gov.maxSessionLifetimeHours * 60 * 60 * 1000;
    const clampedAbsMs = Math.min(Date.parse(matchedRecord.expiresAt), policyCapAbsMs);
    if (clampedAbsMs <= nowMs) {
      this.activeSessions.delete(matchedRecord.sessionId);
      this.recordRevokedSession(matchedRecord.sessionId, matchedRecord.expiresAt);
      return {
        ok: false,
        code: 'SESSION_EXPIRED',
        message: 'Your session expired under the updated administrator lifetime policy.',
      };
    }

    const remainingAbsMs = clampedAbsMs - nowMs;
    const accessExpMs = nowMs + Math.min(bounds.accessTokenTtlMs, Math.max(60_000, remainingAbsMs));

    // Only extend rolling idle expiration on active interaction (or default true on explicit reload/restore)
    const shouldExtendIdle = params.activeInteraction !== false;
    const nextLastActivityAt = shouldExtendIdle
      ? nowIso
      : matchedRecord.lastActivityAt ?? matchedRecord.issuedAt;
    const nextIdleMs =
      bounds.inactivityTimeoutMs > 0
        ? shouldExtendIdle
          ? Math.min(clampedAbsMs, nowMs + bounds.inactivityTimeoutMs)
          : Math.min(
              clampedAbsMs,
              (Date.parse(nextLastActivityAt) || nowMs) + bounds.inactivityTimeoutMs
            )
        : undefined;

    // Rotate refresh token (retaining previous hash for brief multi-tab grace + retired history for reuse detection)
    const nextRefreshToken = crypto.randomBytes(32).toString('base64url');
    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = hashOpaqueToken(nextRefreshToken, nextSalt);

    const retired = [...(matchedRecord.retiredTokenHashes ?? [])];
    if (matchedRecord.previousRefreshTokenSalt && matchedRecord.previousRefreshTokenHash) {
      retired.push({
        salt: matchedRecord.previousRefreshTokenSalt,
        hash: matchedRecord.previousRefreshTokenHash,
      });
    }

    const updatedRecord: PersistedSessionRecord = {
      ...matchedRecord,
      userId: adminRec?.id ?? storedUser?.id ?? matchedRecord.userId,
      tenantId: expectedTenantId,
      email: adminRec?.email ?? matchedRecord.email,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      identityClass: roleCtx.identityClass,
      originalRole: roleCtx.originalRole,
      activeDelegationId: roleCtx.activeDelegationId,
      activeDelegationScope: roleCtx.activeDelegationScope,
      activeDelegationExpiresAt: roleCtx.activeDelegationExpiresAt,
      expiresAt: new Date(clampedAbsMs).toISOString(),
      accessExpiresAt: new Date(accessExpMs).toISOString(),
      idleExpiresAt: nextIdleMs ? new Date(nextIdleMs).toISOString() : undefined,
      inactivityTimeoutMs: bounds.inactivityTimeoutMs,
      lastActivityAt: nextLastActivityAt,
      lastRefreshAt: nowIso,
      effectivePreset: bounds.effectivePreset,
      clampedByPolicy: bounds.clampedByPolicy || clampedAbsMs < Date.parse(matchedRecord.expiresAt),
      clampReason: bounds.clampReason,
      device: params.userAgent ? incomingDevice : matchedRecord.device,
      suspicious: suspiciousReasons.length > 0,
      ...(suspiciousReasons.length > 0 ? { suspiciousReasons } : {}),
      previousRefreshTokenSalt: matchedRecord.refreshTokenSalt,
      previousRefreshTokenHash: matchedRecord.refreshTokenHash,
      previousRefreshGraceUntil: new Date(nowMs + REFRESH_TOKEN_RACE_GRACE_MS).toISOString(),
      retiredTokenHashes: retired.slice(-MAX_RETIRED_REFRESH_HASHES),
      refreshTokenSalt: nextSalt,
      refreshTokenHash: nextHash,
    };

    this.activeSessions.set(matchedRecord.sessionId, updatedRecord);
    this.lastSessionActivityPersistMs.set(matchedRecord.sessionId, nowMs);
    this.persist();

    const accessToken = this.signAccessToken({
      userId: updatedRecord.userId,
      tenantId: expectedTenantId,
      email: updatedRecord.email,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      sessionId: matchedRecord.sessionId,
      expMs: accessExpMs,
    });

    const sanitized = this.sanitizeSessionRecord(updatedRecord, matchedRecord.sessionId, nowMs);
    const mfaEnabled = Boolean(
      (adminRec?.mfa?.enabled && adminRec.mfa.secret) ||
        (storedUser?.mfa?.enabled && storedUser.mfa.secret)
    );
    const mfaRequiredByPolicy =
      !mfaEnabled &&
      (gov.requireMfaForAllUsers || (gov.requireMfaForAdmins && roleCtx.originalRole === 'admin'));

    return {
      ok: true,
      token: accessToken,
      refreshToken: nextRefreshToken,
      userId: updatedRecord.userId,
      tenantId: expectedTenantId,
      actor: updatedRecord.actor,
      email: updatedRecord.email,
      displayName: effectiveDisplayName,
      role: effectiveRole,
      identityClass: roleCtx.identityClass,
      originalRole: roleCtx.originalRole,
      isAssumingRole: roleCtx.isAssumingRole,
      assumedRole: roleCtx.assumedRole,
      assumedCustomRoleId: roleCtx.assumedCustomRoleId,
      assumedCustomRoleName: roleCtx.assumedCustomRoleName,
      assumedScope: roleCtx.assumedScope,
      assumedStartedAt: roleCtx.assumedStartedAt,
      activeDelegationId: roleCtx.activeDelegationId,
      activeDelegationScope: roleCtx.activeDelegationScope,
      activeDelegationExpiresAt: roleCtx.activeDelegationExpiresAt,
      effectivePermissions: roleCtx.effectivePermissions,
      status: adminRec ? 'active' : storedUser?.status ?? 'active',
      emailVerified: adminRec ? true : storedUser ? storedUser.emailVerified !== false : true,
      createdAt: adminRec?.createdAt ?? storedUser?.createdAt,
      sessionId: updatedRecord.sessionId,
      expiresAt: updatedRecord.accessExpiresAt!,
      sessionExpiresAt: updatedRecord.expiresAt,
      idleExpiresAt: updatedRecord.idleExpiresAt,
      inactivityTimeoutMs: bounds.inactivityTimeoutMs,
      durationPreset: updatedRecord.durationPreset ?? bounds.requestedPreset,
      effectivePreset: bounds.effectivePreset,
      clampedByPolicy: Boolean(updatedRecord.clampedByPolicy),
      clampReason: updatedRecord.clampReason ?? null,
      activityState: sanitized.activityState ?? 'active',
      device: sanitized.device,
      lastReauthenticatedAt: updatedRecord.lastReauthenticatedAt,
      mfaEnabled,
      mfaRequiredByPolicy,
      suspicious: Boolean(updatedRecord.suspicious),
      suspiciousReasons,
    };
  }

  /**
   * Lightweight session activity update with disk-write throttling (max once per 3 minutes per session).
   */
  recordSessionActivity(
    sessionId: string | undefined,
    opts?: { activeInteraction?: boolean; nowMs?: number }
  ): ActiveSessionRecord | null {
    if (!sessionId) return null;
    const nowMs = opts?.nowMs ?? Date.now();
    const guestRec = this.guestSessions.get(sessionId);
    if (guestRec) {
      const exp = isGuestSessionExpired(guestRec, nowMs);
      if (exp.expired) {
        this.guestSessions.delete(sessionId);
        this.recordRevokedSession(sessionId, guestRec.expiresAt);
        return null;
      }
      if (opts?.activeInteraction !== false) {
        const nowIso = new Date(nowMs).toISOString();
        const absMs = Date.parse(guestRec.expiresAt);
        const nextIdleMs = Math.min(absMs, nowMs + this.guestConfig.idleTimeoutMs);
        guestRec.lastActivityAt = nowIso;
        guestRec.idleExpiresAt = new Date(nextIdleMs).toISOString();
      }
      return {
        sessionId: guestRec.sessionId,
        familyId: guestRec.familyId,
        userId: guestRec.guestId,
        tenantId: guestRec.tenantId,
        actor: `guest#${guestRec.sessionId.slice(0, 6)}`,
        email: guestRec.pseudoEmail,
        displayName: guestRec.displayName,
        role: 'guest',
        identityClass: 'guest',
        originalRole: 'guest',
        issuedAt: guestRec.issuedAt,
        expiresAt: guestRec.expiresAt,
        idleExpiresAt: guestRec.idleExpiresAt,
        inactivityTimeoutMs: this.guestConfig.idleTimeoutMs,
        lastActivityAt: guestRec.lastActivityAt,
        activityState: 'active',
      };
    }
    const rec = this.activeSessions.get(sessionId);
    if (!rec) return null;
    if (Date.parse(rec.expiresAt) <= nowMs) return null;
    if (rec.idleExpiresAt && Date.parse(rec.idleExpiresAt) <= nowMs) return null;

    if (opts?.activeInteraction !== false) {
      const nowIso = new Date(nowMs).toISOString();
      const absMs = Date.parse(rec.expiresAt);
      const nextIdleMs =
        rec.inactivityTimeoutMs && rec.inactivityTimeoutMs > 0
          ? Math.min(absMs, nowMs + rec.inactivityTimeoutMs)
          : undefined;
      rec.lastActivityAt = nowIso;
      rec.idleExpiresAt = nextIdleMs ? new Date(nextIdleMs).toISOString() : undefined;
      this.activeSessions.set(sessionId, rec);

      const lastPersisted = this.lastSessionActivityPersistMs.get(sessionId) ?? 0;
      if (nowMs - lastPersisted >= HEARTBEAT_PERSIST_THROTTLE_MS) {
        this.lastSessionActivityPersistMs.set(sessionId, nowMs);
        this.persist();
      }
    }

    return this.sanitizeSessionRecord(rec, sessionId, nowMs);
  }

  verifySessionReauthentication(params: {
    sessionId: string;
    email: string;
    password: string;
    mfaCode?: string;
    nowMs?: number;
  }): { ok: true; reauthenticatedAt: string } | { ok: false; error: string } {
    const cleanEmail = this.normalizeEmail(params.email);
    const rec = this.activeSessions.get(params.sessionId);
    if (!rec || rec.email !== cleanEmail) {
      return { ok: false, error: 'Active session not found.' };
    }
    const isSuperAdmin =
      rec.identityClass === 'super_admin' || this.isSuperAdminEmail(cleanEmail);
    const authRes = this.authenticateOperatorWithReason({
      email: cleanEmail,
      password: params.password,
      channel: isSuperAdmin ? 'super_admin' : 'user',
    });
    if (!authRes.ok) {
      return { ok: false, error: 'Password verification failed. Please check and try again.' };
    }
    if (this.isUserMfaEnabled(cleanEmail)) {
      const envPasscode = process.env.OMNIAGENT_OPERATOR_PASSCODE?.trim();
      const usedEnv =
        Boolean(envPasscode) &&
        crypto.timingSafeEqual(
          crypto.createHash('sha256').update(params.password).digest(),
          crypto.createHash('sha256').update(envPasscode!).digest()
        );
      if (!usedEnv) {
        if (!params.mfaCode || !params.mfaCode.trim()) {
          return { ok: false, error: 'Please enter your 6-digit authenticator code to continue.' };
        }
        const mfaRes = this.verifyUserMfaCode(cleanEmail, params.mfaCode.trim());
        if (!mfaRes.ok) {
          return { ok: false, error: 'Invalid authenticator code or recovery code.' };
        }
      }
    }

    const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
    rec.lastReauthenticatedAt = nowIso;
    rec.lastActivityAt = nowIso;
    this.activeSessions.set(params.sessionId, rec);
    this.persist();
    return { ok: true, reauthenticatedAt: nowIso };
  }

  isSessionRecentlyReauthenticated(
    sessionId: string | undefined,
    nowMs = Date.now()
  ): { required: boolean; satisfied: boolean; windowMinutes: number } {
    const gov = this.getSessionGovernanceSummary();
    if (!gov.requireReauthForSensitiveAdmin) {
      return { required: false, satisfied: true, windowMinutes: gov.reauthWindowMinutes };
    }
    if (!sessionId) {
      return { required: true, satisfied: false, windowMinutes: gov.reauthWindowMinutes };
    }
    const rec = this.activeSessions.get(sessionId);
    if (!rec) {
      return { required: true, satisfied: false, windowMinutes: gov.reauthWindowMinutes };
    }
    const stamp = Date.parse(rec.lastReauthenticatedAt ?? rec.issuedAt);
    const windowMs = gov.reauthWindowMinutes * 60 * 1000;
    return {
      required: true,
      satisfied: Number.isFinite(stamp) && nowMs - stamp <= windowMs,
      windowMinutes: gov.reauthWindowMinutes,
    };
  }

  revokeSessionToken(token: string | undefined): void {
    const verified = this.verifySessionToken(token);
    if (verified.valid && verified.sessionId) {
      const guestRec = this.guestSessions.get(verified.sessionId);
      if (guestRec) {
        this.guestSessions.delete(verified.sessionId);
        this.recordRevokedSession(verified.sessionId, guestRec.expiresAt);
        return;
      }
      const existing = this.activeSessions.get(verified.sessionId);
      this.activeSessions.delete(verified.sessionId);
      this.lastSessionActivityPersistMs.delete(verified.sessionId);
      let expIso = existing?.expiresAt;
      if (!expIso && token) {
        try {
          const payload = token.slice(0, token.indexOf('.'));
          const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
            exp?: number;
          };
          if (decoded.exp && Number.isFinite(decoded.exp)) {
            expIso = new Date(decoded.exp).toISOString();
          }
        } catch {
          // ignore malformed decode; recordRevokedSession applies safe fallback
        }
      }
      this.recordRevokedSession(verified.sessionId, expIso);
    }
  }

  verifySessionToken(token: string | undefined): {
    valid: boolean;
    userId?: string;
    tenantId?: string;
    actor?: string;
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
    createdAt?: string;
    sessionId?: string;
    expiresAt?: string;
    sessionExpiresAt?: string;
    idleExpiresAt?: string;
    effectivePreset?: SessionDurationPreset;
    activityState?: SessionActivityState;
    clampedByPolicy?: boolean;
    clampReason?: string | null;
    lastReauthenticatedAt?: string;
    guestUsage?: GuestUsageSummary;
  } {
    if (!token || typeof token !== 'string') return { valid: false };
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return { valid: false };
    const payload = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false };
    }

    try {
      const nowMs = Date.now();
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        uid?: string;
        tid?: string;
        email?: string;
        name?: string;
        role?: string;
        cls?: string;
        sid?: string;
        exp?: number;
      };
      if (!decoded.exp || decoded.exp < nowMs) {
        return { valid: false };
      }
      if (!decoded.sid || this.revokedSessionIds.has(decoded.sid)) {
        return { valid: false };
      }

      // Strictly isolate guest tokens from registered-user & Super Admin lookup paths
      if (
        decoded.cls === 'guest' ||
        decoded.role === 'guest' ||
        isGuestIdentityId(decoded.uid)
      ) {
        const guestRec = this.guestSessions.get(decoded.sid);
        if (!guestRec || guestRec.guestId !== decoded.uid) {
          return { valid: false };
        }
        const exp = isGuestSessionExpired(guestRec, nowMs);
        if (exp.expired) {
          this.guestSessions.delete(decoded.sid);
          this.recordRevokedSession(decoded.sid, guestRec.expiresAt);
          return { valid: false };
        }
        return {
          valid: true,
          userId: guestRec.guestId,
          tenantId: guestRec.tenantId,
          actor: `guest#${guestRec.sessionId.slice(0, 6)}`,
          email: guestRec.pseudoEmail,
          displayName: guestRec.displayName,
          role: 'guest',
          identityClass: 'guest',
          originalRole: 'guest',
          isAssumingRole: false,
          assumedRole: null,
          assumedCustomRoleId: null,
          assumedCustomRoleName: null,
          assumedScope: null,
          assumedStartedAt: null,
          activeDelegationId: null,
          activeDelegationScope: null,
          activeDelegationExpiresAt: null,
          effectivePermissions: [...ROLE_DEFINITIONS.guest.permissions],
          status: 'active',
          emailVerified: false,
          createdAt: guestRec.issuedAt,
          sessionId: guestRec.sessionId,
          expiresAt: new Date(decoded.exp).toISOString(),
          sessionExpiresAt: guestRec.expiresAt,
          idleExpiresAt: guestRec.idleExpiresAt,
          activityState: 'active',
          guestUsage: computeGuestUsageSummary(guestRec, this.guestConfig),
        };
      }

      const activeRec = this.activeSessions.get(decoded.sid);
      if (activeRec) {
        if (Date.parse(activeRec.expiresAt) <= nowMs) {
          this.activeSessions.delete(decoded.sid);
          return { valid: false };
        }
        if (activeRec.idleExpiresAt && Date.parse(activeRec.idleExpiresAt) <= nowMs) {
          this.activeSessions.delete(decoded.sid);
          return { valid: false };
        }
      }
      const email = decoded.email ?? 'operator@omniagent.local';
      const isSuperAdmin =
        Boolean(decoded.uid?.startsWith('adm_')) ||
        activeRec?.identityClass === 'super_admin' ||
        this.isSuperAdminEmail(email);
      const adminRec = isSuperAdmin
        ? this.findSuperAdminIdentity(decoded.uid || email)
        : undefined;
      const storedUser = adminRec ? undefined : this.state.users.find((u) => u.email === email);

      // If token was bound to a stored identity ID that no longer exists, reject immediately
      if (decoded.uid && !adminRec && !storedUser) {
        return { valid: false };
      }
      // Reject suspended or unverified normal accounts even if a prior token existed
      if (storedUser && (storedUser.status === 'suspended' || storedUser.emailVerified === false)) {
        return { valid: false };
      }

      const liveTenantId = adminRec
        ? normalizeTenantId(activeRec?.tenantId ?? decoded.tid ?? DEFAULT_TENANT_ID)
        : storedUser
          ? normalizeTenantId(storedUser.tenantId)
          : normalizeTenantId(activeRec?.tenantId ?? decoded.tid ?? DEFAULT_TENANT_ID);

      if (!adminRec && storedUser) {
        if (decoded.tid && normalizeTenantId(decoded.tid) !== liveTenantId) {
          return { valid: false };
        }
        if (activeRec?.tenantId && normalizeTenantId(activeRec.tenantId) !== liveTenantId) {
          return { valid: false };
        }
      }

      const roleCtx = this.resolveSessionAccessContext({
        email: adminRec?.email ?? email,
        activeRec,
        adminRec,
        storedUser,
        fallbackRole: normalizeEnterpriseRole(decoded.role),
        nowMs,
      });

      const sanitizedSession = activeRec
        ? this.sanitizeSessionRecord(activeRec, decoded.sid, nowMs)
        : null;
      return {
        valid: true,
        userId: adminRec?.id ?? storedUser?.id ?? decoded.uid,
        tenantId: liveTenantId,
        actor: `${adminRec?.email ?? email}#${decoded.sid.slice(0, 6)}`,
        email: adminRec?.email ?? email,
        displayName:
          adminRec?.displayName ??
          storedUser?.displayName ??
          decoded.name ??
          email.split('@')[0] ??
          'User',
        role: roleCtx.activeRole,
        identityClass: roleCtx.identityClass,
        originalRole: roleCtx.originalRole,
        isAssumingRole: roleCtx.isAssumingRole,
        assumedRole: roleCtx.assumedRole,
        assumedCustomRoleId: roleCtx.assumedCustomRoleId,
        assumedCustomRoleName: roleCtx.assumedCustomRoleName,
        assumedScope: roleCtx.assumedScope,
        assumedStartedAt: roleCtx.assumedStartedAt,
        activeDelegationId: roleCtx.activeDelegationId,
        activeDelegationScope: roleCtx.activeDelegationScope,
        activeDelegationExpiresAt: roleCtx.activeDelegationExpiresAt,
        effectivePermissions: roleCtx.effectivePermissions,
        status: adminRec ? 'active' : storedUser?.status ?? 'active',
        emailVerified: adminRec ? true : storedUser ? storedUser.emailVerified !== false : true,
        createdAt: adminRec?.createdAt ?? storedUser?.createdAt,
        sessionId: decoded.sid,
        expiresAt: new Date(decoded.exp).toISOString(),
        sessionExpiresAt: sanitizedSession?.expiresAt ?? new Date(decoded.exp).toISOString(),
        idleExpiresAt: sanitizedSession?.idleExpiresAt,
        effectivePreset: sanitizedSession?.effectivePreset,
        activityState: sanitizedSession?.activityState ?? 'active',
        clampedByPolicy: sanitizedSession?.clampedByPolicy,
        clampReason: sanitizedSession?.clampReason ?? null,
        lastReauthenticatedAt: sanitizedSession?.lastReauthenticatedAt,
      };
    } catch {
      return { valid: false };
    }
  }

  // -------------------- Super Admin Governance, Role Context & Delegations --------------------

  /**
   * Enters a temporary downgraded role context (Viewer, Editor, Operator, Architect, or Custom Role)
   * on the active Super Admin session. Preserves the permanent Super Admin identity & original session
   * in memory/disk without ever creating a normal user account or permanently modifying authority.
   */
  assumeTemporaryRole(params: {
    sessionId: string;
    targetRole: EnterpriseRole;
    customRoleId?: string;
    scope?: string;
    nowMs?: number;
  }): {
    session: ActiveSessionRecord;
    roleContext: ActiveRoleContext;
    token: string;
  } {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sid = params.sessionId.trim();
    const rec = this.activeSessions.get(sid);
    if (!rec || this.revokedSessionIds.has(sid)) {
      const err = new Error('Active session not found or revoked. Please sign in again.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'SESSION_EXPIRED';
      throw err;
    }
    if (
      Date.parse(rec.expiresAt) <= nowMs ||
      (rec.idleExpiresAt && Date.parse(rec.idleExpiresAt) <= nowMs)
    ) {
      this.activeSessions.delete(sid);
      this.recordRevokedSession(sid, rec.expiresAt);
      const err = new Error('Your session has expired. Please sign in through the Super Admin login.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'SESSION_EXPIRED';
      throw err;
    }

    const adminRec = this.findSuperAdminIdentity(rec.userId || rec.email);
    const isPermanentSuperAdmin = Boolean(
      adminRec &&
        rec.identityClass === 'super_admin' &&
        (rec.originalRole === 'admin' || !rec.originalRole) &&
        this.isSuperAdminEmail(rec.email)
    );
    if (!isPermanentSuperAdmin || !adminRec) {
      const err = new Error('Only the permanent Super Admin may assume a temporary role context.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_ONLY';
      throw err;
    }

    let assumedRole: EnterpriseRole = normalizeEnterpriseRole(params.targetRole);
    let customRole: CustomRoleDefinition | undefined;
    let assumedPermissions: EnterprisePermission[] | null = null;

    if (params.customRoleId && params.customRoleId.trim()) {
      customRole = (this.state.customRoles ?? []).find(
        (r) => r.id === params.customRoleId!.trim() && r.active !== false
      );
      if (!customRole) {
        const err = new Error('Requested custom role was not found or is inactive.');
        (err as Error & { statusCode?: number; code?: string }).statusCode = 404;
        (err as Error & { statusCode?: number; code?: string }).code = 'CUSTOM_ROLE_NOT_FOUND';
        throw err;
      }
      assumedRole = 'viewer';
      assumedPermissions = sanitizeDelegatablePermissions(customRole.permissions);
    } else {
      if (assumedRole === 'admin') {
        throw new Error(
          'Choose a non-admin role (viewer, editor, operator, architect) or custom role to assume, or use restore to return to Super Admin.'
        );
      }
      assumedPermissions = [...ROLE_DEFINITIONS[assumedRole].permissions];
    }

    const cleanScope =
      typeof params.scope === 'string' && params.scope.trim().length > 0
        ? params.scope.trim().slice(0, 120)
        : customRole
          ? `custom:${customRole.slug}`
          : 'workspace:standard';

    const updated: PersistedSessionRecord = {
      ...rec,
      identityClass: 'super_admin',
      originalRole: 'admin',
      role: assumedRole,
      isAssumingRole: true,
      assumedRole,
      assumedCustomRoleId: customRole?.id ?? null,
      assumedCustomRoleName: customRole?.name ?? null,
      assumedPermissions,
      assumedScope: cleanScope,
      assumedStartedAt: nowIso,
      lastActivityAt: nowIso,
    };
    this.activeSessions.set(sid, updated);

    const roleContext = this.resolveSessionAccessContext({
      email: adminRec.email,
      activeRec: updated,
      adminRec,
      nowMs,
    });

    const accessExpMs = Math.min(
      Date.parse(updated.expiresAt),
      Math.max(nowMs + 60_000, Date.parse(updated.accessExpiresAt ?? updated.expiresAt) || nowMs + 15 * 60_000)
    );
    const token = this.signAccessToken({
      userId: adminRec.id,
      tenantId: updated.tenantId ?? DEFAULT_TENANT_ID,
      email: adminRec.email,
      displayName: adminRec.displayName,
      role: assumedRole,
      sessionId: sid,
      expMs: accessExpMs,
    });

    this.recordAudit({
      actor: updated.actor,
      originalIdentity: adminRec.email,
      originalRole: 'admin',
      activeRole: customRole ? `custom:${customRole.name}` : assumedRole,
      isAssumedContext: true,
      action: 'governance.role_context_assumed',
      category: 'security',
      resource: customRole ? customRole.id : assumedRole,
      outcome: 'allowed',
      detail: `Super Admin (${adminRec.id}) entered temporary ${customRole ? `custom role "${customRole.name}"` : `${assumedRole} mode`} (scope: ${cleanScope}). Permanent identity unchanged.`,
    });

    return {
      session: this.sanitizeSessionRecord(updated, sid, nowMs),
      roleContext,
      token,
    };
  }

  /**
   * Restores full Super Admin privileges from a temporary role assumption ONLY after
   * strictly verifying the live, unrevoked, unexpired original Super Admin session on the backend.
   * Never trusts frontend state. Expired/revoked sessions fail with 401 requiring fresh authentication.
   */
  restoreSuperAdminRole(params: {
    sessionId: string;
    nowMs?: number;
  }): {
    session: ActiveSessionRecord;
    roleContext: ActiveRoleContext;
    token: string;
    previousAssumedRole: string | null;
  } {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sid = params.sessionId.trim();
    const rec = this.activeSessions.get(sid);
    if (!rec || this.revokedSessionIds.has(sid)) {
      const err = new Error('Your Super Admin session is invalid or expired. Please sign in again.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'SESSION_EXPIRED';
      throw err;
    }
    if (
      Date.parse(rec.expiresAt) <= nowMs ||
      (rec.idleExpiresAt && Date.parse(rec.idleExpiresAt) <= nowMs)
    ) {
      this.activeSessions.delete(sid);
      this.recordRevokedSession(sid, rec.expiresAt);
      const err = new Error(
        'Your original Super Admin session has expired. Please authenticate again via Super Admin login.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'SESSION_EXPIRED';
      throw err;
    }

    const adminRec = this.findSuperAdminIdentity(rec.userId || rec.email);
    const verifiedOwner = Boolean(
      adminRec &&
        rec.identityClass === 'super_admin' &&
        rec.originalRole === 'admin' &&
        this.isSuperAdminEmail(rec.email) &&
        adminRec.role === 'admin' &&
        adminRec.identityClass === 'super_admin'
    );
    if (!verifiedOwner || !adminRec) {
      this.recordAudit({
        actor: rec.actor,
        originalIdentity: rec.email,
        originalRole: rec.originalRole ?? rec.role,
        activeRole: rec.role,
        isAssumedContext: Boolean(rec.isAssumingRole),
        action: 'governance.role_context_restore_denied',
        category: 'security',
        outcome: 'blocked',
        detail: `Unauthorized attempt to restore Super Admin authority by non-Super-Admin session (${rec.sessionId.slice(0, 6)}).`,
      });
      const err = new Error(
        'Forbidden: only a verified active Super Admin session can restore Super Admin privileges.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_ONLY';
      throw err;
    }

    const previousAssumedRole = rec.isAssumingRole
      ? rec.assumedCustomRoleName
        ? `custom:${rec.assumedCustomRoleName}`
        : rec.assumedRole ?? null
      : null;

    const updated: PersistedSessionRecord = {
      ...rec,
      role: 'admin',
      originalRole: 'admin',
      identityClass: 'super_admin',
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: null,
      assumedCustomRoleName: null,
      assumedPermissions: null,
      assumedScope: null,
      assumedStartedAt: null,
      lastActivityAt: nowIso,
    };
    this.activeSessions.set(sid, updated);

    const roleContext = this.resolveSessionAccessContext({
      email: adminRec.email,
      activeRec: updated,
      adminRec,
      nowMs,
    });

    const accessExpMs = Math.min(
      Date.parse(updated.expiresAt),
      Math.max(nowMs + 60_000, Date.parse(updated.accessExpiresAt ?? updated.expiresAt) || nowMs + 15 * 60_000)
    );
    const token = this.signAccessToken({
      userId: adminRec.id,
      tenantId: updated.tenantId ?? DEFAULT_TENANT_ID,
      email: adminRec.email,
      displayName: adminRec.displayName,
      role: 'admin',
      sessionId: sid,
      expMs: accessExpMs,
    });

    this.recordAudit({
      actor: updated.actor,
      originalIdentity: adminRec.email,
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.role_context_restored',
      category: 'security',
      resource: previousAssumedRole ?? 'admin',
      outcome: 'allowed',
      detail: previousAssumedRole
        ? `Super Admin (${adminRec.id}) returned from temporary ${previousAssumedRole} context to full Super Admin authority.`
        : `Super Admin (${adminRec.id}) confirmed full Super Admin authority.`,
    });

    return {
      session: this.sanitizeSessionRecord(updated, sid, nowMs),
      roleContext,
      token,
      previousAssumedRole,
    };
  }

  // -------------------- Custom Least-Privilege Roles --------------------

  listCustomRoles(): CustomRoleDefinition[] {
    return (this.state.customRoles ?? [])
      .filter((r) => r.active !== false)
      .map((r) => ({ ...r, permissions: [...r.permissions] }));
  }

  createCustomRole(params: {
    name: string;
    description?: string;
    permissions: unknown;
    actorEmail: string;
  }): CustomRoleDefinition {
    const cleanName = typeof params.name === 'string' ? params.name.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
    if (!cleanName || cleanName.length < 2) {
      throw new Error('Custom role name must be at least 2 characters.');
    }
    const slug = slugifyRoleName(cleanName);
    const list = this.state.customRoles ?? [];
    if (list.some((r) => r.active !== false && r.slug === slug)) {
      const err = new Error(`An active custom role named "${cleanName}" already exists.`);
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'DUPLICATE_CUSTOM_ROLE';
      throw err;
    }

    const sanitizedPerms = sanitizeDelegatablePermissions(params.permissions);
    if (sanitizedPerms.length === 0) {
      throw new Error(
        'Select at least one valid least-privilege permission. Restricted Super Admin infrastructure permissions cannot be assigned to custom roles.'
      );
    }

    const nowIso = new Date().toISOString();
    const record: CustomRoleDefinition = {
      id: `role_${crypto.randomBytes(6).toString('hex')}`,
      name: cleanName,
      slug,
      description:
        typeof params.description === 'string'
          ? params.description.trim().slice(0, 240)
          : '',
      permissions: sanitizedPerms,
      createdBy: this.normalizeEmail(params.actorEmail),
      createdAt: nowIso,
      updatedAt: nowIso,
      active: true,
    };
    list.push(record);
    this.state.customRoles = list;

    this.recordAudit({
      actor: params.actorEmail,
      originalIdentity: this.normalizeEmail(params.actorEmail),
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.custom_role_created',
      category: 'security',
      resource: record.id,
      outcome: 'allowed',
      detail: `Created least-privilege custom role "${record.name}" (${record.permissions.length} permission(s)).`,
    });

    return { ...record, permissions: [...record.permissions] };
  }

  deleteCustomRole(params: { roleId: string; actorEmail: string }): { deleted: boolean; revokedDelegations: number } {
    const cleanId = params.roleId.trim();
    const list = this.state.customRoles ?? [];
    const idx = list.findIndex((r) => r.id === cleanId && r.active !== false);
    if (idx < 0) return { deleted: false, revokedDelegations: 0 };

    const target = list[idx];
    const nowIso = new Date().toISOString();
    list[idx] = { ...target, active: false, updatedAt: nowIso };
    this.state.customRoles = list;

    let revokedDelegations = 0;
    this.state.roleDelegations = (this.state.roleDelegations ?? []).map((d) => {
      if (d.customRoleId === cleanId && d.status === 'active') {
        revokedDelegations += 1;
        this.syncLiveSessionsForUser(d.userId);
        return {
          ...d,
          status: 'revoked' as const,
          revokedAt: nowIso,
          revokedBy: this.normalizeEmail(params.actorEmail),
          revokeReason: `Custom role "${target.name}" was deleted.`,
        };
      }
      return d;
    });

    this.recordAudit({
      actor: params.actorEmail,
      originalIdentity: this.normalizeEmail(params.actorEmail),
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.custom_role_deleted',
      category: 'security',
      resource: cleanId,
      outcome: 'allowed',
      detail: `Deleted custom role "${target.name}" and revoked ${revokedDelegations} linked delegation(s).`,
    });

    return { deleted: true, revokedDelegations };
  }

  // -------------------- Verified User Role Delegations --------------------

  private syncLiveSessionsForUser(userId: string, nowMs = Date.now()): void {
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) return;
    const baseRole = normalizeEnterpriseRole(user.role);
    const activeDeleg = this.getActiveDelegationForUser(user.id, nowMs);
    for (const [sid, sess] of this.activeSessions.entries()) {
      if (sess.identityClass === 'super_admin') continue;
      if (sess.userId === user.id || sess.email === user.email) {
        this.activeSessions.set(sid, {
          ...sess,
          role: activeDeleg ? activeDeleg.role : baseRole,
          originalRole: baseRole,
          activeDelegationId: activeDeleg?.id ?? null,
          activeDelegationScope: activeDeleg?.scope ?? null,
          activeDelegationExpiresAt: activeDeleg?.expiresAt ?? null,
        });
      }
    }
  }

  getActiveDelegationForUser(userId: string, nowMs = Date.now()): RoleDelegationRecord | null {
    const list = this.state.roleDelegations ?? [];
    let best: RoleDelegationRecord | null = null;
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      if (d.userId !== userId) continue;
      if (d.status === 'active' && d.expiresAt) {
        const expMs = Date.parse(d.expiresAt);
        if (Number.isFinite(expMs) && expMs <= nowMs) {
          list[i] = { ...d, status: 'expired' };
          continue;
        }
      }
      if (isDelegationCurrentlyActive(d, nowMs)) {
        if (!best || (Date.parse(d.assignedAt) || 0) > (Date.parse(best.assignedAt) || 0)) {
          best = d;
        }
      }
    }
    return best ? { ...best, permissions: [...best.permissions] } : null;
  }

  listRoleDelegations(opts?: { nowMs?: number }): RoleDelegationRecord[] {
    const nowMs = opts?.nowMs ?? Date.now();
    const list = this.state.roleDelegations ?? [];
    let expiredAny = false;
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      if (d.status === 'active' && d.expiresAt) {
        const expMs = Date.parse(d.expiresAt);
        if (Number.isFinite(expMs) && expMs <= nowMs) {
          list[i] = { ...d, status: 'expired' };
          this.syncLiveSessionsForUser(d.userId, nowMs);
          expiredAny = true;
        }
      }
    }
    if (expiredAny) {
      this.state.roleDelegations = list;
      this.persist();
    }
    return list
      .map((d) => ({ ...d, permissions: [...d.permissions] }))
      .sort((a, b) => (Date.parse(b.assignedAt) || 0) - (Date.parse(a.assignedAt) || 0));
  }

  /**
   * Grants controlled delegated access to a verified, active registered user.
   * Requires explicit Super Admin approval, enforces least-privilege permissions,
   * never transfers Super Admin ownership, and updates live active sessions immediately.
   */
  grantRoleDelegation(params: {
    userId: string;
    role: EnterpriseRole;
    customRoleId?: string;
    scope: string;
    expiresAt?: string | null;
    note?: string;
    approvedByEmail: string;
    approvedById?: string;
    nowMs?: number;
  }): RoleDelegationRecord {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const user = this.state.users.find((u) => u.id === params.userId);
    if (!user) {
      const err = new Error('Target registered user account was not found.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 404;
      (err as Error & { statusCode?: number; code?: string }).code = 'USER_NOT_FOUND';
      throw err;
    }
    if (this.isSuperAdminEmail(user.email)) {
      const err = new Error('Super Admin identity cannot receive delegated user assignments.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'SUPER_ADMIN_PROTECTED';
      throw err;
    }
    if (user.emailVerified !== true || user.status !== 'active') {
      const err = new Error(
        'Delegated roles can only be assigned to active, email-verified registered users.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'USER_NOT_VERIFIED';
      throw err;
    }

    let role: EnterpriseRole = normalizeEnterpriseRole(params.role);
    let customRole: CustomRoleDefinition | undefined;
    let permissions: EnterprisePermission[];

    if (params.customRoleId && params.customRoleId.trim()) {
      customRole = (this.state.customRoles ?? []).find(
        (r) => r.id === params.customRoleId!.trim() && r.active !== false
      );
      if (!customRole) {
        const err = new Error('Selected custom role was not found or is inactive.');
        (err as Error & { statusCode?: number; code?: string }).statusCode = 404;
        (err as Error & { statusCode?: number; code?: string }).code = 'CUSTOM_ROLE_NOT_FOUND';
        throw err;
      }
      role = 'viewer';
      permissions = sanitizeDelegatablePermissions(customRole.permissions);
    } else {
      if (role === 'admin') {
        const err = new Error(
          'Super Admin ownership and full administrative infrastructure authority cannot be transferred through role delegation.'
        );
        (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
        (err as Error & { statusCode?: number; code?: string }).code =
          'ADMIN_DELEGATION_FORBIDDEN';
        throw err;
      }
      permissions = sanitizeDelegatablePermissions(ROLE_DEFINITIONS[role].permissions);
    }

    const cleanScope =
      typeof params.scope === 'string' && params.scope.trim().length > 0
        ? params.scope.trim().slice(0, 120)
        : 'workspace:standard';

    let cleanExpiresAt: string | null = null;
    if (params.expiresAt !== undefined && params.expiresAt !== null && String(params.expiresAt).trim() !== '') {
      const parsedExp = Date.parse(String(params.expiresAt));
      if (!Number.isFinite(parsedExp) || parsedExp <= nowMs) {
        throw new Error('Delegation expiration timestamp must be a valid future date/time.');
      }
      cleanExpiresAt = new Date(parsedExp).toISOString();
    }

    // Supersede any existing active delegation for this user cleanly so only 1 active delegation exists per user
    const list = (this.state.roleDelegations ?? []).map((d) =>
      d.userId === user.id && d.status === 'active'
        ? {
            ...d,
            status: 'revoked' as const,
            revokedAt: nowIso,
            revokedBy: this.normalizeEmail(params.approvedByEmail),
            revokeReason: 'Superseded by newer delegation assignment.',
          }
        : d
    );

    const approverEmail = this.normalizeEmail(params.approvedByEmail);
    const record: RoleDelegationRecord = {
      id: `del_${crypto.randomBytes(6).toString('hex')}`,
      userId: user.id,
      userEmail: user.email,
      userDisplayName: user.displayName,
      role,
      ...(customRole ? { customRoleId: customRole.id, customRoleName: customRole.name } : {}),
      permissions,
      scope: cleanScope,
      status: 'active',
      approvedBy: approverEmail,
      approvedByEmail: approverEmail,
      ...(params.approvedById ? { approvedById: params.approvedById } : {}),
      assignedAt: nowIso,
      expiresAt: cleanExpiresAt,
      ...(typeof params.note === 'string' && params.note.trim()
        ? { note: params.note.trim().slice(0, 240) }
        : {}),
    };

    list.unshift(record);
    this.state.roleDelegations = list.slice(0, 400);
    this.syncLiveSessionsForUser(user.id, nowMs);

    this.recordAudit({
      actor: approverEmail,
      originalIdentity: approverEmail,
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.delegation_granted',
      category: 'security',
      resource: `${user.id}:${record.id}`,
      outcome: 'allowed',
      detail: `Delegated ${customRole ? `custom role "${customRole.name}"` : role} (scope: ${cleanScope}${cleanExpiresAt ? `, expires: ${cleanExpiresAt}` : ''}) to verified user ${maskEmailForAudit(user.email)}.`,
    });

    return { ...record, permissions: [...record.permissions] };
  }

  /**
   * Immediately revokes a delegated user assignment and updates all live active sessions
   * for that user back to their base registered role.
   */
  revokeRoleDelegation(params: {
    delegationId: string;
    revokedByEmail: string;
    reason?: string;
    nowMs?: number;
  }): RoleDelegationRecord {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const list = this.state.roleDelegations ?? [];
    const idx = list.findIndex((d) => d.id === params.delegationId.trim());
    if (idx < 0) {
      const err = new Error('Delegation record not found.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 404;
      (err as Error & { statusCode?: number; code?: string }).code = 'DELEGATION_NOT_FOUND';
      throw err;
    }

    const existing = list[idx];
    const actorEmail = this.normalizeEmail(params.revokedByEmail);
    const updated: RoleDelegationRecord = {
      ...existing,
      status: 'revoked',
      revokedAt: nowIso,
      revokedBy: actorEmail,
      ...(typeof params.reason === 'string' && params.reason.trim()
        ? { revokeReason: params.reason.trim().slice(0, 240) }
        : {}),
    };
    list[idx] = updated;
    this.state.roleDelegations = list;
    this.syncLiveSessionsForUser(existing.userId, nowMs);

    this.recordAudit({
      actor: actorEmail,
      originalIdentity: actorEmail,
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.delegation_revoked',
      category: 'security',
      resource: `${existing.userId}:${existing.id}`,
      outcome: 'allowed',
      detail: `Revoked delegated ${existing.customRoleName ? `custom role "${existing.customRoleName}"` : existing.role} for ${maskEmailForAudit(existing.userEmail)}. Live sessions reverted immediately.`,
    });

    return { ...updated, permissions: [...updated.permissions] };
  }

  // -------------------- Duplicate Super Admin Inspection & Safe Remediation --------------------

  inspectSuperAdminDuplicates(): SuperAdminDuplicateReport {
    const checkedAt = new Date().toISOString();
    const protectedEmails = this.getProtectedSuperAdminEmails();
    const duplicateUsers: SuperAdminDuplicateCandidate[] = [];

    for (const u of this.state.users) {
      if (!this.isSuperAdminEmail(u.email)) continue;
      const normEmail = this.normalizeEmail(u.email);
      const conversationsCount = (this.state.conversations ?? []).filter(
        (c) => c.ownerId === u.id || this.normalizeEmail(c.ownerEmail) === normEmail
      ).length;
      const tasksCount = this.state.tasks.filter((t) => {
        const owner = typeof t.ownerEmail === 'string' ? t.ownerEmail.toLowerCase() : '';
        return owner === normEmail || owner === u.id.toLowerCase();
      }).length;
      const activeSessionsCount = [...this.activeSessions.values()].filter(
        (s) => s.userId === u.id || this.normalizeEmail(s.email) === normEmail
      ).length;

      duplicateUsers.push({
        id: u.id,
        email: u.email,
        role: normalizeEnterpriseRole(u.role),
        status: u.status ?? 'active',
        createdAt: u.createdAt,
        ...(u.authUid ? { authUid: u.authUid } : {}),
        conversationsCount,
        tasksCount,
        activeSessionsCount,
      });
    }

    const hasDuplicates = duplicateUsers.length > 0;
    return {
      checkedAt,
      hasDuplicates,
      protectedEmails,
      duplicateUsers,
      safeToRemediate: hasDuplicates,
      recommendation: hasDuplicates
        ? `Found ${duplicateUsers.length} erroneous Super Admin record(s) in the normal users table. Run remediation to create a verified backup, migrate identity data into superAdminIdentities (adm_...), upgrade active sessions to permanent Super Admin, and remove only the duplicate user row(s).`
        : 'Clean separation verified: zero Super Admin emails exist inside the normal registered users table.',
    };
  }

  /**
   * Safely remediates any legacy/duplicate Super Admin record inside the normal `users` table:
   * 1. Creates and SHA-256 verifies a restricted (`0o600`) backup under `.omniagent_data/remediation-backups/`.
   * 2. Migrates identity profile, preferences, MFA, authUid, and password metadata into `superAdminIdentities` (`adm_...`).
   * 3. Reassigns any linked conversations and tasks to the permanent `adm_...` ID.
   * 4. Upgrades active sessions for that Super Admin email back to `role: 'admin'`, `identityClass: 'super_admin'`, `originalRole: 'admin'`.
   * 5. Removes ONLY the erroneous Super Admin record(s) from `users` — NEVER touches other registered users.
   */
  remediateSuperAdminDuplicates(params: {
    actor: string;
    createBackup?: boolean;
  }): {
    remediated: boolean;
    record: SuperAdminRemediationRecord | null;
    reportBefore: SuperAdminDuplicateReport;
    reportAfter: SuperAdminDuplicateReport;
  } {
    const reportBefore = this.inspectSuperAdminDuplicates();
    if (!reportBefore.hasDuplicates) {
      return {
        remediated: false,
        record: null,
        reportBefore,
        reportAfter: reportBefore,
      };
    }

    const nowIso = new Date().toISOString();
    const backupsDir = path.resolve(this.dataDir, 'remediation-backups');
    fs.mkdirSync(backupsDir, { recursive: true, mode: 0o700 });
    const safeStamp = nowIso.replace(/[:.]/g, '-');
    const backupFileName = `pre-remediation-${safeStamp}-${crypto.randomBytes(3).toString('hex')}.json`;
    const backupPath = path.resolve(backupsDir, backupFileName);
    if (!backupPath.startsWith(backupsDir + path.sep)) {
      throw new Error('Backup path confinement check failed.');
    }

    if (params.createBackup !== false) {
      const snapshotPayload = fs.existsSync(this.stateFilePath)
        ? fs.readFileSync(this.stateFilePath, 'utf8')
        : JSON.stringify(this.state, null, 2);
      const expectedHash = crypto.createHash('sha256').update(snapshotPayload).digest('hex');
      const fd = fs.openSync(backupPath, 'w', 0o600);
      try {
        fs.writeFileSync(fd, snapshotPayload, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      // Verify backup written cleanly & checksum matches before touching any records
      const readBack = fs.readFileSync(backupPath, 'utf8');
      const actualHash = crypto.createHash('sha256').update(readBack).digest('hex');
      if (actualHash !== expectedHash) {
        throw new Error('Remediation aborted: backup checksum verification failed.');
      }
    }

    const dupIds = new Set(reportBefore.duplicateUsers.map((d) => d.id));
    const duplicates = this.state.users.filter((u) => dupIds.has(u.id));
    let reassignedConversations = 0;
    let reassignedTasks = 0;
    let upgradedSessions = 0;
    let primaryAdmin: ProtectedSuperAdminIdentity | null = null;

    for (const dup of duplicates) {
      const adm = this.ensureSuperAdminIdentity({
        email: dup.email,
        displayName: dup.displayName,
        authUid: dup.authUid,
        authProvider: dup.authProvider ?? 'local',
        passwordSalt: dup.passwordSalt,
        passwordHash: dup.passwordHash,
        hasLocalPassword: false, // legacy random unusable hashes from env login stay disabled; env passcode or federated auth governs
        themePreference: dup.themePreference,
        personalityPreference: dup.personalityPreference,
        sessionPreference: dup.sessionPreference,
        profile: dup.profile,
        mfa: dup.mfa,
        remediatedFromUserId: dup.id,
        skipPersist: true,
      });
      primaryAdmin = primaryAdmin ?? adm;

      const normDupEmail = this.normalizeEmail(dup.email);
      for (const conv of this.state.conversations ?? []) {
        if (conv.ownerId === dup.id) {
          conv.ownerId = adm.id;
          conv.ownerEmail = adm.email;
          reassignedConversations += 1;
        }
      }
      for (const task of this.state.tasks) {
        if (task.ownerEmail === dup.id || (task.ownerEmail && this.normalizeEmail(task.ownerEmail) === normDupEmail)) {
          task.ownerEmail = adm.email;
          reassignedTasks += 1;
        }
      }
      for (const [sid, sess] of this.activeSessions.entries()) {
        if (
          sess.userId === dup.id ||
          canonicalizeIdentityEmail(sess.email) === canonicalizeIdentityEmail(normDupEmail)
        ) {
          this.activeSessions.set(sid, {
            ...sess,
            userId: adm.id,
            email: adm.email,
            displayName: adm.displayName,
            role: 'admin',
            identityClass: 'super_admin',
            originalRole: 'admin',
            isAssumingRole: false,
            assumedRole: null,
            assumedCustomRoleId: null,
            assumedCustomRoleName: null,
            assumedPermissions: null,
            assumedScope: null,
            assumedStartedAt: null,
          });
          upgradedSessions += 1;
        }
      }
    }

    // Remove ONLY the erroneous Super Admin row(s) from normal users table; preserve all legitimate users
    this.state.users = this.state.users.filter((u) => !dupIds.has(u.id));
    // Clean any stray pending verification/reset tokens tied to Super Admin email
    this.state.verificationTokens = (this.state.verificationTokens ?? []).filter(
      (t) => !this.isSuperAdminEmail(t.email)
    );
    this.state.passwordResetTokens = (this.state.passwordResetTokens ?? []).filter(
      (t) => !this.isSuperAdminEmail(t.email)
    );

    const record: SuperAdminRemediationRecord = {
      remediatedAt: nowIso,
      actor: params.actor,
      backupPath: params.createBackup !== false ? backupPath : 'skipped',
      superAdminId: primaryAdmin!.id,
      superAdminEmail: primaryAdmin!.email,
      migratedUserIds: [...dupIds],
      reassignedConversations,
      reassignedTasks,
      upgradedSessions,
      summary: `Migrated ${dupIds.size} duplicate Super Admin user record(s) into isolated identity ${primaryAdmin!.id}, upgraded ${upgradedSessions} active session(s) to Super Admin, and preserved ${this.state.users.length} legitimate registered user(s).`,
    };
    this.state.lastRemediationRecord = record;

    this.recordAudit({
      actor: params.actor,
      originalIdentity: params.actor,
      originalRole: 'admin',
      activeRole: 'admin',
      isAssumedContext: false,
      action: 'governance.super_admin_remediated',
      category: 'security',
      resource: primaryAdmin!.id,
      outcome: 'allowed',
      detail: record.summary,
    });

    const reportAfter = this.inspectSuperAdminDuplicates();
    return { remediated: true, record, reportBefore, reportAfter };
  }

  verifyAuditLogIntegrity(): AuditIntegrityReport {
    return verifyAuditHashChain(this.state.auditLogs ?? []);
  }

  getGovernanceSnapshot(): {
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
  } {
    const nowMs = Date.now();
    const delegations = this.listRoleDelegations({ nowMs });
    const eligibleVerifiedUsers = this.state.users
      .filter((u) => !this.isSuperAdminEmail(u.email) && u.emailVerified !== false && u.status === 'active')
      .map((u) => {
        const active = this.getActiveDelegationForUser(u.id, nowMs);
        return {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          baseRole: normalizeEnterpriseRole(u.role),
          activeDelegationId: active?.id ?? null,
          activeDelegationRole: active
            ? active.customRoleName
              ? `custom:${active.customRoleName}`
              : active.role
            : null,
        };
      });

    return {
      generatedAt: new Date(nowMs).toISOString(),
      protectedEmails: this.getProtectedSuperAdminEmails(),
      superAdminIdentities: this.listSuperAdminIdentities(),
      duplicateReport: this.inspectSuperAdminDuplicates(),
      lastRemediationRecord: this.state.lastRemediationRecord ?? null,
      customRoles: this.listCustomRoles(),
      delegations,
      eligibleVerifiedUsers,
      auditIntegrity: this.verifyAuditLogIntegrity(),
    };
  }

  // -------------------- Output Artifacts (Path Traversal Confined) --------------------

  private resolveSafeOutputPath(artifactId: string, extension: string): string {
    const safeId = artifactId.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeExt = extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
    if (!safeId) {
      throw new Error('Invalid artifact id.');
    }
    const target = path.resolve(this.outputsDir, `${safeId}.${safeExt}`);
    if (!target.startsWith(this.outputsDir + path.sep)) {
      throw new Error('Path traversal attempt rejected.');
    }
    return target;
  }

  saveOutputFile(artifactId: string, extension: string, buffer: Buffer): string {
    const target = this.resolveSafeOutputPath(artifactId, extension);
    fs.writeFileSync(target, buffer);
    return target;
  }

  readOutputFile(artifactId: string, extension: string): Buffer | null {
    try {
      const target = this.resolveSafeOutputPath(artifactId, extension);
      if (!fs.existsSync(target)) return null;
      return fs.readFileSync(target);
    } catch {
      return null;
    }
  }

  deleteOutputFile(artifactId: string, extension: string): void {
    try {
      const target = this.resolveSafeOutputPath(artifactId, extension);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore missing/invalid file
    }
  }

  // -------------------- Tasks, Leases & Runtime Snapshots --------------------

  listTasks(options?: { tenantId?: string }): AutonomousTask[] {
    if (!options?.tenantId) return this.state.tasks;
    const tid = normalizeTenantId(options.tenantId);
    return this.state.tasks.filter((t) => normalizeTenantId(t.tenantId) === tid);
  }

  getTask(taskId: string): AutonomousTask | undefined {
    return this.state.tasks.find((t) => t.id === taskId);
  }

  findTaskByIdempotencyKey(key: string): AutonomousTask | undefined {
    if (!key) return undefined;
    return this.state.tasks.find((t) => t.idempotencyKey === key);
  }

  upsertTask(task: AutonomousTask): AutonomousTask {
    const normalizedTask: AutonomousTask = {
      ...task,
      tenantId: task.tenantId ? normalizeTenantId(task.tenantId) : DEFAULT_TENANT_ID,
    };
    const idx = this.state.tasks.findIndex((t) => t.id === normalizedTask.id);
    if (idx >= 0) {
      this.state.tasks[idx] = normalizedTask;
    } else {
      this.state.tasks.unshift(normalizedTask);
    }
    this.state.tasks = retainPriorityTasks(this.state.tasks, MAX_TASKS_STORED);
    this.persist();
    return normalizedTask;
  }

  claimTaskLease(taskId: string, workerId: string, leaseMs = 60_000): boolean {
    const idx = this.state.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) return false;
    const task = this.state.tasks[idx];
    const now = Date.now();
    if (
      task.workerLockId &&
      task.workerLockId !== workerId &&
      task.leaseExpiresAt &&
      Date.parse(task.leaseExpiresAt) > now
    ) {
      return false;
    }
    this.state.tasks[idx] = {
      ...task,
      workerLockId: workerId,
      leaseExpiresAt: new Date(now + leaseMs).toISOString(),
    };
    this.persist();
    return true;
  }

  releaseTaskLease(taskId: string, workerId: string): void {
    const idx = this.state.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) return;
    if (this.state.tasks[idx].workerLockId === workerId) {
      this.state.tasks[idx] = {
        ...this.state.tasks[idx],
        workerLockId: undefined,
        leaseExpiresAt: undefined,
      };
      this.persist();
    }
  }

  deleteTask(taskId: string): boolean {
    const existing = this.getTask(taskId);
    if (!existing) return false;
    for (const out of existing.outputs) {
      this.deleteOutputFile(out.id, out.format);
    }
    this.state.tasks = this.state.tasks.filter((t) => t.id !== taskId);
    delete this.state.taskRuntimes[taskId];
    this.persist();
    return true;
  }

  saveTaskRuntimeSnapshot(taskId: string, snapshot: StoredTaskRuntimeSnapshot): void {
    this.state.taskRuntimes[taskId] = snapshot;
    this.persist();
  }

  getTaskRuntimeSnapshot(taskId: string): StoredTaskRuntimeSnapshot | undefined {
    return this.state.taskRuntimes[taskId];
  }

  findArtifactById(artifactId: string): {
    task: AutonomousTask;
    artifact: AutonomousTask['outputs'][number];
  } | null {
    for (const task of this.state.tasks) {
      const found = task.outputs.find((o) => o.id === artifactId);
      if (found) return { task, artifact: found };
    }
    return null;
  }

  // -------------------- Scheduled Automations --------------------

  listSchedules(options?: { tenantId?: string }): ScheduledAutomation[] {
    if (!options?.tenantId) return this.state.schedules;
    const tid = normalizeTenantId(options.tenantId);
    return this.state.schedules.filter((s) => normalizeTenantId(s.tenantId) === tid);
  }

  getSchedule(scheduleId: string): ScheduledAutomation | undefined {
    return this.state.schedules.find((s) => s.id === scheduleId);
  }

  upsertSchedule(schedule: ScheduledAutomation): ScheduledAutomation {
    const normalizedSchedule: ScheduledAutomation = {
      ...schedule,
      tenantId: schedule.tenantId ? normalizeTenantId(schedule.tenantId) : DEFAULT_TENANT_ID,
    };
    const idx = this.state.schedules.findIndex((s) => s.id === normalizedSchedule.id);
    if (idx >= 0) {
      this.state.schedules[idx] = normalizedSchedule;
    } else {
      this.state.schedules.unshift(normalizedSchedule);
    }
    this.persist();
    return normalizedSchedule;
  }

  replaceSchedules(schedules: ScheduledAutomation[]): void {
    this.state.schedules = schedules;
    this.persist();
  }

  deleteSchedule(scheduleId: string): boolean {
    const before = this.state.schedules.length;
    this.state.schedules = this.state.schedules.filter((s) => s.id !== scheduleId);
    if (this.state.schedules.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  // -------------------- Persistent Notifications --------------------

  listNotifications(limit = 80): NotificationItem[] {
    return this.state.notifications.slice(0, limit);
  }

  addNotification(entry: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>): NotificationItem {
    const item: NotificationItem = {
      ...entry,
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    this.state.notifications.unshift(item);
    this.persist();
    return item;
  }

  markNotificationRead(notificationId: string): NotificationItem | null {
    const idx = this.state.notifications.findIndex((n) => n.id === notificationId);
    if (idx < 0) return null;
    this.state.notifications[idx] = {
      ...this.state.notifications[idx],
      read: true,
    };
    this.persist();
    return this.state.notifications[idx];
  }

  markAllNotificationsRead(): number {
    let updated = 0;
    this.state.notifications = this.state.notifications.map((n) => {
      if (!n.read) {
        updated++;
        return { ...n, read: true };
      }
      return n;
    });
    if (updated > 0) this.persist();
    return updated;
  }

  deleteNotification(notificationId: string): boolean {
    const before = this.state.notifications.length;
    this.state.notifications = this.state.notifications.filter((n) => n.id !== notificationId);
    if (this.state.notifications.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  // -------------------- Persistent Memories --------------------

  listMemories(options?: { tenantId?: string }): MemoryEntry[] {
    if (!options?.tenantId) return this.state.memories;
    const tid = normalizeTenantId(options.tenantId);
    return this.state.memories.filter((m) => normalizeTenantId(m.tenantId) === tid);
  }

  upsertMemory(input: {
    key: string;
    value: string;
    category: MemoryEntry['category'];
    source: string;
    tenantId?: string;
  }): MemoryEntry {
    const cleanKey = input.key.trim().slice(0, 120);
    const cleanValue = input.value.trim().slice(0, 2000);
    if (!cleanKey || !cleanValue) {
      throw new Error('Memory key and value are required.');
    }
    const targetTenantId = input.tenantId ? normalizeTenantId(input.tenantId) : DEFAULT_TENANT_ID;
    const now = new Date().toISOString();
    const idx = this.state.memories.findIndex(
      (m) =>
        m.key.toLowerCase() === cleanKey.toLowerCase() &&
        m.category === input.category &&
        normalizeTenantId(m.tenantId) === targetTenantId
    );
    if (idx >= 0) {
      const updated: MemoryEntry = {
        ...this.state.memories[idx],
        tenantId: targetTenantId,
        key: cleanKey,
        value: cleanValue,
        source: input.source,
        updatedAt: now,
      };
      this.state.memories.splice(idx, 1);
      this.state.memories.unshift(updated);
      this.persist();
      return updated;
    }

    const created: MemoryEntry = {
      id: `mem_${crypto.randomBytes(6).toString('hex')}`,
      tenantId: targetTenantId,
      key: cleanKey,
      value: cleanValue,
      category: input.category,
      source: input.source,
      createdAt: now,
      updatedAt: now,
    };
    this.state.memories.unshift(created);
    this.persist();
    return created;
  }

  deleteMemory(memoryId: string): boolean {
    const before = this.state.memories.length;
    this.state.memories = this.state.memories.filter((m) => m.id !== memoryId);
    if (this.state.memories.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  // -------------------- Immutable Security & Automation Audit Logs --------------------

  listAuditLogs(limit = 150): AuditLogEntry[] {
    return this.state.auditLogs.slice(0, limit);
  }

  recordAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
    const latestChained = (this.state.auditLogs ?? []).find((a) => Boolean(a.entryHash));
    const prevHash = latestChained?.entryHash || AUDIT_GENESIS_HASH;
    const baseRecord: AuditLogEntry = {
      ...entry,
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date().toISOString(),
      prevHash,
    };
    const record: AuditLogEntry = {
      ...baseRecord,
      entryHash: computeAuditEntryHash(prevHash, baseRecord),
    };
    this.state.auditLogs.unshift(record);
    this.persist();
    return record;
  }

  // -------------------- Phase 2: Knowledge Management Repository --------------------

  getKnowledgeVersion(): number {
    return this.knowledgeVersion;
  }

  listKnowledgeDocs(options?: {
    tenantId?: string;
    includeAllTenants?: boolean;
  }): KnowledgeDocumentRecord[] {
    if (!options?.tenantId || options?.includeAllTenants) {
      return this.state.knowledgeDocs;
    }
    const targetTenant = normalizeTenantId(options.tenantId);
    return this.state.knowledgeDocs.filter(
      (doc) =>
        doc.sourceType === 'reference' ||
        !doc.tenantId ||
        normalizeTenantId(doc.tenantId) === targetTenant
    );
  }

  getKnowledgeDoc(docId: string): KnowledgeDocumentRecord | undefined {
    return this.state.knowledgeDocs.find((d) => d.id === docId);
  }

  upsertKnowledgeDoc(doc: KnowledgeDocumentRecord): KnowledgeDocumentRecord {
    const normalizedDoc: KnowledgeDocumentRecord = doc.tenantId
      ? { ...doc, tenantId: normalizeTenantId(doc.tenantId) }
      : doc;
    const idx = this.state.knowledgeDocs.findIndex((d) => d.id === normalizedDoc.id);
    if (idx >= 0) {
      this.state.knowledgeDocs[idx] = normalizedDoc;
    } else {
      this.state.knowledgeDocs.unshift(normalizedDoc);
    }
    this.knowledgeVersion += 1;
    this.persist();
    return normalizedDoc;
  }

  deleteKnowledgeDoc(docId: string): boolean {
    const before = this.state.knowledgeDocs.length;
    this.state.knowledgeDocs = this.state.knowledgeDocs.filter((d) => d.id !== docId);
    if (this.state.knowledgeDocs.length !== before) {
      this.knowledgeVersion += 1;
      this.persist();
      return true;
    }
    return false;
  }

  // -------------------- Phase 2: Deliverables Studio --------------------

  listDeliverables(): GeneratedDeliverableRecord[] {
    return this.state.deliverables;
  }

  getDeliverable(deliverableId: string): GeneratedDeliverableRecord | undefined {
    return this.state.deliverables.find((d) => d.id === deliverableId);
  }

  addDeliverable(record: GeneratedDeliverableRecord): GeneratedDeliverableRecord {
    this.state.deliverables.unshift(record);
    this.state.deliverables = this.state.deliverables.slice(0, MAX_DELIVERABLES_STORED);
    this.persist();
    return record;
  }

  deleteDeliverable(deliverableId: string): boolean {
    const existing = this.getDeliverable(deliverableId);
    if (!existing) return false;
    this.deleteOutputFile(existing.id, existing.format);
    this.state.deliverables = this.state.deliverables.filter((d) => d.id !== deliverableId);
    this.persist();
    return true;
  }

  // -------------------- Phase 2: AI Evaluations, Feedback, Proposals & Regression --------------------

  listEvaluations(limit = 100): ResponseQualityEvaluation[] {
    return this.state.evaluations.slice(0, limit);
  }

  addEvaluation(entry: ResponseQualityEvaluation): ResponseQualityEvaluation {
    this.state.evaluations.unshift(entry);
    this.state.evaluations = this.state.evaluations.slice(0, MAX_EVALUATIONS_STORED);
    this.persist();
    return entry;
  }

  listFeedback(limit = 120): UserFeedbackEntry[] {
    return this.state.feedback.slice(0, limit);
  }

  addFeedback(entry: UserFeedbackEntry): UserFeedbackEntry {
    this.state.feedback.unshift(entry);
    this.state.feedback = this.state.feedback.slice(0, MAX_FEEDBACK_STORED);
    this.persist();
    return entry;
  }

  listProposals(): ImprovementProposal[] {
    return this.state.proposals;
  }

  addProposal(proposal: ImprovementProposal): ImprovementProposal {
    this.state.proposals.unshift(proposal);
    this.state.proposals = this.state.proposals.slice(0, MAX_PROPOSALS_STORED);
    this.persist();
    return proposal;
  }

  updateProposalStatus(params: {
    proposalId: string;
    status: 'approved' | 'rejected';
    reviewedBy: string;
    reviewNote?: string;
  }): ImprovementProposal | null {
    const idx = this.state.proposals.findIndex((p) => p.id === params.proposalId);
    if (idx < 0) return null;
    const updated: ImprovementProposal = {
      ...this.state.proposals[idx],
      status: params.status,
      reviewedAt: new Date().toISOString(),
      reviewedBy: params.reviewedBy,
      reviewNote: params.reviewNote?.trim().slice(0, 600) || undefined,
    };
    this.state.proposals[idx] = updated;
    this.persist();
    return updated;
  }

  listRegressionRuns(limit = 20): RegressionRunSummary[] {
    return this.state.regressionRuns.slice(0, limit);
  }

  addRegressionRun(summary: RegressionRunSummary): RegressionRunSummary {
    this.state.regressionRuns.unshift(summary);
    this.state.regressionRuns = this.state.regressionRuns.slice(0, MAX_REGRESSION_RUNS_STORED);
    this.persist();
    return summary;
  }

  // -------------------- Phase 2: Security Policy & Retention Purge --------------------

  getSecurityPolicy(): SecurityPolicyConfig {
    return { ...this.state.securityPolicy };
  }

  updateSecurityPolicy(
    partial: Partial<Omit<SecurityPolicyConfig, 'updatedAt' | 'updatedBy'>>,
    updatedBy: string
  ): SecurityPolicyConfig {
    const cur = this.state.securityPolicy;
    const mergedGov = normalizeSessionGovernancePolicy({
      ...cur,
      ...(partial.maxSessionLifetimeHours !== undefined
        ? { maxSessionLifetimeHours: partial.maxSessionLifetimeHours }
        : {}),
      ...(partial.defaultSessionPreset !== undefined
        ? { defaultSessionPreset: partial.defaultSessionPreset }
        : {}),
      ...(partial.inactivityTimeoutMinutes !== undefined
        ? { inactivityTimeoutMinutes: partial.inactivityTimeoutMinutes }
        : {}),
      ...(partial.allowRememberMe !== undefined
        ? { allowRememberMe: partial.allowRememberMe }
        : {}),
      ...(partial.allowManualLogoutSession !== undefined
        ? { allowManualLogoutSession: partial.allowManualLogoutSession }
        : {}),
      ...(partial.maxConcurrentSessions !== undefined
        ? { maxConcurrentSessions: partial.maxConcurrentSessions }
        : {}),
      ...(partial.requireMfaForAdmins !== undefined
        ? { requireMfaForAdmins: partial.requireMfaForAdmins }
        : {}),
      ...(partial.requireMfaForAllUsers !== undefined
        ? { requireMfaForAllUsers: partial.requireMfaForAllUsers }
        : {}),
      ...(partial.requireReauthForSensitiveAdmin !== undefined
        ? { requireReauthForSensitiveAdmin: partial.requireReauthForSensitiveAdmin }
        : {}),
      ...(partial.reauthWindowMinutes !== undefined
        ? { reauthWindowMinutes: partial.reauthWindowMinutes }
        : {}),
      ...(partial.suspiciousSessionAction !== undefined
        ? { suspiciousSessionAction: partial.suspiciousSessionAction }
        : {}),
      ...(partial.revokeSessionsOnPasswordChange !== undefined
        ? { revokeSessionsOnPasswordChange: partial.revokeSessionsOnPasswordChange }
        : {}),
    });
    const next: SecurityPolicyConfig = {
      maskSensitiveDataInPrompts:
        typeof partial.maskSensitiveDataInPrompts === 'boolean'
          ? partial.maskSensitiveDataInPrompts
          : cur.maskSensitiveDataInPrompts,
      maskSensitiveDataInLogs:
        typeof partial.maskSensitiveDataInLogs === 'boolean'
          ? partial.maskSensitiveDataInLogs
          : cur.maskSensitiveDataInLogs,
      blockHighRiskPromptInjection:
        typeof partial.blockHighRiskPromptInjection === 'boolean'
          ? partial.blockHighRiskPromptInjection
          : cur.blockHighRiskPromptInjection,
      requireApprovalForSensitiveTools:
        typeof partial.requireApprovalForSensitiveTools === 'boolean'
          ? partial.requireApprovalForSensitiveTools
          : cur.requireApprovalForSensitiveTools,
      sessionTtlHours:
        typeof partial.sessionTtlHours === 'number' && Number.isFinite(partial.sessionTtlHours)
          ? Math.min(2160, Math.max(1, Math.round(partial.sessionTtlHours)))
          : cur.sessionTtlHours,
      retentionDaysTasks:
        typeof partial.retentionDaysTasks === 'number' && Number.isFinite(partial.retentionDaysTasks)
          ? Math.min(3650, Math.max(7, Math.round(partial.retentionDaysTasks)))
          : cur.retentionDaysTasks,
      retentionDaysAuditLogs:
        typeof partial.retentionDaysAuditLogs === 'number' && Number.isFinite(partial.retentionDaysAuditLogs)
          ? Math.min(3650, Math.max(30, Math.round(partial.retentionDaysAuditLogs)))
          : cur.retentionDaysAuditLogs,
      retentionDaysFeedback:
        typeof partial.retentionDaysFeedback === 'number' && Number.isFinite(partial.retentionDaysFeedback)
          ? Math.min(3650, Math.max(7, Math.round(partial.retentionDaysFeedback)))
          : cur.retentionDaysFeedback,
      ...mergedGov,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    this.state.securityPolicy = next;
    this.persist();
    return { ...next };
  }

  purgeExpiredData(nowMs = Date.now()): {
    tasksPurged: number;
    auditLogsPurged: number;
    feedbackPurged: number;
  } {
    const policy = this.state.securityPolicy;
    const msPerDay = 24 * 60 * 60 * 1000;
    const taskCutoff = nowMs - Math.max(7, policy.retentionDaysTasks) * msPerDay;
    const auditCutoff = nowMs - Math.max(30, policy.retentionDaysAuditLogs) * msPerDay;
    const feedbackCutoff = nowMs - Math.max(7, policy.retentionDaysFeedback) * msPerDay;

    const tasksToKeep: AutonomousTask[] = [];
    let tasksPurged = 0;
    for (const task of this.state.tasks) {
      const ts = Date.parse(task.updatedAt || task.createdAt);
      const isTerminal =
        task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled';
      if (isTerminal && Number.isFinite(ts) && ts < taskCutoff) {
        tasksPurged++;
        for (const out of task.outputs) {
          this.deleteOutputFile(out.id, out.format);
        }
        delete this.state.taskRuntimes[task.id];
      } else {
        tasksToKeep.push(task);
      }
    }

    const beforeAudit = this.state.auditLogs.length;
    const auditToKeep = this.state.auditLogs.filter((entry) => {
      const ts = Date.parse(entry.timestamp);
      return !Number.isFinite(ts) || ts >= auditCutoff;
    });
    const auditLogsPurged = beforeAudit - auditToKeep.length;

    const beforeFeedback = this.state.feedback.length;
    const feedbackToKeep = this.state.feedback.filter((entry) => {
      const ts = Date.parse(entry.createdAt);
      return !Number.isFinite(ts) || ts >= feedbackCutoff;
    });
    const feedbackPurged = beforeFeedback - feedbackToKeep.length;

    if (tasksPurged > 0 || auditLogsPurged > 0 || feedbackPurged > 0) {
      this.state.tasks = tasksToKeep;
      this.state.auditLogs = auditToKeep;
      this.state.feedback = feedbackToKeep;
      this.persist();
    }

    return { tasksPurged, auditLogsPurged, feedbackPurged };
  }

  // -------------------- Engineering Quality Control & Readiness --------------------

  listDefects(): DefectRecord[] {
    if (!this.state.defects) {
      this.state.defects = buildInitialAuditDefects();
      this.state.defectsSeeded = true;
      this.persist();
    }
    return [...this.state.defects];
  }

  getDefect(id: string): DefectRecord | undefined {
    return (this.state.defects ?? []).find((d) => d.id === id);
  }

  upsertDefect(record: DefectRecord): DefectRecord {
    const list = this.state.defects ?? [];
    const idx = list.findIndex((d) => d.id === record.id);
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    this.state.defects = list.slice(0, MAX_DEFECTS_STORED);
    this.state.defectsSeeded = true;
    this.persist();
    return record;
  }

  listReadinessRuns(limit = 20): ProductionReadinessRun[] {
    return (this.state.readinessRuns ?? []).slice(0, limit);
  }

  addReadinessRun(run: ProductionReadinessRun): ProductionReadinessRun {
    const list = this.state.readinessRuns ?? [];
    list.unshift(run);
    this.state.readinessRuns = list.slice(0, MAX_READINESS_RUNS_STORED);
    this.persist();
    return run;
  }

  listAgentReliabilityRuns(limit = 20): AgentReliabilityRun[] {
    return (this.state.agentReliabilityRuns ?? []).slice(0, limit);
  }

  addAgentReliabilityRun(run: AgentReliabilityRun): AgentReliabilityRun {
    const list = this.state.agentReliabilityRuns ?? [];
    list.unshift(run);
    this.state.agentReliabilityRuns = list.slice(0, MAX_AGENT_RELIABILITY_RUNS_STORED);
    this.persist();
    return run;
  }

  // -------------------- Structured User Profile & Personality Preferences --------------------

  private cleanOptionalProfileField(value: unknown, maxLen: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return undefined;
    return cleaned.slice(0, maxLen);
  }

  getUserProfile(email: string): FullUserProfileView | null {
    const clean = this.normalizeEmail(email);
    if (!clean) return null;
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const remainingRecovery = (adminRec.mfa?.recoveryCodeHashes ?? []).filter(
        (r) => !r.usedAt
      ).length;
      return {
        id: adminRec.id,
        fullName: adminRec.displayName,
        email: adminRec.email,
        role: 'admin',
        tenantId: DEFAULT_TENANT_ID,
        profileRevision: 1,
        identityClass: 'super_admin',
        originalRole: 'admin',
        status: 'active',
        emailVerified: true,
        emailVerifiedAt: adminRec.emailVerifiedAt,
        mfaEnabled: Boolean(adminRec.mfa?.enabled && adminRec.mfa?.secret),
        mfaEnabledAt: adminRec.mfa?.enabledAt,
        recoveryCodesRemaining: remainingRecovery,
        accountCreatedAt: adminRec.createdAt,
        lastLoginAt: adminRec.lastLoginAt,
        lastActiveAt: adminRec.lastActiveAt,
        phone: adminRec.profile?.phone,
        jobTitle: adminRec.profile?.jobTitle,
        department: adminRec.profile?.department,
        organization: adminRec.profile?.organization,
        address: adminRec.profile?.address,
        bio: adminRec.profile?.bio,
        themePreference: adminRec.themePreference
          ? sanitizeThemePreference(adminRec.themePreference)
          : null,
        personalityPreference: adminRec.personalityPreference
          ? sanitizePersonalityPreference(adminRec.personalityPreference)
          : null,
        profileUpdatedAt: adminRec.profile?.updatedAt,
      };
    }
    const u = this.state.users.find((item) => item.email === clean);
    if (!u) return null;
    const emailVerified = typeof u.emailVerified === 'boolean' ? u.emailVerified : true;
    const status: UserAccountStatus =
      u.status === 'active' || u.status === 'pending_verification' || u.status === 'suspended'
        ? u.status
        : emailVerified
          ? 'active'
          : 'pending_verification';
    const remainingRecovery = (u.mfa?.recoveryCodeHashes ?? []).filter((r) => !r.usedAt).length;
    return {
      id: u.id,
      fullName: u.displayName,
      email: u.email,
      role: normalizeEnterpriseRole(u.role),
      tenantId: u.tenantId ? normalizeTenantId(u.tenantId) : DEFAULT_TENANT_ID,
      profileRevision: u.profileRevision ?? 1,
      identityClass: 'registered_user',
      originalRole: normalizeEnterpriseRole(u.role),
      status,
      emailVerified,
      emailVerifiedAt: u.emailVerifiedAt,
      mfaEnabled: Boolean(u.mfa?.enabled && u.mfa?.secret),
      mfaEnabledAt: u.mfa?.enabledAt,
      recoveryCodesRemaining: remainingRecovery,
      accountCreatedAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      lastActiveAt: u.lastActiveAt,
      phone: u.profile?.phone,
      jobTitle: u.profile?.jobTitle,
      department: u.profile?.department,
      organization: u.profile?.organization,
      address: u.profile?.address,
      bio: u.profile?.bio,
      themePreference: u.themePreference ? sanitizeThemePreference(u.themePreference) : null,
      personalityPreference: u.personalityPreference
        ? sanitizePersonalityPreference(u.personalityPreference)
        : null,
      profileUpdatedAt: u.profile?.updatedAt,
    };
  }

  updateUserProfile(
    email: string,
    patch: {
      fullName?: string;
      phone?: string;
      jobTitle?: string;
      department?: string;
      organization?: string;
      address?: string;
      bio?: string;
    }
  ): FullUserProfileView {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      let nextDisplayName = adminRec.displayName;
      if (patch.fullName !== undefined) {
        const cleanedName = this.cleanOptionalProfileField(patch.fullName, 80);
        if (!cleanedName || cleanedName.length < 2) {
          throw new Error('Full name must be at least 2 characters.');
        }
        nextDisplayName = cleanedName;
      }
      const prev = adminRec.profile ?? {};
      const nowIso = new Date().toISOString();
      const nextProfile: UserProfileInfo = {
        phone: patch.phone !== undefined ? this.cleanOptionalProfileField(patch.phone, 40) : prev.phone,
        jobTitle:
          patch.jobTitle !== undefined
            ? this.cleanOptionalProfileField(patch.jobTitle, 80)
            : prev.jobTitle,
        department:
          patch.department !== undefined
            ? this.cleanOptionalProfileField(patch.department, 80)
            : prev.department,
        organization:
          patch.organization !== undefined
            ? this.cleanOptionalProfileField(patch.organization, 120)
            : prev.organization,
        address:
          patch.address !== undefined
            ? this.cleanOptionalProfileField(patch.address, 240)
            : prev.address,
        bio: patch.bio !== undefined ? this.cleanOptionalProfileField(patch.bio, 300) : prev.bio,
        updatedAt: nowIso,
      };
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          displayName: nextDisplayName,
          profile: nextProfile,
          updatedAt: nowIso,
        };
        this.state.superAdminIdentities = list;
      }
      for (const [sid, session] of this.activeSessions.entries()) {
        if (session.email === adminRec.email) {
          this.activeSessions.set(sid, { ...session, displayName: nextDisplayName });
        }
      }
      this.persist();
      return this.getUserProfile(adminRec.email)!;
    }

    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const existing = this.state.users[idx];
    const unsafePatch = patch as {
      id?: string;
      email?: string;
      createdAt?: string;
      tenantId?: string;
    };
    const immutableViolations = validateImmutableProfileFields(
      {
        id: existing.id,
        email: existing.email,
        createdAt: existing.createdAt,
        tenantId: existing.tenantId ?? DEFAULT_TENANT_ID,
      },
      unsafePatch
    );
    if (immutableViolations.length > 0) {
      const err = new Error(
        `Immutable identity field(s) cannot be modified via profile update: ${immutableViolations.join(', ')}.`
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'IMMUTABLE_IDENTITY_FIELD';
      throw err;
    }
    let nextDisplayName = existing.displayName;
    if (patch.fullName !== undefined) {
      const cleanedName = this.cleanOptionalProfileField(patch.fullName, 80);
      if (!cleanedName || cleanedName.length < 2) {
        throw new Error('Full name must be at least 2 characters.');
      }
      nextDisplayName = cleanedName;
    }

    const prev = existing.profile ?? {};
    const nextProfile: UserProfileInfo = {
      phone: patch.phone !== undefined ? this.cleanOptionalProfileField(patch.phone, 40) : prev.phone,
      jobTitle:
        patch.jobTitle !== undefined
          ? this.cleanOptionalProfileField(patch.jobTitle, 80)
          : prev.jobTitle,
      department:
        patch.department !== undefined
          ? this.cleanOptionalProfileField(patch.department, 80)
          : prev.department,
      organization:
        patch.organization !== undefined
          ? this.cleanOptionalProfileField(patch.organization, 120)
          : prev.organization,
      address:
        patch.address !== undefined
          ? this.cleanOptionalProfileField(patch.address, 240)
          : prev.address,
      bio: patch.bio !== undefined ? this.cleanOptionalProfileField(patch.bio, 300) : prev.bio,
      updatedAt: new Date().toISOString(),
    };

    const updatedUser: StoredUserRecord = {
      ...existing,
      displayName: nextDisplayName,
      tenantId: existing.tenantId ? normalizeTenantId(existing.tenantId) : DEFAULT_TENANT_ID,
      profileRevision: (existing.profileRevision ?? 1) + 1,
      profile: nextProfile,
    };
    updatedUser.profileChecksum = this.computeUserChecksum(updatedUser);
    this.state.users[idx] = updatedUser;
    for (const [sid, session] of this.activeSessions.entries()) {
      if (session.email === clean) {
        this.activeSessions.set(sid, { ...session, displayName: nextDisplayName });
      }
    }
    this.persist();
    return this.getUserProfile(clean)!;
  }

  getUserPersonalityPreference(email: string): UserPersonalityPreference | null {
    const clean = this.normalizeEmail(email);
    if (!clean) return null;
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec?.personalityPreference) {
      return sanitizePersonalityPreference(adminRec.personalityPreference);
    }
    const matched = this.state.users.find((u) => u.email === clean);
    if (matched) {
      return matched.personalityPreference
        ? sanitizePersonalityPreference(matched.personalityPreference)
        : null;
    }
    if ((adminRec || this.isEnvPasscodeConfigured()) && this.state.envAdminPersonalityPreference) {
      return sanitizePersonalityPreference(this.state.envAdminPersonalityPreference);
    }
    return null;
  }

  updateUserPersonalityPreference(
    email: string,
    rawPreference: unknown
  ): UserPersonalityPreference {
    const clean = this.normalizeEmail(email);
    const sanitized = sanitizePersonalityPreference(rawPreference);
    if (!sanitized) {
      throw new Error('Invalid communication style preference payload.');
    }
    const stamped: UserPersonalityPreference = {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = { ...adminRec, personalityPreference: stamped, updatedAt: stamped.updatedAt! };
        this.state.superAdminIdentities = list;
      }
      this.persist();
      return stamped;
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx >= 0) {
      this.state.users[idx] = {
        ...this.state.users[idx],
        personalityPreference: stamped,
      };
      this.persist();
      return stamped;
    }
    if (this.isEnvPasscodeConfigured() && clean) {
      this.state.envAdminPersonalityPreference = stamped;
      this.persist();
      return stamped;
    }
    throw new Error('User account not found.');
  }

  // -------------------- Two-Factor Authentication (RFC 6238 TOTP MFA) --------------------

  isUserMfaEnabled(email: string): boolean {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      return Boolean(adminRec.mfa?.enabled && adminRec.mfa?.secret);
    }
    const u = this.state.users.find((item) => item.email === clean);
    return Boolean(u?.mfa?.enabled && u?.mfa?.secret);
  }

  beginMfaEnrollment(email: string): {
    secret: string;
    otpAuthUri: string;
    issuer: string;
    accountEmail: string;
  } {
    const clean = this.normalizeEmail(email);
    const secret = generateTotpSecret(20);
    const issuer = 'OMNI 2.0';
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          mfa: {
            ...(adminRec.mfa ?? { enabled: false }),
            pendingSecret: secret,
            pendingCreatedAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        };
        this.state.superAdminIdentities = list;
      }
      this.persist();
      return {
        secret,
        otpAuthUri: buildOtpAuthUri({ email: adminRec.email, secret, issuer }),
        issuer,
        accountEmail: adminRec.email,
      };
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const existing = this.state.users[idx];
    this.state.users[idx] = {
      ...existing,
      mfa: {
        ...(existing.mfa ?? { enabled: false }),
        pendingSecret: secret,
        pendingCreatedAt: new Date().toISOString(),
      },
    };
    this.persist();
    return {
      secret,
      otpAuthUri: buildOtpAuthUri({ email: clean, secret, issuer }),
      issuer,
      accountEmail: clean,
    };
  }

  confirmMfaEnrollment(
    email: string,
    code: string,
    timeMs = Date.now()
  ): { enabled: true; enabledAt: string; recoveryCodes: string[] } {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const pendingSecret = adminRec.mfa?.pendingSecret;
      if (!pendingSecret) {
        throw new Error('No pending 2FA setup found. Start setup first.');
      }
      if (!verifyTotpCode(pendingSecret, code, { windowSteps: 1, timeMs })) {
        throw new Error('Invalid 6-digit authenticator code. Please check your device clock and try again.');
      }
      const recoveryCodes = generateRecoveryCodes(8);
      const recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
      const enabledAt = new Date(timeMs).toISOString();
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          mfa: {
            enabled: true,
            secret: pendingSecret,
            enabledAt,
            recoveryCodeHashes,
          },
          updatedAt: enabledAt,
        };
        this.state.superAdminIdentities = list;
      }
      this.persist();
      return { enabled: true, enabledAt, recoveryCodes };
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const existing = this.state.users[idx];
    const pendingSecret = existing.mfa?.pendingSecret;
    if (!pendingSecret) {
      throw new Error('No pending 2FA setup found. Start setup first.');
    }
    if (!verifyTotpCode(pendingSecret, code, { windowSteps: 1, timeMs })) {
      throw new Error('Invalid 6-digit authenticator code. Please check your device clock and try again.');
    }
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
    const enabledAt = new Date(timeMs).toISOString();
    this.state.users[idx] = {
      ...existing,
      mfa: {
        enabled: true,
        secret: pendingSecret,
        enabledAt,
        recoveryCodeHashes,
      },
    };
    this.persist();
    return { enabled: true, enabledAt, recoveryCodes };
  }

  disableMfa(
    email: string,
    params: { password: string; code?: string; timeMs?: number }
  ): { enabled: false } {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      const authCheck = this.authenticateSuperAdmin({
        email: adminRec.email,
        password: params.password || '',
      });
      if (!authCheck.ok) {
        throw new Error('Current password is incorrect.');
      }
      if (adminRec.mfa?.enabled && adminRec.mfa?.secret && params.code !== undefined && params.code.trim()) {
        const ok = this.verifyUserMfaCode(adminRec.email, params.code, params.timeMs).ok;
        if (!ok) {
          throw new Error('Invalid authenticator or recovery code.');
        }
      }
      const list = this.state.superAdminIdentities ?? [];
      const aIdx = list.findIndex((a) => a.id === adminRec.id);
      if (aIdx >= 0) {
        list[aIdx] = {
          ...adminRec,
          mfa: { enabled: false },
          updatedAt: new Date().toISOString(),
        };
        this.state.superAdminIdentities = list;
      }
      this.persist();
      return { enabled: false };
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx < 0) {
      throw new Error('User account not found.');
    }
    const existing = this.state.users[idx];
    if (!verifyPasswordScrypt(params.password || '', existing.passwordSalt, existing.passwordHash)) {
      throw new Error('Current password is incorrect.');
    }
    if (existing.mfa?.enabled && existing.mfa?.secret && params.code !== undefined && params.code.trim()) {
      const ok = this.verifyUserMfaCode(clean, params.code, params.timeMs).ok;
      if (!ok) {
        throw new Error('Invalid authenticator or recovery code.');
      }
    }
    this.state.users[idx] = {
      ...existing,
      mfa: { enabled: false },
    };
    this.persist();
    return { enabled: false };
  }

  verifyUserMfaCode(
    email: string,
    rawCode: string,
    timeMs = Date.now()
  ): { ok: boolean; method?: 'totp' | 'recovery_code'; remainingRecoveryCodes?: number } {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) {
      if (!adminRec.mfa?.enabled || !adminRec.mfa?.secret) return { ok: false };
      if (verifyTotpCode(adminRec.mfa.secret, rawCode, { windowSteps: 1, timeMs })) {
        return {
          ok: true,
          method: 'totp',
          remainingRecoveryCodes: (adminRec.mfa.recoveryCodeHashes ?? []).filter((r) => !r.usedAt)
            .length,
        };
      }
      const hashes = adminRec.mfa.recoveryCodeHashes ?? [];
      for (let i = 0; i < hashes.length; i += 1) {
        if (verifyRecoveryCodeHash(rawCode, hashes[i])) {
          const nextHashes = hashes.map((h, hIdx) =>
            hIdx === i ? { ...h, usedAt: new Date(timeMs).toISOString() } : h
          );
          const list = this.state.superAdminIdentities ?? [];
          const aIdx = list.findIndex((a) => a.id === adminRec.id);
          if (aIdx >= 0) {
            list[aIdx] = {
              ...adminRec,
              mfa: { ...adminRec.mfa, recoveryCodeHashes: nextHashes },
            };
            this.state.superAdminIdentities = list;
          }
          this.persist();
          return {
            ok: true,
            method: 'recovery_code',
            remainingRecoveryCodes: nextHashes.filter((r) => !r.usedAt).length,
          };
        }
      }
      return { ok: false };
    }
    const idx = this.state.users.findIndex((u) => u.email === clean);
    if (idx < 0) return { ok: false };
    const user = this.state.users[idx];
    if (!user.mfa?.enabled || !user.mfa?.secret) return { ok: false };

    if (verifyTotpCode(user.mfa.secret, rawCode, { windowSteps: 1, timeMs })) {
      return {
        ok: true,
        method: 'totp',
        remainingRecoveryCodes: (user.mfa.recoveryCodeHashes ?? []).filter((r) => !r.usedAt).length,
      };
    }

    const hashes = user.mfa.recoveryCodeHashes ?? [];
    for (let i = 0; i < hashes.length; i += 1) {
      if (verifyRecoveryCodeHash(rawCode, hashes[i])) {
        const nextHashes = hashes.map((h, hIdx) =>
          hIdx === i ? { ...h, usedAt: new Date(timeMs).toISOString() } : h
        );
        this.state.users[idx] = {
          ...user,
          mfa: { ...user.mfa, recoveryCodeHashes: nextHashes },
        };
        this.persist();
        return {
          ok: true,
          method: 'recovery_code',
          remainingRecoveryCodes: nextHashes.filter((r) => !r.usedAt).length,
        };
      }
    }

    return { ok: false };
  }

  issueMfaChallengeToken(params: {
    id?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    requestedPreset?: SessionDurationPreset | null;
  }): { challengeToken: string; expiresAt: string } {
    const exp = Date.now() + MFA_CHALLENGE_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({
        purpose: 'mfa_challenge',
        uid: params.id,
        email: this.normalizeEmail(params.email),
        name: params.displayName,
        role: normalizeEnterpriseRole(params.role),
        ...(isValidSessionDurationPreset(params.requestedPreset)
          ? { preset: params.requestedPreset }
          : {}),
        nonce: crypto.randomBytes(10).toString('hex'),
        exp,
      }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(`mfa:${payload}`)
      .digest('base64url');
    return {
      challengeToken: `${payload}.${sig}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  verifyMfaChallengeToken(
    token: string
  ): {
    id?: string;
    email: string;
    displayName: string;
    role: EnterpriseRole;
    requestedPreset?: SessionDurationPreset;
  } | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.trim().split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    try {
      const expectedSig = crypto
        .createHmac('sha256', this.sessionSecret)
        .update(`mfa:${payload}`)
        .digest('base64url');
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        purpose?: string;
        uid?: string;
        email?: string;
        name?: string;
        role?: EnterpriseRole;
        preset?: string;
        exp?: number;
      };
      if (decoded.purpose !== 'mfa_challenge') return null;
      if (!decoded.exp || Date.now() > decoded.exp) return null;
      if (!decoded.email) return null;
      return {
        id: decoded.uid,
        email: this.normalizeEmail(decoded.email),
        displayName: decoded.name || decoded.email.split('@')[0] || 'User',
        role: normalizeEnterpriseRole(decoded.role),
        ...(isValidSessionDurationPreset(decoded.preset)
          ? { requestedPreset: decoded.preset }
          : {}),
      };
    } catch {
      return null;
    }
  }

  // -------------------- ACPRS: Owner-Isolated Conversation Persistence --------------------

  private resolveOwnerId(email: string, fallbackId?: string): string {
    const clean = this.normalizeEmail(email);
    const adminRec = this.findSuperAdminIdentity(clean);
    if (adminRec) return adminRec.id;
    const matched = this.state.users.find((u) => u.email === clean);
    return matched?.id ?? fallbackId ?? `env_${crypto.createHash('sha256').update(clean).digest('hex').slice(0, 10)}`;
  }

  private resolveOwnerTenantId(email: string, fallbackTenantId?: string): string {
    const clean = this.normalizeEmail(email);
    if (this.findSuperAdminIdentity(clean)) return DEFAULT_TENANT_ID;
    const matched = this.state.users.find((u) => u.email === clean);
    if (matched?.tenantId) return normalizeTenantId(matched.tenantId);
    return fallbackTenantId ? normalizeTenantId(fallbackTenantId) : DEFAULT_TENANT_ID;
  }

  listConversationsForUser(
    ownerEmail: string,
    limit = 150,
    tenantId?: string
  ): PersistedConversationRecord[] {
    const clean = this.normalizeEmail(ownerEmail);
    if (!clean) return [];
    const filterTid = tenantId ? normalizeTenantId(tenantId) : null;
    const safeLimit = Math.max(1, Math.min(MAX_CONVERSATIONS_STORED, Math.round(limit)));
    return (this.state.conversations ?? [])
      .filter(
        (c) =>
          c.ownerEmail === clean &&
          (!filterTid || normalizeTenantId(c.tenantId) === filterTid)
      )
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
      })
      .slice(0, safeLimit);
  }

  getConversationForUser(
    conversationId: string,
    ownerEmail: string,
    tenantId?: string
  ): PersistedConversationRecord | null {
    const clean = this.normalizeEmail(ownerEmail);
    if (!clean || !conversationId) return null;
    const filterTid = tenantId ? normalizeTenantId(tenantId) : null;
    const found = (this.state.conversations ?? []).find(
      (c) =>
        c.id === conversationId &&
        c.ownerEmail === clean &&
        (!filterTid || normalizeTenantId(c.tenantId) === filterTid)
    );
    return found ? { ...found, messages: [...found.messages] } : null;
  }

  upsertConversationForUser(params: {
    id: string;
    ownerEmail: string;
    ownerId?: string;
    tenantId?: string;
    raw: unknown;
  }):
    | { record: PersistedConversationRecord; confirmed: true; persistedAt: string; checksumSha256: string | null }
    | { error: string; status: 400 | 403 } {
    const cleanEmail = this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail) return { error: 'Authenticated user email is required.', status: 400 };
    const list = this.state.conversations ?? [];
    const existingIdx = list.findIndex((c) => c.id === params.id);
    if (existingIdx >= 0 && list[existingIdx].ownerEmail !== cleanEmail) {
      // Strict owner isolation: never allow overwriting another user's conversation ID
      return { error: 'Forbidden: you do not have access to this conversation.', status: 403 };
    }

    const existing = existingIdx >= 0 ? list[existingIdx] : null;
    const ownerId = this.resolveOwnerId(cleanEmail, params.ownerId);
    const ownerTenantId = this.resolveOwnerTenantId(cleanEmail, params.tenantId);
    const sanitized = sanitizeIncomingConversation({
      id: params.id,
      raw: params.raw,
      ownerEmail: cleanEmail,
      ownerId,
      tenantId: ownerTenantId,
      existing,
    });
    if (!sanitized) {
      return { error: 'Invalid conversation payload.', status: 400 };
    }

    // Deduplicate by linkedTaskId OR idempotencyKey for this owner so recovery/re-sync never creates duplicates
    if (sanitized.linkedTaskId || sanitized.idempotencyKey) {
      const dupIdx = list.findIndex(
        (c, i) =>
          i !== existingIdx &&
          c.ownerEmail === cleanEmail &&
          ((sanitized.linkedTaskId && c.linkedTaskId === sanitized.linkedTaskId) ||
            (sanitized.idempotencyKey && c.idempotencyKey === sanitized.idempotencyKey))
      );
      if (dupIdx >= 0) {
        list[dupIdx] = {
          ...sanitized,
          id: list[dupIdx].id,
        };
        this.state.conversations = list;
        this.persist();
        return {
          record: list[dupIdx],
          confirmed: true,
          persistedAt: new Date().toISOString(),
          checksumSha256: this.lastIntegrityChecksum,
        };
      }
    }

    if (existingIdx >= 0) {
      list[existingIdx] = sanitized;
    } else {
      list.unshift(sanitized);
    }

    this.state.conversations = retainFairConversations(list, MAX_CONVERSATIONS_STORED);
    this.persist();
    return {
      record: sanitized,
      confirmed: true,
      persistedAt: new Date().toISOString(),
      checksumSha256: this.lastIntegrityChecksum,
    };
  }

  deleteConversationForUser(
    conversationId: string,
    ownerEmail: string
  ): { deleted: boolean; forbidden?: boolean } {
    const cleanEmail = this.normalizeEmail(ownerEmail);
    const list = this.state.conversations ?? [];
    const idx = list.findIndex((c) => c.id === conversationId);
    if (idx < 0) return { deleted: false };
    if (list[idx].ownerEmail !== cleanEmail) {
      return { deleted: false, forbidden: true };
    }
    list.splice(idx, 1);
    this.state.conversations = list;
    this.persist();
    return { deleted: true };
  }

  // Project History & Asset Persistence (owner + tenant isolated)
  listProjectsForUser(
    ownerEmail: string,
    limit = 200,
    tenantId?: string
  ): PersistedProjectRecord[] {
    const clean = this.normalizeEmail(ownerEmail);
    if (!clean) return [];
    const filterTid = tenantId ? normalizeTenantId(tenantId) : null;
    const safeLimit = Math.max(1, Math.min(MAX_PROJECTS_STORED, Math.round(limit)));
    return (this.state.projects ?? [])
      .filter(
        (p) =>
          p.ownerEmail === clean &&
          (!filterTid || normalizeTenantId(p.tenantId) === filterTid)
      )
      .sort(
        (a, b) =>
          (Date.parse(b.completedAt ?? b.updatedAt ?? b.createdAt) || 0) -
          (Date.parse(a.completedAt ?? a.updatedAt ?? a.createdAt) || 0)
      )
      .slice(0, safeLimit);
  }

  getProjectForUser(
    projectId: string,
    ownerEmail: string,
    tenantId?: string
  ): PersistedProjectRecord | null {
    const clean = this.normalizeEmail(ownerEmail);
    if (!clean || !projectId) return null;
    const filterTid = tenantId ? normalizeTenantId(tenantId) : null;
    const found = (this.state.projects ?? []).find(
      (p) =>
        p.id === projectId &&
        p.ownerEmail === clean &&
        (!filterTid || normalizeTenantId(p.tenantId) === filterTid)
    );
    return found ? { ...found } : null;
  }

  upsertProjectForUser(params: {
    id: string;
    ownerEmail: string;
    tenantId?: string;
    raw: Record<string, unknown>;
  }):
    | { record: PersistedProjectRecord; confirmed: true; persistedAt: string }
    | { error: string; status: 400 | 403 } {
    const cleanEmail = this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail) return { error: 'Authenticated user email is required.', status: 400 };
    const list = this.state.projects ?? [];
    const existingIdx = list.findIndex((p) => p.id === params.id);
    if (existingIdx >= 0 && list[existingIdx].ownerEmail !== cleanEmail) {
      return { error: 'Forbidden: you do not have access to this project.', status: 403 };
    }
    const existing = existingIdx >= 0 ? list[existingIdx] : null;
    const ownerTenantId = this.resolveOwnerTenantId(cleanEmail, params.tenantId);
    const sanitized = sanitizeIncomingProject({
      id: params.id,
      ownerEmail: cleanEmail,
      tenantId: ownerTenantId,
      raw: params.raw,
      existing,
    });
    if (!sanitized) {
      return { error: 'Invalid project payload.', status: 400 };
    }
    if (existingIdx >= 0) {
      list[existingIdx] = sanitized;
    } else {
      list.unshift(sanitized);
    }
    this.state.projects = list
      .sort(
        (a, b) =>
          (Date.parse(b.completedAt ?? b.updatedAt ?? b.createdAt) || 0) -
          (Date.parse(a.completedAt ?? a.updatedAt ?? a.createdAt) || 0)
      )
      .slice(0, MAX_PROJECTS_STORED);
    this.persist();
    return {
      record: sanitized,
      confirmed: true,
      persistedAt: new Date().toISOString(),
    };
  }

  deleteProjectForUser(
    projectId: string,
    ownerEmail: string
  ): { deleted: boolean; forbidden?: boolean } {
    const cleanEmail = this.normalizeEmail(ownerEmail);
    const list = this.state.projects ?? [];
    const idx = list.findIndex((p) => p.id === projectId);
    if (idx < 0) return { deleted: false };
    if (list[idx].ownerEmail !== cleanEmail) {
      return { deleted: false, forbidden: true };
    }
    list.splice(idx, 1);
    this.state.projects = list;
    this.persist();
    return { deleted: true };
  }

  // OMNI ASTRO Private Birth Profiles (owner + tenant isolated; never logged)
  listAstroProfilesForUser(
    ownerEmail: string,
    tenantId?: string
  ): AstroBirthProfile[] {
    const clean = this.normalizeEmail(ownerEmail);
    if (!clean) return [];
    const filterTid = tenantId ? normalizeTenantId(tenantId) : null;
    return (this.state.astroProfiles ?? [])
      .filter(
        (ap) =>
          ap.ownerEmail === clean &&
          (!filterTid || normalizeTenantId(ap.tenantId) === filterTid)
      )
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
      .map(({ ownerEmail: _o, tenantId: _t, ...profile }) => profile);
  }

  upsertAstroProfileForUser(params: {
    id: string;
    ownerEmail: string;
    tenantId?: string;
    raw: Record<string, unknown>;
  }):
    | { profile: AstroBirthProfile; confirmed: true }
    | { error: string; status: 400 | 403 } {
    const cleanEmail = this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail) return { error: 'Authenticated user email is required.', status: 400 };
    const cleanId = params.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (!cleanId) return { error: 'Valid profile ID is required.', status: 400 };

    const list = this.state.astroProfiles ?? [];
    const existingIdx = list.findIndex((ap) => ap.id === cleanId);
    if (existingIdx >= 0 && list[existingIdx].ownerEmail !== cleanEmail) {
      return { error: 'Forbidden: you do not have access to this profile.', status: 403 };
    }
    const ownedCount = list.filter((ap) => ap.ownerEmail === cleanEmail).length;
    if (existingIdx < 0 && ownedCount >= MAX_ASTRO_PROFILES_PER_USER) {
      return { error: `Maximum of ${MAX_ASTRO_PROFILES_PER_USER} saved astrology profiles reached.`, status: 400 };
    }

    const r = params.raw;
    const birthDate = typeof r.birthDate === 'string' ? r.birthDate.trim().slice(0, 16) : '';
    if (!/^-?\d{1,4}-\d{2}-\d{2}$/.test(birthDate)) {
      return { error: 'Birth date must be in YYYY-MM-DD format.', status: 400 };
    }
    const label =
      typeof r.label === 'string' && r.label.trim()
        ? r.label.trim().slice(0, 80)
        : 'Saved Profile';
    const nowIso = new Date().toISOString();
    const existing = existingIdx >= 0 ? list[existingIdx] : null;
    const ownerTenantId = this.resolveOwnerTenantId(cleanEmail, params.tenantId);

    const record: AstroBirthProfile & { ownerEmail: string; tenantId: string } = {
      id: cleanId,
      ownerEmail: cleanEmail,
      tenantId: ownerTenantId,
      label,
      birthDate,
      ...(typeof r.birthTime === 'string' && r.birthTime.trim()
        ? { birthTime: r.birthTime.trim().slice(0, 8) }
        : {}),
      ...(typeof r.birthPlace === 'string' && r.birthPlace.trim()
        ? { birthPlace: r.birthPlace.trim().slice(0, 160) }
        : {}),
      ...(typeof r.latitude === 'number' && Number.isFinite(r.latitude) && r.latitude >= -90 && r.latitude <= 90
        ? { latitude: Number(r.latitude.toFixed(4)) }
        : {}),
      ...(typeof r.longitude === 'number' && Number.isFinite(r.longitude) && r.longitude >= -180 && r.longitude <= 180
        ? { longitude: Number(r.longitude.toFixed(4)) }
        : {}),
      ...(typeof r.timezone === 'string' && r.timezone.trim()
        ? { timezone: r.timezone.trim().slice(0, 80) }
        : {}),
      calendarSystem:
        typeof r.calendarSystem === 'string' && r.calendarSystem.trim()
          ? (r.calendarSystem.trim().slice(0, 40) as AstroBirthProfile['calendarSystem'])
          : 'gregorian',
      preferredTradition:
        typeof r.preferredTradition === 'string' && r.preferredTradition.trim()
          ? r.preferredTradition.trim().slice(0, 60)
          : 'indian_vedic',
      preferredLanguage:
        typeof r.preferredLanguage === 'string' && r.preferredLanguage.trim()
          ? r.preferredLanguage.trim().slice(0, 16)
          : 'en',
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }
    this.state.astroProfiles = list.slice(0, MAX_ASTRO_PROFILES_STORED);
    this.persist();
    const { ownerEmail: _o, tenantId: _t, ...profile } = record;
    return { profile, confirmed: true };
  }

  deleteAstroProfileForUser(
    profileId: string,
    ownerEmail: string
  ): { deleted: boolean; forbidden?: boolean } {
    const cleanEmail = this.normalizeEmail(ownerEmail);
    const list = this.state.astroProfiles ?? [];
    const idx = list.findIndex((ap) => ap.id === profileId);
    if (idx < 0) return { deleted: false };
    if (list[idx].ownerEmail !== cleanEmail) {
      return { deleted: false, forbidden: true };
    }
    list.splice(idx, 1);
    this.state.astroProfiles = list;
    this.persist();
    return { deleted: true };
  }

  unlinkCreationReference(params: {
    ownerEmail: string;
    isGuest: boolean;
    guestSessionId?: string;
    kind: 'document' | 'image';
    assetId: string;
  }): number {
    const targetId = params.assetId.trim();
    if (!targetId) return 0;
    let conversationsUpdated = 0;

    if (params.isGuest) {
      if (!params.guestSessionId) return 0;
      const guestRec = this.guestSessions.get(params.guestSessionId);
      if (!guestRec) return 0;
      for (const conv of guestRec.conversations) {
        let changed = false;
        for (const msg of conv.messages) {
          if (params.kind === 'document' && Array.isArray(msg.generatedDocuments)) {
            const next = msg.generatedDocuments.filter((d) => d.id !== targetId);
            if (next.length !== msg.generatedDocuments.length) {
              msg.generatedDocuments = next.length > 0 ? next : undefined;
              changed = true;
            }
          } else if (params.kind === 'image' && Array.isArray(msg.images)) {
            const next = msg.images.filter((img) => img.id !== targetId);
            if (next.length !== msg.images.length) {
              msg.images = next.length > 0 ? next : undefined;
              changed = true;
            }
          }
          if (changed && !msg.text.trim() && !msg.images?.length && !msg.generatedDocuments?.length) {
            msg.text =
              params.kind === 'document'
                ? '_Generated document deleted._'
                : '_Generated image deleted._';
          }
        }
        if (changed) {
          conv.updatedAt = new Date().toISOString();
          conversationsUpdated++;
        }
      }
      return conversationsUpdated;
    }

    const cleanEmail = this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail) return 0;
    const list = this.state.conversations ?? [];
    for (const conv of list) {
      if (conv.ownerEmail !== cleanEmail) continue;
      let changed = false;
      for (const msg of conv.messages) {
        if (params.kind === 'document' && Array.isArray(msg.generatedDocuments)) {
          const next = msg.generatedDocuments.filter((d) => d.id !== targetId);
          if (next.length !== msg.generatedDocuments.length) {
            msg.generatedDocuments = next.length > 0 ? next : undefined;
            changed = true;
          }
        } else if (params.kind === 'image' && Array.isArray(msg.images)) {
          const next = msg.images.filter((img) => img.id !== targetId);
          if (next.length !== msg.images.length) {
            msg.images = next.length > 0 ? next : undefined;
            changed = true;
          }
        }
        if (changed && !msg.text.trim() && !msg.images?.length && !msg.generatedDocuments?.length) {
          msg.text =
            params.kind === 'document'
              ? '_Generated document deleted._'
              : '_Generated image deleted._';
        }
      }
      if (changed) {
        conv.updatedAt = new Date().toISOString();
        conversationsUpdated++;
      }
    }
    if (conversationsUpdated > 0) {
      this.state.conversations = list;
      this.persist();
    }
    return conversationsUpdated;
  }

  renameCreationReference(params: {
    ownerEmail: string;
    isGuest: boolean;
    guestSessionId?: string;
    kind: 'document' | 'image';
    assetId: string;
    newTitle: string;
    newFileName?: string;
  }): number {
    const targetId = params.assetId.trim();
    if (!targetId) return 0;
    let conversationsUpdated = 0;

    const applyRename = (messages: Array<{ generatedDocuments?: Array<{ id: string; title: string; fileName: string; updatedAt?: string }>; images?: Array<{ id: string; title?: string; fileName?: string; updatedAt?: string }> }>) => {
      let changed = false;
      const nowIso = new Date().toISOString();
      for (const msg of messages) {
        if (params.kind === 'document' && Array.isArray(msg.generatedDocuments)) {
          for (const d of msg.generatedDocuments) {
            if (d.id === targetId) {
              d.title = params.newTitle;
              if (params.newFileName) d.fileName = params.newFileName;
              d.updatedAt = nowIso;
              changed = true;
            }
          }
        } else if (params.kind === 'image' && Array.isArray(msg.images)) {
          for (const img of msg.images) {
            if (img.id === targetId) {
              img.title = params.newTitle;
              if (params.newFileName) img.fileName = params.newFileName;
              img.updatedAt = nowIso;
              changed = true;
            }
          }
        }
      }
      return changed;
    };

    if (params.isGuest) {
      if (!params.guestSessionId) return 0;
      const guestRec = this.guestSessions.get(params.guestSessionId);
      if (!guestRec) return 0;
      for (const conv of guestRec.conversations) {
        if (applyRename(conv.messages)) {
          conv.updatedAt = new Date().toISOString();
          conversationsUpdated++;
        }
      }
      return conversationsUpdated;
    }

    const cleanEmail = this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail) return 0;
    const list = this.state.conversations ?? [];
    for (const conv of list) {
      if (conv.ownerEmail !== cleanEmail) continue;
      if (applyRename(conv.messages)) {
        conv.updatedAt = new Date().toISOString();
        conversationsUpdated++;
      }
    }
    if (conversationsUpdated > 0) {
      this.state.conversations = list;
      this.persist();
    }
    return conversationsUpdated;
  }

  /**
   * Automatically creates or updates the owner-scoped persistent conversation for an
   * autonomous task (`AutonomousOrchestrator`). Strictly strips `scheduler:` / `recovery:`
   * / `#session` prefixes so scheduled workflows always bind to the real user account,
   * and strictly deduplicates by `linkedTaskId`.
   */
  syncAutonomousTaskConversation(params: {
    task: AutonomousTask;
    ownerEmail: string;
    ownerId?: string;
  }): PersistedConversationRecord | null {
    const cleanEmail = normalizeActorOwnerEmail(params.ownerEmail);
    if (!cleanEmail) return null;

    const list = this.state.conversations ?? [];
    const existingIdx = list.findIndex(
      (c) =>
        c.ownerEmail === cleanEmail &&
        (c.linkedTaskId === params.task.id || c.id === `conv_auto_${params.task.id}`)
    );
    const existing = existingIdx >= 0 ? list[existingIdx] : null;
    const ownerId = this.resolveOwnerId(cleanEmail, params.ownerId);
    const ownerTenantId = this.resolveOwnerTenantId(cleanEmail, params.task.tenantId);

    const record = buildConversationFromAutonomousTask({
      task: params.task,
      ownerEmail: cleanEmail,
      ownerId,
      tenantId: ownerTenantId,
      existing,
    });

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }

    this.state.conversations = retainFairConversations(list, MAX_CONVERSATIONS_STORED);
    this.persist();
    return record;
  }

  // -------------------- ITMS Persisted State --------------------

  getItmsState(): PersistedItmsState | null {
    return this.state.itmsState ?? null;
  }

  saveItmsState(snapshot: PersistedItmsState): void {
    this.state.itmsState = snapshot;
    this.persist();
  }

  // -------------------- Recoverable AI Prompt Persistence --------------------

  listRecoverableAiPrompts(): RecoverableAiPromptRecord[] {
    return [...(this.state.pendingAiRecovery ?? [])];
  }

  saveRecoverableAiPrompts(records: RecoverableAiPromptRecord[]): void {
    this.state.pendingAiRecovery = records.slice(0, MAX_RECOVERABLE_PROMPTS_STORED);
    this.persist();
  }

  appendRecoveredMessageToConversation(params: {
    conversationId?: string;
    ownerEmail: string;
    ownerId?: string;
    messageId: string;
    requestId: string;
    text: string;
    modelId: string;
    roleLabel?: string;
    promptText?: string;
  }): PersistedConversationRecord | null {
    const cleanEmail = normalizeActorOwnerEmail(params.ownerEmail) || this.normalizeEmail(params.ownerEmail);
    if (!cleanEmail || !params.text.trim()) return null;

    const nowIso = new Date().toISOString();
    const list = this.state.conversations ?? [];
    const targetId = params.conversationId?.trim();
    let idx = targetId
      ? list.findIndex((c) => c.id === targetId && c.ownerEmail === cleanEmail)
      : -1;

    if (idx < 0) {
      // Create a recovered conversation container if client hadn't persisted it yet
      const fallbackId = targetId || `conv_rec_${params.requestId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;
      // Never collide with another user's conversation ID
      if (list.some((c) => c.id === fallbackId && c.ownerEmail !== cleanEmail)) {
        return null;
      }
      const ownerId = this.resolveOwnerId(cleanEmail, params.ownerId);
      const initialTitle =
        params.promptText && params.promptText.trim()
          ? params.promptText.trim().slice(0, 64)
          : 'Recovered Conversation';
      const messages: PersistedConversationRecord['messages'] = [];
      if (params.promptText && params.promptText.trim()) {
        messages.push({
          id: `msg_usr_${params.requestId.slice(0, 24)}`,
          role: 'user',
          text: params.promptText.trim(),
          createdAt: nowIso,
        });
      }
      messages.push({
        id: params.messageId,
        role: 'assistant',
        text: params.text.trim(),
        createdAt: nowIso,
        modelId: params.modelId,
        roleLabel: params.roleLabel || 'Recovered Response',
      });
      const created: PersistedConversationRecord = {
        id: fallbackId,
        ownerEmail: cleanEmail,
        ownerId,
        tenantId: this.resolveOwnerTenantId(cleanEmail),
        title: initialTitle,
        conversationType: 'standard',
        messages,
        pinned: false,
        projectId: null,
        executionState: 'completed',
        agentActivities: [],
        artifacts: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: nowIso,
      };
      list.unshift(created);
      this.state.conversations = retainFairConversations(list, MAX_CONVERSATIONS_STORED);
      this.persist();
      return created;
    }

    const conv = list[idx];
    // Idempotency: never duplicate recovered assistant message
    if (conv.messages.some((m) => m.id === params.messageId)) {
      return conv;
    }

    // Replace trailing transient error placeholder if present, else append
    const nextMessages = [...conv.messages];
    const tail = nextMessages[nextMessages.length - 1];
    if (tail && tail.role === 'assistant' && tail.isError) {
      nextMessages.pop();
    }
    nextMessages.push({
      id: params.messageId,
      role: 'assistant',
      text: params.text.trim(),
      createdAt: nowIso,
      modelId: params.modelId,
      roleLabel: params.roleLabel || 'Recovered Response',
    });

    const updated: PersistedConversationRecord = {
      ...conv,
      messages: nextMessages,
      executionState: 'completed',
      diagnosticError: undefined,
      updatedAt: nowIso,
      completedAt: nowIso,
    };
    list[idx] = updated;
    this.state.conversations = retainFairConversations(list, MAX_CONVERSATIONS_STORED);
    this.persist();
    return updated;
  }

  listAgentConfigs(): PersistedAgentConfigRecord[] {
    if (!Array.isArray(this.state.agentConfigs) || this.state.agentConfigs.length === 0) {
      return this.syncAgentRegistry();
    }
    return this.state.agentConfigs.map((c) => ({ ...c, keyModules: [...c.keyModules], allowedTools: [...c.allowedTools] }));
  }

  syncAgentRegistry(): PersistedAgentConfigRecord[] {
    const nowIso = new Date().toISOString();
    const merged = mergeSyncedAgentConfigs(this.state.agentConfigs ?? [], nowIso);
    this.state.agentConfigs = merged;
    this.persist();
    return merged.map((c) => ({ ...c, keyModules: [...c.keyModules], allowedTools: [...c.allowedTools] }));
  }

  recordAgentExecutionLogs(entries: AgentExecutionLogInput[]): PersistedAgentExecutionLog[] {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const saved: PersistedAgentExecutionLog[] = [];
    const existing = Array.isArray(this.state.agentExecutionLogs)
      ? [...this.state.agentExecutionLogs]
      : [];

    for (const raw of entries) {
      const cleanOwner = raw.ownerEmail ? normalizeActorOwnerEmail(raw.ownerEmail) : undefined;
      const safeDetail = raw.fallbackOrRecoveryDetail
        ? raw.fallbackOrRecoveryDetail
            .replace(/bearer\s+[a-z0-9._-]+/gi, '[REDACTED]')
            .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
            .slice(0, 240)
        : undefined;
      const rec: PersistedAgentExecutionLog = {
        executionId: `aexec_${crypto.randomBytes(6).toString('hex')}`,
        requestId: String(raw.requestId || 'unknown').slice(0, 80),
        ...(raw.conversationId ? { conversationId: String(raw.conversationId).slice(0, 80) } : {}),
        ...(cleanOwner ? { ownerEmail: cleanOwner } : {}),
        ...(raw.tenantId ? { tenantId: normalizeTenantId(raw.tenantId) } : {}),
        executionLevel: raw.executionLevel === 2 || raw.executionLevel === 3 ? raw.executionLevel : 1,
        orchestratorAgentId: String(raw.orchestratorAgentId || 'master_orchestrator').slice(0, 64),
        selectedAgentId: String(raw.selectedAgentId || 'unknown').slice(0, 64),
        executingAgentId: String(raw.executingAgentId || raw.selectedAgentId || 'unknown').slice(0, 64),
        agentName: String(raw.agentName || raw.executingAgentId || 'Specialist').slice(0, 96),
        role: raw.role === 'collaborator' || raw.role === 'fallback' ? raw.role : 'primary',
        delegatedBy: String(raw.delegatedBy || 'master_orchestrator').slice(0, 64),
        handoffFrom: Array.isArray(raw.handoffFrom)
          ? raw.handoffFrom.map((h) => String(h).slice(0, 80)).slice(0, 6)
          : [],
        status: raw.status,
        attempt: Math.max(0, Math.min(20, Math.round(raw.attempt || 0))),
        durationMs: Math.max(0, Math.round((raw.durationMs || 0) * 100) / 100),
        inputTokens: Math.max(0, Math.round(raw.inputTokens || 0)),
        outputTokens: Math.max(0, Math.round(raw.outputTokens || 0)),
        fallbackUsed: Boolean(raw.fallbackUsed),
        ...(safeDetail ? { fallbackOrRecoveryDetail: safeDetail } : {}),
        ...(raw.modelUsed ? { modelUsed: String(raw.modelUsed).slice(0, 64) } : {}),
        timestamp: raw.timestamp || new Date().toISOString(),
      };
      existing.push(rec);
      saved.push(rec);
    }

    this.state.agentExecutionLogs = existing.slice(-MAX_AGENT_EXECUTION_LOGS_STORED);
    this.persist();
    return saved;
  }

  listAgentExecutionLogs(options?: {
    ownerEmail?: string;
    tenantId?: string;
    includeAll?: boolean;
    agentId?: string;
    conversationId?: string;
    requestId?: string;
    limit?: number;
  }): PersistedAgentExecutionLog[] {
    const all = Array.isArray(this.state.agentExecutionLogs)
      ? this.state.agentExecutionLogs
      : [];
    const cleanOwner = options?.ownerEmail ? normalizeActorOwnerEmail(options.ownerEmail) : '';
    const filterTid = options?.tenantId ? normalizeTenantId(options.tenantId) : null;
    const limit = Math.max(1, Math.min(200, Math.round(options?.limit ?? 80)));

    const filtered = all.filter((log) => {
      if (filterTid && normalizeTenantId(log.tenantId) !== filterTid) {
        return false;
      }
      if (!options?.includeAll) {
        if (!cleanOwner || !log.ownerEmail || normalizeActorOwnerEmail(log.ownerEmail) !== cleanOwner) {
          return false;
        }
      }
      if (
        options?.agentId &&
        log.executingAgentId !== options.agentId &&
        log.selectedAgentId !== options.agentId
      ) {
        return false;
      }
      if (options?.conversationId && log.conversationId !== options.conversationId) {
        return false;
      }
      if (options?.requestId && log.requestId !== options.requestId) {
        return false;
      }
      return true;
    });

    return filtered.slice(-limit).reverse();
  }

  getAgentExecutionStats(options?: { ownerEmail?: string; tenantId?: string; includeAll?: boolean }): {
    totalExecutions: number;
    completedCount: number;
    failedCount: number;
    reassignedCount: number;
    fallbackRatePct: number;
    byAgent: Array<{
      agentId: string;
      agentName: string;
      executions: number;
      completed: number;
      failed: number;
      reassigned: number;
      avgDurationMs: number;
      totalTokens: number;
    }>;
  } {
    const logs = this.listAgentExecutionLogs({
      ownerEmail: options?.ownerEmail,
      tenantId: options?.tenantId,
      includeAll: options?.includeAll,
      limit: MAX_AGENT_EXECUTION_LOGS_STORED,
    });
    const buckets = new Map<
      string,
      {
        agentId: string;
        agentName: string;
        executions: number;
        completed: number;
        failed: number;
        reassigned: number;
        totalDurationMs: number;
        totalTokens: number;
      }
    >();

    let completedCount = 0;
    let failedCount = 0;
    let reassignedCount = 0;
    let fallbackCount = 0;

    for (const log of logs) {
      if (log.status === 'completed' || log.status === 'deduplicated') completedCount += 1;
      else if (log.status === 'reassigned') reassignedCount += 1;
      else if (log.status === 'failed' || log.status === 'timed_out') failedCount += 1;
      if (log.fallbackUsed) fallbackCount += 1;

      const existing = buckets.get(log.executingAgentId) ?? {
        agentId: log.executingAgentId,
        agentName: log.agentName,
        executions: 0,
        completed: 0,
        failed: 0,
        reassigned: 0,
        totalDurationMs: 0,
        totalTokens: 0,
      };
      existing.executions += 1;
      if (log.status === 'completed' || log.status === 'deduplicated') existing.completed += 1;
      else if (log.status === 'reassigned') existing.reassigned += 1;
      else if (log.status === 'failed' || log.status === 'timed_out') existing.failed += 1;
      existing.totalDurationMs += log.durationMs;
      existing.totalTokens += log.inputTokens + log.outputTokens;
      buckets.set(log.executingAgentId, existing);
    }

    const byAgent = Array.from(buckets.values())
      .map((b) => ({
        agentId: b.agentId,
        agentName: b.agentName,
        executions: b.executions,
        completed: b.completed,
        failed: b.failed,
        reassigned: b.reassigned,
        avgDurationMs: b.executions > 0 ? Math.round((b.totalDurationMs / b.executions) * 100) / 100 : 0,
        totalTokens: b.totalTokens,
      }))
      .sort((a, b) => b.executions - a.executions);

    return {
      totalExecutions: logs.length,
      completedCount,
      failedCount,
      reassignedCount,
      fallbackRatePct: logs.length > 0 ? Math.round((fallbackCount / logs.length) * 1000) / 10 : 0,
      byAgent,
    };
  }

  // -------------------- Isolated Temporary Guest Access & Conversion --------------------

  getGuestAccessConfig(): GuestAccessConfig {
    return { ...this.guestConfig };
  }

  configureGuestAccess(overrides: Partial<GuestAccessConfig>): GuestAccessConfig {
    this.guestConfig = { ...this.guestConfig, ...overrides };
    return this.getGuestAccessConfig();
  }

  getActiveGuestSessionsCount(): number {
    this.pruneExpiredGuestSessions(Date.now());
    return this.guestSessions.size;
  }

  private pruneExpiredGuestSessions(nowMs = Date.now()): void {
    for (const [sid, rec] of this.guestSessions.entries()) {
      const exp = isGuestSessionExpired(rec, nowMs);
      if (this.revokedSessionIds.has(sid) || exp.expired) {
        this.guestSessions.delete(sid);
        this.revokedSessionIds.add(sid);
      }
    }
  }

  private findGuestByRefreshToken(
    refreshToken: string | undefined
  ): { rec: GuestSessionState; matchKind: 'current' | 'previous_grace' | 'reuse' } | null {
    const clean = typeof refreshToken === 'string' ? refreshToken.trim() : '';
    if (!clean) return null;
    const nowMs = Date.now();
    for (const rec of this.guestSessions.values()) {
      if (this.revokedSessionIds.has(rec.sessionId)) continue;
      if (verifyOpaqueToken(clean, rec.refreshTokenSalt, rec.refreshTokenHash)) {
        return { rec, matchKind: 'current' };
      }
      if (
        rec.previousRefreshTokenSalt &&
        rec.previousRefreshTokenHash &&
        verifyOpaqueToken(clean, rec.previousRefreshTokenSalt, rec.previousRefreshTokenHash)
      ) {
        const graceUntilMs = rec.previousRefreshGraceUntil
          ? Date.parse(rec.previousRefreshGraceUntil)
          : 0;
        return {
          rec,
          matchKind: graceUntilMs > nowMs ? 'previous_grace' : 'reuse',
        };
      }
      if (
        Array.isArray(rec.retiredTokenHashes) &&
        rec.retiredTokenHashes.some((entry) => verifyOpaqueToken(clean, entry.salt, entry.hash))
      ) {
        return { rec, matchKind: 'reuse' };
      }
    }
    return null;
  }

  startOrResumeGuestSession(params?: {
    existingAccessToken?: string;
    existingRefreshToken?: string;
    userAgent?: string | null;
    ipAddress?: string | null;
    nowMs?: number;
  }): {
    token: string;
    refreshToken: string;
    userId: string;
    tenantId: string;
    actor: string;
    email: string;
    displayName: string;
    role: 'guest';
    identityClass: 'guest';
    originalRole: 'guest';
    isAssumingRole: false;
    assumedRole: null;
    assumedCustomRoleId: null;
    assumedCustomRoleName: null;
    assumedScope: null;
    assumedStartedAt: null;
    activeDelegationId: null;
    activeDelegationScope: null;
    activeDelegationExpiresAt: null;
    effectivePermissions: EnterprisePermission[];
    status: UserAccountStatus;
    emailVerified: false;
    createdAt: string;
    sessionId: string;
    expiresAt: string;
    sessionExpiresAt: string;
    idleExpiresAt: string;
    activityState: SessionActivityState;
    guestUsage: GuestUsageSummary;
    resumed: boolean;
  } {
    const nowMs = params?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    this.pruneExpiredGuestSessions(nowMs);

    // Prevent duplicate guest identities if caller already holds a valid active guest session
    let existingGuest: GuestSessionState | undefined;
    if (params?.existingAccessToken) {
      const verified = this.verifySessionToken(params.existingAccessToken);
      if (verified.valid && verified.identityClass === 'guest' && verified.sessionId) {
        existingGuest = this.guestSessions.get(verified.sessionId);
      }
    }
    if (!existingGuest && params?.existingRefreshToken) {
      const found = this.findGuestByRefreshToken(params.existingRefreshToken);
      if (found && found.matchKind === 'current' && !isGuestSessionExpired(found.rec, nowMs).expired) {
        existingGuest = found.rec;
      }
    }

    const device = parseDeviceInfoFromHeaders({
      userAgent: params?.userAgent,
      ipAddress: params?.ipAddress,
    });

    if (existingGuest) {
      const absMs = Date.parse(existingGuest.expiresAt);
      const accessExpMs = Math.min(absMs, nowMs + this.guestConfig.accessTokenTtlMs);
      const idleExpMs = Math.min(absMs, nowMs + this.guestConfig.idleTimeoutMs);
      existingGuest.lastActivityAt = nowIso;
      existingGuest.idleExpiresAt = new Date(idleExpMs).toISOString();

      const refreshToken = crypto.randomBytes(32).toString('base64url');
      const refreshTokenSalt = crypto.randomBytes(16).toString('hex');
      const refreshTokenHash = hashOpaqueToken(refreshToken, refreshTokenSalt);
      existingGuest.previousRefreshTokenSalt = existingGuest.refreshTokenSalt;
      existingGuest.previousRefreshTokenHash = existingGuest.refreshTokenHash;
      existingGuest.previousRefreshGraceUntil = new Date(
        nowMs + REFRESH_TOKEN_RACE_GRACE_MS
      ).toISOString();
      existingGuest.refreshTokenSalt = refreshTokenSalt;
      existingGuest.refreshTokenHash = refreshTokenHash;

      const accessToken = this.signAccessToken({
        userId: existingGuest.guestId,
        tenantId: existingGuest.tenantId,
        email: existingGuest.pseudoEmail,
        displayName: existingGuest.displayName,
        role: 'guest',
        identityClass: 'guest',
        sessionId: existingGuest.sessionId,
        expMs: accessExpMs,
      });

      return {
        token: accessToken,
        refreshToken,
        userId: existingGuest.guestId,
        tenantId: existingGuest.tenantId,
        actor: `guest#${existingGuest.sessionId.slice(0, 6)}`,
        email: existingGuest.pseudoEmail,
        displayName: existingGuest.displayName,
        role: 'guest',
        identityClass: 'guest',
        originalRole: 'guest',
        isAssumingRole: false,
        assumedRole: null,
        assumedCustomRoleId: null,
        assumedCustomRoleName: null,
        assumedScope: null,
        assumedStartedAt: null,
        activeDelegationId: null,
        activeDelegationScope: null,
        activeDelegationExpiresAt: null,
        effectivePermissions: [...ROLE_DEFINITIONS.guest.permissions],
        status: 'active',
        emailVerified: false,
        createdAt: existingGuest.issuedAt,
        sessionId: existingGuest.sessionId,
        expiresAt: new Date(accessExpMs).toISOString(),
        sessionExpiresAt: existingGuest.expiresAt,
        idleExpiresAt: existingGuest.idleExpiresAt,
        activityState: 'active',
        guestUsage: computeGuestUsageSummary(existingGuest, this.guestConfig),
        resumed: true,
      };
    }

    // Prevent excessive concurrent guest sessions from the same network prefix
    const samePrefix = [...this.guestSessions.values()].filter(
      (g) => g.ipPrefix === device.ipPrefix
    );
    if (samePrefix.length >= this.guestConfig.maxConcurrentSessionsPerIp) {
      const oldest = [...samePrefix].sort(
        (a, b) => Date.parse(a.lastActivityAt) - Date.parse(b.lastActivityAt)
      )[0];
      if (oldest) {
        this.guestSessions.delete(oldest.sessionId);
        this.revokedSessionIds.add(oldest.sessionId);
      }
    }

    let guestId = `gst_${crypto.randomBytes(10).toString('hex')}`;
    while ([...this.guestSessions.values()].some((g) => g.guestId === guestId)) {
      guestId = `gst_${crypto.randomBytes(10).toString('hex')}`;
    }
    const sessionId = crypto.randomBytes(12).toString('hex');
    const familyId = `gfam_${crypto.randomBytes(10).toString('hex')}`;
    const pseudoEmail = buildGuestPseudoEmail(guestId);

    const absExpMs = nowMs + this.guestConfig.absoluteTtlMs;
    const accessExpMs = Math.min(absExpMs, nowMs + this.guestConfig.accessTokenTtlMs);
    const idleExpMs = Math.min(absExpMs, nowMs + this.guestConfig.idleTimeoutMs);

    const refreshToken = crypto.randomBytes(32).toString('base64url');
    const refreshTokenSalt = crypto.randomBytes(16).toString('hex');
    const refreshTokenHash = hashOpaqueToken(refreshToken, refreshTokenSalt);
    const userAgentHash = params?.userAgent
      ? crypto.createHash('sha256').update(params.userAgent.slice(0, 400)).digest('hex').slice(0, 16)
      : undefined;

    const record: GuestSessionState = {
      guestId,
      sessionId,
      familyId,
      pseudoEmail,
      displayName: 'Guest',
      role: 'guest',
      identityClass: 'guest',
      tenantId: GUEST_TENANT_ID,
      issuedAt: nowIso,
      expiresAt: new Date(absExpMs).toISOString(),
      idleExpiresAt: new Date(idleExpMs).toISOString(),
      lastActivityAt: nowIso,
      messageCount: 0,
      tokensUsed: 0,
      ipPrefix: device.ipPrefix,
      userAgentHash,
      refreshTokenSalt,
      refreshTokenHash,
      retiredTokenHashes: [],
      transferredConversationIds: [],
      conversations: [],
    };
    this.guestSessions.set(sessionId, record);

    const token = this.signAccessToken({
      userId: guestId,
      tenantId: GUEST_TENANT_ID,
      email: pseudoEmail,
      displayName: 'Guest',
      role: 'guest',
      identityClass: 'guest',
      sessionId,
      expMs: accessExpMs,
    });

    return {
      token,
      refreshToken,
      userId: guestId,
      tenantId: GUEST_TENANT_ID,
      actor: `guest#${sessionId.slice(0, 6)}`,
      email: pseudoEmail,
      displayName: 'Guest',
      role: 'guest',
      identityClass: 'guest',
      originalRole: 'guest',
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: null,
      assumedCustomRoleName: null,
      assumedScope: null,
      assumedStartedAt: null,
      activeDelegationId: null,
      activeDelegationScope: null,
      activeDelegationExpiresAt: null,
      effectivePermissions: [...ROLE_DEFINITIONS.guest.permissions],
      status: 'active',
      emailVerified: false,
      createdAt: nowIso,
      sessionId,
      expiresAt: new Date(accessExpMs).toISOString(),
      sessionExpiresAt: record.expiresAt,
      idleExpiresAt: record.idleExpiresAt,
      activityState: 'active',
      guestUsage: computeGuestUsageSummary(record, this.guestConfig),
      resumed: false,
    };
  }

  private tryRefreshGuestSession(
    cleanRefreshToken: string,
    opts: { userAgent?: string | null; activeInteraction?: boolean; nowMs: number }
  ): ReturnType<ServerWorkspaceStore['refreshSessionWithToken']> | null {
    const found = this.findGuestByRefreshToken(cleanRefreshToken);
    if (!found) return null;

    const { rec, matchKind } = found;
    if (matchKind === 'previous_grace') {
      return {
        ok: false,
        code: 'REFRESH_RACE_RETRY',
        message: 'Session refresh already completed in another tab. Retrying.',
        retryable: true,
      };
    }
    if (matchKind === 'reuse') {
      this.guestSessions.delete(rec.sessionId);
      this.recordRevokedSession(rec.sessionId, rec.expiresAt);
      return {
        ok: false,
        code: 'TOKEN_REUSE_DETECTED',
        message: 'Guest session terminated due to token reuse.',
        affectedEmail: rec.pseudoEmail,
        revokedCount: 1,
      };
    }

    const exp = isGuestSessionExpired(rec, opts.nowMs);
    if (exp.expired) {
      this.guestSessions.delete(rec.sessionId);
      this.recordRevokedSession(rec.sessionId, rec.expiresAt);
      return {
        ok: false,
        code: exp.reason === 'idle_timeout' ? 'SESSION_IDLE_EXPIRED' : 'SESSION_EXPIRED',
        message:
          exp.reason === 'idle_timeout'
            ? 'Your guest session expired due to inactivity. Continue as Guest again or register for free.'
            : 'Your guest preview session expired. Register for free to unlock your complete AI workspace.',
      };
    }

    const absMs = Date.parse(rec.expiresAt);
    const accessExpMs = Math.min(absMs, opts.nowMs + this.guestConfig.accessTokenTtlMs);
    if (opts.activeInteraction === true) {
      rec.lastActivityAt = new Date(opts.nowMs).toISOString();
      rec.idleExpiresAt = new Date(
        Math.min(absMs, opts.nowMs + this.guestConfig.idleTimeoutMs)
      ).toISOString();
    }

    const nextRefresh = crypto.randomBytes(32).toString('base64url');
    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = hashOpaqueToken(nextRefresh, nextSalt);
    rec.retiredTokenHashes = [
      ...(rec.retiredTokenHashes ?? []).slice(-5),
      { salt: rec.refreshTokenSalt, hash: rec.refreshTokenHash },
    ];
    rec.previousRefreshTokenSalt = rec.refreshTokenSalt;
    rec.previousRefreshTokenHash = rec.refreshTokenHash;
    rec.previousRefreshGraceUntil = new Date(
      opts.nowMs + REFRESH_TOKEN_RACE_GRACE_MS
    ).toISOString();
    rec.refreshTokenSalt = nextSalt;
    rec.refreshTokenHash = nextHash;

    const accessToken = this.signAccessToken({
      userId: rec.guestId,
      tenantId: rec.tenantId,
      email: rec.pseudoEmail,
      displayName: rec.displayName,
      role: 'guest',
      identityClass: 'guest',
      sessionId: rec.sessionId,
      expMs: accessExpMs,
    });

    return {
      ok: true,
      token: accessToken,
      refreshToken: nextRefresh,
      userId: rec.guestId,
      tenantId: rec.tenantId,
      actor: `guest#${rec.sessionId.slice(0, 6)}`,
      email: rec.pseudoEmail,
      displayName: rec.displayName,
      role: 'guest',
      identityClass: 'guest',
      originalRole: 'guest',
      isAssumingRole: false,
      assumedRole: null,
      assumedCustomRoleId: null,
      assumedCustomRoleName: null,
      assumedScope: null,
      assumedStartedAt: null,
      activeDelegationId: null,
      activeDelegationScope: null,
      activeDelegationExpiresAt: null,
      effectivePermissions: [...ROLE_DEFINITIONS.guest.permissions],
      status: 'active',
      emailVerified: false,
      createdAt: rec.issuedAt,
      sessionId: rec.sessionId,
      expiresAt: new Date(accessExpMs).toISOString(),
      sessionExpiresAt: rec.expiresAt,
      idleExpiresAt: rec.idleExpiresAt,
      inactivityTimeoutMs: this.guestConfig.idleTimeoutMs,
      durationPreset: '1h',
      effectivePreset: '1h',
      clampedByPolicy: false,
      clampReason: null,
      activityState: 'active',
      mfaEnabled: false,
      mfaRequiredByPolicy: false,
      suspicious: false,
      suspiciousReasons: [],
    };
  }

  getGuestUsageForSession(sessionId: string | undefined): GuestUsageSummary | null {
    if (!sessionId) return null;
    const rec = this.guestSessions.get(sessionId);
    if (!rec) return null;
    return computeGuestUsageSummary(rec, this.guestConfig);
  }

  checkAndConsumeGuestChatTurn(params: {
    sessionId: string | undefined;
    addMessages?: number;
    nowMs?: number;
  }): {
    allowed: boolean;
    code?: 'GUEST_SESSION_EXPIRED' | 'GUEST_LIMIT_REACHED';
    reason?: string;
    usage?: GuestUsageSummary;
  } {
    if (!params.sessionId) {
      return {
        allowed: false,
        code: 'GUEST_SESSION_EXPIRED',
        reason: 'Guest session not found. Please continue as guest again or register for free.',
      };
    }
    const rec = this.guestSessions.get(params.sessionId);
    if (!rec) {
      return {
        allowed: false,
        code: 'GUEST_SESSION_EXPIRED',
        reason: 'Guest session expired or closed. Please continue as guest again or register for free.',
      };
    }
    const nowMs = params.nowMs ?? Date.now();
    const check = checkGuestUsageAllowance(rec, this.guestConfig, {
      addMessages: params.addMessages ?? 1,
      nowMs,
    });
    if (!check.allowed) {
      if (check.code === 'GUEST_SESSION_EXPIRED') {
        this.guestSessions.delete(rec.sessionId);
        this.revokedSessionIds.add(rec.sessionId);
      }
      return check;
    }
    const addCount = Math.max(0, params.addMessages ?? 1);
    rec.messageCount += addCount;
    const absMs = Date.parse(rec.expiresAt);
    rec.lastActivityAt = new Date(nowMs).toISOString();
    rec.idleExpiresAt = new Date(
      Math.min(absMs, nowMs + this.guestConfig.idleTimeoutMs)
    ).toISOString();
    return {
      allowed: true,
      usage: computeGuestUsageSummary(rec, this.guestConfig),
    };
  }

  refundGuestChatTurn(sessionId: string | undefined, count = 1): void {
    if (!sessionId) return;
    const rec = this.guestSessions.get(sessionId);
    if (!rec) return;
    rec.messageCount = Math.max(0, rec.messageCount - Math.max(0, count));
  }

  recordGuestChatTokens(sessionId: string | undefined, tokens: number): GuestUsageSummary | null {
    if (!sessionId) return null;
    const rec = this.guestSessions.get(sessionId);
    if (!rec) return null;
    if (Number.isFinite(tokens) && tokens > 0) {
      rec.tokensUsed += Math.round(tokens);
    }
    return computeGuestUsageSummary(rec, this.guestConfig);
  }

  listGuestConversations(sessionId: string | undefined): GuestConversationRecord[] {
    if (!sessionId) return [];
    const rec = this.guestSessions.get(sessionId);
    if (!rec) return [];
    return rec.conversations.map((c) => ({ ...c, messages: [...c.messages] }));
  }

  upsertGuestConversation(params: {
    sessionId: string | undefined;
    conversationId: string;
    raw: {
      title?: unknown;
      messages?: unknown;
      pinned?: unknown;
      createdAt?: unknown;
      updatedAt?: unknown;
    };
    nowMs?: number;
  }):
    | { ok: true; record: GuestConversationRecord; usage: GuestUsageSummary }
    | { ok: false; status: 400 | 401 | 403; error: string; code: string } {
    if (!params.sessionId) {
      return { ok: false, status: 401, error: 'Active guest session required.', code: 'GUEST_SESSION_EXPIRED' };
    }
    const nowMs = params.nowMs ?? Date.now();
    const rec = this.guestSessions.get(params.sessionId);
    if (!rec || isGuestSessionExpired(rec, nowMs).expired) {
      if (rec) {
        this.guestSessions.delete(rec.sessionId);
        this.revokedSessionIds.add(rec.sessionId);
      }
      return { ok: false, status: 401, error: 'Guest session expired.', code: 'GUEST_SESSION_EXPIRED' };
    }
    const result = upsertGuestConversationRecord({
      session: rec,
      conversationId: params.conversationId,
      raw: params.raw,
      config: this.guestConfig,
      nowMs,
    });
    if (!result.ok) return result;
    const absMs = Date.parse(rec.expiresAt);
    rec.lastActivityAt = new Date(nowMs).toISOString();
    rec.idleExpiresAt = new Date(
      Math.min(absMs, nowMs + this.guestConfig.idleTimeoutMs)
    ).toISOString();
    return {
      ok: true,
      record: result.record,
      usage: computeGuestUsageSummary(rec, this.guestConfig),
    };
  }

  deleteGuestConversation(sessionId: string | undefined, conversationId: string): boolean {
    if (!sessionId) return false;
    const rec = this.guestSessions.get(sessionId);
    if (!rec) return false;
    const prevLen = rec.conversations.length;
    rec.conversations = rec.conversations.filter((c) => c.id !== conversationId);
    return rec.conversations.length !== prevLen;
  }

  revokeGuestSession(params: {
    guestToken?: string;
    refreshToken?: string;
    sessionId?: string;
  }): boolean {
    let sid = params.sessionId?.trim();
    if (!sid && params.guestToken) {
      const verified = this.verifySessionToken(params.guestToken);
      if (verified.valid && verified.identityClass === 'guest' && verified.sessionId) {
        sid = verified.sessionId;
      }
    }
    if (!sid && params.refreshToken) {
      const found = this.findGuestByRefreshToken(params.refreshToken);
      if (found) sid = found.rec.sessionId;
    }
    if (!sid) return false;
    const rec = this.guestSessions.get(sid);
    if (!rec) return false;
    rec.conversations = [];
    this.guestSessions.delete(sid);
    this.recordRevokedSession(sid, rec.expiresAt);
    return true;
  }

  convertGuestSessionToRegisteredUser(params: {
    guestToken?: string;
    guestRefreshToken?: string;
    targetUserId?: string;
    targetEmail: string;
    decision: GuestConversionDecision;
    consent: boolean;
    conversationIds?: string[];
    nowMs?: number;
  }):
    | {
        ok: true;
        action: 'transferred' | 'fresh' | 'no_guest_session';
        transferredCount: number;
        skippedDuplicateCount: number;
        transferredConversations: PersistedConversationRecord[];
        revokedGuestSessionId?: string;
        guestId?: string;
      }
    | { ok: false; status: 400 | 403 | 404 | 409; code: string; error: string } {
    const cleanTargetEmail = this.normalizeEmail(params.targetEmail);
    const targetUser = this.state.users.find(
      (u) =>
        u.email === cleanTargetEmail &&
        (!params.targetUserId || u.id === params.targetUserId)
    );
    if (!targetUser) {
      return {
        ok: false,
        status: 404,
        code: 'REGISTERED_USER_REQUIRED',
        error: 'Verified registered account is required to complete guest conversion.',
      };
    }
    if (targetUser.emailVerified === false || targetUser.status !== 'active') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_NOT_VERIFIED',
        error: 'Please verify your email address before transferring guest conversations.',
      };
    }

    // Verify guest session ownership cryptographically via signed guestToken OR matching refresh cookie
    const nowMs = params.nowMs ?? Date.now();
    let guestRec: GuestSessionState | undefined;
    if (params.guestToken) {
      const verified = this.verifySessionToken(params.guestToken);
      if (verified.valid && verified.identityClass === 'guest' && verified.sessionId) {
        guestRec = this.guestSessions.get(verified.sessionId);
      } else {
        return {
          ok: false,
          status: 403,
          code: 'INVALID_GUEST_PROOF',
          error: 'Guest session proof is invalid, expired, or already converted.',
        };
      }
    }
    if (!guestRec && params.guestRefreshToken) {
      const found = this.findGuestByRefreshToken(params.guestRefreshToken);
      if (found && found.matchKind === 'current') {
        guestRec = found.rec;
      }
    }

    if (!guestRec) {
      return {
        ok: true,
        action: 'no_guest_session',
        transferredCount: 0,
        skippedDuplicateCount: 0,
        transferredConversations: [],
      };
    }

    const exp = isGuestSessionExpired(guestRec, nowMs);
    if (exp.expired) {
      this.guestSessions.delete(guestRec.sessionId);
      this.revokedSessionIds.add(guestRec.sessionId);
      return {
        ok: false,
        status: exp.reason === 'converted' ? 409 : 403,
        code: exp.reason === 'converted' ? 'GUEST_ALREADY_CONVERTED' : 'GUEST_SESSION_EXPIRED',
        error:
          exp.reason === 'converted'
            ? 'This guest session was already converted.'
            : 'The guest session expired before transfer.',
      };
    }

    const existingKeys = new Set(
      (this.state.conversations ?? [])
        .filter((c) => c.ownerEmail === targetUser.email && c.idempotencyKey)
        .map((c) => c.idempotencyKey!)
    );

    const prep = prepareGuestConversationTransfer({
      session: guestRec,
      decision: params.decision,
      consent: params.consent,
      conversationIds: params.conversationIds,
      targetUserId: targetUser.id,
      targetEmail: targetUser.email,
      targetTenantId: normalizeTenantId(targetUser.tenantId),
      existingUserConversationIdempotencyKeys: existingKeys,
      nowMs,
    });

    if (!prep.ok) {
      return prep;
    }

    const { result } = prep;
    if (result.action === 'transferred' && result.recordsToPersist.length > 0) {
      const list = this.state.conversations ?? [];
      for (const conv of result.recordsToPersist) {
        list.unshift(conv);
      }
      this.state.conversations = retainFairConversations(list, MAX_CONVERSATIONS_STORED);
      guestRec.transferredConversationIds.push(...result.transferredGuestConversationIds);
      const uIdx = this.state.users.findIndex((u) => u.id === targetUser.id);
      if (uIdx >= 0) {
        const userRec = this.state.users[uIdx];
        const ownedCount = (this.state.conversations ?? []).filter(
          (c) => c.ownerEmail === targetUser.email
        ).length;
        this.state.users[uIdx] = {
          ...userRec,
          totalConversations: Math.max(userRec.totalConversations ?? 0, ownedCount),
          lastActiveAt: new Date(nowMs).toISOString(),
        };
      }
      this.persist();
    }

    // Terminate & purge the temporary guest session cleanly so old guest token cannot be reused
    const revokedSid = guestRec.sessionId;
    guestRec.convertedToUserId = targetUser.id;
    guestRec.convertedAt = new Date(nowMs).toISOString();
    guestRec.conversations = [];
    this.guestSessions.delete(revokedSid);
    this.recordRevokedSession(revokedSid, guestRec.expiresAt);

    return {
      ok: true,
      action: result.action,
      transferredCount: result.recordsToPersist.length,
      skippedDuplicateCount: result.skippedDuplicateCount,
      transferredConversations: result.recordsToPersist,
      revokedGuestSessionId: revokedSid,
      guestId: guestRec.guestId,
    };
  }
}

function buildDefaultPersistedAgentConfigs(nowIso: string): PersistedAgentConfigRecord[] {
  const specialists: PersistedAgentConfigRecord[] = ENTERPRISE_SPECIALIST_AGENTS.map((spec) => ({
    agentId: spec.id,
    name: spec.name,
    shortName: spec.shortName,
    category: 'specialist',
    platform: spec.platform,
    domainGroup: spec.domainGroup,
    mission: spec.mission,
    keyModules: [...spec.keyModules],
    allowedTools: [...spec.allowedTools],
    enabled: true,
    maxConcurrent: 4,
    updatedAt: nowIso,
  }));
  const autonomous: PersistedAgentConfigRecord[] = SPECIALIZED_AGENTS.map((auto) => ({
    agentId: auto.id,
    name: auto.name,
    shortName: auto.name,
    category: 'autonomous',
    platform: 'general',
    domainGroup: 'Autonomous Workflow Engine',
    mission: auto.specialty,
    keyModules: [auto.specialty],
    allowedTools: [...auto.allowedTools],
    enabled: true,
    maxConcurrent: 4,
    updatedAt: nowIso,
  }));
  return [...specialists, ...autonomous];
}

function mergeSyncedAgentConfigs(
  existing: PersistedAgentConfigRecord[],
  nowIso: string
): PersistedAgentConfigRecord[] {
  const existingMap = new Map(existing.map((c) => [c.agentId, c]));
  const defaults = buildDefaultPersistedAgentConfigs(nowIso);
  return defaults.map((def) => {
    const prev = existingMap.get(def.agentId);
    if (!prev) return def;
    return {
      ...def,
      enabled: typeof prev.enabled === 'boolean' ? prev.enabled : true,
      maxConcurrent:
        typeof prev.maxConcurrent === 'number' && prev.maxConcurrent >= 1 && prev.maxConcurrent <= 16
          ? prev.maxConcurrent
          : 4,
    };
  });
}
