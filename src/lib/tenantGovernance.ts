import crypto from 'node:crypto';

export const DEFAULT_TENANT_ID = 'tenant_default';
export const DEFAULT_TENANT_NAME = 'Default Enterprise Workspace';
export const DEFAULT_TENANT_SLUG = 'default';

export type TenantStatus = 'active' | 'suspended' | 'archived';

export interface TenantRecord {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  plan?: 'standard' | 'enterprise';
  domain?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  maxUsers?: number;
}

export type IntegrityIssueSeverity = 'info' | 'warning' | 'critical';

export type IntegrityIssueCode =
  | 'DUPLICATE_USER_ID'
  | 'DUPLICATE_EMAIL'
  | 'DUPLICATE_AUTH_UID'
  | 'SUPER_ADMIN_IN_USER_TABLE'
  | 'INVALID_TENANT_REFERENCE'
  | 'SUSPENDED_TENANT_ACTIVE_USER'
  | 'MISSING_PROFILE_FIELDS'
  | 'PROFILE_CHECKSUM_MISMATCH'
  | 'AUTH_UID_MISMATCH'
  | 'ORPHANED_VERIFICATION_TOKEN'
  | 'SESSION_USER_MISSING'
  | 'SESSION_TENANT_MISMATCH'
  | 'SESSION_EMAIL_MISMATCH'
  | 'ORPHANED_CONVERSATION_TENANT'
  | 'ORPHANED_TASK_TENANT'
  | 'DB_WRITE_FAILURE';

export interface DatabaseIntegrityIncident {
  id: string;
  code: IntegrityIssueCode;
  severity: IntegrityIssueSeverity;
  entityType:
    | 'user'
    | 'tenant'
    | 'session'
    | 'token'
    | 'task'
    | 'conversation'
    | 'database';
  entityId: string;
  message: string;
  autoRepaired: boolean;
  repairAction?: string;
  detectedAt: string;
}

export interface ProactiveIntegrityReport {
  scannedAt: string;
  healthy: boolean;
  checkedCounts: {
    tenants: number;
    users: number;
    sessions: number;
    verificationTokens: number;
    tasks: number;
    conversations: number;
  };
  issuesFound: DatabaseIntegrityIncident[];
  autoRepairedCount: number;
  unresolvedCriticalCount: number;
}

export function normalizeTenantId(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || DEFAULT_TENANT_ID;
}

export function slugifyTenantName(raw: string): string {
  const slug = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || DEFAULT_TENANT_SLUG;
}

export function createDefaultTenantRecord(nowIso = new Date().toISOString()): TenantRecord {
  return {
    id: DEFAULT_TENANT_ID,
    slug: DEFAULT_TENANT_SLUG,
    name: DEFAULT_TENANT_NAME,
    status: 'active',
    plan: 'enterprise',
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: 'system_bootstrap',
  };
}

export interface TenantActorContext {
  tenantId?: string | null;
  identityClass?: string | null;
  isAssumingRole?: boolean;
}

export function isCrossTenantSuperAdmin(
  actor: TenantActorContext | null | undefined
): boolean {
  if (!actor) return false;
  return actor.identityClass === 'super_admin' && actor.isAssumingRole !== true;
}

export function canAccessTenantResource(
  actor: TenantActorContext | null | undefined,
  resourceTenantId?: string | null
): boolean {
  if (!actor) return false;
  if (isCrossTenantSuperAdmin(actor)) return true;
  return normalizeTenantId(actor.tenantId) === normalizeTenantId(resourceTenantId);
}

export interface ProfileChecksumInput {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  tenantId?: string;
  role?: string;
  authUid?: string;
  organization?: string;
  jobTitle?: string;
  department?: string;
  phone?: string;
  profileRevision?: number;
}

export function computeProfileChecksum(profile: ProfileChecksumInput): string {
  const canonical = JSON.stringify([
    profile.id,
    profile.email.trim().toLowerCase(),
    profile.displayName.trim(),
    profile.createdAt,
    normalizeTenantId(profile.tenantId),
    profile.role ?? '',
    profile.authUid ?? '',
    profile.organization ?? '',
    profile.jobTitle ?? '',
    profile.department ?? '',
    profile.phone ?? '',
    profile.profileRevision ?? 1,
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

export function validateImmutableProfileFields(
  existing: {
    id: string;
    email: string;
    createdAt: string;
    tenantId?: string;
  },
  attemptedUpdate: {
    id?: string;
    email?: string;
    createdAt?: string;
    tenantId?: string;
  }
): string[] {
  const violations: string[] = [];
  if (attemptedUpdate.id !== undefined && attemptedUpdate.id !== existing.id) {
    violations.push('id');
  }
  if (
    attemptedUpdate.email !== undefined &&
    attemptedUpdate.email.trim().toLowerCase() !== existing.email.trim().toLowerCase()
  ) {
    violations.push('email');
  }
  if (
    attemptedUpdate.createdAt !== undefined &&
    attemptedUpdate.createdAt !== existing.createdAt
  ) {
    violations.push('createdAt');
  }
  if (
    attemptedUpdate.tenantId !== undefined &&
    normalizeTenantId(attemptedUpdate.tenantId) !== normalizeTenantId(existing.tenantId)
  ) {
    violations.push('tenantId');
  }
  return violations;
}

export interface IntegrityScanSnapshot {
  superAdminEmail: string;
  superAdminId?: string;
  tenants: TenantRecord[];
  users: Array<{
    id: string;
    email: string;
    displayName: string;
    role: string;
    status: string;
    createdAt: string;
    tenantId?: string;
    authUid?: string;
    organization?: string;
    jobTitle?: string;
    department?: string;
    phone?: string;
    profileRevision?: number;
    profileChecksum?: string;
  }>;
  verificationTokens: Array<{
    tokenHash: string;
    userId: string;
    email: string;
  }>;
  activeSessions: Array<{
    sessionId: string;
    userId: string;
    email: string;
    tenantId?: string;
    identityClass?: string;
  }>;
  tasks: Array<{
    id: string;
    tenantId?: string;
    ownerEmail?: string;
  }>;
  conversations: Array<{
    id: string;
    tenantId?: string;
    ownerEmail: string;
  }>;
}

export function scanDatabaseIntegrity(
  snapshot: IntegrityScanSnapshot,
  opts?: { nowIso?: string }
): ProactiveIntegrityReport {
  const scannedAt = opts?.nowIso ?? new Date().toISOString();
  const issues: DatabaseIntegrityIncident[] = [];
  const makeIncidentId = () => `inc_${crypto.randomBytes(6).toString('hex')}`;

  const tenantMap = new Map<string, TenantRecord>();
  for (const t of snapshot.tenants) {
    tenantMap.set(t.id, t);
  }

  const seenUserIds = new Set<string>();
  const seenEmails = new Set<string>();
  const seenAuthUids = new Set<string>();
  const userById = new Map<string, IntegrityScanSnapshot['users'][number]>();
  const userByEmail = new Map<string, IntegrityScanSnapshot['users'][number]>();

  const normalizedSuperEmail = snapshot.superAdminEmail.trim().toLowerCase();

  for (const user of snapshot.users) {
    const emailNorm = user.email.trim().toLowerCase();

    if (emailNorm === normalizedSuperEmail) {
      issues.push({
        id: makeIncidentId(),
        code: 'SUPER_ADMIN_IN_USER_TABLE',
        severity: 'critical',
        entityType: 'user',
        entityId: user.id,
        message: `Super Admin email (${emailNorm}) detected inside standard users table.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }

    if (seenUserIds.has(user.id)) {
      issues.push({
        id: makeIncidentId(),
        code: 'DUPLICATE_USER_ID',
        severity: 'critical',
        entityType: 'user',
        entityId: user.id,
        message: `Duplicate immutable User ID detected: ${user.id}.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    } else {
      seenUserIds.add(user.id);
      userById.set(user.id, user);
    }

    if (seenEmails.has(emailNorm)) {
      issues.push({
        id: makeIncidentId(),
        code: 'DUPLICATE_EMAIL',
        severity: 'critical',
        entityType: 'user',
        entityId: user.id,
        message: `Duplicate account email detected in users table: ${emailNorm}.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    } else {
      seenEmails.add(emailNorm);
      userByEmail.set(emailNorm, user);
    }

    if (user.authUid) {
      if (seenAuthUids.has(user.authUid)) {
        issues.push({
          id: makeIncidentId(),
          code: 'DUPLICATE_AUTH_UID',
          severity: 'critical',
          entityType: 'user',
          entityId: user.id,
          message: `Duplicate authentication UID (${user.authUid}) shared across accounts.`,
          autoRepaired: false,
          detectedAt: scannedAt,
        });
      } else {
        seenAuthUids.add(user.authUid);
      }
    }

    if (!user.displayName?.trim() || !user.createdAt?.trim()) {
      issues.push({
        id: makeIncidentId(),
        code: 'MISSING_PROFILE_FIELDS',
        severity: 'warning',
        entityType: 'user',
        entityId: user.id,
        message: `Account ${user.id} (${emailNorm}) is missing required profile metadata.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }

    const effectiveTenantId = user.tenantId?.trim();
    const tenant = effectiveTenantId ? tenantMap.get(effectiveTenantId) : undefined;
    if (!effectiveTenantId || !tenant) {
      issues.push({
        id: makeIncidentId(),
        code: 'INVALID_TENANT_REFERENCE',
        severity: 'critical',
        entityType: 'user',
        entityId: user.id,
        message: `Account ${user.id} (${emailNorm}) references unknown tenant "${effectiveTenantId || '(empty)'}".`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    } else if (tenant.status !== 'active' && user.status === 'active') {
      issues.push({
        id: makeIncidentId(),
        code: 'SUSPENDED_TENANT_ACTIVE_USER',
        severity: 'warning',
        entityType: 'user',
        entityId: user.id,
        message: `Active user ${user.id} belongs to non-active tenant "${tenant.id}" (${tenant.status}).`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }

    if (user.profileChecksum) {
      const expected = computeProfileChecksum(user);
      if (user.profileChecksum !== expected) {
        issues.push({
          id: makeIncidentId(),
          code: 'PROFILE_CHECKSUM_MISMATCH',
          severity: 'warning',
          entityType: 'user',
          entityId: user.id,
          message: `Profile checksum mismatch detected for account ${user.id} (${emailNorm}).`,
          autoRepaired: false,
          detectedAt: scannedAt,
        });
      }
    }
  }

  for (const token of snapshot.verificationTokens) {
    if (!userById.has(token.userId)) {
      issues.push({
        id: makeIncidentId(),
        code: 'ORPHANED_VERIFICATION_TOKEN',
        severity: 'warning',
        entityType: 'token',
        entityId: token.tokenHash.slice(0, 12),
        message: `Verification token references non-existent user ${token.userId}.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }
  }

  for (const sess of snapshot.activeSessions) {
    const sessEmail = sess.email.trim().toLowerCase();
    const isSuperSess =
      sess.identityClass === 'super_admin' ||
      (snapshot.superAdminId && sess.userId === snapshot.superAdminId) ||
      sessEmail === normalizedSuperEmail;
    if (isSuperSess) {
      const sessTid = sess.tenantId ? normalizeTenantId(sess.tenantId) : DEFAULT_TENANT_ID;
      if (!tenantMap.has(sessTid)) {
        issues.push({
          id: makeIncidentId(),
          code: 'SESSION_TENANT_MISMATCH',
          severity: 'critical',
          entityType: 'session',
          entityId: sess.sessionId,
          message: `Super Admin session ${sess.sessionId} references missing tenant "${sessTid}".`,
          autoRepaired: false,
          detectedAt: scannedAt,
        });
      }
      continue;
    }

    const matchedUser = userById.get(sess.userId);
    if (!matchedUser) {
      issues.push({
        id: makeIncidentId(),
        code: 'SESSION_USER_MISSING',
        severity: 'critical',
        entityType: 'session',
        entityId: sess.sessionId,
        message: `Active session ${sess.sessionId} points to missing user ${sess.userId}.`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
      continue;
    }

    if (matchedUser.email.trim().toLowerCase() !== sessEmail) {
      issues.push({
        id: makeIncidentId(),
        code: 'SESSION_EMAIL_MISMATCH',
        severity: 'critical',
        entityType: 'session',
        entityId: sess.sessionId,
        message: `Session ${sess.sessionId} email (${sessEmail}) mismatches database email (${matchedUser.email}).`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }

    if (
      sess.tenantId &&
      matchedUser.tenantId &&
      normalizeTenantId(sess.tenantId) !== normalizeTenantId(matchedUser.tenantId)
    ) {
      issues.push({
        id: makeIncidentId(),
        code: 'SESSION_TENANT_MISMATCH',
        severity: 'critical',
        entityType: 'session',
        entityId: sess.sessionId,
        message: `Session ${sess.sessionId} tenant (${sess.tenantId}) mismatches account tenant (${matchedUser.tenantId}).`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }
  }

  for (const task of snapshot.tasks) {
    if (task.tenantId && !tenantMap.has(task.tenantId)) {
      issues.push({
        id: makeIncidentId(),
        code: 'ORPHANED_TASK_TENANT',
        severity: 'warning',
        entityType: 'task',
        entityId: task.id,
        message: `Autonomous task ${task.id} references unknown tenant "${task.tenantId}".`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }
  }

  for (const conv of snapshot.conversations) {
    if (conv.tenantId && !tenantMap.has(conv.tenantId)) {
      issues.push({
        id: makeIncidentId(),
        code: 'ORPHANED_CONVERSATION_TENANT',
        severity: 'warning',
        entityType: 'conversation',
        entityId: conv.id,
        message: `Conversation ${conv.id} references unknown tenant "${conv.tenantId}".`,
        autoRepaired: false,
        detectedAt: scannedAt,
      });
    }
  }

  const unresolvedCriticalCount = issues.filter(
    (i) => i.severity === 'critical' && !i.autoRepaired
  ).length;

  return {
    scannedAt,
    healthy: issues.length === 0,
    checkedCounts: {
      tenants: snapshot.tenants.length,
      users: snapshot.users.length,
      sessions: snapshot.activeSessions.length,
      verificationTokens: snapshot.verificationTokens.length,
      tasks: snapshot.tasks.length,
      conversations: snapshot.conversations.length,
    },
    issuesFound: issues,
    autoRepairedCount: issues.filter((i) => i.autoRepaired).length,
    unresolvedCriticalCount,
  };
}
