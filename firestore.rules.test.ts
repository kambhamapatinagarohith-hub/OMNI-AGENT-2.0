import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8')) as {
  entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number }> }>;
  firestore: Record<string, { schema: { $ref: string } }>;
};

test('Firestore rules: Phase 1–6 Eight Pillars & Dirty Dozen structural assertions', () => {
  // 1. Rules version & global default-deny catch-all first
  assert.match(rules, /^rules_version = '2';/);
  const catchAllIdx = rules.indexOf('match /{document=**}');
  const firstCollectionIdx = rules.indexOf('match /users/{uid}');
  assert.ok(catchAllIdx > 0 && catchAllIdx < firstCollectionIdx, 'Default deny catch-all must appear first');
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. Every collection declared in firebase-blueprint.json has an explicit match block
  for (const colPath of Object.keys(blueprint.firestore)) {
    const leaf = colPath.includes('/message_chunks/')
      ? 'match /message_chunks/{chunkId}'
      : colPath.includes('/conversations/')
        ? 'match /conversations/{conversationId}'
        : `match ${colPath}`;
    assert.ok(rules.includes(leaf), `Missing match block for blueprint collection ${colPath}`);
  }

  // 3. No blanket authenticated reads or custom-claim roles
  assert.doesNotMatch(rules, /allow (read|get|list):\s*if isSignedIn\(\)\s*;/);
  assert.doesNotMatch(rules, /request\.auth\.token\.(role|admin)/);

  // 4. Dirty Dozen #3: email spoofing requires email_verified == true
  assert.match(rules, /request\.auth\.token\.email_verified == true/);

  // 5. Dirty Dozen #2 & #7: Super Admin email strictly excluded from /users; non-owner locked to operator; super admin cannot be demoted or deleted
  assert.match(rules, /!isBootstrappedOwner\(\)/);
  assert.match(rules, /incoming\(\)\.email != 'kambhamapatinagarohith@gmail\.com'/);
  assert.match(rules, /incoming\(\)\.role == 'operator'/);
  assert.match(rules, /existing\(\)\.email != 'kambhamapatinagarohith@gmail\.com'/);
  assert.match(rules, /match \/super_admins\/\{uid\}[\s\S]*allow delete: if false;/);
  assert.match(rules, /match \/role_delegations\/\{delegationId\}[\s\S]*allow delete: if false;/);
  assert.match(rules, /function isValidDelegatableRole\(role\)/);
  assert.doesNotMatch(rules, /function isValidDelegatableRole\(role\)\s*\{[^}]*'admin'/);

  // 6. Dirty Dozen #6: strict hasAll + hasOnly + affectedKeys().hasOnly() on every entity
  for (const helper of [
    'isValidUserProfile',
    'isValidAdminRecord',
    'isValidUserConversation',
    'isValidConversationMessageChunk',
    'isValidRegistrationEvent',
    'isValidSuperAdminIdentity',
    'isValidRoleDelegation',
  ]) {
    assert.ok(rules.includes(`function ${helper}(`), `Missing validation helper ${helper}`);
  }
  assert.ok((rules.match(/\.affectedKeys\(\)\.hasOnly\(/g) || []).length >= 7);

  // 7. Dirty Dozen #9: strict server timestamp validation
  assert.ok((rules.match(/== request\.time/g) || []).length >= 7);

  // 8. Dirty Dozen #10: ID regex and size hardening
  assert.match(rules, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  assert.match(rules, /id\.size\(\) <= 128/);

  // 9. Dirty Dozen #11 & #13: Master Gate checks active parent /users/{uid} and parent conversation, bounds tail & chunks
  assert.match(rules, /isParentUserActive\(uid\)/);
  assert.match(rules, /isParentConversationOwned\(uid, conversationId\)/);
  assert.match(rules, /data\.messages\.size\(\) <= 200/);
  assert.match(rules, /data\.messages\.size\(\) <= 60/);
  assert.match(rules, /data\.messageCount == data\.messages\.size\(\)/);
  assert.match(rules, /data\.messages\[0\] is map/);

  // 10. Dirty Dozen #12: registration_events are append-only & admin-readable only
  assert.match(rules, /match \/registration_events\/\{eventId\}[\s\S]*allow get: if isValidId\(eventId\) && isAdmin\(\);[\s\S]*allow list: if isAdmin\(\);[\s\S]*allow update: if false;\s*allow delete: if false;/);

  // 11. Blueprint maxLength synchronicity check
  assert.equal(blueprint.entities.UserProfile.properties.displayName.maxLength, 80);
  assert.ok(rules.includes('data.displayName.size() <= 80'));
  assert.equal(blueprint.entities.UserProfile.properties.address.maxLength, 240);
  assert.ok(rules.includes('data.address.size() <= 240'));
  assert.equal(blueprint.entities.UserConversation.properties.title.maxLength, 160);
  assert.ok(rules.includes('data.title.size() <= 160'));
  assert.equal(blueprint.entities.UserConversation.properties.rollingSummary.maxLength, 2500);
  assert.ok(rules.includes('data.rollingSummary.size() <= 2500'));
});
