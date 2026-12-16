import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Content } from '@google/genai';
import {
  buildInitialReferenceKnowledgeDocs,
  createKnowledgeDocument,
  formatRagContextForPrompt,
  retrieveKnowledgeHybrid,
} from '../ragEngine.ts';
import { runRagBenchmarkComparison } from '../ragBenchmark.ts';
import { classifyRequestForItms } from '../itms/classifier.ts';
import {
  optimizeConversationContext,
  optimizeRagContextForBudget,
} from '../itms/contextOptimizer.ts';
import { getModelProfile } from '../itms/modelRegistry.ts';
import { routeToEnterpriseSpecialist } from '../multiAgentRouter.ts';
import {
  decryptAtRestWithKeyRing,
  encryptAtRest,
  encryptAtRestWithKeyRing,
  hasPermission,
  isEncryptedEnvelope,
  parseEncryptionKeyRingFromEnv,
} from '../securityGuard.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function withEnvOverrides(
  overrides: Record<string, string | undefined>,
  fn: () => void
): void {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    fn();
  } finally {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('1-2. RAG retrieves high-relevance chunks, handles synonyms, and rejects generic/irrelevant queries', () => {
  const docs = buildInitialReferenceKnowledgeDocs();

  const relevant = retrieveKnowledgeHybrid({
    query: 'How should Workday connectors handle API throttling 429 outages and dead-letter retries?',
    documents: docs,
    filters: { limit: 4 },
  });
  assert.ok(relevant.results.length >= 1);
  assert.equal(relevant.results[0].documentId, 'kb_wd_int_runbook');
  assert.ok((relevant.contextRelevanceScore ?? 0) >= 65);
  assert.equal(relevant.lowConfidenceAbstention, false);

  const genericTrap = retrieveKnowledgeHybrid({
    query: 'Help fix system error configuration and integration troubleshooting steps',
    documents: docs,
    filters: { limit: 4 },
  });
  assert.equal(genericTrap.results.length, 0);
  assert.equal(genericTrap.lowConfidenceAbstention, true);
  assert.ok(genericTrap.missingCoverageNotice);

  const outOfScope = retrieveKnowledgeHybrid({
    query: 'Kubernetes etcd Raft leader election quorum split-brain recovery procedure',
    documents: docs,
    filters: { limit: 4 },
  });
  assert.equal(outOfScope.results.length, 0);
  assert.equal(outOfScope.lowConfidenceAbstention, true);
});

test('3-4. RAG eliminates near-duplicate chunks and applies adaptive Top-K tail pruning', () => {
  const docs = buildInitialReferenceKnowledgeDocs();
  const mirrorCopy = createKnowledgeDocument({
    id: 'kb_wd_mirror',
    title: 'Workday Integration Governance Mirror Copy',
    fileName: 'wd-mirror.md',
    format: 'md',
    status: 'active',
    actor: 'test',
    metadata: { ...docs[0].metadata },
    content: docs[0].content,
  });

  const res = retrieveKnowledgeHybrid({
    query: 'Workday Studio OAuth 2.0 ISU ISSG authentication policy and 4 hours Tier-1 payroll SLA',
    documents: [...docs, mirrorCopy],
    filters: { limit: 5 },
  });

  assert.ok(res.results.length >= 1 && res.results.length <= 4);
  assert.ok((res.deduplicatedCount ?? 0) >= 1, 'Duplicate mirror chunks must be suppressed');
  const excerpts = res.results.map((r) => r.excerpt);
  assert.equal(new Set(excerpts).size, excerpts.length, 'No duplicate excerpts returned');
});

test('5. Independent RAG benchmark proves relevance improvement >= 85/100 with lower tokens and low latency', () => {
  const report = runRagBenchmarkComparison();
  assert.ok(
    report.baseline.overallRelevanceScore < 80,
    `Expected baseline < 80, got ${report.baseline.overallRelevanceScore}`
  );
  assert.ok(
    report.optimized.overallRelevanceScore >= 85,
    `Expected optimized score >= 85, got ${report.optimized.overallRelevanceScore}`
  );
  assert.ok(report.scoreDelta >= 12, `Expected substantial score improvement, got +${report.scoreDelta}`);
  assert.equal(report.optimized.abstentionAccuracy, 100);
  assert.equal(report.optimized.duplicateRatePct, 0);
  assert.ok(report.optimized.avgLatencyMs < 20, `Expected < 20ms latency, got ${report.optimized.avgLatencyMs}ms`);
  assert.ok(
    report.optimized.avgPromptTokens <= report.baseline.avgPromptTokens,
    `Expected token efficiency improvement (${report.optimized.avgPromptTokens} <= ${report.baseline.avgPromptTokens})`
  );
});

test('6-7. Low-confidence RAG emits grounding notice and unrelated old conversation turns are excluded', () => {
  const docs = buildInitialReferenceKnowledgeDocs();
  const missingRag = retrieveKnowledgeHybrid({
    query: 'Explain quantum photonic error correction thresholds',
    documents: docs,
    filters: { limit: 4 },
  });
  assert.equal(missingRag.results.length, 0);
  assert.equal(missingRag.lowConfidenceAbstention, true);

  const partialRag = retrieveKnowledgeHybrid({
    query: 'Explain quantum photonic error correction thresholds in Workday Payroll',
    documents: docs,
    filters: { limit: 4 },
  });
  assert.equal(partialRag.lowConfidenceAbstention, true);
  assert.ok(partialRag.missingCoverageNotice);
  assert.ok(formatRagContextForPrompt(partialRag).includes('Confidence Notice'));

  const promptBlock = formatRagContextForPrompt(missingRag);
  assert.ok(promptBlock.includes('INSUFFICIENT CONFIDENCE'));

  const profile = getModelProfile('gemini-3.5-flash-lite');
  const classification = classifyRequestForItms({
    prompt: 'Explain quantum photonic error correction thresholds',
    modelProfile: profile,
    messageCount: 1,
    specialistDecision: routeToEnterpriseSpecialist('quantum photonic error correction'),
  });
  const budgeted = optimizeRagContextForBudget({
    ragResult: missingRag,
    classification,
    ragTokenBudget: 400,
  });
  assert.ok(budgeted.formattedPromptBlock.includes('KNOWLEDGE BASE GROUNDING NOTICE'));

  // Unrelated historical turn outside recency window must not enter context just because of recency
  const contents: Content[] = [
    { role: 'user', parts: [{ text: 'Recipe for baking sourdough bread with rosemary and olive oil.' }] },
    { role: 'model', parts: [{ text: 'Preheat oven to 450F and score dough deeply.' }] },
    { role: 'user', parts: [{ text: 'What is the weather in Tokyo in April?' }] },
    { role: 'model', parts: [{ text: 'April in Tokyo averages mild spring temperatures.' }] },
    { role: 'user', parts: [{ text: 'Compare Python list comprehension vs generator expressions.' }] },
    { role: 'model', parts: [{ text: 'Generators evaluate lazily in O(1) extra memory.' }] },
    { role: 'user', parts: [{ text: 'Remind me how Workday ISU OAuth 2.0 domain security works.' }] },
    { role: 'model', parts: [{ text: 'Assign least-privilege ISSG domain security policies.' }] },
    { role: 'user', parts: [{ text: 'List the three Workday EIB retry rules and SLA limits.' }] },
  ];

  const optimizedHistory = optimizeConversationContext({
    contents,
    currentPrompt: 'List the three Workday EIB retry rules and SLA limits.',
    historyTokenBudget: 240,
    activePromptTokenBudget: 600,
    mode: 'balanced',
    compactionStage: 'moderate',
  });
  const keptText = optimizedHistory.contents
    .flatMap((c) => (c.parts ?? []).map((p) => ('text' in p && p.text ? p.text : '')))
    .join(' ');
  assert.ok(!keptText.includes('sourdough bread'), 'Unrelated old conversation topic must be excluded');
});

test('8-9. Encryption at rest verifies real ciphertext on disk, encrypts .bak backups, handles key rotation, and fails honestly if key missing', () => {
  // Missing key while ENCRYPTION_AT_REST=true must NEVER falsely claim encryptionAtRest=true
  const misconfigDir = makeTempDir('omni_enc_misconfig_');
  try {
    withEnvOverrides(
      {
        ENCRYPTION_AT_REST: 'true',
        OMNIAGENT_DATA_ENCRYPTION_KEY: '',
        OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS: '',
      },
      () => {
        const store = new ServerWorkspaceStore(misconfigDir);
        const audit = store.verifyStorageEncryptionAtRest();
        assert.equal(audit.misconfigured, true);
        assert.equal(audit.encryptionActive, false);
        assert.equal(audit.roundTripVerified, false);
        assert.equal(store.isEncryptionAtRestEnabled(), false);
        assert.equal(store.getStorageHealth().encryptionAtRest, false);
      }
    );
  } finally {
    fs.rmSync(misconfigDir, { recursive: true, force: true });
  }

  // Real AES-256-GCM encryption + backup encryption + key rotation v1 -> v2
  const encDir = makeTempDir('omni_enc_real_');
  const oldKeyV1 = 'legacy-key-v1-super-secret-entropy-123456';
  const newKeyV2 = 'rotated-key-v2-enterprise-secret-9876543210';
  try {
    withEnvOverrides(
      {
        ENCRYPTION_AT_REST: 'true',
        OMNIAGENT_DATA_ENCRYPTION_KEY: oldKeyV1,
        OMNIAGENT_DATA_ENCRYPTION_KEY_ID: 'v1-old',
        OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS: '',
      },
      () => {
        const store1 = new ServerWorkspaceStore(encDir);
        store1.createTenant({
          id: 'tenant-acme',
          name: 'Acme Security Corp',
          actor: 'system_test',
        });
        const created = store1.registerPublicUser({
          email: 'alice.sec@acme-corp.example',
          fullName: 'Alice Security',
          tenantId: 'tenant-acme',
          password: 'StrongPassword!99',
          privacyConsent: true,
        });
        assert.ok(created.user.id);
        store1.verifyUserEmail({
          email: 'alice.sec@acme-corp.example',
          code: created.verificationCode,
        });
        // Trigger second persist so .bak is also created
        const convSaved = store1.upsertConversationForUser({
          id: 'conv_secret_1',
          ownerEmail: 'alice.sec@acme-corp.example',
          ownerId: created.user.id,
          tenantId: 'tenant-acme',
          raw: {
            title: 'Payroll Investigation',
            messages: [
              { role: 'user', text: 'Confidential payroll reconciliation amount $912,400' },
            ],
          },
        });
        assert.equal('confirmed' in convSaved && convSaved.confirmed, true);

        const stateRaw = fs.readFileSync(path.join(encDir, 'workspace-state.json'), 'utf8');
        const bakRaw = fs.readFileSync(path.join(encDir, 'workspace-state.json.bak'), 'utf8');
        assert.ok(stateRaw.startsWith('enc:v2:v1-old:'));
        assert.ok(bakRaw.startsWith('enc:v2:v1-old:'));
        assert.ok(!stateRaw.includes('alice.sec@acme-corp.example'));
        assert.ok(!stateRaw.includes('$912,400'));
        assert.ok(!bakRaw.includes('alice.sec@acme-corp.example'));
        assert.equal(store1.verifyStorageEncryptionAtRest().roundTripVerified, true);
      }
    );

    // Rotate key to v2-prod with oldKeyV1 in OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS
    withEnvOverrides(
      {
        ENCRYPTION_AT_REST: 'true',
        OMNIAGENT_DATA_ENCRYPTION_KEY: newKeyV2,
        OMNIAGENT_DATA_ENCRYPTION_KEY_ID: 'v2-prod',
        OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS: `v1-old:${oldKeyV1}`,
      },
      () => {
        const store2 = new ServerWorkspaceStore(encDir);
        const audit2 = store2.verifyStorageEncryptionAtRest();
        assert.equal(audit2.roundTripVerified, true);
        assert.equal(audit2.stateEnvelopeFormat, 'enc:v2');
        assert.equal(audit2.backupEnvelopeFormat, 'enc:v2');
        assert.equal(audit2.plaintextLeakDetected, false);
        const user = store2.getUserByEmail('alice.sec@acme-corp.example');
        assert.ok(user, 'User created under v1 key must remain readable after v2 rotation');
        const conv = store2.getConversationForUser('conv_secret_1', 'alice.sec@acme-corp.example');
        assert.ok(conv, 'Conversation created under v1 key must survive rotation');

        const stateRaw2 = fs.readFileSync(path.join(encDir, 'workspace-state.json'), 'utf8');
        assert.ok(stateRaw2.startsWith('enc:v2:v2-prod:'));
      }
    );

    // Also verify v1 legacy envelope decrypts through key ring and tampered ciphertext throws
    const v1Cipher = encryptAtRest('{"ok":true}', oldKeyV1);
    const v2Cipher = encryptAtRestWithKeyRing('{"ok":true}', { secret: newKeyV2, keyId: 'v2-prod' });
    const parsedRing = parseEncryptionKeyRingFromEnv({
      ENCRYPTION_AT_REST: 'true',
      OMNIAGENT_DATA_ENCRYPTION_KEY: newKeyV2,
      OMNIAGENT_DATA_ENCRYPTION_KEY_ID: 'v2-prod',
      OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS: oldKeyV1,
    });
    assert.ok(parsedRing.keyRing);
    assert.equal(decryptAtRestWithKeyRing(v1Cipher, parsedRing.keyRing!), '{"ok":true}');
    assert.equal(decryptAtRestWithKeyRing(v2Cipher, parsedRing.keyRing!), '{"ok":true}');
    assert.equal(isEncryptedEnvelope(v2Cipher), true);
    assert.throws(() => {
      decryptAtRestWithKeyRing(`${v2Cipher.slice(0, -4)}AAAA`, parsedRing.keyRing!);
    });
  } finally {
    fs.rmSync(encDir, { recursive: true, force: true });
  }
});

test('10-12. Enforces multi-tenant knowledge & user isolation, RBAC bounds, and registration/login flow', () => {
  const dir = makeTempDir('omni_tenant_rbac_');
  try {
    const store = new ServerWorkspaceStore(dir);
    store.createTenant({ id: 'tenant-alpha', name: 'Alpha Corp', actor: 'system_test' });
    store.createTenant({ id: 'tenant-beta', name: 'Beta Corp', actor: 'system_test' });

    // Register & verify user A in tenant-alpha, assign editor role
    const regA = store.registerPublicUser({
      email: 'editor.alpha@alpha.example',
      fullName: 'Alpha Editor',
      tenantId: 'tenant-alpha',
      password: 'AlphaPassword!2026',
      privacyConsent: true,
    });
    assert.ok(regA.user.id);
    store.verifyUserEmail({
      email: 'editor.alpha@alpha.example',
      code: regA.verificationCode,
    });
    store.updateUserRole(regA.user.id, 'editor');

    const loginA = store.authenticateOperatorWithReason({
      email: 'editor.alpha@alpha.example',
      password: 'AlphaPassword!2026',
    });
    assert.equal(loginA.ok, true);
    if (!loginA.ok) throw new Error('Expected loginA to succeed');
    const issuedA = store.issueSessionToken({
      id: loginA.user.id,
      email: loginA.user.email,
      displayName: loginA.user.displayName,
      role: loginA.user.role,
      tenantId: 'tenant-alpha',
    });
    const sessionA = store.verifySessionToken(issuedA.token);
    assert.equal(sessionA.valid, true);
    assert.equal(sessionA.tenantId, 'tenant-alpha');
    assert.equal(sessionA.role, 'editor');

    // Register & verify user B in tenant-beta as viewer
    const regB = store.registerPublicUser({
      email: 'viewer.beta@beta.example',
      fullName: 'Beta Viewer',
      tenantId: 'tenant-beta',
      password: 'BetaPassword!2026',
      privacyConsent: true,
    });
    store.verifyUserEmail({
      email: 'viewer.beta@beta.example',
      code: regB.verificationCode,
    });
    store.updateUserRole(regB.user.id, 'viewer');

    // Save private conversations for each user
    store.upsertConversationForUser({
      id: 'conv_alpha_1',
      ownerEmail: 'editor.alpha@alpha.example',
      ownerId: regA.user.id,
      tenantId: 'tenant-alpha',
      raw: {
        title: 'Alpha Confidential Plan',
        messages: [{ role: 'user', text: 'Alpha launch pricing $42' }],
      },
    });
    assert.equal(
      store.getConversationForUser('conv_alpha_1', 'viewer.beta@beta.example', 'tenant-beta'),
      null,
      'User B must never read User A conversation'
    );

    // Tenant-scoped custom knowledge document isolation
    const alphaDoc = createKnowledgeDocument({
      id: 'kb_alpha_secret',
      tenantId: 'tenant-alpha',
      title: 'Alpha Internal ERP Runbook',
      fileName: 'alpha-runbook.md',
      format: 'md',
      sourceType: 'upload',
      status: 'active',
      actor: 'editor.alpha@alpha.example',
      metadata: {
        platform: 'workday',
        module: 'Payroll',
        version: 'v1',
        businessProcess: 'Payroll Cutover',
        classification: 'internal',
      },
      content: 'Alpha secret cutover key ZEBRA-ALPHA-991 applies only to tenant-alpha.',
    });
    store.upsertKnowledgeDoc(alphaDoc);

    const alphaDocs = store.listKnowledgeDocs({ tenantId: 'tenant-alpha' });
    const betaDocs = store.listKnowledgeDocs({ tenantId: 'tenant-beta' });
    assert.ok(alphaDocs.some((d) => d.id === 'kb_alpha_secret'));
    assert.ok(!betaDocs.some((d) => d.id === 'kb_alpha_secret'));

    const crossTenantRag = retrieveKnowledgeHybrid({
      query: 'ZEBRA-ALPHA-991 cutover key',
      documents: betaDocs,
      filters: { tenantId: 'tenant-beta' },
    });
    assert.equal(crossTenantRag.results.length, 0);

    // Role boundaries: Viewer is strictly read-only; Editor lacks security/admin; Super Admin preserves authority
    assert.equal(hasPermission('viewer', 'dashboard.read'), true);
    assert.equal(hasPermission('viewer', 'knowledge.read'), true);
    assert.equal(hasPermission('viewer', 'tasks.execute'), false);
    assert.equal(hasPermission('viewer', 'knowledge.write'), false);

    assert.equal(hasPermission('editor', 'knowledge.write'), true);
    assert.equal(hasPermission('editor', 'security.read'), false);
    assert.equal(hasPermission('editor', 'security.manage'), false);
    assert.equal(hasPermission('editor', 'users.manage'), false);
    assert.equal(hasPermission('editor', 'super_admin.governance'), false);

    assert.equal(hasPermission('admin', 'super_admin.governance'), true);
    assert.equal(hasPermission('admin', 'security.manage'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
