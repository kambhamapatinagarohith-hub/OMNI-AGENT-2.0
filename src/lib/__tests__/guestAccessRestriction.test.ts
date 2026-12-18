import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GUEST_ACCESS_RESTRICTED_COPY,
  GUEST_CONVERSION_PROMPTS,
  GUEST_PUBLIC_CAPABILITIES,
  canAccessCapability,
  isGuestRole,
  type OmniCapability,
} from '../guestAccess.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `omni-guest-rbac-${prefix}-`));
}

test('Centralized policy: guests can access ONLY explicitly public overview capabilities', () => {
  const guestSubjects = [
    { role: 'guest', identityClass: 'guest' },
    { role: 'guest', identityClass: null },
    { role: 'operator', identityClass: 'guest' }, // tampered role with guest identityClass
    { role: 'admin', identityClass: 'guest' }, // tampered admin role with guest identityClass
    null,
    undefined,
  ];

  const publicCaps: OmniCapability[] = [
    'public_welcome',
    'public_overview',
    'public_about',
    'auth_entry',
  ];

  for (const cap of publicCaps) {
    assert.equal(GUEST_PUBLIC_CAPABILITIES.has(cap), true);
    for (const subject of guestSubjects) {
      assert.equal(
        canAccessCapability(subject, cap),
        true,
        `Public capability ${cap} should remain accessible`
      );
    }
  }
});

test('Centralized default-deny RBAC blocks guests from ALL functional studios, tools, and future capabilities', () => {
  const guestUser = { role: 'guest', identityClass: 'guest' };
  assert.equal(isGuestRole(guestUser), true);
  assert.equal(isGuestRole({ role: 'admin', identityClass: 'guest' }), true);
  assert.equal(isGuestRole({ role: 'operator', identityClass: 'user' }), false);

  const restrictedCapabilities: Array<OmniCapability | string> = [
    'ai_chat',
    'document_studio',
    'image_studio',
    'my_creations',
    'automation',
    'multi_agent',
    'erp_specialist',
    'omnimath',
    'itsm',
    'analytics',
    'file_operations',
    'personal_workspace',
    'account_settings',
    'admin',
    // Future-proof default-deny check for unmapped/new capabilities
    'future_quantum_studio',
    'new_experimental_tool',
  ];

  for (const cap of restrictedCapabilities) {
    assert.equal(
      canAccessCapability(guestUser, cap),
      false,
      `Guest must be denied access to ${cap}`
    );
    assert.equal(
      canAccessCapability(null, cap),
      false,
      `Unauthenticated subject must be denied access to ${cap}`
    );
    assert.equal(
      canAccessCapability({ role: 'admin', identityClass: 'guest' }, cap),
      false,
      `Tampered guest identity must be denied access to ${cap}`
    );
  }
});

test('Registered users, admins, and super admins preserve full authorized access', () => {
  const registeredUser = { role: 'operator', identityClass: 'user' };
  const adminUser = { role: 'admin', identityClass: 'user' };
  const superAdminUser = { role: 'operator', identityClass: 'super_admin' };

  const userCaps: OmniCapability[] = [
    'ai_chat',
    'document_studio',
    'image_studio',
    'my_creations',
    'automation',
    'multi_agent',
    'erp_specialist',
    'omnimath',
    'itsm',
    'analytics',
    'file_operations',
    'personal_workspace',
    'account_settings',
  ];

  for (const cap of userCaps) {
    assert.equal(canAccessCapability(registeredUser, cap), true);
    assert.equal(canAccessCapability(adminUser, cap), true);
    assert.equal(canAccessCapability(superAdminUser, cap), true);
  }

  // Admin capability remains protected from standard registered operators
  assert.equal(canAccessCapability(registeredUser, 'admin'), false);
  assert.equal(canAccessCapability(adminUser, 'admin'), true);
  assert.equal(canAccessCapability(superAdminUser, 'admin'), true);
});

test('Required OMNI Access-Restricted notification copy matches directive verbatim', () => {
  assert.equal(GUEST_ACCESS_RESTRICTED_COPY.heading, 'UNLOCK THE COMPLETE OMNI EXPERIENCE');
  assert.equal(
    GUEST_ACCESS_RESTRICTED_COPY.message,
    "You're currently exploring OMNI as a guest. Register for free or log in to unlock AI Chat, Document Studio, Automation, and all available productivity capabilities."
  );
  assert.equal(GUEST_ACCESS_RESTRICTED_COPY.registerAction, 'REGISTER FOR FREE');
  assert.equal(GUEST_ACCESS_RESTRICTED_COPY.loginAction, 'LOGIN TO OMNI');

  for (const [key, prompt] of Object.entries(GUEST_CONVERSION_PROMPTS)) {
    assert.equal(prompt.title, GUEST_ACCESS_RESTRICTED_COPY.heading, `Prompt ${key} heading mismatch`);
    assert.equal(
      prompt.message,
      GUEST_ACCESS_RESTRICTED_COPY.message,
      `Prompt ${key} message mismatch`
    );
    assert.equal(
      prompt.ctaLabel,
      GUEST_ACCESS_RESTRICTED_COPY.registerAction,
      `Prompt ${key} CTA mismatch`
    );
  }
});

test('ServerWorkspaceStore enforces guest restriction, immediate conversion transition, stale token rejection, and logout revocation', () => {
  const dir = makeTempDir('lifecycle');
  try {
    const store = new ServerWorkspaceStore(dir);

    // 1. Guest session created with guest identity
    const guestSession = store.startOrResumeGuestSession({
      userAgent: 'PlaywrightTest/1.0',
      ipAddress: '127.0.0.1',
    });
    assert.equal(guestSession.role, 'guest');
    assert.equal(guestSession.identityClass, 'guest');

    const guestVerified = store.verifySessionToken(guestSession.token);
    assert.equal(guestVerified.valid, true);
    assert.equal(guestVerified.identityClass, 'guest');
    assert.equal(
      canAccessCapability(
        { role: guestVerified.role, identityClass: guestVerified.identityClass },
        'document_studio'
      ),
      false
    );
    assert.equal(
      canAccessCapability(
        { role: guestVerified.role, identityClass: guestVerified.identityClass },
        'ai_chat'
      ),
      false
    );
    assert.equal(
      canAccessCapability(
        { role: guestVerified.role, identityClass: guestVerified.identityClass },
        'public_overview'
      ),
      true
    );

    // 2. Register and verify a real user account
    const signup = store.registerPublicUser({
      fullName: 'Guest Converted User',
      email: 'converted.user@example.com',
      password: 'SecurePassword!2026',
      privacyConsent: true,
      idempotencyKey: 'guest_conv_test_1',
    });
    const verifiedUser = store.verifyUserEmail({
      email: signup.user.email,
      code: signup.verificationCode,
    });
    assert.equal(verifiedUser.emailVerified, true);
    assert.equal(verifiedUser.status, 'active');

    // 3. Convert guest session to registered user (fresh) and verify guest token is immediately revoked
    const conv = store.convertGuestSessionToRegisteredUser({
      guestToken: guestSession.token,
      targetUserId: verifiedUser.id,
      targetEmail: verifiedUser.email,
      decision: 'fresh',
      consent: true,
    });
    assert.equal(conv.ok, true);

    const staleGuestCheck = store.verifySessionToken(guestSession.token);
    assert.equal(staleGuestCheck.valid, false, 'Stale guest token must fail after conversion');

    // 4. Issue registered user session and confirm full studio access
    const regSess = store.issueSessionToken({
      id: verifiedUser.id,
      email: verifiedUser.email,
      displayName: verifiedUser.displayName,
      role: verifiedUser.role,
    });
    const regVerified = store.verifySessionToken(regSess.token);
    assert.equal(regVerified.valid, true);
    assert.equal(
      canAccessCapability(
        { role: regVerified.role, identityClass: regVerified.identityClass },
        'ai_chat'
      ),
      true
    );
    assert.equal(
      canAccessCapability(
        { role: regVerified.role, identityClass: regVerified.identityClass },
        'document_studio'
      ),
      true
    );
    assert.equal(
      canAccessCapability(
        { role: regVerified.role, identityClass: regVerified.identityClass },
        'image_studio'
      ),
      true
    );

    // 5. Logout revokes session immediately
    store.revokeSessionToken(regSess.token);
    const afterLogout = store.verifySessionToken(regSess.token);
    assert.equal(afterLogout.valid, false, 'Token must be invalid after logout revocation');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Structural audit: backend routes & WebSockets enforce requireCapability and nav tagline span is removed', () => {
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');

  const expectedServerGuards = [
    "requireCapability('ai_chat', 'ai_chat')",
    "requireCapability('document_studio', 'document_studio')",
    "requireCapability('image_studio', 'image_studio')",
    "requireCapability('my_creations', 'my_creations')",
    "requireCapability('file_operations', 'file_operations')",
    "requireCapability('personal_workspace', 'save_conversations')",
    "canAccessCapability(",
  ];
  for (const snippet of expectedServerGuards) {
    assert.ok(
      serverSource.includes(snippet),
      `server.ts must enforce centralized guard snippet: ${snippet}`
    );
  }

  // Ensure the Focus Mode <nav> tagline span is no longer rendered inside main > nav
  assert.equal(
    appSource.includes('Unified AI Chat · Document Studio · Image Studio · My Creations'),
    false,
    'Nav tagline span must be removed from App.tsx'
  );
  assert.ok(
    appSource.includes('handleSelectWorkspaceView'),
    'App.tsx must route workspace navigation through centralized handleSelectWorkspaceView'
  );
});
