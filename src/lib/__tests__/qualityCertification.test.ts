import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  mergeClientAndServerConversations,
  normalizeActorOwnerEmail,
  type PersistedConversationRecord,
} from '../acprs.ts';
import type { AutonomousTask } from '../autonomous.ts';
import { fractionDecimalConvert } from '../calculator.ts';
import {
  buildInitialAuditDefects,
  evaluateDocumentationCompleteness,
  evaluateProductionReadiness,
  runAiAgentReliabilityValidation,
} from '../qualityControl.ts';
import {
  buildPhase15EngineeringReportMarkdown,
  evaluate15GateCertification,
  PHASE15_RESOLVED_DEFECTS,
  runFrameworkAndPersonalityValidation,
  runMathAccuracyValidation,
} from '../qualityCertification.ts';
import { CircuitBreaker } from '../resilience.ts';
import { DEFAULT_SECURITY_POLICY } from '../securityGuard.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import {
  classifyErrorPriority,
  sanitizeDiagnosticText,
  SystemMonitor,
} from '../systemTelemetry.ts';
import { stripLeakedHtmlArtifacts, validateAndNormalizeAiResponse } from '../validation.ts';
import { runRegressionBenchmarkSuite } from '../aiEvaluation.ts';
import { buildInitialReferenceKnowledgeDocs } from '../ragEngine.ts';
import { evaluateConnectorStatuses } from '../connectors.ts';
import type { ChatSession } from '../sessions.ts';

function makeTempStoreDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('DEF-013: normalizeActorOwnerEmail strips scheduler/recovery/worker/system/auto prefixes and #session suffixes', () => {
  assert.equal(normalizeActorOwnerEmail('scheduler:Alice@Example.com'), 'alice@example.com');
  assert.equal(normalizeActorOwnerEmail('recovery:bob@corp.io#sess_123'), 'bob@corp.io');
  assert.equal(normalizeActorOwnerEmail('worker:carol@org.net'), 'carol@org.net');
  assert.equal(normalizeActorOwnerEmail('system:dave@domain.com#tab2'), 'dave@domain.com');
  assert.equal(normalizeActorOwnerEmail('auto:eve@team.dev'), 'eve@team.dev');
  assert.equal(normalizeActorOwnerEmail('workspace_operator'), null);
  assert.equal(normalizeActorOwnerEmail('scheduler:not-an-email'), null);
  assert.equal(normalizeActorOwnerEmail(''), null);
});

test('DEF-013: scheduled autonomous tasks bind to real owner email in Recent Conversations', () => {
  const dir = makeTempStoreDir('omni-def013-');
  try {
    const store = new ServerWorkspaceStore(dir);
    const now = new Date().toISOString();
    const task: AutonomousTask = {
      id: 'task_sched_01',
      objective: 'Weekly ERP reconciliation digest',
      status: 'completed',
      triggerSource: 'scheduled',
      createdAt: now,
      updatedAt: now,
      completedAt: now,
      modelId: 'gemini-4-hydrogen',
      roleId: 'general',
      ownerEmail: 'alice@example.com',
      requiredResources: [],
      missingResources: [],
      planRationale: 'Automated schedule',
      steps: [],
      outputs: [],
      finalSummary: 'Reconciliation completed cleanly with 0 exceptions.',
    };

    const synced = store.syncAutonomousTaskConversation({
      task,
      ownerEmail: 'scheduler:Alice@Example.com#cron1',
    });
    assert.ok(synced, 'scheduled task should produce a persisted conversation');
    assert.equal(synced.ownerEmail, 'alice@example.com');

    const aliceList = store.listConversationsForUser('alice@example.com', 50);
    assert.equal(aliceList.length, 1);
    assert.equal(aliceList[0].linkedTaskId, 'task_sched_01');
    assert.equal(store.listConversationsForUser('scheduler:alice@example.com', 50).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DEF-013: mergeClientAndServerConversations allows unpinning when remote or local record is newer', () => {
  const baseMsg = {
    id: 'm1',
    role: 'user' as const,
    text: 'hello',
    createdAt: '2026-12-06T10:00:00.000Z',
  };
  const localPinnedOlder: ChatSession = {
    id: 'conv_pin_1',
    title: 'Pinned thread',
    projectId: null,
    messages: [baseMsg],
    pinned: true,
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:02:00.000Z',
  };
  const remoteUnpinnedNewer: PersistedConversationRecord = {
    id: 'conv_pin_1',
    ownerId: 'usr_alice',
    ownerEmail: 'alice@example.com',
    projectId: null,
    title: 'Pinned thread',
    conversationType: 'standard',
    messages: [baseMsg],
    agentActivities: [],
    artifacts: [],
    pinned: false,
    executionState: 'completed',
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:05:00.000Z',
  };
  const merged = mergeClientAndServerConversations([localPinnedOlder], [remoteUnpinnedNewer]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pinned, false);

  // Reverse: local unpinned is newer than remote pinned
  const localUnpinnedNewer: ChatSession = {
    ...localPinnedOlder,
    pinned: false,
    updatedAt: '2026-12-06T10:09:00.000Z',
  };
  const remotePinnedOlder: PersistedConversationRecord = {
    ...remoteUnpinnedNewer,
    pinned: true,
    updatedAt: '2026-12-06T10:04:00.000Z',
  };
  const merged2 = mergeClientAndServerConversations([localUnpinnedNewer], [remotePinnedOlder]);
  assert.equal(merged2[0].pinned, false);
});

test('DEF-013: upsertConversationForUser deduplicates by idempotencyKey and returns confirmed SHA-256 receipt', () => {
  const dir = makeTempStoreDir('omni-idemp-');
  try {
    const store = new ServerWorkspaceStore(dir);
    const r1 = store.upsertConversationForUser({
      id: 'conv_a',
      ownerEmail: 'alice@example.com',
      raw: {
        title: 'First save',
        idempotencyKey: 'idem_key_123',
        messages: [{ id: 'm1', role: 'user', text: 'Persist me', createdAt: '2026-12-06T10:00:00.000Z' }],
        pinned: false,
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:02:00.000Z',
      },
    });
    assert.ok(!('error' in r1));
    assert.equal(r1.confirmed, true);
    assert.ok(r1.persistedAt.length > 0);
    assert.ok(r1.checksumSha256 && r1.checksumSha256.length === 64);

    // Retry with a different client ID but same idempotencyKey updates existing record instead of duplicating
    const r2 = store.upsertConversationForUser({
      id: 'conv_b_duplicate',
      ownerEmail: 'alice@example.com',
      raw: {
        title: 'Updated save',
        idempotencyKey: 'idem_key_123',
        messages: [
          { id: 'm1', role: 'user', text: 'Persist me', createdAt: '2026-12-06T10:00:00.000Z' },
          { id: 'm2', role: 'assistant', text: 'Saved!', createdAt: '2026-12-06T10:01:00.000Z' },
        ],
        pinned: true,
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:03:00.000Z',
      },
    });
    assert.ok(!('error' in r2));
    assert.equal(r2.record.id, 'conv_a');
    assert.equal(store.listConversationsForUser('alice@example.com', 50).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Identity Unification: multi-user & concurrent registrations keep distinct IDs, allow case-insensitive login, and isolate data', async () => {
  const dir = makeTempStoreDir('omni-identity-');
  try {
    const store = new ServerWorkspaceStore(dir);

    // Register User A and User B with distinct emails (including +tag and mixed case)
    const regA = store.registerPublicUser({
      fullName: 'Alice One',
      email: 'Alice.One+qa@Sub.Example.co.in',
      password: 'StrongPassword!A1',
      privacyConsent: true,
    });
    const regB = store.registerPublicUser({
      fullName: 'Bob Two',
      email: 'Bob.Two@Example.org',
      password: 'StrongPassword!B2',
      privacyConsent: true,
    });

    assert.notEqual(regA.user.id, regB.user.id);
    assert.equal(regA.user.email, 'alice.one+qa@sub.example.co.in');
    assert.equal(regB.user.email, 'bob.two@example.org');
    assert.equal(regA.user.role, 'operator');
    assert.equal(regB.user.role, 'operator');
    assert.equal(store.listUsers().length, 2);

    // Verify both email addresses
    store.verifyUserEmail({ email: regA.user.email, code: regA.verificationCode });
    store.verifyUserEmail({ email: regB.user.email, code: regB.verificationCode });

    // Duplicate email rejected with 409 (case-insensitive)
    assert.throws(
      () =>
        store.registerPublicUser({
          fullName: 'Alice Clone',
          email: 'ALICE.ONE+QA@sub.example.co.in',
          password: 'AnotherPassword!99',
          privacyConsent: true,
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 409
    );

    // Case-insensitive login & wrong password checks
    const loginA = store.authenticateOperatorWithReason({
      email: 'ALICE.ONE+QA@SUB.EXAMPLE.CO.IN',
      password: 'StrongPassword!A1',
    });
    assert.equal(loginA.ok, true);
    const loginB = store.authenticateOperatorWithReason({
      email: 'bob.two@example.org',
      password: 'StrongPassword!B2',
    });
    assert.equal(loginB.ok, true);
    const badPw = store.authenticateOperatorWithReason({
      email: 'bob.two@example.org',
      password: 'WrongPassword!',
    });
    assert.equal(badPw.ok, false);

    // Concurrent multi-user registrations produce unique non-overlapping rows
    const parallel = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        Promise.resolve().then(() =>
          store.registerPublicUser({
            fullName: `Parallel User ${n}`,
            email: `parallel.user.${n}@example.com`,
            password: `ParallelPass!${n}99`,
            privacyConsent: true,
          })
        )
      )
    );
    const allUsers = store.listUsers();
    assert.equal(allUsers.length, 7);
    assert.equal(new Set(allUsers.map((u) => u.id)).size, 7);
    assert.equal(new Set(parallel.map((r) => r.user.id)).size, 5);

    // Reload from disk and verify zero data loss
    const reloaded = new ServerWorkspaceStore(dir);
    assert.equal(reloaded.listUsers().length, 7);
    assert.equal(
      reloaded.authenticateOperatorWithReason({
        email: 'alice.one+qa@sub.example.co.in',
        password: 'StrongPassword!A1',
      }).ok,
      true
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Identity Unification: Super Admin email is reserved from public registration and failed persist rolls back cleanly', () => {
  const dir = makeTempStoreDir('omni-superadmin-');
  try {
    const store = new ServerWorkspaceStore(dir);
    assert.throws(
      () =>
        store.registerPublicUser({
          fullName: 'Impostor',
          email: 'KambhamapatiNagaRohith@gmail.com',
          password: 'ImpostorPassword!123',
          privacyConsent: true,
        }),
      (err: unknown) => {
        const e = err as { statusCode?: number; code?: string };
        return e.statusCode === 403 && e.code === 'SUPER_ADMIN_EMAIL_RESERVED';
      }
    );
    assert.equal(store.listUsers().length, 0);

    // Simulate persist() failure and confirm transactional rollback leaves 0 ghost users
    const origPersist = (store as unknown as { persist: () => void }).persist;
    (store as unknown as { persist: () => void }).persist = () => {
      throw new Error('Simulated disk full');
    };
    assert.throws(() =>
      store.registerPublicUser({
        fullName: 'Ghost User',
        email: 'ghost@example.com',
        password: 'GhostPassword!123',
        privacyConsent: true,
      })
    );
    (store as unknown as { persist: () => void }).persist = origPersist;
    assert.equal(store.listUsers().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Recovery snapshots: create, SHA-256 verify, tamper detection, path traversal rejection, and atomic rollback at cap', () => {
  const dir = makeTempStoreDir('omni-snap-');
  try {
    const store = new ServerWorkspaceStore(dir);
    store.upsertConversationForUser({
      id: 'conv_baseline',
      ownerEmail: 'admin@example.com',
      raw: {
        title: 'Baseline thread',
        messages: [{ id: 'm1', role: 'user', text: 'Original state', createdAt: '2026-12-06T09:00:00.000Z' }],
        createdAt: '2026-12-06T09:00:00.000Z',
        updatedAt: '2026-12-06T09:01:00.000Z',
      },
    });

    const baselineSnap = store.createRecoverySnapshot({
      label: 'Baseline Checkpoint',
      createdBy: 'admin@example.com',
      reason: 'manual',
    });
    assert.equal(baselineSnap.checksumSha256.length, 64);
    assert.equal(baselineSnap.totalConversations, 1);
    assert.equal(store.verifyRecoverySnapshot(baselineSnap.id).valid, true);

    // Path traversal attempts must be cleanly rejected
    assert.equal(store.verifyRecoverySnapshot('../workspace-state').valid, false);
    assert.equal(store.verifyRecoverySnapshot('foo/bar').valid, false);
    assert.equal(store.verifyRecoverySnapshot('..%2Fsecret').valid, false);

    // Mutate state with 14 more snapshots so we hit MAX_RECOVERY_SNAPSHOTS = 15 (oldest is baselineSnap)
    store.upsertConversationForUser({
      id: 'conv_mutated',
      ownerEmail: 'admin@example.com',
      raw: {
        title: 'Mutated thread',
        messages: [{ id: 'm2', role: 'user', text: 'After change', createdAt: '2026-12-06T09:05:00.000Z' }],
        createdAt: '2026-12-06T09:05:00.000Z',
        updatedAt: '2026-12-06T09:06:00.000Z',
      },
    });
    assert.equal(store.listConversationsForUser('admin@example.com', 50).length, 2);

    for (let i = 0; i < 14; i += 1) {
      store.createRecoverySnapshot({
        label: `Intermediate ${i}`,
        createdBy: 'admin@example.com',
        reason: 'auto_checkpoint',
      });
    }
    const allSnaps = store.listRecoverySnapshots();
    assert.equal(allSnaps.length, 15);

    // Restore oldest retained snapshot (verifies read-before-checkpoint fix prevents ENOENT)
    const oldest = allSnaps[allSnaps.length - 1];
    const restoreOutcome = store.restoreRecoverySnapshot({
      snapshotId: oldest.id,
      actor: 'admin@example.com',
    });
    assert.equal(restoreOutcome.restored.id, oldest.id);
    assert.equal(restoreOutcome.preRollbackSnapshot.reason, 'pre_rollback');
    assert.equal(store.listConversationsForUser('admin@example.com', 50).length, 1);
    assert.equal(store.listConversationsForUser('admin@example.com', 50)[0].id, 'conv_baseline');

    // Tamper test: corrupt snapshot file and confirm verification rejects it
    const latest = store.listRecoverySnapshots()[0];
    const snapFile = path.join(dir, 'snapshots', `${latest.id}.snap`);
    fs.appendFileSync(snapFile, '\n// tampered');
    const tampered = store.verifyRecoverySnapshot(latest.id);
    assert.equal(tampered.valid, false);
    assert.throws(() =>
      store.restoreRecoverySnapshot({ snapshotId: latest.id, actor: 'admin@example.com' })
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CircuitBreaker: deterministic closed -> open -> half_open -> closed & failure re-open transitions', () => {
  const t0 = 1_000_000;
  const cb = new CircuitBreaker({ name: 'test-model', failureThreshold: 2, cooldownMs: 5_000 });
  assert.equal(cb.getSnapshot(t0).state, 'closed');
  assert.equal(cb.canExecute(t0).allowed, true);

  cb.recordFailure(t0);
  assert.equal(cb.getSnapshot(t0).state, 'closed');
  cb.recordFailure(t0 + 100);
  assert.equal(cb.getSnapshot(t0 + 100).state, 'open');
  assert.equal(cb.getSnapshot(t0 + 100).totalTrips, 1);
  assert.equal(cb.canExecute(t0 + 2_000).allowed, false);
  assert.equal(cb.getSnapshot(t0 + 2_000).totalRejected, 1);

  // Cooldown elapsed (>= 5000ms after t0 + 100) -> half_open single probe
  const probeAt = t0 + 5_200;
  const probe = cb.canExecute(probeAt);
  assert.equal(probe.allowed, true);
  assert.equal(probe.state, 'half_open');
  assert.equal(cb.getSnapshot(probeAt).state, 'half_open');
  assert.equal(cb.canExecute(probeAt + 50).allowed, false); // probe already in flight

  // Failed probe re-opens circuit
  cb.recordFailure(probeAt + 100);
  assert.equal(cb.getSnapshot(probeAt + 100).state, 'open');

  // Next cooldown -> half_open -> success closes circuit
  const recoverAt = probeAt + 5_200;
  assert.equal(cb.canExecute(recoverAt).allowed, true);
  cb.recordSuccess();
  assert.equal(cb.getSnapshot(recoverAt + 10).state, 'closed');
  assert.equal(cb.getSnapshot(recoverAt + 10).totalRecovered, 1);
});

test('SystemMonitor: P0-P4 classification, 5-state operational transitions, and secret redaction', () => {
  assert.equal(
    classifyErrorPriority({ severity: 'critical', category: 'storage', recoveryStatus: 'failed' }),
    'P0'
  );
  assert.equal(
    classifyErrorPriority({ severity: 'high', category: 'auth', recoveryStatus: 'failed' }),
    'P1'
  );

  // Expanded secret redaction (DEF-015)
  const raw =
    'Cookie: omni_rt=eyJhbGciOiJIUzI1NiJ9.secretpayload; uri=otpauth://totp/Omni:alice?secret=JBSWY3DPEHPK3PXP&issuer=Omni; totp=123456; mfa_code=654321; recovery_code=ABCD-EFGH';
  const redacted = sanitizeDiagnosticText(raw, 500);
  assert.ok(!redacted.includes('secretpayload'));
  assert.ok(!redacted.includes('JBSWY3DPEHPK3PXP'));
  assert.ok(!redacted.includes('123456'));
  assert.ok(!redacted.includes('654321'));
  assert.ok(!redacted.includes('ABCD-EFGH'));

  const monitor = new SystemMonitor();
  monitor.setDependencyChecks({ aiConfigured: true, storageHealthy: true, workerRunning: true });
  assert.equal(monitor.getPublicHealth().operationalState, 'operational');

  monitor.setMaintenanceMode(true, 'Scheduled backup verification');
  assert.equal(monitor.isMaintenanceMode(), true);
  assert.equal(monitor.getPublicHealth().operationalState, 'maintenance');
  monitor.setMaintenanceMode(false);
  assert.equal(monitor.getPublicHealth().operationalState, 'operational');

  // Recovering via half_open circuit breaker
  const diagRecovering = monitor.getDiagnosticsSnapshot({
    circuitBreakers: [
      {
        name: 'gemini-4-hydrogen',
        state: 'half_open',
        consecutiveFailures: 5,
        failureThreshold: 5,
        openedAt: new Date().toISOString(),
        cooldownMs: 30000,
        nextProbeAt: null,
        totalTrips: 1,
        totalRejected: 2,
        totalRecovered: 0,
      },
    ],
  });
  assert.equal(diagRecovering.operationalState, 'recovering');

  // Storage unhealthy -> degraded/failed
  monitor.setDependencyChecks({ storageHealthy: false });
  const unhealthyState = monitor.getPublicHealth().operationalState;
  assert.ok(unhealthyState === 'failed' || unhealthyState === 'degraded');
});

test('DEF-018: fractionDecimalConvert scales decimal numerators and normalizes negative denominators', () => {
  const f1 = fractionDecimalConvert({ numerator: 1.5, denominator: 3 });
  assert.equal(f1.result, 0.5);
  assert.ok(f1.formatted.includes('1/2'));
  assert.equal(f1.verified, true);

  const f2 = fractionDecimalConvert({ numerator: 1, denominator: -2 });
  assert.equal(f2.result, -0.5);
  assert.ok(f2.formatted.includes('-1/2'));
  assert.ok(!f2.formatted.includes('/-2'));
  assert.equal(f2.verified, true);

  assert.throws(() => fractionDecimalConvert({ numerator: Number.NaN, denominator: 2 }));
  assert.throws(() => fractionDecimalConvert({ numerator: 3, denominator: 0 }));
});

test('DEF-017: stripLeakedHtmlArtifacts & validateAndNormalizeAiResponse clean prose HTML without touching code blocks', () => {
  const raw = [
    '<section><div class="wrapper"><span style="font-weight:bold">Summary</span><br>Keep `<div>` inline.</div></section>',
    '<style>body{display:none}</style><script>evil()</script><!-- comment -->',
    '```html',
    '<section><div class="wrapper">Verbatim code</div></section>',
    '```',
  ].join('\n');
  const stripped = stripLeakedHtmlArtifacts(raw);
  assert.equal(stripped.removed, true);
  const normalized = validateAndNormalizeAiResponse(raw);
  assert.ok(!normalized.text.includes('<span style='));
  assert.ok(!normalized.text.includes('<script>'));
  assert.ok(!normalized.text.includes('<style>'));
  assert.ok(!normalized.text.includes('<!-- comment -->'));
  assert.ok(normalized.text.includes('Summary'));
  assert.ok(normalized.text.includes('`<div>`'));
  assert.ok(normalized.text.includes('<section><div class="wrapper">Verbatim code</div></section>'));
});

test('Deterministic 9-domain math accuracy & enterprise framework/OPMIE validation suites pass 100%', () => {
  const mathRes = runMathAccuracyValidation();
  assert.equal(mathRes.totalDomains, 9);
  assert.equal(mathRes.passedDomains, 9);
  assert.equal(mathRes.failedChecks, 0, JSON.stringify(mathRes.checks.filter((c) => !c.passed)));
  assert.equal(mathRes.allPassed, true);

  const fwRes = runFrameworkAndPersonalityValidation();
  assert.equal(fwRes.failedChecks, 0, JSON.stringify(fwRes.checks.filter((c) => !c.passed)));
  assert.equal(fwRes.allPassed, true);
});

test('evaluate15GateCertification produces honest verdicts (PRODUCTION READY / CONDITIONALLY READY / NOT READY) and 17-section report', () => {
  assert.equal(PHASE15_RESOLVED_DEFECTS.length, 6);
  const baseDefects = buildInitialAuditDefects();
  assert.equal(baseDefects.length, 12); // backward-compat preserved

  const docs = buildInitialReferenceKnowledgeDocs();
  const agentReliability = runAiAgentReliabilityValidation(docs);
  const regressionRun = runRegressionBenchmarkSuite({
    runId: 'reg_cert_test',
    actor: 'test',
    knowledgeDocs: docs,
  });
  const docReport = evaluateDocumentationCompleteness({
    hasEnvExample: true,
    envExampleKeyCount: 12,
    hasReadme: true,
    hasMetadataJson: true,
    hasPackageJson: true,
    apiRouteCount: 72,
    frontendComponentCount: 25,
    backendLibCount: 30,
    knowledgeDocsCount: docs.length,
    unitTestFileCount: 29,
    encryptionAtRestEnabled: false,
    configuredConnectorsCount: 0,
    totalConnectorsCount: 5,
    hasPersistentSessionSecret: false,
  });
  const connectors = evaluateConnectorStatuses({});
  const securityPolicy = {
    ...DEFAULT_SECURITY_POLICY,
    requireMfaForAdmins: false,
    requireMfaForAllUsers: false,
  };
  const legacyReadiness = evaluateProductionReadiness({
    evaluatedBy: 'test',
    defects: baseDefects,
    latestRegressionRun: regressionRun,
    latestAgentReliabilityRun: agentReliability,
    docReport,
    aiConfigured: true,
    storageHealthy: true,
    workerRunning: true,
    authInitialized: true,
    encryptionAtRestEnabled: false,
    persistentSessionSecret: false,
    securityPolicy,
    connectors,
    knowledgeDocsCount: docs.length,
    knowledgeOutdatedCount: 0,
    apiErrorRatePct: 0,
    p95LatencyMs: 45,
    totalErrorsRecorded: 0,
    recoveredErrorsCount: 0,
    unrecoveredCriticalErrors: 0,
    recurringErrorGroupsCount: 0,
    dependencyVulnerabilitiesCount: 0,
    securityHeadersEnabled: true,
    wsHardeningEnabled: true,
    rbacLegacyRoutesProtected: true,
    revokedSessionsPersisted: true,
  });

  const baseInput = {
    evaluatedBy: 'qa_controller',
    operationalState: 'operational' as const,
    maintenanceMode: false,
    storageHealthy: true,
    storageHealth: {
      stateFileExists: true,
      backupFileExists: true,
      encryptionAtRest: false,
      recoveredFromBackup: false,
      recoveredInterruptedTasks: 0,
      recoveredInterruptedConversations: 0,
      stateSizeBytes: 150_000,
      lastBackupAt: new Date().toISOString(),
      totalUsers: 2,
      totalConversations: 5,
      totalTasks: 3,
      integrityChecksumSha256: 'a'.repeat(64),
    },
    snapshots: [],
    workerRunning: true,
    aiConfigured: true,
    authInitialized: true,
    encryptionAtRestEnabled: false,
    persistentSessionSecret: false,
    emailDeliveryConfigured: false,
    securityPolicy,
    connectors,
    defects: baseDefects,
    legacyReadiness,
    agentReliability,
    regressionRun,
    docReport,
    mathValidation: runMathAccuracyValidation(),
    frameworkValidation: runFrameworkAndPersonalityValidation(),
    circuitBreakers: [],
    errorsByPriority: { P0: 0, P1: 0, P2: 0, P3: 0, P4: 0 },
    unrecoveredCriticalErrors: 0,
    apiErrorRatePct: 0,
    p95LatencyMs: 45,
    apiRouteCount: 72,
    unitTestFileCount: 29,
    dependencyVulnerabilitiesCount: 0,
    itmsTrackedRequests: 10,
    itmsTokensSaved: 2500,
  };

  // Optional env keys unset -> CONDITIONALLY READY
  const conditional = evaluate15GateCertification(baseInput);
  assert.equal(conditional.totalGates, 15);
  assert.equal(conditional.failedGates, 0);
  assert.equal(conditional.verdict, 'CONDITIONALLY READY');
  assert.equal(conditional.combinedDefectCounts.total, 18);

  // Storage down (DEF-014) -> NOT READY
  const failedStorage = evaluate15GateCertification({ ...baseInput, storageHealthy: false });
  assert.equal(failedStorage.verdict, 'NOT READY');
  assert.ok(failedStorage.blockers.some((b) => b.includes('GATE-05')));

  // All prerequisites configured -> PRODUCTION READY
  const fullProd = evaluate15GateCertification({
    ...baseInput,
    encryptionAtRestEnabled: true,
    persistentSessionSecret: true,
    emailDeliveryConfigured: true,
    securityPolicy: { ...securityPolicy, requireMfaForAdmins: true },
    connectors: connectors.map((c, idx) => (idx === 0 ? { ...c, configured: true } : c)),
    snapshots: [
      {
        id: 'snap_prod_1',
        label: 'Prod baseline',
        createdAt: new Date().toISOString(),
        createdBy: 'admin',
        reason: 'manual',
        sizeBytes: 150_000,
        encrypted: true,
        checksumSha256: 'b'.repeat(64),
        totalUsers: 2,
        totalConversations: 5,
        totalTasks: 3,
      },
    ],
  });
  assert.equal(fullProd.verdict, 'PRODUCTION READY');
  assert.equal(fullProd.passedGates, 15);

  // 17-section report verification
  const md = buildPhase15EngineeringReportMarkdown(conditional, legacyReadiness, docReport);
  for (let i = 1; i <= 17; i += 1) {
    assert.ok(md.includes(`## ${i}. `), `Missing section ## ${i}. in Phase 15 report`);
  }
  assert.ok(md.includes('CONDITIONALLY READY'));
  assert.ok(md.includes('NOT VERIFIED'));
});
