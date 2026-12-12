import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { AutonomousOrchestrator } from '../autonomousRunner.ts';
import {
  DEFAULT_TENANT_ID,
  canAccessTenantResource,
  isCrossTenantSuperAdmin,
  validateImmutableProfileFields,
} from '../tenantGovernance.ts';
import { DEFAULT_SUPER_ADMIN_EMAIL } from '../superAdminGovernance.ts';

function makeTempDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `omni-mt-${label}-`));
}

test('10+ concurrent account registrations create unique User IDs, independent verified profiles, and survive restart', async () => {
  const dir = makeTempDir('10-concurrent');
  const prevSecret = process.env.OMNIAGENT_SESSION_SECRET;
  process.env.OMNIAGENT_SESSION_SECRET = 'test-persistent-session-secret-2026';
  try {
    const store1 = new ServerWorkspaceStore(dir);
    const tenantAlpha = store1.createTenant({
      name: 'Alpha Logistics',
      slug: 'alpha-logistics',
      plan: 'enterprise',
      actor: DEFAULT_SUPER_ADMIN_EMAIL,
    });
    const tenantBeta = store1.createTenant({
      name: 'Beta Financial',
      slug: 'beta-financial',
      plan: 'enterprise',
      actor: DEFAULT_SUPER_ADMIN_EMAIL,
    });

    // Register 10 accounts concurrently across tenants
    const indices = Array.from({ length: 10 }, (_, i) => i + 1);
    const signups = await Promise.all(
      indices.map((idx) =>
        Promise.resolve().then(() =>
          store1.registerPublicUser({
            fullName: `Enterprise User ${idx}`,
            email: `user${idx}.enterprise@example.com`,
            password: `StrongPass_${idx}_#2026`,
            privacyConsent: true,
            idempotencyKey: `idem_concurrent_${idx}`,
            tenantId: idx <= 5 ? tenantAlpha.id : tenantBeta.id,
          })
        )
      )
    );

    const userIds = new Set(signups.map((s) => s.user.id));
    assert.equal(userIds.size, 10, 'All 10 accounts must have strictly unique immutable User IDs');

    // Verify all 10 emails & update each profile concurrently
    const verifiedUsers = signups.map((s) =>
      store1.verifyUserEmail({ email: s.user.email, code: s.verificationCode })
    );
    assert.equal(verifiedUsers.length, 10);

    const updatedProfiles = await Promise.all(
      verifiedUsers.map((u, i) =>
        Promise.resolve().then(() =>
          store1.updateUserProfile(u.email, {
            jobTitle: `Specialist Role #${i + 1}`,
            organization: i < 5 ? 'Alpha Logistics' : 'Beta Financial',
            department: i < 5 ? 'Operations' : 'Treasury',
          })
        )
      )
    );
    assert.equal(updatedProfiles.length, 10);

    // Immutable field guard rejects attempted ID / email / createdAt / tenantId overwrite
    const firstUser = store1.getUserByEmail('user1.enterprise@example.com')!;
    assert.equal(firstUser.tenantId, tenantAlpha.id);
    const immutCheck = validateImmutableProfileFields(
      {
        id: firstUser.id,
        email: firstUser.email,
        createdAt: firstUser.createdAt,
        tenantId: firstUser.tenantId,
      },
      {
        id: 'usr_hijack',
        email: 'other@example.com',
        createdAt: '2020-01-01T00:00:00.000Z',
        tenantId: tenantBeta.id,
      }
    );
    assert.equal(immutCheck.includes('id'), true);
    assert.equal(immutCheck.includes('email'), true);
    assert.equal(immutCheck.includes('createdAt'), true);
    assert.equal(immutCheck.includes('tenantId'), true);
    assert.ok(immutCheck.length >= 4);

    // Issue sessions & save conversations for distinct accounts
    const session1 = store1.issueSessionToken({
      ...verifiedUsers[0],
      deviceLabel: 'Chrome Desktop',
    });
    const session6 = store1.issueSessionToken({
      ...verifiedUsers[5],
      deviceLabel: 'Firefox Laptop',
    });
    assert.equal(session1.tenantId, tenantAlpha.id);
    assert.equal(session6.tenantId, tenantBeta.id);

    const conv1 = store1.upsertConversationForUser({
      id: 'conv_alpha_1',
      ownerEmail: verifiedUsers[0].email,
      ownerId: verifiedUsers[0].id,
      tenantId: tenantAlpha.id,
      raw: {
        title: 'Alpha Private Thread',
        messages: [{ id: 'm1', role: 'user', text: 'Analyze Alpha Q4 ledger', createdAt: new Date().toISOString() }],
      },
    });
    assert.equal('error' in conv1, false);

    // Full restart: new ServerWorkspaceStore loading from same disk directory
    const store2 = new ServerWorkspaceStore(dir);
    assert.equal(store2.listUsers().length, 10);
    assert.equal(store2.listUsers({ tenantId: tenantAlpha.id }).length, 5);
    assert.equal(store2.listUsers({ tenantId: tenantBeta.id }).length, 5);

    const reloadedProfile1 = store2.getUserProfile('user1.enterprise@example.com')!;
    const reloadedProfile6 = store2.getUserProfile('user6.enterprise@example.com')!;
    assert.equal(reloadedProfile1.jobTitle, 'Specialist Role #1');
    assert.equal(reloadedProfile1.tenantId, tenantAlpha.id);
    assert.equal(reloadedProfile6.jobTitle, 'Specialist Role #6');
    assert.equal(reloadedProfile6.tenantId, tenantBeta.id);

    const verifiedAfterRestart1 = store2.verifySessionToken(session1.token);
    const verifiedAfterRestart6 = store2.verifySessionToken(session6.token);
    assert.equal(verifiedAfterRestart1.valid, true);
    assert.equal(verifiedAfterRestart1.tenantId, tenantAlpha.id);
    assert.equal(verifiedAfterRestart6.valid, true);
    assert.equal(verifiedAfterRestart6.tenantId, tenantBeta.id);

    const reloadedConv1 = store2.getConversationForUser('conv_alpha_1', verifiedUsers[0].email, tenantAlpha.id);
    assert.ok(reloadedConv1);
    assert.equal(reloadedConv1?.tenantId, tenantAlpha.id);
    assert.equal(
      store2.getConversationForUser('conv_alpha_1', verifiedUsers[0].email, tenantBeta.id),
      null,
      'Tenant-scoped conversation lookup must never leak across tenants'
    );
    assert.equal(store2.verifyAuditLogIntegrity().valid, true);
  } finally {
    if (prevSecret === undefined) delete process.env.OMNIAGENT_SESSION_SECRET;
    else process.env.OMNIAGENT_SESSION_SECRET = prevSecret;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Transaction rollback preserves committed accounts & logs DB_WRITE_FAILURE on interrupted writes', () => {
  const dir = makeTempDir('tx-rollback');
  try {
    const store = new ServerWorkspaceStore(dir);
    const reg = store.registerPublicUser({
      fullName: 'Committed User',
      email: 'committed@example.com',
      password: 'ValidPassword#123',
      privacyConsent: true,
    });
    store.verifyUserEmail({ email: reg.user.email, code: reg.verificationCode });

    assert.throws(
      () =>
        store.runInTransaction(() => {
          store.createTenant({ name: 'Uncommitted Tenant', actor: 'system' });
          throw new Error('Simulated disk failure mid-transaction');
        }),
      /Simulated disk failure mid-transaction/
    );

    // Original user survives untouched; rolled-back tenant was NOT saved
    assert.equal(store.listUsers().length, 1);
    assert.equal(store.getUserByEmail('committed@example.com')?.id, reg.user.id);
    assert.equal(store.listTenants().length, 1);
    assert.equal(store.listTenants()[0].id, DEFAULT_TENANT_ID);

    // Write failure incident recorded cleanly without losing state
    const incidents = store.listIntegrityIncidents(10);
    assert.ok(incidents.some((inc) => inc.code === 'DB_WRITE_FAILURE' && inc.autoRepaired === true));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Multi-tenant boundaries, Super Admin cross-tenant governance, tenant reassignment, and role assumption isolation', () => {
  const dir = makeTempDir('tenant-rbac');
  const prevPass = process.env.OMNIAGENT_OPERATOR_PASSCODE;
  process.env.OMNIAGENT_OPERATOR_PASSCODE = 'SuperAdminGovPass#2026';
  try {
    const store = new ServerWorkspaceStore(dir);
    const tenantAlpha = store.createTenant({ name: 'Tenant Alpha', actor: DEFAULT_SUPER_ADMIN_EMAIL });
    const tenantBeta = store.createTenant({ name: 'Tenant Beta', actor: DEFAULT_SUPER_ADMIN_EMAIL });

    const alphaAdmin = store.registerOperator({
      email: 'admin.alpha@example.com',
      password: 'AdminPass#Alpha1',
      displayName: 'Alpha Admin',
      role: 'admin',
      tenantId: tenantAlpha.id,
    });
    const betaUser = store.registerOperator({
      email: 'op.beta@example.com',
      password: 'UserPass#Beta1',
      displayName: 'Beta Operator',
      role: 'operator',
      tenantId: tenantBeta.id,
    });

    // Tenant admin is bound strictly to Tenant Alpha
    assert.equal(isCrossTenantSuperAdmin({ identityClass: 'registered_user' }), false);
    assert.equal(
      canAccessTenantResource(
        { identityClass: 'registered_user', tenantId: alphaAdmin.tenantId },
        tenantAlpha.id
      ),
      true
    );
    assert.equal(
      canAccessTenantResource(
        { identityClass: 'registered_user', tenantId: alphaAdmin.tenantId },
        tenantBeta.id
      ),
      false
    );

    // Super Admin authenticates on isolated gateway & retains global cross-tenant access
    const superLogin = store.authenticateSuperAdmin({
      email: DEFAULT_SUPER_ADMIN_EMAIL,
      password: 'SuperAdminGovPass#2026',
    });
    assert.equal(superLogin.ok, true);
    if (!superLogin.ok) throw new Error('Expected Super Admin auth to succeed');

    const saSession = store.issueSessionToken({
      ...superLogin.user,
      deviceLabel: 'SuperAdmin Console',
    });
    const saVerified = store.verifySessionToken(saSession.token);
    assert.equal(saVerified.valid, true);
    assert.equal(isCrossTenantSuperAdmin(saVerified), true);
    assert.equal(canAccessTenantResource(saVerified, tenantAlpha.id), true);
    assert.equal(canAccessTenantResource(saVerified, tenantBeta.id), true);

    // Assuming temporary viewer role restricts cross-tenant Super Admin bypass immediately
    const assumed = store.assumeTemporaryRole({
      sessionId: saSession.sessionId,
      targetRole: 'viewer',
      scope: 'audit_preview',
    });
    const assumedVerified = store.verifySessionToken(assumed.token);
    assert.equal(assumedVerified.valid, true);
    assert.equal(assumedVerified.isAssumingRole, true);
    assert.equal(isCrossTenantSuperAdmin(assumedVerified), false);
    assert.equal(canAccessTenantResource(assumedVerified, tenantBeta.id), false);

    // Restoring Super Admin re-enables cross-tenant governance without modifying users table
    const restored = store.restoreSuperAdminRole({ sessionId: saSession.sessionId });
    const restoredVerified = store.verifySessionToken(restored.token);
    assert.equal(restoredVerified.valid, true);
    assert.equal(restoredVerified.isAssumingRole, false);
    assert.equal(isCrossTenantSuperAdmin(restoredVerified), true);
    assert.equal(store.listUsers().some((u) => u.email === DEFAULT_SUPER_ADMIN_EMAIL), false);

    // Tenant reassignment revokes existing stale sessions for the reassigned account
    const betaSession = store.issueSessionToken({ ...betaUser, deviceLabel: 'Beta Laptop' });
    assert.equal(store.verifySessionToken(betaSession.token).valid, true);

    const reassigned = store.assignUserTenant({
      userId: betaUser.id,
      tenantId: tenantAlpha.id,
      actor: DEFAULT_SUPER_ADMIN_EMAIL,
    });
    assert.equal(reassigned.user.tenantId, tenantAlpha.id);
    assert.equal(reassigned.revokedSessions, 1);
    assert.equal(
      store.verifySessionToken(betaSession.token).valid,
      false,
      'Sessions issued under old tenant must be invalidated on tenant reassignment'
    );
  } finally {
    if (prevPass === undefined) delete process.env.OMNIAGENT_OPERATOR_PASSCODE;
    else process.env.OMNIAGENT_OPERATOR_PASSCODE = prevPass;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Session lifecycle, refresh rotation, and single-session logout keep other sessions and accounts active', () => {
  const dir = makeTempDir('sessions-isolation');
  try {
    const store = new ServerWorkspaceStore(dir);
    const tenantOne = store.createTenant({ name: 'Org One', actor: 'super_admin' });
    const userA = store.registerOperator({
      email: 'alice@example.com',
      password: 'AlicePassword#2026',
      role: 'operator',
      tenantId: tenantOne.id,
    });
    const userB = store.registerOperator({
      email: 'bob@example.com',
      password: 'BobPassword#2026',
      role: 'operator',
      tenantId: tenantOne.id,
    });

    const aliceDev1 = store.issueSessionToken({ ...userA, deviceLabel: 'Alice Phone' });
    const aliceDev2 = store.issueSessionToken({ ...userA, deviceLabel: 'Alice Workstation' });
    const bobDev1 = store.issueSessionToken({ ...userB, deviceLabel: 'Bob Laptop' });

    // Refresh Alice Device 1 preserves tenantId and issues new access & refresh tokens
    const refreshed = store.refreshSessionWithToken({ refreshToken: aliceDev1.refreshToken });
    assert.equal(refreshed.ok, true);
    if (!refreshed.ok) throw new Error('Expected refresh to succeed');
    assert.equal(refreshed.tenantId, tenantOne.id);
    assert.notEqual(refreshed.token, aliceDev1.token);
    assert.notEqual(refreshed.refreshToken, aliceDev1.refreshToken);

    // Sign out ONLY Alice Device 1
    const revoked = store.revokeSessionById(aliceDev1.sessionId);
    assert.equal(revoked, true);
    assert.equal(store.verifySessionToken(refreshed.token).valid, false);
    assert.equal(store.verifySessionToken(aliceDev2.token).valid, true, 'Alice Device 2 must stay signed in');
    assert.equal(store.verifySessionToken(bobDev1.token).valid, true, 'Bob session must stay signed in');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Proactive database integrity monitor detects & auto-repairs broken records safely without deleting accounts', () => {
  const dir = makeTempDir('proactive-integrity');
  const prevSecret = process.env.OMNIAGENT_SESSION_SECRET;
  process.env.OMNIAGENT_SESSION_SECRET = 'test-integrity-session-secret-2026';
  try {
    const store = new ServerWorkspaceStore(dir);
    const tenantOne = store.createTenant({ name: 'Gamma Corp', actor: 'super_admin' });
    const user = store.registerOperator({
      email: 'gamma.op@example.com',
      password: 'GammaPassword#2026',
      role: 'operator',
      tenantId: tenantOne.id,
    });
    const badSession = store.issueSessionToken({ ...user, deviceLabel: 'Gamma Broken Browser' });
    const goodSession = store.issueSessionToken({ ...user, deviceLabel: 'Gamma Healthy Browser' });

    // Inject broken state directly on disk (session tenant mismatch, orphaned token, empty displayName)
    const stateFile = path.join(dir, 'workspace-state.json');
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      users: Array<{ id: string; displayName: string }>;
      sessions: Array<{ sessionId: string; tenantId?: string }>;
      verificationTokens: Array<{ codeHash: string; userId: string; email: string; createdAt: string; expiresAt: string }>;
    };
    raw.users[0].displayName = '';
    const badIdx = raw.sessions.findIndex((s) => s.sessionId === badSession.sessionId);
    assert.ok(badIdx >= 0);
    raw.sessions[badIdx].tenantId = 'tenant_nonexistent';
    raw.verificationTokens.push({
      codeHash: 'deadbeef'.repeat(8),
      userId: 'usr_missing_owner',
      email: 'ghost@example.com',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    fs.writeFileSync(stateFile, JSON.stringify(raw, null, 2));

    // Reloading triggers boot-time Proactive Database Integrity Monitor (quarantines bad session & repairs profile)
    const healedStore = new ServerWorkspaceStore(dir);
    assert.equal(healedStore.listUsers().length, 1, 'Valid user account must NOT be deleted');
    assert.ok(healedStore.getUserById(user.id)!.displayName.length > 0, 'Empty displayName auto-repaired');
    assert.equal(
      healedStore.verifySessionToken(badSession.token).valid,
      false,
      'Mismatched-tenant session must be quarantined'
    );
    assert.equal(
      healedStore.verifySessionToken(goodSession.token).valid,
      true,
      'Healthy session must remain active after quarantining broken session'
    );

    // Explicit / scheduled proactive integrity scan purges orphaned tokens & verifies clean state
    const activeHealReport = healedStore.runProactiveDatabaseIntegrityMonitor({ autoRepair: true });
    assert.ok(activeHealReport.autoRepairedCount >= 1);
    const postHealReport = healedStore.runProactiveDatabaseIntegrityMonitor({ autoRepair: false, persistIfChanged: false });
    assert.equal(postHealReport.healthy, true, 'Post-heal scan should report healthy state');

    const incidents = healedStore.listIntegrityIncidents(20);
    assert.ok(incidents.some((inc) => inc.code === 'SESSION_TENANT_MISMATCH' && inc.autoRepaired));
    assert.ok(incidents.some((inc) => inc.code === 'ORPHANED_VERIFICATION_TOKEN' && inc.autoRepaired));
    assert.ok(incidents.some((inc) => inc.code === 'MISSING_PROFILE_FIELDS' && inc.autoRepaired));
    assert.ok(
      healedStore.listNotifications(20).some((n) => n.title.includes('Database Integrity Monitor')),
      'Super Admin alert notification must be emitted'
    );
  } finally {
    if (prevSecret === undefined) delete process.env.OMNIAGENT_SESSION_SECRET;
    else process.env.OMNIAGENT_SESSION_SECRET = prevSecret;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AutonomousOrchestrator automatically routes objectives to domain specialists and binds tenantId', () => {
  const dir = makeTempDir('auto-routing');
  try {
    const store = new ServerWorkspaceStore(dir);
    const tenantOne = store.createTenant({ name: 'Enterprise Ops', actor: 'super_admin' });
    const user = store.registerOperator({
      email: 'architect.ops@example.com',
      password: 'ArchPassword#2026',
      role: 'architect',
      tenantId: tenantOne.id,
    });
    const orchestrator = new AutonomousOrchestrator(store);

    const sapTask = orchestrator.enqueueObjective({
      objective: 'Audit SAP S/4HANA FICO journal entry BAPI configuration and company code GL variance.',
      actor: user.email,
      documents: [],
      cloudLibrary: [],
      notes: [],
    }).task;
    assert.equal(sapTask.tenantId, tenantOne.id);
    assert.equal(sapTask.classifiedSpecialistId, 'sap_agent');
    assert.ok(sapTask.detectedPlatforms?.includes('sap'));

    const workdayIntTask = orchestrator.enqueueObjective({
      objective: 'Design a Workday Studio and EIB outbound integration with XSLT payroll transformation.',
      actor: user.email,
      documents: [],
      cloudLibrary: [],
      notes: [],
    }).task;
    assert.equal(workdayIntTask.tenantId, tenantOne.id);
    assert.equal(workdayIntTask.classifiedSpecialistId, 'workday_integrations');
    assert.ok(workdayIntTask.detectedPlatforms?.includes('workday'));

    const codingTask = orchestrator.enqueueObjective({
      objective: 'Refactor the TypeScript Express API middleware and add unit tests for OAuth token validation.',
      actor: user.email,
      documents: [],
      cloudLibrary: [],
      notes: [],
    }).task;
    assert.equal(codingTask.tenantId, tenantOne.id);
    assert.equal(codingTask.classifiedSpecialistId, 'coding_agent');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
