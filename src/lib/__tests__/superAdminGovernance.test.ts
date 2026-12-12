import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { hasEffectivePermission } from '../securityGuard.ts';
import {
  DEFAULT_SUPER_ADMIN_EMAIL,
  RESTRICTED_ADMIN_INFRA_PERMISSIONS,
  SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE,
  canonicalizeIdentityEmail,
  sanitizeDelegatablePermissions,
} from '../superAdminGovernance.ts';

function makeTempDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `omni-gov-${label}-`));
}

test('Canonical Gmail email matching blocks dot-insertion, +tag, case, and googlemail.com variants', () => {
  const variants = [
    DEFAULT_SUPER_ADMIN_EMAIL,
    'KambhamapatiNagaRohith@gmail.com',
    'k.a.m.b.h.a.m.a.p.a.t.i.n.a.g.a.r.o.h.i.t.h@gmail.com',
    'kambhamapatinagarohith+alias123@gmail.com',
    'kambhamapati.nagarohith+test@googlemail.com',
  ];
  const expected = canonicalizeIdentityEmail(DEFAULT_SUPER_ADMIN_EMAIL);
  for (const v of variants) {
    assert.equal(canonicalizeIdentityEmail(v), expected, `Failed canonicalization for ${v}`);
  }

  const dir = makeTempDir('alias-block');
  try {
    const store = new ServerWorkspaceStore(dir);
    for (const alias of variants) {
      assert.throws(
        () =>
          store.registerPublicUser({
            fullName: 'Duplicate Attempt',
            email: alias,
            password: 'StrongPassword#2026!',
            privacyConsent: true,
          }),
        (err: Error & { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'SUPER_ADMIN_EMAIL_RESERVED'
      );
      assert.throws(
        () =>
          store.registerOperator({
            email: alias,
            password: 'StrongPassword#2026!',
            role: 'operator',
          }),
        (err: Error & { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'SUPER_ADMIN_EMAIL_RESERVED'
      );
    }
    assert.equal(store.listUsers().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Verification, resend, password recovery, and reset endpoints reject reserved Super Admin email', () => {
  const dir = makeTempDir('recovery-block');
  try {
    const store = new ServerWorkspaceStore(dir);
    assert.throws(
      () => store.verifyUserEmail({ email: DEFAULT_SUPER_ADMIN_EMAIL, code: '123456' }),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );
    assert.throws(
      () => store.resendVerificationCode('kambhamapati.nagarohith+x@gmail.com'),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );
    const resetReq = store.requestPasswordReset(DEFAULT_SUPER_ADMIN_EMAIL);
    assert.equal(resetReq.found, false);
    assert.throws(
      () =>
        store.resetPasswordWithCode({
          email: DEFAULT_SUPER_ADMIN_EMAIL,
          code: '123456',
          newPassword: 'AnotherStrongPassword#99!',
        }),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );
    assert.equal(store.listUsers().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Standard login redirects Super Admin with exact message and never creates a user row; dedicated gateway authenticates Super Admin only', () => {
  const dir = makeTempDir('login-separation');
  const prevPass = process.env.OMNIAGENT_OPERATOR_PASSCODE;
  process.env.OMNIAGENT_OPERATOR_PASSCODE = 'SuperSecret_TestPass_2026!';
  try {
    const store = new ServerWorkspaceStore(dir);
    const blocked = store.authenticateOperatorWithReason({
      email: 'kambhamapati.nagarohith+admin@gmail.com',
      password: 'SuperSecret_TestPass_2026!',
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.code, 'SUPER_ADMIN_LOGIN_REQUIRED');
      assert.equal(blocked.redirectTo, 'super_admin_login');
      assert.equal(blocked.message, SUPER_ADMIN_LOGIN_REDIRECT_MESSAGE);
    }
    assert.equal(store.listUsers().length, 0);

    // Non-Super-Admin rejected on dedicated gateway
    const nonAdmin = store.authenticateSuperAdmin({
      email: 'regular.user@example.com',
      password: 'SuperSecret_TestPass_2026!',
    });
    assert.equal(nonAdmin.ok, false);
    if (!nonAdmin.ok) assert.equal(nonAdmin.code, 'NOT_SUPER_ADMIN');

    // Authorized Super Admin succeeds into isolated superAdminIdentities
    const ok = store.authenticateSuperAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'SuperSecret_TestPass_2026!',
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.ok(ok.user.id.startsWith('adm_'));
      assert.equal(ok.user.identityClass, 'super_admin');
      assert.equal(ok.user.originalRole, 'admin');
      assert.equal(ok.user.role, 'admin');
    }
    assert.equal(store.listUsers().length, 0);
    assert.equal(store.listSuperAdminIdentities().length, 1);

    // Wrong password rejected with INVALID_CREDENTIALS
    const badPw = store.authenticateSuperAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'WrongPassword123!',
    });
    assert.equal(badPw.ok, false);
    if (!badPw.ok) assert.equal(badPw.code, 'INVALID_CREDENTIALS');
  } finally {
    if (prevPass === undefined) delete process.env.OMNIAGENT_OPERATOR_PASSCODE;
    else process.env.OMNIAGENT_OPERATOR_PASSCODE = prevPass;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Firebase sync blocks Super Admin on register/login, isolates on super_admin_login, and enforces 1:1 authUid across both tables', () => {
  const dir = makeTempDir('firebase-isolation');
  try {
    const store = new ServerWorkspaceStore(dir);
    assert.throws(
      () =>
        store.syncFirebaseIdentity({
          authUid: 'uid_sa_01',
          email: DEFAULT_SUPER_ADMIN_EMAIL,
          emailVerified: true,
          intent: 'register',
        }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'SUPER_ADMIN_EMAIL_RESERVED'
    );
    assert.throws(
      () =>
        store.syncFirebaseIdentity({
          authUid: 'uid_sa_01',
          email: DEFAULT_SUPER_ADMIN_EMAIL,
          emailVerified: true,
          intent: 'login',
        }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'SUPER_ADMIN_LOGIN_REQUIRED'
    );

    const synced = store.syncFirebaseIdentity({
      authUid: 'uid_sa_01',
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      displayName: 'K. Naga Rohith',
      emailVerified: true,
      intent: 'super_admin_login',
      channel: 'super_admin',
    });
    assert.equal(synced.identityClass, 'super_admin');
    assert.ok(synced.user.id.startsWith('adm_'));
    assert.equal(store.listUsers().length, 0);

    // Different normal email cannot reuse Super Admin's authUid
    assert.throws(
      () =>
        store.syncFirebaseIdentity({
          authUid: 'uid_sa_01',
          email: 'attacker@example.com',
          emailVerified: true,
          intent: 'register',
        }),
      (err: Error & { statusCode?: number }) => err.statusCode === 409 || err.statusCode === 403
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Super Admin cannot be demoted, suspended, or deleted via user management APIs, and logout preserves identity', () => {
  const dir = makeTempDir('immutability');
  try {
    const store = new ServerWorkspaceStore(dir);
    const admin = store.setupInitialAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'OwnerPassword#2026!',
      displayName: 'K. Naga Rohith',
      privacyConsent: true,
    });
    assert.ok(admin.id.startsWith('adm_'));
    assert.equal(store.listUsers().length, 0);

    assert.throws(
      () => store.updateUserRole(admin.id, 'viewer'),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );
    assert.throws(
      () => store.updateUserStatus(admin.id, 'suspended'),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );
    assert.throws(
      () => store.deleteUserAccount({ email: DEFAULT_SUPER_ADMIN_EMAIL }),
      (err: Error & { statusCode?: number }) => err.statusCode === 403
    );

    // Issue session, assume viewer, then logout -> Super Admin identity stays intact & zero normal users created
    const issued = store.issueSessionToken({ ...admin });
    store.assumeTemporaryRole({ sessionId: issued.sessionId, targetRole: 'viewer' });
    store.revokeSessionToken(issued.token);

    assert.equal(store.verifySessionToken(issued.token).valid, false);
    assert.equal(store.listUsers().length, 0);
    const stillAdmin = store.getSuperAdminIdentity(DEFAULT_SUPER_ADMIN_EMAIL);
    assert.ok(stillAdmin);
    assert.equal(stillAdmin?.role, 'admin');
    assert.equal(stillAdmin?.identityClass, 'super_admin');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Temporary role assumption strictly narrows effectivePermissions; restore validates live session & rejects expired/non-admin', () => {
  const dir = makeTempDir('role-context');
  try {
    const store = new ServerWorkspaceStore(dir);
    const admin = store.setupInitialAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'OwnerPassword#2026!',
      privacyConsent: true,
    });
    const issued = store.issueSessionToken({ ...admin, requestedPreset: '1h' });

    // Before assumption: full admin perms
    const vFull = store.verifySessionToken(issued.token);
    assert.equal(vFull.valid, true);
    assert.equal(vFull.isAssumingRole, false);
    assert.equal(hasEffectivePermission(vFull, 'super_admin.governance'), true);
    assert.equal(hasEffectivePermission(vFull, 'users.manage'), true);
    assert.equal(hasEffectivePermission(vFull, 'delegations.manage'), true);

    // Assume viewer -> restricted perms enforced
    const viewerCtx = store.assumeTemporaryRole({
      sessionId: issued.sessionId,
      targetRole: 'viewer',
      scope: 'audit:preview',
    });
    const vViewer = store.verifySessionToken(viewerCtx.token);
    assert.equal(vViewer.valid, true);
    assert.equal(vViewer.role, 'viewer');
    assert.equal(vViewer.identityClass, 'super_admin');
    assert.equal(vViewer.originalRole, 'admin');
    assert.equal(vViewer.isAssumingRole, true);
    assert.equal(vViewer.assumedScope, 'audit:preview');
    assert.equal(hasEffectivePermission(vViewer, 'dashboard.read'), true);
    assert.equal(hasEffectivePermission(vViewer, 'users.manage'), false);
    assert.equal(hasEffectivePermission(vViewer, 'security.manage'), false);
    assert.equal(hasEffectivePermission(vViewer, 'delegations.manage'), false);
    assert.equal(hasEffectivePermission(vViewer, 'super_admin.governance'), false);

    // Assume editor -> editor permissions allowed, admin permissions blocked
    const editorCtx = store.assumeTemporaryRole({
      sessionId: issued.sessionId,
      targetRole: 'editor',
    });
    const vEditor = store.verifySessionToken(editorCtx.token);
    assert.equal(vEditor.role, 'editor');
    assert.equal(hasEffectivePermission(vEditor, 'knowledge.write'), true);
    assert.equal(hasEffectivePermission(vEditor, 'users.manage'), false);

    // Refresh preserves assumed role while session is active
    const refreshed = store.refreshSessionWithToken({ refreshToken: issued.refreshToken });
    assert.equal(refreshed.ok, true);
    if (refreshed.ok) {
      assert.equal(refreshed.isAssumingRole, true);
      assert.equal(refreshed.role, 'editor');
      assert.equal(refreshed.originalRole, 'admin');
    }

    // Restore works while live session is valid
    const restored = store.restoreSuperAdminRole({ sessionId: issued.sessionId });
    const vRestored = store.verifySessionToken(restored.token);
    assert.equal(vRestored.valid, true);
    assert.equal(vRestored.role, 'admin');
    assert.equal(vRestored.isAssumingRole, false);
    assert.equal(hasEffectivePermission(vRestored, 'super_admin.governance'), true);

    // Restore rejects expired session with 401 SESSION_EXPIRED (never trusts client state)
    const futureMs = Date.parse(issued.sessionExpiresAt) + 60_000;
    assert.throws(
      () => store.restoreSuperAdminRole({ sessionId: issued.sessionId, nowMs: futureMs }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 401 && err.code === 'SESSION_EXPIRED'
    );

    // Normal registered user cannot call assume or restore (403 SUPER_ADMIN_ONLY)
    const regUser = store.registerOperator({
      email: 'member@example.com',
      password: 'UserPassword#2026!',
      role: 'operator',
    });
    const userSess = store.issueSessionToken({ ...regUser });
    assert.throws(
      () => store.assumeTemporaryRole({ sessionId: userSess.sessionId, targetRole: 'viewer' }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'SUPER_ADMIN_ONLY'
    );
    assert.throws(
      () => store.restoreSuperAdminRole({ sessionId: userSess.sessionId }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'SUPER_ADMIN_ONLY'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Custom roles strip restricted Super Admin permissions; delegations require verified active users, forbid admin, auto-expire, and revoke live', () => {
  const dir = makeTempDir('delegations');
  try {
    const store = new ServerWorkspaceStore(dir);
    const admin = store.setupInitialAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'OwnerPassword#2026!',
      privacyConsent: true,
    });

    // Sanitizer strips every restricted admin infra permission
    const mixed = ['dashboard.read', 'knowledge.read', ...RESTRICTED_ADMIN_INFRA_PERMISSIONS];
    const clean = sanitizeDelegatablePermissions(mixed);
    assert.deepEqual(clean.sort(), ['dashboard.read', 'knowledge.read']);

    const customRole = store.createCustomRole({
      name: 'Knowledge Reviewer',
      description: 'Read-only knowledge review',
      permissions: ['dashboard.read', 'knowledge.read', 'users.manage', 'super_admin.governance'],
      actorEmail: admin.email,
    });
    assert.equal(customRole.permissions.includes('users.manage'), false);
    assert.equal(customRole.permissions.includes('super_admin.governance'), false);
    assert.equal(customRole.permissions.includes('knowledge.read'), true);

    // Unverified user blocked from receiving delegation
    const pending = store.registerPublicUser({
      fullName: 'Pending Person',
      email: 'pending@example.com',
      password: 'PendingPassword#2026!',
      privacyConsent: true,
    });
    assert.throws(
      () =>
        store.grantRoleDelegation({
          userId: pending.user.id,
          role: 'editor',
          scope: 'docs:review',
          approvedByEmail: admin.email,
        }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'USER_NOT_VERIFIED'
    );

    // Verified active user created & signed in as viewer
    const verified = store.registerOperator({
      email: 'verified.collab@example.com',
      password: 'CollabPassword#2026!',
      role: 'viewer',
    });
    const collabSess = store.issueSessionToken({ ...verified });
    assert.equal(hasEffectivePermission(store.verifySessionToken(collabSess.token), 'knowledge.write'), false);

    // Admin delegation is permanently forbidden
    assert.throws(
      () =>
        store.grantRoleDelegation({
          userId: verified.id,
          role: 'admin',
          scope: 'global',
          approvedByEmail: admin.email,
        }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'ADMIN_DELEGATION_FORBIDDEN'
    );

    // Grant editor delegation -> live active session updates immediately
    const del = store.grantRoleDelegation({
      userId: verified.id,
      role: 'editor',
      scope: 'project:alpha',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      approvedByEmail: admin.email,
    });
    const liveGranted = store.verifySessionToken(collabSess.token);
    assert.equal(liveGranted.role, 'editor');
    assert.equal(liveGranted.activeDelegationId, del.id);
    assert.equal(hasEffectivePermission(liveGranted, 'knowledge.write'), true);
    assert.equal(hasEffectivePermission(liveGranted, 'users.manage'), false);

    // Instant revocation reverts live session back to base viewer role immediately
    store.revokeRoleDelegation({
      delegationId: del.id,
      revokedByEmail: admin.email,
      reason: 'Task completed',
    });
    const liveRevoked = store.verifySessionToken(collabSess.token);
    assert.equal(liveRevoked.role, 'viewer');
    assert.equal(liveRevoked.activeDelegationId, null);
    assert.equal(hasEffectivePermission(liveRevoked, 'knowledge.write'), false);

    // Expiry check marks expired delegations automatically
    const shortDel = store.grantRoleDelegation({
      userId: verified.id,
      role: 'operator',
      customRoleId: customRole.id,
      scope: 'docs:audit',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      approvedByEmail: admin.email,
    });
    const futureList = store.listRoleDelegations({ nowMs: Date.now() + 120_000 });
    const expiredItem = futureList.find((d) => d.id === shortDel.id);
    assert.equal(expiredItem?.status, 'expired');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Duplicate Super Admin remediation creates 0600 backup, migrates identity to adm_..., preserves normal users, and tamper-evident audit hash chain catches edits', () => {
  const dir = makeTempDir('remediation');
  try {
    const store = new ServerWorkspaceStore(dir);
    // Legitimate registered user (mirrors live nagarohith955@gmail.com)
    const pendingLegit = store.registerPublicUser({
      fullName: 'Legit User',
      email: 'nagarohith955@gmail.com',
      password: 'LegitPassword#2026!',
      privacyConsent: true,
    });
    const legit = store.verifyUserEmail({
      email: 'nagarohith955@gmail.com',
      code: pendingLegit.verificationCode,
    });

    // Inject legacy duplicate demoted Super Admin row on disk
    const statePath = path.join(dir, 'workspace-state.json');
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8')) as {
      users: Array<Record<string, unknown>>;
      auditLogs: Array<Record<string, unknown>>;
    };
    raw.users.push({
      id: 'usr_legacy_dup_001',
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      displayName: 'K. Naga Rohith',
      role: 'viewer',
      status: 'active',
      emailVerified: true,
      passwordSalt: '00'.repeat(16),
      passwordHash: '11'.repeat(32),
      createdAt: new Date().toISOString(),
    });
    fs.writeFileSync(statePath, JSON.stringify(raw, null, 2), 'utf8');

    const loaded = new ServerWorkspaceStore(dir);
    const reportBefore = loaded.inspectSuperAdminDuplicates();
    assert.equal(reportBefore.hasDuplicates, true);
    assert.equal(reportBefore.duplicateUsers.length, 1);
    assert.equal(loaded.runIdentityConsistencyCheck().issues.some((i) => i.code === 'SUPER_ADMIN_IN_USER_TABLE'), true);

    const rem = loaded.remediateSuperAdminDuplicates({
      actor: 'test_remediation',
      createBackup: true,
    });
    assert.equal(rem.remediated, true);
    assert.ok(rem.record);
    assert.equal(fs.existsSync(rem.record!.backupPath), true);
    assert.equal(fs.statSync(rem.record!.backupPath).mode & 0o777, 0o600);
    assert.equal(rem.reportAfter.hasDuplicates, false);

    // Legitimate user preserved untouched; Super Admin isolated as adm_...
    const usersAfter = loaded.listUsers();
    assert.equal(usersAfter.length, 1);
    assert.equal(usersAfter[0].id, legit.id);
    assert.equal(usersAfter[0].email, 'nagarohith955@gmail.com');
    assert.equal(usersAfter[0].role, 'operator');

    const sa = loaded.getSuperAdminIdentity(DEFAULT_SUPER_ADMIN_EMAIL);
    assert.ok(sa?.id.startsWith('adm_'));
    assert.equal(sa?.role, 'admin');

    // Audit hash chain is valid before tampering
    const integrityOk = loaded.verifyAuditLogIntegrity();
    assert.equal(integrityOk.valid, true);
    assert.ok(integrityOk.chainedEntries >= 1);

    // Tamper with a chained audit entry on disk -> integrity check catches it
    const tamperedRaw = JSON.parse(fs.readFileSync(statePath, 'utf8')) as {
      auditLogs: Array<{ id: string; detail: string; entryHash?: string }>;
    };
    const chainedIdx = tamperedRaw.auditLogs.findIndex((e) => Boolean(e.entryHash));
    assert.ok(chainedIdx >= 0);
    tamperedRaw.auditLogs[chainedIdx].detail = 'TAMPERED AUDIT DETAIL';
    fs.writeFileSync(statePath, JSON.stringify(tamperedRaw, null, 2), 'utf8');

    const tamperedStore = new ServerWorkspaceStore(dir);
    const integrityFail = tamperedStore.verifyAuditLogIntegrity();
    assert.equal(integrityFail.valid, false);
    assert.ok(integrityFail.brokenEntryIds.includes(tamperedRaw.auditLogs[chainedIdx].id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
