import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { verifyFirebaseIdToken } from '../firebaseTokenVerify.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `omni-p0-${prefix}-`));
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKeyPem: string
): string {
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = signer.sign(privateKeyPem);
  return `${h}.${p}.${toBase64Url(sig)}`;
}

test('P0-1/2/4/5: Registration -> read-back checksum -> email verify -> logout/login -> restart persistence', () => {
  const dir = makeTempDir('lifecycle');
  try {
    const store1 = new ServerWorkspaceStore(dir);
    const signup = store1.registerPublicUser({
      fullName: 'Naga Rohith Test',
      email: 'NagaRohith.Test@Example.com',
      password: 'StrongPassword!2026',
      privacyConsent: true,
      idempotencyKey: 'reg_lifecycle_key_001',
    });

    assert.equal(signup.persistenceVerified, true);
    assert.equal(signup.idempotentReplay, false);
    assert.match(signup.checksumSha256, /^[a-f0-9]{64}$/);
    assert.ok(signup.persistedAt.length > 10);
    assert.equal(signup.user.email, 'nagarohith.test@example.com');
    assert.equal(signup.user.status, 'pending_verification');
    assert.equal(signup.user.role, 'operator');

    // Immediately visible in persisted state file on disk
    const diskRaw = JSON.parse(
      fs.readFileSync(path.join(dir, 'workspace-state.json'), 'utf8')
    ) as { users: Array<{ id: string; email: string }> };
    assert.equal(diskRaw.users.length, 1);
    assert.equal(diskRaw.users[0].id, signup.user.id);

    // Unverified login blocked cleanly
    const blocked = store1.authenticateOperatorWithReason({
      email: 'nagarohith.test@example.com',
      password: 'StrongPassword!2026',
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.code, 'EMAIL_UNVERIFIED');

    // Verify email atomically
    const verified = store1.verifyUserEmail({
      email: 'nagarohith.test@example.com',
      code: signup.verificationCode,
    });
    assert.equal(verified.emailVerified, true);
    assert.equal(verified.status, 'active');

    // Issue session, revoke (logout), then re-authenticate
    const sess = store1.issueSessionToken({
      id: verified.id,
      email: verified.email,
      displayName: verified.displayName,
      role: verified.role,
    });
    assert.ok(sess.token.length > 20);
    store1.revokeSessionToken(sess.token);
    const verifiedAfterLogout = store1.verifySessionToken(sess.token);
    assert.equal(verifiedAfterLogout.valid, false);

    // Simulate full server restart (brand new store instance reading same directory)
    const store2 = new ServerWorkspaceStore(dir);
    assert.equal(store2.listUsers().length, 1);
    assert.equal(store2.listUsers()[0].id, signup.user.id);

    const loginAfterRestart = store2.authenticateOperatorWithReason({
      email: 'nagarohith.test@example.com',
      password: 'StrongPassword!2026',
    });
    assert.equal(loginAfterRestart.ok, true);
    if (loginAfterRestart.ok) {
      assert.equal(loginAfterRestart.user.id, signup.user.id);
      assert.equal(loginAfterRestart.user.email, 'nagarohith.test@example.com');
    }

    const health = store2.getRegistrationHealthSnapshot();
    assert.equal(health.totalRegisteredUsers, 1);
    assert.equal(health.verifiedUsers, 1);
    assert.equal(health.counters.successfulRegistrations, 1);
    assert.equal(health.counters.verifiedRegistrations, 1);
    assert.equal(health.consistency.healthy, true);

    // Security check: zero password hashes/salts/tokens leaked in health snapshot
    const serializedHealth = JSON.stringify(health);
    assert.equal(serializedHealth.includes('passwordHash'), false);
    assert.equal(serializedHealth.includes('passwordSalt'), false);
    assert.equal(serializedHealth.includes('StrongPassword!2026'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-3: Idempotent registration retry preserves userId, active OTP, and creates no duplicate row', () => {
  const dir = makeTempDir('idempotent');
  try {
    const store = new ServerWorkspaceStore(dir);
    const first = store.registerPublicUser({
      fullName: 'Alice Retry',
      email: 'alice.retry@example.com',
      password: 'RetryPassword!2026',
      privacyConsent: true,
      idempotencyKey: 'reg_idem_same_attempt_123',
    });

    const replay = store.registerPublicUser({
      fullName: 'Alice Retry',
      email: 'alice.retry@example.com',
      password: 'RetryPassword!2026',
      privacyConsent: true,
      idempotencyKey: 'reg_idem_same_attempt_123',
    });

    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.persistenceVerified, true);
    assert.equal(replay.user.id, first.user.id);
    assert.equal(store.listUsers().length, 1);

    // Original OTP must STILL work because replay did not wipe/rotate it
    const verified = store.verifyUserEmail({
      email: 'alice.retry@example.com',
      code: first.verificationCode,
    });
    assert.equal(verified.status, 'active');

    const health = store.getRegistrationHealthSnapshot();
    assert.equal(health.counters.idempotentReplays, 1);
    assert.equal(health.totalRegisteredUsers, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-6/7: Multiple rapid registrations create unique IDs; duplicate verified email rejected with 409', () => {
  const dir = makeTempDir('concurrent-dup');
  try {
    const store = new ServerWorkspaceStore(dir);
    const ids = new Set<string>();
    for (let i = 1; i <= 6; i += 1) {
      const reg = store.registerPublicUser({
        fullName: `Batch User ${i}`,
        email: `batch.user.${i}@example.com`,
        password: `BatchPass!2026_${i}`,
        privacyConsent: true,
        idempotencyKey: `reg_batch_key_00${i}`,
      });
      ids.add(reg.user.id);
      store.verifyUserEmail({ email: reg.user.email, code: reg.verificationCode });
    }

    assert.equal(ids.size, 6);
    assert.equal(store.listUsers().length, 6);

    assert.throws(
      () =>
        store.registerPublicUser({
          fullName: 'Duplicate Attempt',
          email: 'BATCH.USER.1@EXAMPLE.COM',
          password: 'AnotherPassword!2026',
          privacyConsent: true,
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as Error & { statusCode?: number }).statusCode, 409);
        assert.equal((err as Error & { code?: string }).code, 'DUPLICATE_EMAIL');
        return true;
      }
    );

    const health = store.getRegistrationHealthSnapshot();
    assert.equal(health.totalRegisteredUsers, 6);
    assert.equal(health.counters.duplicateAttempts, 1);
    assert.equal(health.consistency.duplicateEmailsCount, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-8: Simulated disk write failure throws 503 DATABASE_WRITE_FAILED and rolls back cleanly (0 ghost users)', () => {
  const dir = makeTempDir('write-fail');
  try {
    const store = new ServerWorkspaceStore(dir);
    const originalOpenSync = fs.openSync;
    (fs as unknown as { openSync: typeof fs.openSync }).openSync = () => {
      const err = new Error('Simulated ENOSPC disk full') as NodeJS.ErrnoException;
      err.code = 'ENOSPC';
      throw err;
    };

    try {
      assert.throws(
        () =>
          store.registerPublicUser({
            fullName: 'Ghost User',
            email: 'ghost@example.com',
            password: 'GhostPassword!2026',
            privacyConsent: true,
          }),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.equal((err as Error & { statusCode?: number }).statusCode, 503);
          assert.equal((err as Error & { code?: string }).code, 'DATABASE_WRITE_FAILED');
          return true;
        }
      );
    } finally {
      (fs as unknown as { openSync: typeof fs.openSync }).openSync = originalOpenSync;
    }

    // Zero ghost user in memory OR on disk
    assert.equal(store.listUsers().length, 0);
    const reloaded = new ServerWorkspaceStore(dir);
    assert.equal(reloaded.listUsers().length, 0);

    const health = store.getRegistrationHealthSnapshot();
    assert.equal(health.counters.dbWriteFailures >= 1, true);
    assert.equal(health.counters.failedRegistrations >= 1, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-9/10/11: Firebase UID 1:1 sync, orphan recovery, UID conflict rejection, reserved owner role & consistency reconcile', () => {
  const dir = makeTempDir('firebase-sync');
  try {
    const store = new ServerWorkspaceStore(dir);

    // 1. New cloud user registration via Google
    const first = store.syncFirebaseIdentity({
      authUid: 'fb_uid_user_alpha_001',
      email: 'nagarohith0606@gmail.com',
      displayName: 'Naga Rohith',
      emailVerified: true,
      authProvider: 'google',
      firestoreUserId: 'usr_fb_uid_user_alpha_001',
    });
    assert.equal(first.outcome, 'registered');
    assert.equal(first.persistenceVerified, true);
    assert.equal(first.user.id, 'usr_fb_uid_user_alpha_001');
    assert.equal(first.user.role, 'operator');

    // 2. Subsequent login is idempotent (no duplicate, login_synced)
    const second = store.syncFirebaseIdentity({
      authUid: 'fb_uid_user_alpha_001',
      email: 'nagarohith0606@gmail.com',
      displayName: 'Naga Rohith',
      emailVerified: true,
      authProvider: 'google',
    });
    assert.equal(second.outcome, 'login_synced');
    assert.equal(second.user.id, first.user.id);
    assert.equal(store.listUsers().length, 1);

    // 3. Conflicting UID trying to hijack the same email is rejected (409 AUTH_UID_CONFLICT)
    assert.throws(
      () =>
        store.syncFirebaseIdentity({
          authUid: 'fb_uid_attacker_999',
          email: 'nagarohith0606@gmail.com',
          displayName: 'Attacker',
          emailVerified: true,
          authProvider: 'google',
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as Error & { statusCode?: number }).statusCode, 409);
        assert.equal((err as Error & { code?: string }).code, 'AUTH_UID_CONFLICT');
        return true;
      }
    );

    // 4. Existing unverified local signup gets linked & verified seamlessly (reconciled)
    const pendingLocal = store.registerPublicUser({
      fullName: 'Pending Local',
      email: 'orphan.local@example.com',
      password: 'LocalPassword!2026',
      privacyConsent: true,
    });
    const linked = store.syncFirebaseIdentity({
      authUid: 'fb_uid_orphan_002',
      email: 'orphan.local@example.com',
      displayName: 'Pending Local',
      emailVerified: true,
      authProvider: 'google',
    });
    assert.equal(linked.outcome, 'reconciled');
    assert.equal(linked.user.id, pendingLocal.user.id);
    assert.equal(linked.user.emailVerified, true);
    assert.equal(linked.user.status, 'active');

    // 5. Verified reserved Super Admin email is blocked on standard user sync & isolated on super_admin_login
    assert.throws(
      () =>
        store.syncFirebaseIdentity({
          authUid: 'fb_uid_owner_001',
          email: 'kambhamapatinagarohith@gmail.com',
          displayName: 'K. Naga Rohith',
          emailVerified: true,
          authProvider: 'google',
          intent: 'login',
          channel: 'user',
        }),
      (err: Error & { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'SUPER_ADMIN_LOGIN_REQUIRED'
    );

    const owner = store.syncFirebaseIdentity({
      authUid: 'fb_uid_owner_001',
      email: 'kambhamapatinagarohith@gmail.com',
      displayName: 'K. Naga Rohith',
      emailVerified: true,
      authProvider: 'google',
      intent: 'super_admin_login',
      channel: 'super_admin',
    });
    assert.equal(owner.user.role, 'admin');
    assert.equal(owner.identityClass, 'super_admin');
    assert.ok(owner.user.id.startsWith('adm_'));

    // 6. Reload from disk and verify normal users table NEVER includes Super Admin
    const reloaded = new ServerWorkspaceStore(dir);
    assert.equal(reloaded.listUsers().length, 2);
    assert.ok(reloaded.getSuperAdminIdentity('kambhamapatinagarohith@gmail.com'));
    const health = reloaded.getRegistrationHealthSnapshot();
    assert.equal(health.totalRegisteredUsers, 2);
    assert.equal(health.cloudLinkedUsers, 2);
    assert.equal(health.counters.authDbSyncFailures, 1);
    assert.equal(health.counters.recoveredIdentities >= 1, true);
    assert.equal(health.consistency.healthy, true);

    // 7. Reconcile endpoint removes orphaned verification tokens cleanly without touching users
    const stateFile = path.join(dir, 'workspace-state.json');
    const diskState = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      verificationTokens: Array<Record<string, unknown>>;
    };
    diskState.verificationTokens.push({
      email: 'deleted.ghost@example.com',
      userId: 'usr_nonexistent',
      codeSalt: 'aa',
      codeHash: 'bb',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      attempts: 0,
    });
    fs.writeFileSync(stateFile, JSON.stringify(diskState, null, 2), 'utf8');

    const storeWithOrphan = new ServerWorkspaceStore(dir);
    assert.equal(storeWithOrphan.runIdentityConsistencyCheck().orphanedVerificationTokens, 1);
    const reconciled = storeWithOrphan.reconcileIncompleteIdentities();
    assert.equal(reconciled.purgedVerificationTokens, 1);
    assert.equal(reconciled.snapshot.consistency.healthy, true);
    assert.equal(reconciled.snapshot.totalRegisteredUsers, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Env-passcode Super Admin gateway isolates identity into superAdminIdentities without creating normal user record', () => {
  const dir = makeTempDir('env-admin');
  const prevPass = process.env.OMNIAGENT_OPERATOR_PASSCODE;
  process.env.OMNIAGENT_OPERATOR_PASSCODE = 'TestOnlyPasscode_987654!';
  try {
    const store = new ServerWorkspaceStore(dir);
    assert.equal(store.listUsers().length, 0);

    // Normal user login channel redirects reserved Super Admin email without creating a user
    const blockedOnUserChannel = store.authenticateOperatorWithReason({
      email: 'kambhamapatinagarohith@gmail.com',
      password: 'TestOnlyPasscode_987654!',
    });
    assert.equal(blockedOnUserChannel.ok, false);
    if (!blockedOnUserChannel.ok) {
      assert.equal(blockedOnUserChannel.code, 'SUPER_ADMIN_LOGIN_REQUIRED');
      assert.equal(blockedOnUserChannel.redirectTo, 'super_admin_login');
    }
    assert.equal(store.listUsers().length, 0);

    // Dedicated super_admin channel provisions isolated adm_... identity once
    const first = store.authenticateOperatorWithReason({
      email: 'kambhamapatinagarohith@gmail.com',
      password: 'TestOnlyPasscode_987654!',
      channel: 'super_admin',
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.ok(first.user.id?.startsWith('adm_'));
    assert.equal(first.user.role, 'admin');
    assert.equal(first.user.identityClass, 'super_admin');
    assert.equal(store.listUsers().length, 0);
    assert.equal(store.listSuperAdminIdentities().length, 1);

    const firstId = first.user.id;
    // Second sign-in preserves exact same isolated Super Admin record
    const second = store.authenticateOperatorWithReason({
      email: 'kambhamapatinagarohith@gmail.com',
      password: 'TestOnlyPasscode_987654!',
      channel: 'super_admin',
    });
    assert.equal(second.ok, true);
    if (second.ok) assert.equal(second.user.id, firstId);
    assert.equal(store.listUsers().length, 0);
    assert.equal(store.listSuperAdminIdentities().length, 1);
  } finally {
    if (prevPass === undefined) delete process.env.OMNIAGENT_OPERATOR_PASSCODE;
    else process.env.OMNIAGENT_OPERATOR_PASSCODE = prevPass;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyFirebaseIdToken strictly validates RS256 signature, issuer, audience, expiry, alg, and email_verified', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const otherPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const otherPrivPem = otherPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const projectId = 'metal-circlet-f4cnq';
  const nowSec = 1_800_000_000;
  const baseClaims = {
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    auth_time: nowSec - 60,
    iat: nowSec - 30,
    exp: nowSec + 3600,
    sub: 'firebaseUid12345',
    email: 'verified.user@gmail.com',
    email_verified: true,
    name: 'Verified User',
    firebase: { sign_in_provider: 'google.com' },
  };
  const keys = { kid_test_1: pubPem };

  // Valid token passes
  const validToken = signTestJwt({ alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' }, baseClaims, privPem);
  const verified = await verifyFirebaseIdToken(validToken, {
    projectId,
    nowSec,
    publicKeysByKid: keys,
  });
  assert.equal(verified.uid, 'firebaseUid12345');
  assert.equal(verified.email, 'verified.user@gmail.com');
  assert.equal(verified.emailVerified, true);
  assert.equal(verified.authProvider, 'google');

  // Wrong signature rejected
  const badSig = signTestJwt({ alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' }, baseClaims, otherPrivPem);
  await assert.rejects(
    verifyFirebaseIdToken(badSig, { projectId, nowSec, publicKeysByKid: keys }),
    /signature verification failed/i
  );

  // Expired token rejected
  const expired = signTestJwt(
    { alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' },
    { ...baseClaims, exp: nowSec - 600 },
    privPem
  );
  await assert.rejects(
    verifyFirebaseIdToken(expired, { projectId, nowSec, publicKeysByKid: keys }),
    /expired/i
  );

  // Wrong audience rejected
  const wrongAud = signTestJwt(
    { alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' },
    { ...baseClaims, aud: 'other-project' },
    privPem
  );
  await assert.rejects(
    verifyFirebaseIdToken(wrongAud, { projectId, nowSec, publicKeysByKid: keys }),
    /audience mismatch/i
  );

  // Wrong issuer rejected
  const wrongIss = signTestJwt(
    { alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' },
    { ...baseClaims, iss: 'https://evil.example.com/metal-circlet-f4cnq' },
    privPem
  );
  await assert.rejects(
    verifyFirebaseIdToken(wrongIss, { projectId, nowSec, publicKeysByKid: keys }),
    /issuer mismatch/i
  );

  // Unverified email rejected
  const unverifiedEmail = signTestJwt(
    { alg: 'RS256', kid: 'kid_test_1', typ: 'JWT' },
    { ...baseClaims, email_verified: false },
    privPem
  );
  await assert.rejects(
    verifyFirebaseIdToken(unverifiedEmail, { projectId, nowSec, publicKeysByKid: keys }),
    /verify your email/i
  );

  // alg: none downgrade rejected
  const algNone = `${toBase64Url(JSON.stringify({ alg: 'none', kid: 'kid_test_1' }))}.${toBase64Url(JSON.stringify(baseClaims))}.`;
  await assert.rejects(
    verifyFirebaseIdToken(algNone, { projectId, nowSec, publicKeysByKid: keys }),
    /Unsupported Firebase ID token signature algorithm/i
  );
});
