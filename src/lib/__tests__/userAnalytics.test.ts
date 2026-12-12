import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildAdminUsersCsv,
  computeAdminAnalyticsSummary,
  escapeCsvCell,
  filterAdminUsers,
  type AdminUserRecord,
  type UserActivityEvent,
} from '../userAnalytics.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('computeAdminAnalyticsSummary computes all 9 KPIs and never double-counts repeated logins as registrations', () => {
  const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0); // 2026-12-05T12:00:00Z (Saturday)
  const iso = (deltaDays: number, deltaHours = 0) =>
    new Date(nowMs - deltaDays * 86_400_000 - deltaHours * 3_600_000).toISOString();

  const users: AdminUserRecord[] = [
    {
      id: 'usr_today',
      email: 'alice@example.com',
      displayName: 'Alice',
      role: 'operator',
      status: 'active',
      emailVerified: true,
      createdAt: iso(0, 2), // today (Sat Dec 5)
      lastLoginAt: iso(0, 1),
      lastActiveAt: iso(0, 0.5),
      totalSessions: 4, // repeated logins!
      totalConversations: 2,
      totalQueries: 6,
      automationExecutions: 1,
    },
    {
      id: 'usr_week',
      email: 'bob@example.com',
      displayName: 'Bob',
      role: 'operator',
      status: 'active',
      emailVerified: true,
      createdAt: iso(2), // Thu Dec 3 (same week & same month)
      lastLoginAt: iso(2),
      lastActiveAt: iso(1, 2), // >24h ago, within 7d
      totalSessions: 1,
      totalConversations: 1,
      totalQueries: 3,
      automationExecutions: 0,
    },
    {
      id: 'usr_month_old',
      email: 'carol@example.com',
      displayName: 'Carol',
      role: 'architect',
      status: 'active',
      emailVerified: true,
      createdAt: iso(18), // Nov 17
      lastLoginAt: iso(15),
      lastActiveAt: iso(15), // within 30d, outside 7d
      totalSessions: 2,
      totalConversations: 3,
      totalQueries: 10,
      automationExecutions: 2,
    },
    {
      id: 'usr_inactive',
      email: 'dave@example.com',
      displayName: 'Dave',
      role: 'viewer',
      status: 'active',
      emailVerified: true,
      createdAt: iso(55),
      lastLoginAt: iso(55),
      lastActiveAt: iso(55), // >30d ago -> inactive, never returned on a later day
      totalSessions: 1,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
    },
    {
      id: 'usr_suspended',
      email: 'eve@example.com',
      displayName: 'Eve',
      role: 'operator',
      status: 'suspended',
      emailVerified: true,
      createdAt: iso(10),
      lastLoginAt: iso(10),
      lastActiveAt: iso(10), // single signup-day session, then suspended
      totalSessions: 1,
      totalConversations: 1,
      totalQueries: 1,
      automationExecutions: 0,
    },
  ];

  const events: UserActivityEvent[] = [
    { id: 'e1', userId: 'usr_today', type: 'login', timestamp: iso(0, 2) },
    { id: 'e2', userId: 'usr_today', type: 'login', timestamp: iso(0, 1.5) },
    { id: 'e3', userId: 'usr_today', type: 'login', timestamp: iso(0, 1) },
    { id: 'e4', userId: 'usr_today', type: 'query', timestamp: iso(0, 1) },
    { id: 'e5', userId: 'usr_today', type: 'query', timestamp: iso(0, 0.5) },
    { id: 'e6', userId: 'usr_week', type: 'query', timestamp: iso(2) },
  ];

  const summary = computeAdminAnalyticsSummary(users, events, { nowMs, rangeDays: 14 });
  assert.equal(summary.kpis.totalRegisteredUsers, 5);
  assert.equal(summary.kpis.newRegistrationsToday, 1); // repeated logins did NOT increment
  assert.equal(summary.kpis.newRegistrationsThisWeek, 2); // Dec 5 + Dec 3
  assert.equal(summary.kpis.newRegistrationsThisMonth, 2); // Dec 2026
  assert.equal(summary.kpis.dailyActiveUsers, 1); // Alice
  assert.equal(summary.kpis.weeklyActiveUsers, 2); // Alice + Bob
  assert.equal(summary.kpis.monthlyActiveUsers, 4); // Alice + Bob + Carol + Eve (9d ago)
  assert.equal(summary.kpis.returningUsers, 3); // Alice (4 sess), Bob (later-day return), Carol (2 sess)
  assert.equal(summary.kpis.inactiveAccounts, 2); // Dave (dormant >30d) + Eve (suspended)
  assert.equal(summary.kpis.totalQueries, 20);
  assert.equal(summary.kpis.totalAutomationExecutions, 3);

  // All 6 charts populated with expected dimensions
  assert.equal(summary.charts.dailyRegistrations.length, 14);
  assert.equal(summary.charts.dailyRegistrations[13].value, 1);
  assert.equal(summary.charts.dailyQueryVolume.length, 14);
  assert.equal(summary.charts.dailyQueryVolume[13].value, 2);
  assert.equal(summary.charts.weeklyUserGrowth.length, 8);
  assert.equal(summary.charts.weeklyUserGrowth[7].secondaryValue, 5);
  assert.equal(summary.charts.monthlyUserGrowth.length, 6);
  assert.equal(summary.charts.monthlyUserGrowth[5].secondaryValue, 5);
  assert.equal(summary.charts.userEngagementTrends.length, 14);
  assert.equal(summary.charts.userRetention.length, 6);
});

test('filterAdminUsers filters by search, status, and UTC date range', () => {
  const users: AdminUserRecord[] = [
    {
      id: 'usr_100',
      email: 'naga@example.com',
      displayName: 'Naga Rohith',
      role: 'admin',
      status: 'active',
      emailVerified: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      totalSessions: 2,
      totalConversations: 1,
      totalQueries: 5,
      automationExecutions: 0,
    },
    {
      id: 'usr_200',
      email: 'pending@example.com',
      displayName: 'Pending Tester',
      role: 'operator',
      status: 'pending_verification',
      emailVerified: false,
      createdAt: '2026-12-04T10:00:00.000Z',
      totalSessions: 0,
      totalConversations: 0,
      totalQueries: 0,
      automationExecutions: 0,
    },
  ];

  assert.equal(filterAdminUsers(users, { search: 'usr_100' }).length, 1);
  assert.equal(filterAdminUsers(users, { search: 'pending' }).length, 1);
  assert.equal(filterAdminUsers(users, { status: 'active' }).length, 1);
  assert.equal(filterAdminUsers(users, { status: 'pending_verification' }).length, 1);
  assert.equal(filterAdminUsers(users, { fromDate: '2026-12-03', toDate: '2026-12-05' }).length, 1);
});

test('escapeCsvCell neutralizes spreadsheet formula injection and buildAdminUsersCsv excludes secrets', () => {
  assert.equal(escapeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(escapeCsvCell('-1+1'), `'-1+1`);
  assert.equal(escapeCsvCell('@IMPORTXML()'), `'@IMPORTXML()`);
  assert.equal(escapeCsvCell('normal, value'), '"normal, value"');

  const dangerousUser: AdminUserRecord = {
    id: 'usr_csv_1',
    email: 'csv@example.com',
    displayName: '=HYPERLINK("http://evil.test","Click")',
    role: 'operator',
    status: 'active',
    emailVerified: true,
    createdAt: '2026-12-05T00:00:00.000Z',
    totalSessions: 1,
    totalConversations: 1,
    totalQueries: 2,
    automationExecutions: 0,
  };
  const summary = computeAdminAnalyticsSummary([dangerousUser], []);
  const csv = buildAdminUsersCsv(summary, [dangerousUser]);
  assert.ok(csv.includes(`"'=HYPERLINK("`));
  assert.ok(!csv.includes('passwordHash'));
  assert.ok(!csv.includes('passwordSalt'));
  assert.ok(csv.includes('Summary Metric'));
  assert.ok(csv.includes('Total Registered Users'));
});

test('ServerWorkspaceStore enforces full auth, email verification, lockout, duplicate prevention, password recovery, status suspension, persistence, and deletion', () => {
  const tmpDir = makeTempDir('omniagent-auth-test-');
  try {
    const store = new ServerWorkspaceStore(tmpDir);
    assert.equal(store.isAuthInitialized(), false);
    assert.equal(store.hasAdminUser(), false);

    // 1. Setup primary admin
    const admin = store.setupInitialAdmin({
      email: 'admin@omniagent.test',
      password: 'AdminStrongPassword!99',
      displayName: 'Primary Admin',
    });
    assert.equal(admin.role, 'admin');
    assert.equal(admin.emailVerified, true);
    assert.equal(store.hasAdminUser(), true);

    // 2. Public registration requires consent and forces standard 'operator' role
    assert.throws(
      () =>
        store.registerPublicUser({
          fullName: 'Jane Doe',
          email: 'jane@example.com',
          password: 'JanePassword123!',
          privacyConsent: false,
        }),
      /privacy/i
    );

    const signup = store.registerPublicUser({
      fullName: 'Jane Doe',
      email: 'jane@example.com',
      password: 'JanePassword123!',
      privacyConsent: true,
    });
    assert.equal(signup.user.role, 'operator');
    assert.equal(signup.user.status, 'pending_verification');
    assert.equal(signup.user.emailVerified, false);
    assert.match(signup.verificationCode, /^\d{6}$/);

    // 3. Unverified login is blocked with EMAIL_UNVERIFIED
    const preVerifyLogin = store.authenticateOperatorWithReason({
      email: 'jane@example.com',
      password: 'JanePassword123!',
    });
    assert.equal(preVerifyLogin.ok, false);
    if (!preVerifyLogin.ok) {
      assert.equal(preVerifyLogin.code, 'EMAIL_UNVERIFIED');
    }

    // 4. Wrong verification code rejected; 5 wrong attempts triggers lockout
    const badCode = signup.verificationCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) {
      assert.throws(() =>
        store.verifyUserEmail({ email: 'jane@example.com', code: badCode })
      );
    }
    assert.throws(
      () => store.verifyUserEmail({ email: 'jane@example.com', code: badCode }),
      /too many/i
    );

    // 5. Resend verification code & verify successfully
    const resent = store.resendVerificationCode('jane@example.com');
    const verified = store.verifyUserEmail({
      email: 'jane@example.com',
      code: resent.verificationCode,
    });
    assert.equal(verified.emailVerified, true);
    assert.equal(verified.status, 'active');

    // 6. Duplicate verified email rejected with statusCode 409
    assert.throws(
      () =>
        store.registerPublicUser({
          fullName: 'Jane Clone',
          email: 'JANE@example.com',
          password: 'AnotherPassword123!',
          privacyConsent: true,
        }),
      (err: unknown) =>
        err instanceof Error && (err as Error & { statusCode?: number }).statusCode === 409
    );

    // 7. Issue session, record activity, confirm deduplicated conversations & repeated logins don't duplicate users
    const sess1 = store.issueSessionToken(verified);
    assert.equal(store.verifySessionToken(sess1.token).valid, true);
    store.recordUserActivity({
      userId: verified.id,
      email: verified.email,
      type: 'query',
      conversationId: 'conv_1',
    });
    store.recordUserActivity({
      userId: verified.id,
      email: verified.email,
      type: 'query',
      conversationId: 'conv_1', // same conversation
    });
    store.recordUserActivity({
      userId: verified.id,
      email: verified.email,
      type: 'automation',
    });
    const sess2 = store.issueSessionToken(verified);
    assert.equal(store.listUsers().length, 2); // strictly admin + jane

    const janeRecord = store.getUserByEmail('jane@example.com');
    assert.ok(janeRecord);
    assert.equal(janeRecord.totalSessions, 2);
    assert.equal(janeRecord.totalConversations, 1);
    assert.equal(janeRecord.totalQueries, 2);
    assert.equal(janeRecord.automationExecutions, 1);

    // 8. Suspend user immediately invalidates active session tokens
    store.updateUserStatus(verified.id, 'suspended');
    assert.equal(store.verifySessionToken(sess2.token).valid, false);
    const suspLogin = store.authenticateOperatorWithReason({
      email: 'jane@example.com',
      password: 'JanePassword123!',
    });
    assert.equal(suspLogin.ok, false);
    if (!suspLogin.ok) assert.equal(suspLogin.code, 'ACCOUNT_SUSPENDED');

    // Cannot suspend last remaining admin
    assert.throws(() => store.updateUserStatus(admin.id, 'suspended'), /last active administrator/i);

    // 9. Reactivate and run password reset (must revoke prior sessions)
    store.updateUserStatus(verified.id, 'active');
    const sess3 = store.issueSessionToken(verified);
    assert.equal(store.verifySessionToken(sess3.token).valid, true);
    const resetReq = store.requestPasswordReset('jane@example.com');
    assert.equal(resetReq.found, true);
    assert.ok(resetReq.resetCode);
    store.resetPasswordWithCode({
      email: 'jane@example.com',
      code: resetReq.resetCode!,
      newPassword: 'BrandNewPassword!456',
    });
    assert.equal(store.verifySessionToken(sess3.token).valid, false);
    const oldPwCheck = store.authenticateOperatorWithReason({
      email: 'jane@example.com',
      password: 'JanePassword123!',
    });
    assert.equal(oldPwCheck.ok, false);
    const newPwCheck = store.authenticateOperatorWithReason({
      email: 'jane@example.com',
      password: 'BrandNewPassword!456',
    });
    assert.equal(newPwCheck.ok, true);

    // 10. Persistence across fresh store reload
    const reloaded = new ServerWorkspaceStore(tmpDir);
    const reloadedJane = reloaded.getUserByEmail('jane@example.com');
    assert.ok(reloadedJane);
    assert.equal(reloadedJane.totalQueries, 2);
    assert.equal(reloadedJane.totalConversations, 1);
    assert.equal(reloaded.listUsers().length, 2);

    // 11. Self-account deletion requires correct password
    assert.throws(
      () =>
        reloaded.deleteUserAccount({
          email: 'jane@example.com',
          requirePassword: 'WrongPassword!',
        }),
      /incorrect/i
    );
    reloaded.deleteUserAccount({
      email: 'jane@example.com',
      requirePassword: 'BrandNewPassword!456',
    });
    assert.equal(reloaded.getUserByEmail('jane@example.com'), null);
    assert.equal(reloaded.listUsers().length, 1);

    // Cannot delete last remaining admin
    assert.throws(
      () => reloaded.deleteUserAccount({ userId: admin.id }),
      /last.*administrator/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
