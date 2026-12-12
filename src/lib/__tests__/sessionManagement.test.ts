import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_SESSION_GOVERNANCE_POLICY,
  REFRESH_TOKEN_RACE_GRACE_MS,
  SESSION_DURATION_OPTIONS,
  classifySessionActivity,
  computeNextRefreshDelayMs,
  maskIpPrefix,
  normalizeSessionGovernancePolicy,
  parseCookieHeader,
  parseDeviceInfoFromHeaders,
  resolveEffectiveSessionBounds,
  type SessionDurationPreset,
} from '../sessionManager.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omni-session-test-'));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

describe('Adaptive Session Manager — pure policy, activity & parsing helpers', () => {
  it('supports all 7 user-controlled session duration presets', () => {
    const ids = SESSION_DURATION_OPTIONS.map((o) => o.id);
    assert.deepEqual(ids, ['30m', '1h', '4h', '8h', '24h', '7d', 'manual']);
    for (const preset of ids) {
      const bounds = resolveEffectiveSessionBounds({
        requestedPreset: preset,
        policy: DEFAULT_SESSION_GOVERNANCE_POLICY,
      });
      assert.equal(bounds.requestedPreset, preset);
      assert.equal(bounds.effectivePreset, preset);
      assert.equal(bounds.clampedByPolicy, false);
      assert.ok(bounds.absoluteLifetimeMs >= 30 * 60_000);
      assert.ok(bounds.accessTokenTtlMs >= 5 * 60_000);
    }
  });

  it('enforces administrator policy precedence when Remember Me or manual logout is disabled or max lifetime is lowered', () => {
    const noRemember = resolveEffectiveSessionBounds({
      requestedPreset: '7d',
      policy: { allowRememberMe: false, maxSessionLifetimeHours: 720 },
    });
    assert.equal(noRemember.clampedByPolicy, true);
    assert.equal(noRemember.effectivePreset, '24h');
    assert.ok(noRemember.clampReason?.includes('Remember Me'));

    const noManual = resolveEffectiveSessionBounds({
      requestedPreset: 'manual',
      policy: { allowRememberMe: true, allowManualLogoutSession: false, maxSessionLifetimeHours: 720 },
    });
    assert.equal(noManual.clampedByPolicy, true);
    assert.equal(noManual.effectivePreset, '7d');

    const capped4h = resolveEffectiveSessionBounds({
      requestedPreset: '24h',
      policy: { maxSessionLifetimeHours: 4, allowRememberMe: true },
    });
    assert.equal(capped4h.clampedByPolicy, true);
    assert.equal(capped4h.effectivePreset, '4h');
    assert.equal(capped4h.absoluteLifetimeMs, 4 * 3600_000);

    // Turning off allowRememberMe also disables allowManualLogoutSession in normalization
    const norm = normalizeSessionGovernancePolicy({
      allowRememberMe: false,
      allowManualLogoutSession: true,
    });
    assert.equal(norm.allowManualLogoutSession, false);
  });

  it('classifies all 5 adaptive activity states without dropping open-tab readers', () => {
    const base = 1_750_000_000_000;
    const min = 60_000;
    const exp = base + 24 * 60 * min;

    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 5 * min,
        nowMs: base,
        inactivityTimeoutMs: 120 * min,
        expiresAtMs: exp,
      }),
      'active'
    );

    // 40m reading pause with 120m idle timeout stays temporarily_inactive (never dropped)
    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 40 * min,
        nowMs: base,
        inactivityTimeoutMs: 120 * min,
        expiresAtMs: exp,
      }),
      'temporarily_inactive'
    );

    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 90 * min,
        nowMs: base,
        inactivityTimeoutMs: 120 * min,
        expiresAtMs: exp,
      }),
      'long_inactive'
    );

    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 125 * min,
        nowMs: base,
        inactivityTimeoutMs: 120 * min,
        expiresAtMs: exp,
      }),
      'abandoned'
    );

    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 2 * min,
        nowMs: base,
        inactivityTimeoutMs: 0,
        expiresAtMs: exp,
        suspiciousReasons: ['Network changed'],
      }),
      'suspicious'
    );

    // When idle timeout is disabled (0), 4 hours quiet is still temporarily_inactive
    assert.equal(
      classifySessionActivity({
        lastActivityAtMs: base - 4 * 60 * min,
        nowMs: base,
        inactivityTimeoutMs: 0,
        expiresAtMs: exp,
      }),
      'temporarily_inactive'
    );
  });

  it('computes proactive refresh delays and bounded exponential backoff on failures', () => {
    const now = 1_750_000_000_000;
    const normalDelay = computeNextRefreshDelayMs({
      accessExpiresAtMs: now + 20 * 60_000,
      nowMs: now,
    });
    assert.ok(normalDelay >= 15 * 60_000 && normalDelay <= 18 * 60_000);

    const f1 = computeNextRefreshDelayMs({ accessExpiresAtMs: now, nowMs: now, consecutiveFailures: 1 });
    const f2 = computeNextRefreshDelayMs({ accessExpiresAtMs: now, nowMs: now, consecutiveFailures: 2 });
    const f3 = computeNextRefreshDelayMs({ accessExpiresAtMs: now, nowMs: now, consecutiveFailures: 3 });
    const f9 = computeNextRefreshDelayMs({ accessExpiresAtMs: now, nowMs: now, consecutiveFailures: 9 });
    assert.ok(f1 < f2 && f2 < f3);
    assert.ok(f9 <= 120_000, 'Backoff must remain bounded');
  });

  it('masks IP addresses, parses device metadata, and parses Cookie headers safely', () => {
    assert.equal(maskIpPrefix('203.0.113.42'), '203.0.113.x');
    assert.equal(maskIpPrefix('127.0.0.1'), 'localhost');
    assert.equal(maskIpPrefix('::1'), 'localhost');
    const dev = parseDeviceInfoFromHeaders({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      ipAddress: '198.51.100.77',
    });
    assert.equal(dev.browser, 'Chrome');
    assert.equal(dev.os, 'macOS');
    assert.equal(dev.ipPrefix, '198.51.100.x');

    const cookies = parseCookieHeader('foo=bar; omni_rt=abc%2B123%3D; empty=; quoted="hi"');
    assert.equal(cookies.foo, 'bar');
    assert.equal(cookies.omni_rt, 'abc+123=');
    assert.equal(cookies.quoted, 'hi');
  });
});

describe('ServerWorkspaceStore — adaptive persistence, rotation, security & governance', () => {
  it('survives simulated server restart via salted HMAC-SHA256 hashed refresh tokens (no plaintext tokens on disk)', () => {
    const dir = makeTempDir();
    try {
      const store1 = new ServerWorkspaceStore(dir);
      const admin = store1.setupInitialAdmin({
        email: 'owner@omni.test',
        password: 'StrongPassword#123',
        displayName: 'Owner',
      });

      const issued = store1.issueSessionToken({
        ...admin,
        requestedPreset: '7d',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0',
        ipAddress: '127.0.0.1',
      });
      assert.equal(issued.effectivePreset, '7d');
      assert.ok(issued.refreshToken.length >= 32);

      // Verify disk JSON never stores plaintext refresh token or access token
      const rawDisk = fs.readFileSync(path.join(dir, 'workspace-state.json'), 'utf8');
      assert.equal(rawDisk.includes(issued.refreshToken), false, 'Plaintext refresh token leaked to disk!');
      assert.equal(rawDisk.includes(issued.token), false, 'Plaintext access token leaked to disk!');

      // Verify listActiveSessions / listUserSessions never expose hashes or tokens
      const listed = store1.listUserSessions('owner@omni.test', issued.sessionId);
      assert.equal(listed.length, 1);
      assert.equal(listed[0].isCurrent, true);
      const serialized = JSON.stringify(listed[0]);
      assert.equal(serialized.includes('refreshTokenHash'), false);
      assert.equal(serialized.includes('refreshTokenSalt'), false);
      assert.equal(serialized.includes(issued.refreshToken), false);

      // Simulate server restart: fresh ServerWorkspaceStore with brand-new ephemeral sessionSecret
      const store2 = new ServerWorkspaceStore(dir);
      // Old HMAC access token is rejected by new ephemeral key
      assert.equal(store2.verifySessionToken(issued.token).valid, false);
      // Refresh token seamlessly restores and rotates session!
      const refreshed = store2.refreshSessionWithToken({
        refreshToken: issued.refreshToken,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0',
        ipAddress: '127.0.0.1',
      });
      assert.equal(refreshed.ok, true);
      if (refreshed.ok) {
        assert.equal(refreshed.email, 'owner@omni.test');
        assert.notEqual(refreshed.refreshToken, issued.refreshToken);
        assert.equal(store2.verifySessionToken(refreshed.token).valid, true);
      }
    } finally {
      cleanupDir(dir);
    }
  });

  it('supports same-UA multi-tab refresh race grace and detects rotated token reuse after grace', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'race@omni.test',
        password: 'StrongPassword#123',
      });
      const ua = 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0';
      const t0 = Date.now();
      const issued = store.issueSessionToken({
        ...admin,
        userAgent: ua,
        ipAddress: '198.51.100.10',
        nowMs: t0,
      });

      const rot1 = store.refreshSessionWithToken({
        refreshToken: issued.refreshToken,
        userAgent: ua,
        ipAddress: '198.51.100.10',
        nowMs: t0 + 5_000,
      });
      assert.equal(rot1.ok, true);
      if (!rot1.ok) return;

      // Same-UA concurrent tab reusing old token within grace window gets retryable 409 code
      const race = store.refreshSessionWithToken({
        refreshToken: issued.refreshToken,
        userAgent: ua,
        ipAddress: '198.51.100.10',
        nowMs: t0 + 8_000,
      });
      assert.equal(race.ok, false);
      if (!race.ok) {
        assert.equal(race.code, 'REFRESH_RACE_RETRY');
      }
      // Valid rotated token still works after benign same-UA race
      assert.equal(store.verifySessionToken(rot1.token).valid, true);

      // Replaying old token AFTER grace window triggers reuse detection and kills entire family!
      const replay = store.refreshSessionWithToken({
        refreshToken: issued.refreshToken,
        userAgent: ua,
        ipAddress: '198.51.100.10',
        nowMs: t0 + 5_000 + REFRESH_TOKEN_RACE_GRACE_MS + 1_000,
      });
      assert.equal(replay.ok, false);
      if (!replay.ok) {
        assert.equal(replay.code, 'TOKEN_REUSE_DETECTED');
      }
      // Subsequent refresh with rot1 token MUST also fail (family revoked)
      const afterRevoke = store.refreshSessionWithToken({
        refreshToken: rot1.refreshToken,
        userAgent: ua,
        ipAddress: '198.51.100.10',
        nowMs: t0 + 5_000 + REFRESH_TOKEN_RACE_GRACE_MS + 2_000,
      });
      assert.equal(afterRevoke.ok, false);
      assert.equal(store.listUserSessions('race@omni.test').length, 0);
    } finally {
      cleanupDir(dir);
    }
  });

  it('enforces absolute expiry, rolling inactivity timeout, and heartbeat extension', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'idle@omni.test',
        password: 'StrongPassword#123',
      });
      store.updateSecurityPolicy({ inactivityTimeoutMinutes: 30 }, 'admin');

      const t0 = Date.now() - 60_000;
      const issued = store.issueSessionToken({
        ...admin,
        requestedPreset: '4h',
        nowMs: t0,
      });
      assert.ok(issued.idleExpiresAt);

      // Heartbeat extends idle timeout
      const extended = store.recordSessionActivity(issued.sessionId, {
        activeInteraction: true,
        nowMs: t0 + 20 * 60_000,
      });
      assert.ok(extended?.idleExpiresAt);
      assert.ok(Date.parse(extended!.idleExpiresAt!) > Date.parse(issued.idleExpiresAt!));

      // Idle beyond 30m fails refresh with SESSION_IDLE_EXPIRED
      const idleExpired = store.refreshSessionWithToken({
        refreshToken: issued.refreshToken,
        nowMs: t0 + 55 * 60_000,
      });
      assert.equal(idleExpired.ok, false);
      if (!idleExpired.ok) {
        assert.equal(idleExpired.code, 'SESSION_IDLE_EXPIRED');
      }

      // Absolute expiry enforcement
      store.updateSecurityPolicy({ inactivityTimeoutMinutes: 0 }, 'admin');
      const shortSess = store.issueSessionToken({
        ...admin,
        requestedPreset: '30m',
        nowMs: t0,
      });
      const absExpired = store.refreshSessionWithToken({
        refreshToken: shortSess.refreshToken,
        nowMs: t0 + 31 * 60_000,
      });
      assert.equal(absExpired.ok, false);
      if (!absExpired.ok) {
        assert.equal(absExpired.code, 'SESSION_EXPIRED');
      }
    } finally {
      cleanupDir(dir);
    }
  });

  it('persists user session preference and updates active session live without forcing logout', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'pref@omni.test',
        password: 'StrongPassword#123',
      });
      const issued = store.issueSessionToken({ ...admin, requestedPreset: '30m' });
      const origExp = Date.parse(issued.sessionExpiresAt);

      const updated = store.updateUserSessionPreference(
        'pref@omni.test',
        { durationPreset: '7d' satisfies SessionDurationPreset },
        issued.sessionId
      );
      assert.equal(updated.effectivePreset, '7d');
      assert.equal(updated.clampedByPolicy, false);
      assert.ok(updated.updatedSession);
      assert.ok(Date.parse(updated.updatedSession!.expiresAt) > origExp + 6 * 24 * 3600_000);
      // Existing access token remains valid without re-login!
      assert.equal(store.verifySessionToken(issued.token).valid, true);

      // Preference persists across restart & applies automatically on next login
      const reloaded = new ServerWorkspaceStore(dir);
      assert.equal(reloaded.getUserSessionPreference('pref@omni.test').durationPreset, '7d');
      const nextLogin = reloaded.issueSessionToken(admin);
      assert.equal(nextLogin.effectivePreset, '7d');
    } finally {
      cleanupDir(dir);
    }
  });

  it('enforces maxConcurrentSessions cap and supports multi-device logout other / logout all / admin revoke', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'multi@omni.test',
        password: 'StrongPassword#123',
      });
      store.updateSecurityPolicy({ maxConcurrentSessions: 2 }, 'admin');

      const s1 = store.issueSessionToken({ ...admin, deviceLabel: 'Laptop 1' });
      const s2 = store.issueSessionToken({ ...admin, deviceLabel: 'Phone 2' });
      const s3 = store.issueSessionToken({ ...admin, deviceLabel: 'Tablet 3' });

      assert.equal(s3.evictedSessionIds.length, 1);
      assert.equal(s3.evictedSessionIds[0], s1.sessionId);
      assert.equal(store.verifySessionToken(s1.token).valid, false);
      assert.equal(store.verifySessionToken(s2.token).valid, true);
      assert.equal(store.verifySessionToken(s3.token).valid, true);

      // Logout other devices keeps current (s3) alive
      const revokedOthers = store.revokeAllSessionsForUser('multi@omni.test', {
        exceptSessionId: s3.sessionId,
      });
      assert.equal(revokedOthers, 1);
      assert.equal(store.verifySessionToken(s2.token).valid, false);
      assert.equal(store.verifySessionToken(s3.token).valid, true);

      // Admin revoke-all kills remaining session
      const adminRevoke = store.revokeAllSessionsForUserId(admin.id);
      assert.equal(adminRevoke.revokedCount, 1);
      assert.equal(store.verifySessionToken(s3.token).valid, false);
    } finally {
      cleanupDir(dir);
    }
  });

  it('detects suspicious mid-session device/network changes according to admin policy', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'sec@omni.test',
        password: 'StrongPassword#123',
      });

      store.updateSecurityPolicy({ suspiciousSessionAction: 'revoke_session' }, 'admin');
      const s1 = store.issueSessionToken({
        ...admin,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/126.0',
        ipAddress: '198.51.100.12',
      });
      const res = store.refreshSessionWithToken({
        refreshToken: s1.refreshToken,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/128.0',
        ipAddress: '203.0.113.88',
      });
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.code, 'SUSPICIOUS_SESSION_REVOKED');
      }
      assert.equal(store.listUserSessions('sec@omni.test').length, 0);
    } finally {
      cleanupDir(dir);
    }
  });

  it('immediately invalidates sessions on password change, password reset, suspension, and account deletion', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      store.setupInitialAdmin({
        email: 'admin@omni.test',
        password: 'AdminPassword#123',
      });
      const user = store.registerOperator({
        email: 'member@omni.test',
        password: 'OldPassword#123',
        displayName: 'Member',
        role: 'operator',
      });

      // 1. Password change keeping current revokes other device
      const d1 = store.issueSessionToken({ ...user, deviceLabel: 'Desk' });
      const d2 = store.issueSessionToken({ ...user, deviceLabel: 'Mobile' });
      const ch = store.changeUserPassword({
        email: user.email,
        currentPassword: 'OldPassword#123',
        newPassword: 'NewPassword#456',
        currentSessionId: d1.sessionId,
        keepCurrentSession: true,
      });
      assert.equal(ch.revokedOtherSessions, 1);
      assert.equal(store.verifySessionToken(d1.token).valid, true);
      assert.equal(store.verifySessionToken(d2.token).valid, false);

      // 2. Password reset revokes all sessions
      const reqReset = store.requestPasswordReset(user.email);
      assert.equal(reqReset.found, true);
      store.resetPasswordWithCode({
        email: user.email,
        code: reqReset.resetCode!,
        newPassword: 'ResetPassword#789',
      });
      assert.equal(store.verifySessionToken(d1.token).valid, false);

      // 3. Account suspension revokes sessions and blocks refresh
      const d3 = store.issueSessionToken(user);
      store.updateUserStatus(user.id, 'suspended');
      assert.equal(store.verifySessionToken(d3.token).valid, false);
      const suspendedRefresh = store.refreshSessionWithToken({ refreshToken: d3.refreshToken });
      assert.equal(suspendedRefresh.ok, false);

      // 4. Reactivate then delete revokes sessions
      store.updateUserStatus(user.id, 'active');
      const d4 = store.issueSessionToken(user);
      store.deleteUserAccount({ userId: user.id });
      assert.equal(store.verifySessionToken(d4.token).valid, false);
      assert.equal(store.refreshSessionWithToken({ refreshToken: d4.refreshToken }).ok, false);
    } finally {
      cleanupDir(dir);
    }
  });

  it('preserves requestedPreset across MFA challenge tokens and enforces reauthentication window', () => {
    const dir = makeTempDir();
    try {
      const store = new ServerWorkspaceStore(dir);
      const admin = store.setupInitialAdmin({
        email: 'mfa@omni.test',
        password: 'AdminPassword#123',
      });

      const challenge = store.issueMfaChallengeToken({
        ...admin,
        requestedPreset: '7d',
      });
      const verified = store.verifyMfaChallengeToken(challenge.challengeToken);
      assert.ok(verified);
      assert.equal(verified?.requestedPreset, '7d');

      store.updateSecurityPolicy(
        { requireReauthForSensitiveAdmin: true, reauthWindowMinutes: 10 },
        'admin'
      );
      const t0 = Date.now();
      const sess = store.issueSessionToken({ ...admin, nowMs: t0 });
      assert.equal(store.isSessionRecentlyReauthenticated(sess.sessionId, t0 + 2 * 60_000).satisfied, true);
      assert.equal(store.isSessionRecentlyReauthenticated(sess.sessionId, t0 + 15 * 60_000).satisfied, false);

      const badReauth = store.verifySessionReauthentication({
        sessionId: sess.sessionId,
        email: admin.email,
        password: 'WrongPassword!',
        nowMs: t0 + 15 * 60_000,
      });
      assert.equal(badReauth.ok, false);

      const goodReauth = store.verifySessionReauthentication({
        sessionId: sess.sessionId,
        email: admin.email,
        password: 'AdminPassword#123',
        nowMs: t0 + 15 * 60_000,
      });
      assert.equal(goodReauth.ok, true);
      assert.equal(store.isSessionRecentlyReauthenticated(sess.sessionId, t0 + 20 * 60_000).satisfied, true);
    } finally {
      cleanupDir(dir);
    }
  });
});
