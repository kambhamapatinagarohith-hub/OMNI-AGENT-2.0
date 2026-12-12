import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildConversationFromAutonomousTask,
  markInterruptedConversationsOnBoot,
  mergeClientAndServerConversations,
  type PersistedConversationRecord,
} from '../acprs.ts';
import type { AutonomousTask } from '../autonomous.ts';
import {
  computeFinancial,
  computeStatistics,
  fractionDecimalConvert,
  percentageCalculation,
  ratioAndProportion,
  solveLinearOrQuadratic,
} from '../calculator.ts';
import {
  adjustColorForContrast,
  auditThemePalette,
  getContrastRatio,
  getRelativeLuminance,
  pickReadableForeground,
} from '../contrastEngine.ts';
import {
  analyzeProcessEfficiency,
  buildEnterpriseFrameworkDirective,
  calculateItsmPriority,
  compareBenchmarkMetric,
  detectEnterpriseFrameworks,
  scoreAutomationOpportunity,
} from '../enterpriseFrameworks.ts';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  verifyRecoveryCodeHash,
  verifyTotpCode,
} from '../mfa.ts';
import {
  analyzeConversationalTone,
  buildPersonalityDirective,
  executeVerifiedMathTool,
} from '../opmie.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSampleTask(overrides: Partial<AutonomousTask> = {}): AutonomousTask {
  const now = new Date().toISOString();
  return {
    id: 'task_acprs_01',
    objective: 'Audit Workday onboarding workflow and draft SOP',
    status: 'completed',
    modelId: 'gemini-3-flash-preview',
    roleId: 'general',
    triggerSource: 'manual',
    createdAt: now,
    updatedAt: now,
    completedAt: now,
    requiredResources: [],
    missingResources: [],
    planRationale: 'Audit onboarding stages and draft SOP.',
    steps: [
      {
        id: 'step_1',
        order: 1,
        title: 'Analyze onboarding steps',
        description: 'Inspect current lifecycle stages',
        agentId: 'research_analysis',
        toolName: 'analyze',
        toolArgs: {},
        dependsOn: [],
        attempts: 1,
        maxRetries: 2,
        status: 'completed',
        requiresApproval: false,
        output: { summary: 'Identified 3 approval handoffs with queue delays.' },
        finishedAt: now,
      },
    ],
    outputs: [
      {
        id: 'art_1',
        taskId: 'task_acprs_01',
        fileName: 'onboarding-sop.md',
        format: 'md',
        mimeType: 'text/markdown',
        sizeBytes: 1200,
        downloadUrl: '/api/outputs/art_1',
        extractedPreview: '# Onboarding SOP',
        verified: true,
        verificationSummary: 'Valid Markdown output',
        createdAt: now,
      },
    ],
    finalSummary: 'Completed onboarding audit and generated SOP.',
    ...overrides,
  };
}

describe('Phase 1 — RFC 6238 TOTP MFA & Single-Use Recovery Codes', () => {
  it('roundtrips Base32 encoding and verifies TOTP codes with ±1 window tolerance', () => {
    const raw = Buffer.from('12345678901234567890', 'ascii');
    const encoded = encodeBase32(raw);
    const decoded = decodeBase32(encoded);
    assert.deepEqual(decoded, raw);

    const secret = generateTotpSecret(20);
    const uri = buildOtpAuthUri({
      email: 'alice@example.com',
      secret,
      issuer: 'OMNI AGENT 2.0',
    });
    assert.ok(uri.startsWith('otpauth://totp/'));
    assert.ok(uri.includes(`secret=${secret}`));

    const baseTime = 1_750_000_000_000;
    const code = generateTotpCode(secret, baseTime);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpCode(secret, code, { timeMs: baseTime }), true);
    // ±1 time step (30s) accepted
    assert.equal(verifyTotpCode(secret, code, { timeMs: baseTime + 29_000, windowSteps: 1 }), true);
    // Far away step rejected
    assert.equal(verifyTotpCode(secret, code, { timeMs: baseTime + 180_000, windowSteps: 1 }), false);
    // Wrong code rejected
    const wrong = code === '000000' ? '111111' : '000000';
    assert.equal(verifyTotpCode(secret, wrong, { timeMs: baseTime }), false);
  });

  it('hashes and verifies recovery codes using salted HMAC-SHA256', () => {
    const codes = generateRecoveryCodes(8);
    assert.equal(codes.length, 8);
    const hashed = hashRecoveryCode(codes[0]);
    assert.notEqual(hashed.hash, codes[0]);
    assert.equal(verifyRecoveryCodeHash(codes[0], hashed), true);
    assert.equal(verifyRecoveryCodeHash(codes[0].toLowerCase().replace('-', ''), hashed), true);
    assert.equal(verifyRecoveryCodeHash('ZZZZ-9999', hashed), false);
  });
});

describe('Phase 1 — ServerWorkspaceStore: Profiles, MFA, ACPRS Isolation & Backup Recovery', () => {
  it('persists structured user profiles (with & without optional address) and MFA across restarts', () => {
    const dir = makeTempDir('omni-phase1-store-');
    try {
      const store1 = new ServerWorkspaceStore(dir);
      const admin = store1.setupInitialAdmin({
        email: 'admin@omni.test',
        password: 'StrongPassword#2026',
        displayName: 'Primary Admin',
        privacyConsent: true,
      });
      assert.equal(admin.role, 'admin');

      // Update profile without optional address first
      const p1 = store1.updateUserProfile('admin@omni.test', {
        fullName: 'K. Naga Rohith',
        organization: 'Omni Labs',
        jobTitle: 'Chief Architect',
        department: 'AI Systems',
        phone: '+91 90000 00000',
      });
      assert.equal(p1.address, undefined);
      assert.equal(p1.organization, 'Omni Labs');

      // Add optional address & enroll MFA
      const p2 = store1.updateUserProfile('admin@omni.test', {
        address: 'Hyderabad, Telangana, India',
      });
      assert.equal(p2.address, 'Hyderabad, Telangana, India');

      const enrollment = store1.beginMfaEnrollment('admin@omni.test');
      const nowMs = Date.now();
      const totp = generateTotpCode(enrollment.secret, nowMs);
      const verified = store1.confirmMfaEnrollment('admin@omni.test', totp, nowMs);
      assert.equal(verified.enabled, true);
      assert.equal(verified.recoveryCodes.length, 8);

      // Re-instantiate fresh store from disk to verify persistence
      const store2 = new ServerWorkspaceStore(dir);
      const loaded = store2.getUserProfile('admin@omni.test');
      assert.ok(loaded);
      assert.equal(loaded.fullName, 'K. Naga Rohith');
      assert.equal(loaded.organization, 'Omni Labs');
      assert.equal(loaded.address, 'Hyderabad, Telangana, India');
      assert.equal(loaded.mfaEnabled, true);
      assert.equal(loaded.recoveryCodesRemaining, 8);

      // Consume one single-use recovery code
      const recCode = verified.recoveryCodes[0];
      assert.equal(store2.verifyUserMfaCode('admin@omni.test', recCode).ok, true);
      // Same recovery code must fail on reuse
      assert.equal(store2.verifyUserMfaCode('admin@omni.test', recCode).ok, false);
      assert.equal(store2.getUserProfile('admin@omni.test')?.recoveryCodesRemaining, 7);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates rolling .bak backup and automatically recovers when primary workspace-state.json is corrupted', () => {
    const dir = makeTempDir('omni-phase1-bak-');
    try {
      const store1 = new ServerWorkspaceStore(dir);
      store1.setupInitialAdmin({
        email: 'owner@omni.test',
        password: 'StrongPassword#2026',
        displayName: 'Owner',
        privacyConsent: true,
      });
      // Second persist guarantees .bak snapshot contains owner
      store1.updateUserProfile('owner@omni.test', { organization: 'Backup Verified Corp' });
      store1.updateUserProfile('owner@omni.test', { jobTitle: 'Founder' });

      const stateFile = path.join(dir, 'workspace-state.json');
      const bakFile = `${stateFile}.bak`;
      assert.equal(fs.existsSync(stateFile), true);
      assert.equal(fs.existsSync(bakFile), true);

      // Simulate sudden power-loss corruption of primary file
      fs.writeFileSync(stateFile, '{ "corrupted_json": [', 'utf8');

      const recovered = new ServerWorkspaceStore(dir);
      const health = recovered.getStorageHealth();
      assert.equal(health.recoveredFromBackup, true);
      assert.ok(recovered.getUserByEmail('owner@omni.test'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces ACPRS persistence, zero duplicate autonomous chats, restart recovery, and strict cross-user isolation', () => {
    const dir = makeTempDir('omni-phase1-acprs-');
    try {
      const store1 = new ServerWorkspaceStore(dir);
      store1.setupInitialAdmin({
        email: 'alice@omni.test',
        password: 'AlicePassword#2026',
        displayName: 'Alice',
        privacyConsent: true,
      });
      store1.registerOperator({
        email: 'bob@omni.test',
        password: 'BobPassword#2026',
        displayName: 'Bob',
        role: 'operator',
      });

      const now = new Date().toISOString();
      const upserted = store1.upsertConversationForUser({
        id: 'conv_alice_private',
        ownerEmail: 'alice@omni.test',
        raw: {
          title: 'Alice Private Plan',
          messages: [
            { id: 'm1', role: 'user', text: 'Confidential budget plan', createdAt: now },
            { id: 'm2', role: 'assistant', text: 'Reviewed plan.', createdAt: now },
          ],
          executionState: 'running',
        },
      });
      assert.ok('record' in upserted);

      // Sync same autonomous task 3 times -> must produce exactly 1 conversation
      const task = makeSampleTask({ id: 'task_dedup_99' });
      store1.syncAutonomousTaskConversation({ task, ownerEmail: 'alice@omni.test' });
      store1.syncAutonomousTaskConversation({ task, ownerEmail: 'alice@omni.test' });
      store1.syncAutonomousTaskConversation({ task, ownerEmail: 'alice@omni.test' });

      const aliceList = store1.listConversationsForUser('alice@omni.test');
      assert.equal(aliceList.length, 2);

      // Cross-user isolation: Bob cannot read, overwrite, or delete Alice's chat
      assert.equal(store1.getConversationForUser('conv_alice_private', 'bob@omni.test'), null);
      assert.equal(store1.listConversationsForUser('bob@omni.test').length, 0);
      const bobOverwrite = store1.upsertConversationForUser({
        id: 'conv_alice_private',
        ownerEmail: 'bob@omni.test',
        raw: { title: 'Hijacked', messages: [] },
      });
      assert.ok('error' in bobOverwrite && bobOverwrite.status === 403);
      const bobDelete = store1.deleteConversationForUser('conv_alice_private', 'bob@omni.test');
      assert.equal(bobDelete.forbidden, true);
      assert.equal(bobDelete.deleted, false);

      // Restart store -> running conversation transitions to interrupted with recoveredFromRestart
      const store2 = new ServerWorkspaceStore(dir);
      const recoveredChat = store2.getConversationForUser('conv_alice_private', 'alice@omni.test');
      assert.ok(recoveredChat);
      assert.equal(recoveredChat.executionState, 'interrupted');
      assert.equal(recoveredChat.recoveredFromRestart, true);

      // Completed autonomous task conversation remains completed
      const autoChats = store2
        .listConversationsForUser('alice@omni.test')
        .filter((c) => c.linkedTaskId === 'task_dedup_99');
      assert.equal(autoChats.length, 1);
      assert.equal(autoChats[0].executionState, 'completed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('merges local and remote conversations without duplicating linked autonomous tasks', () => {
    const task = makeSampleTask({ id: 'task_merge_1' });
    const remoteRec: PersistedConversationRecord = buildConversationFromAutonomousTask({
      task,
      ownerEmail: 'alice@omni.test',
      ownerId: 'usr_alice_1',
    });
    const booted = markInterruptedConversationsOnBoot([
      { ...remoteRec, executionState: 'running' },
    ]);
    assert.equal(booted.interruptedCount, 1);
    assert.equal(booted.records[0].executionState, 'interrupted');

    const merged = mergeClientAndServerConversations(
      [
        {
          id: 'local_alias_id',
          title: 'Older local copy',
          messages: [],
          pinned: false,
          projectId: null,
          linkedTaskId: 'task_merge_1',
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      [remoteRec]
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, remoteRec.id);
    assert.equal(merged[0].messages.length, 2);
  });
});

describe('Phase 1 — OPMIE Personality & Verified Mathematical Intelligence', () => {
  it('suppresses humor and emoji in serious incident/audit contexts even when user enabled them', () => {
    const serious = analyzeConversationalTone(
      'We have a P1 production down outage impacting payroll and SOX audit compliance.',
      { tone: 'casual', allowHumor: true, allowEmoji: true }
    );
    assert.equal(serious.allowHumorNow, false);
    assert.equal(serious.allowEmojiNow, false);
    assert.equal(serious.suppressedForSeriousContext, true);

    const directive = buildPersonalityDirective(serious);
    assert.ok(directive.length > 20);

    const casual = analyzeConversationalTone(
      'Hey! Can you brainstorm three fun team lunch ideas for Friday?',
      { tone: 'casual', allowHumor: true, allowEmoji: true }
    );
    assert.equal(casual.allowHumorNow, true);
    assert.equal(casual.allowEmojiNow, true);
    assert.equal(casual.suppressedForSeriousContext, false);
  });

  it('computes verified deterministic math outputs with step-by-step explanations', () => {
    const pct = percentageCalculation({ mode: 'percent_change', a: 200, b: 250 });
    assert.equal(pct.verified, true);
    assert.equal(pct.result, 25);
    assert.ok(pct.steps.length >= 2);

    const ratio = ratioAndProportion({ a: 2, b: 5, targetA: 10 });
    assert.equal(ratio.verified, true);
    assert.equal(ratio.result, 25);

    const frac = fractionDecimalConvert({ numerator: 3, denominator: 8 });
    assert.equal(frac.verified, true);
    assert.equal(frac.result, 0.375);

    const alg = solveLinearOrQuadratic({ a: 1, b: -5, c: 6 });
    assert.equal(alg.verified, true);
    assert.ok(alg.formatted.includes('2') && alg.formatted.includes('3'));

    const stats = computeStatistics([10, 20, 30, 40, 50]);
    assert.equal(stats.verified, true);
    assert.ok(stats.steps.length >= 2);

    const fin = computeFinancial({
      mode: 'compound_interest',
      principal: 10_000,
      annualRatePct: 8,
      years: 5,
      compoundsPerYear: 1,
    });
    assert.equal(fin.verified, true);
    const finTotal =
      typeof fin.result === 'object' && fin.result !== null && 'total' in fin.result
        ? Number((fin.result as { total: unknown }).total)
        : Number(fin.result);
    assert.ok(Number.isFinite(finTotal) && Math.abs(finTotal - 14693.28) < 0.05);

    const viaTool = executeVerifiedMathTool({
      category: 'financial',
      mode: 'roi',
      cost: 1000,
      gainOrRevenue: 1450,
    });
    assert.equal(viaTool.verified, true);
    assert.deepEqual(viaTool.result, { netProfit: 450, roiPct: 45 });
  });
});

describe('Phase 1 — Unified ITSM + IACOE + PIE + Benchmarking Architecture', () => {
  it('detects multi-framework requests and enforces strict Verified vs Estimated/Illustrative tagging', () => {
    const detection = detectEnterpriseFrameworks(
      'Run a P1 incident root cause analysis (ITSM), analyze process mining cycle time bottlenecks, score this RPA automation opportunity for our IACOE, and run a KPI benchmark comparison.'
    );
    assert.equal(detection.matched, true);
    assert.equal(detection.isMultiFramework, true);
    const ids = new Set(detection.activeFrameworks.map((f) => f.id));
    assert.equal(ids.has('itsm'), true);
    assert.equal(ids.has('iacoe'), true);
    assert.equal(ids.has('pie'), true);
    assert.equal(ids.has('benchmarking'), true);

    const directive = buildEnterpriseFrameworkDirective(detection);
    assert.ok(directive && directive.includes('[Verified Data]'));

    const sla = calculateItsmPriority('high', 'high');
    assert.equal(sla.priority, 'P1');

    const opp = scoreAutomationOpportunity({
      monthlyVolume: 1200,
      minutesPerCase: 10,
      ruleStabilityScore: 5,
      dataStructuredScore: 5,
      exceptionRatePct: 5,
    });
    assert.equal(opp.tier, 'high_priority');
    assert.equal(opp.dataTag, 'estimated');

    const pie = analyzeProcessEfficiency([
      { name: 'Intake', touchMinutes: 5, waitMinutes: 15, reworkRatePct: 2 },
      { name: 'Approval', touchMinutes: 5, waitMinutes: 120, reworkRatePct: 14 },
      { name: 'Fulfillment', touchMinutes: 10, waitMinutes: 5, reworkRatePct: 1 },
    ]);
    assert.equal(pie.primaryBottleneckStage, 'Approval');
    assert.deepEqual(pie.highReworkStages, ['Approval']);
    assert.equal(pie.totalCycleMinutes, 160);

    const bench = compareBenchmarkMetric({
      metricName: 'MTTR',
      unit: 'hours',
      observedValue: 6,
      observedBasis: 'verified',
      referenceValue: 4,
      referenceBasis: 'illustrative',
      referenceLabel: 'Internal target placeholder',
      lowerIsBetter: true,
    });
    assert.equal(bench.status, 'gap_detected');
    assert.equal(bench.absoluteGap, 2);
    assert.ok(bench.disclaimer.includes('illustrative'));
  });
});

describe('Phase 1 — WCAG 2.1 Automatic Colour Adaptation & Contrast Engine', () => {
  it('computes accurate luminance/contrast ratios and validates Light & Dark palettes', () => {
    assert.equal(getRelativeLuminance('#000000'), 0);
    assert.equal(getRelativeLuminance('#ffffff'), 1);
    assert.equal(Math.round(getContrastRatio('#000000', '#ffffff')), 21);

    assert.equal(pickReadableForeground('#020617'), '#ffffff');
    assert.equal(pickReadableForeground('#ffffff'), '#0f172a');

    const adjusted = adjustColorForContrast('#cbd5e1', '#ffffff', 4.5);
    assert.ok(getContrastRatio(adjusted, '#ffffff') >= 4.5);

    const lightAudit = auditThemePalette('light');
    const darkAudit = auditThemePalette('dark');
    assert.equal(lightAudit.passedAll, true);
    assert.equal(darkAudit.passedAll, true);
  });
});
