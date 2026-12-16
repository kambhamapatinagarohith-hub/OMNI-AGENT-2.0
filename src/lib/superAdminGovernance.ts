import crypto from 'node:crypto';
import type { AuditLogEntry } from './autonomous.ts';
import type { EnterprisePermission, EnterpriseRole } from './securityGuard.ts';
import { ROLE_DEFINITIONS, normalizeEnterpriseRole } from './securityGuard.ts';
import type { UserSessionPreference } from './sessionManager.ts';
import type { UserThemePreference } from './themeEngine.ts';
import type { UserPersonalityPreference } from './opmie.ts';
import type { HashedRecoveryCode } from './mfa.ts';
import type { UserAccountStatus } from './userAnalytics.ts';

export const DEFAULT_SUPER_ADMIN_EMAIL = 'kambhamapatinagarohith@gmail.com';

export const SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE =
  'This email address is reserved for administrative access. Please use the Super Admin login.';

export const SUPER_ADMIN_REGISTRATION_BLOCKED_MESSAGE =
  'This email address is reserved for administrative access and cannot be registered as a normal user account.';

export type IdentityClass = 'super_admin' | 'registered_user' | 'guest';
export type AuthChannel = 'user' | 'super_admin';
export type RoleDelegationStatus = 'active' | 'revoked' | 'expired';

/**
 * Restricted administrative infrastructure permissions that can NEVER be granted
 * via custom roles or delegated user assignments. Only the permanent Super Admin
 * holds these capabilities (and only when NOT inside a temporary role context).
 */
export const RESTRICTED_ADMIN_INFRA_PERMISSIONS: ReadonlySet<EnterprisePermission> = new Set([
  'security.manage',
  'users.manage',
  'analytics.admin',
  'retention.purge',
  'delegations.manage',
  'super_admin.governance',
  'evaluation.approve_proposal',
  'knowledge.delete',
]);

/**
 * Least-privilege permissions permitted for Super Admin-authored custom roles.
 */
export const DELEGATABLE_PERMISSIONS: readonly EnterprisePermission[] = [
  'dashboard.read',
  'knowledge.read',
  'knowledge.write',
  'knowledge.confidential',
  'tasks.execute',
  'tasks.approve',
  'schedules.manage',
  'memory.write',
  'deliverables.generate',
  'evaluation.read',
  'evaluation.run',
  'connectors.read',
  'connectors.test',
  'security.read',
] as const;

export interface SuperAdminProfileInfo {
  phone?: string;
  jobTitle?: string;
  department?: string;
  organization?: string;
  address?: string;
  bio?: string;
  updatedAt?: string;
}

export interface SuperAdminMfaConfig {
  enabled: boolean;
  secret?: string;
  pendingSecret?: string;
  pendingCreatedAt?: string;
  enabledAt?: string;
  lastUsedStep?: number;
  recoveryCodeHashes?: HashedRecoveryCode[];
}

/**
 * Permanent, isolated Super Admin identity record stored in `superAdminIdentities`,
 * strictly separate from the normal registered `users` collection.
 */
export interface ProtectedSuperAdminIdentity {
  id: string;
  email: string;
  canonicalEmail: string;
  displayName: string;
  role: 'admin';
  identityClass: 'super_admin';
  status: 'active';
  emailVerified: true;
  emailVerifiedAt?: string;
  authUid?: string;
  authProvider: 'local' | 'google' | 'password';
  passwordSalt?: string;
  passwordHash?: string;
  hasLocalPassword?: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  totalSessions: number;
  themePreference?: UserThemePreference;
  personalityPreference?: UserPersonalityPreference;
  sessionPreference?: UserSessionPreference;
  profile?: SuperAdminProfileInfo;
  mfa?: SuperAdminMfaConfig;
  protectedReason: string;
  remediatedFromUserId?: string;
}

export interface SanitizedSuperAdminIdentity {
  id: string;
  email: string;
  canonicalEmail: string;
  displayName: string;
  role: 'admin';
  identityClass: 'super_admin';
  status: 'active';
  emailVerified: true;
  authUid?: string;
  authProvider: 'local' | 'google' | 'password';
  hasLocalPassword: boolean;
  mfaEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  totalSessions: number;
  protectedReason: string;
  remediatedFromUserId?: string;
}

export interface CustomRoleDefinition {
  id: string;
  name: string;
  slug: string;
  description: string;
  permissions: EnterprisePermission[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
}

export interface RoleDelegationRecord {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  role: EnterpriseRole;
  customRoleId?: string;
  customRoleName?: string;
  permissions: EnterprisePermission[];
  scope: string;
  status: RoleDelegationStatus;
  approvedBy: string;
  approvedByEmail: string;
  approvedById?: string;
  assignedAt: string;
  expiresAt?: string | null;
  revokedAt?: string;
  revokedBy?: string;
  revokeReason?: string;
  note?: string;
}

export interface ActiveRoleContext {
  identityClass: IdentityClass;
  originalRole: EnterpriseRole;
  activeRole: EnterpriseRole;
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
}

export interface SuperAdminDuplicateCandidate {
  id: string;
  email: string;
  role: EnterpriseRole;
  status: UserAccountStatus;
  createdAt: string;
  authUid?: string;
  conversationsCount: number;
  tasksCount: number;
  activeSessionsCount: number;
}

export interface SuperAdminDuplicateReport {
  checkedAt: string;
  hasDuplicates: boolean;
  protectedEmails: string[];
  duplicateUsers: SuperAdminDuplicateCandidate[];
  safeToRemediate: boolean;
  recommendation: string;
}

export interface SuperAdminRemediationRecord {
  remediatedAt: string;
  actor: string;
  backupPath: string;
  superAdminId: string;
  superAdminEmail: string;
  migratedUserIds: string[];
  reassignedConversations: number;
  reassignedTasks: number;
  upgradedSessions: number;
  summary: string;
}

export interface AuditIntegrityReport {
  verifiedAt: string;
  valid: boolean;
  totalEntries: number;
  chainedEntries: number;
  brokenEntryIds: string[];
}

export function normalizeIdentityEmail(email: string): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase().slice(0, 120);
}

/**
 * Produces a canonical comparison key that defeats case variations, whitespace,
 * and Gmail / Googlemail dot-insertion or `+tag` alias tricks.
 */
export function canonicalizeIdentityEmail(email: string): string {
  const normalized = normalizeIdentityEmail(email);
  const atIdx = normalized.indexOf('@');
  if (atIdx <= 0) return normalized;
  let local = normalized.slice(0, atIdx);
  let domain = normalized.slice(atIdx + 1);
  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }
  if (domain === 'gmail.com') {
    const plusIdx = local.indexOf('+');
    if (plusIdx > 0) {
      local = local.slice(0, plusIdx);
    }
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

/**
 * Parses authoritative configured Super Admin emails from environment variables,
 * always including the primary platform owner email.
 */
export function parseConfiguredSuperAdminEmails(
  primaryEnv?: string,
  extraCsvEnv?: string
): string[] {
  const set = new Set<string>();
  const primary = normalizeIdentityEmail(primaryEnv || DEFAULT_SUPER_ADMIN_EMAIL);
  if (primary && primary.includes('@')) {
    set.add(primary);
  }
  if (typeof extraCsvEnv === 'string' && extraCsvEnv.trim().length > 0) {
    for (const part of extraCsvEnv.split(',')) {
      const clean = normalizeIdentityEmail(part);
      if (clean && clean.includes('@')) {
        set.add(clean);
      }
    }
  }
  if (set.size === 0) {
    set.add(DEFAULT_SUPER_ADMIN_EMAIL);
  }
  return [...set];
}

/**
 * Checks whether an email (exact normalized or Gmail canonical alias) belongs to
 * the protected Super Admin identity registry.
 */
export function isProtectedSuperAdminEmail(
  email: string,
  registryEmails: Iterable<string>
): boolean {
  const clean = normalizeIdentityEmail(email);
  if (!clean || !clean.includes('@')) return false;
  const canonical = canonicalizeIdentityEmail(clean);
  for (const reg of registryEmails) {
    const regClean = normalizeIdentityEmail(reg);
    if (!regClean) continue;
    if (clean === regClean || canonical === canonicalizeIdentityEmail(regClean)) {
      return true;
    }
  }
  return false;
}

/**
 * Filters caller-supplied permissions for custom roles down strictly to the
 * least-privilege delegatable set (never allowing Super Admin infrastructure permissions).
 */
export function sanitizeDelegatablePermissions(raw: unknown): EnterprisePermission[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<EnterprisePermission>(DELEGATABLE_PERMISSIONS);
  const out = new Set<EnterprisePermission>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const perm = item.trim() as EnterprisePermission;
    if (allowed.has(perm) && !RESTRICTED_ADMIN_INFRA_PERMISSIONS.has(perm)) {
      out.add(perm);
    }
  }
  // Every custom role that grants read/write gets dashboard.read so the workspace remains navigable
  if (out.size > 0 && !out.has('dashboard.read')) {
    out.add('dashboard.read');
  }
  return [...out];
}

export function slugifyRoleName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || 'custom_role';
}

export function isDelegationCurrentlyActive(
  delegation: RoleDelegationRecord,
  nowMs = Date.now()
): boolean {
  if (delegation.status !== 'active') return false;
  if (delegation.revokedAt) return false;
  if (delegation.expiresAt) {
    const expMs = Date.parse(delegation.expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves the exact list of active effective permissions for a session,
 * strictly respecting temporary role assumption and active delegated permissions.
 */
export function resolveEffectivePermissions(params: {
  identityClass: IdentityClass;
  originalRole: EnterpriseRole;
  activeRole: EnterpriseRole;
  isAssumingRole: boolean;
  assumedPermissions?: EnterprisePermission[] | null;
  delegatedPermissions?: EnterprisePermission[] | null;
}): EnterprisePermission[] {
  if (params.identityClass === 'guest' || params.activeRole === 'guest') {
    return [...ROLE_DEFINITIONS.guest.permissions];
  }
  if (params.isAssumingRole) {
    if (Array.isArray(params.assumedPermissions) && params.assumedPermissions.length > 0) {
      return sanitizeDelegatablePermissions(params.assumedPermissions);
    }
    const safeRole =
      params.activeRole === 'admin' ? 'viewer' : normalizeEnterpriseRole(params.activeRole);
    return [...ROLE_DEFINITIONS[safeRole].permissions];
  }
  if (Array.isArray(params.delegatedPermissions) && params.delegatedPermissions.length > 0) {
    return sanitizeDelegatablePermissions(params.delegatedPermissions);
  }
  const normalized = normalizeEnterpriseRole(params.activeRole);
  // Only permanent Super Admin or unassumed admin holds full admin permissions;
  // registered non-admin users never hold super_admin.governance or delegations.manage
  if (normalized === 'admin' && params.identityClass !== 'super_admin') {
    return ROLE_DEFINITIONS.admin.permissions.filter(
      (p) => p !== 'super_admin.governance' && p !== 'delegations.manage'
    );
  }
  return [...ROLE_DEFINITIONS[normalized].permissions];
}

export function sanitizeSuperAdminIdentity(
  rec: ProtectedSuperAdminIdentity
): SanitizedSuperAdminIdentity {
  return {
    id: rec.id,
    email: rec.email,
    canonicalEmail: rec.canonicalEmail || canonicalizeIdentityEmail(rec.email),
    displayName: rec.displayName,
    role: 'admin',
    identityClass: 'super_admin',
    status: 'active',
    emailVerified: true,
    ...(rec.authUid ? { authUid: rec.authUid } : {}),
    authProvider: rec.authProvider || 'local',
    hasLocalPassword: Boolean(rec.hasLocalPassword && rec.passwordHash && rec.passwordSalt),
    mfaEnabled: Boolean(rec.mfa?.enabled && rec.mfa?.secret),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    ...(rec.lastLoginAt ? { lastLoginAt: rec.lastLoginAt } : {}),
    ...(rec.lastActiveAt ? { lastActiveAt: rec.lastActiveAt } : {}),
    totalSessions: Math.max(0, Number(rec.totalSessions) || 0),
    protectedReason: rec.protectedReason,
    ...(rec.remediatedFromUserId ? { remediatedFromUserId: rec.remediatedFromUserId } : {}),
  };
}

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

/**
 * Computes a deterministic SHA-256 tamper-evident hash linking an audit record
 * to the preceding entry's `entryHash`.
 */
export function computeAuditEntryHash(
  prevHash: string,
  entry: Pick<
    AuditLogEntry,
    | 'id'
    | 'timestamp'
    | 'actor'
    | 'originalIdentity'
    | 'originalRole'
    | 'activeRole'
    | 'isAssumedContext'
    | 'action'
    | 'category'
    | 'taskId'
    | 'resource'
    | 'outcome'
    | 'detail'
  >
): string {
  const payload = JSON.stringify({
    prevHash: prevHash || AUDIT_GENESIS_HASH,
    id: entry.id,
    timestamp: entry.timestamp,
    actor: entry.actor,
    originalIdentity: entry.originalIdentity ?? null,
    originalRole: entry.originalRole ?? null,
    activeRole: entry.activeRole ?? null,
    isAssumedContext: Boolean(entry.isAssumedContext),
    action: entry.action,
    category: entry.category,
    taskId: entry.taskId ?? null,
    resource: entry.resource ?? null,
    outcome: entry.outcome,
    detail: entry.detail,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Verifies the SHA-256 hash chain over audit entries stored newest-first.
 * Legacy unchained entries predating chain activation are tolerated gracefully,
 * while every chained entry must match both its content hash and predecessor link.
 */
export function verifyAuditHashChain(entriesNewestFirst: AuditLogEntry[]): AuditIntegrityReport {
  const verifiedAt = new Date().toISOString();
  const chronological = [...entriesNewestFirst].reverse();
  const brokenEntryIds: string[] = [];
  let chainedEntries = 0;
  let lastChainHash: string | null = null;

  for (const entry of chronological) {
    if (!entry.entryHash) continue;
    chainedEntries += 1;
    const expectedPrev = entry.prevHash || AUDIT_GENESIS_HASH;
    if (lastChainHash !== null && expectedPrev !== lastChainHash) {
      brokenEntryIds.push(entry.id);
    } else {
      const recomputed = computeAuditEntryHash(expectedPrev, entry);
      if (recomputed !== entry.entryHash) {
        brokenEntryIds.push(entry.id);
      }
    }
    lastChainHash = entry.entryHash;
  }

  return {
    verifiedAt,
    valid: brokenEntryIds.length === 0,
    totalEntries: entriesNewestFirst.length,
    chainedEntries,
    brokenEntryIds,
  };
}
