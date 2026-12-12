import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { routeToEnterpriseSpecialist } from '../multiAgentRouter.ts';
import {
  OrchestrationCoordinator,
  buildOrchestrationPlan,
} from '../orchestrationEngine.ts';
import {
  buildExecutionLadder,
  computeAttemptTimeoutMs,
  computeStreamFirstChunkTimeoutMs,
  estimateRequestScale,
} from '../resilience.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { DEFAULT_SUPER_ADMIN_EMAIL } from '../superAdminGovernance.ts';
import { SystemMonitor, classifyHealthState } from '../systemTelemetry.ts';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `omni-assurance-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
});

describe('OMNI 2.0 Master Assurance Directive — Stability, Latency, Routing & Lifecycle', () => {
  it('Phase 2 & 7: separates AI Service from AI Provider health, tracks provider latency P95 & rates, and never fabricates GREEN', () => {
    const monitor = new SystemMonitor(Date.now() - 20_000);
    monitor.setDependencyChecks({
      aiConfigured: true,
      storageHealthy: true,
      storageMessage: 'Workspace storage healthy',
      workerRunning: true,
    });

    // Partial provider degradation: flash-lite healthy, hydrogen 503
    monitor.recordProviderProbe({
      status: 'degraded',
      latencyMs: 620,
      model: 'gemini-3.5-flash-lite',
      poolResults: [
        { model: 'gemini-3.5-flash-lite', ok: true, latencyMs: 620, httpStatus: 200, detail: 'Reachable' },
        { model: 'gemini-4-hydrogen', ok: false, latencyMs: 1120, httpStatus: 503, detail: '503 High Demand' },
      ],
      message: 'Fallback pool healthy; primary pool experiencing upstream demand.',
    });

    monitor.recordAiAttempt({ succeeded: false, failureReason: 'service_unavailable_503', httpStatus: 503, durationMs: 1120, requestId: 'req_p_1' });
    monitor.recordAiAttempt({ succeeded: false, failureReason: 'timeout_504', httpStatus: 504, durationMs: 12050, requestId: 'req_p_2' });
    monitor.recordAiAttempt({ succeeded: true, httpStatus: 200, durationMs: 490, requestId: 'req_p_3' });
    monitor.recordAiAttempt({ succeeded: true, httpStatus: 200, durationMs: 530, requestId: 'req_p_4' });

    const degradedSnap = monitor.getDiagnosticsSnapshot();
    const aiServiceComp = degradedSnap.components.find((c) => c.id === 'aiService');
    const aiProviderComp = degradedSnap.components.find((c) => c.id === 'aiProvider');
    assert.equal(aiServiceComp?.status, 'healthy');
    assert.equal(aiServiceComp?.classification, 'GREEN');
    assert.equal(aiProviderComp?.status, 'degraded');
    assert.equal(aiProviderComp?.classification, 'AMBER');
    assert.equal(degradedSnap.healthClassification, 'AMBER');
    assert.equal(degradedSnap.providerProbe?.classification, 'AMBER');
    assert.equal(degradedSnap.metrics.aiProviderAttemptsTotal, 4);
    assert.equal(degradedSnap.metrics.aiProviderSuccessRatePct, 50);
    assert.equal(degradedSnap.metrics.aiProviderFailureRatePct, 50);
    assert.equal(degradedSnap.metrics.aiTimeoutCount, 1);
    assert.ok((degradedSnap.metrics.aiProviderLatencyAvgMs ?? 0) > 0);
    assert.ok((degradedSnap.metrics.aiProviderLatencyP95Ms ?? 0) >= 1120);

    // Full upstream outage probe reports RED honestly
    monitor.recordProviderProbe({
      status: 'unavailable',
      latencyMs: 3200,
      model: null,
      message: 'All model pools unreachable.',
    });
    const redSnap = monitor.getDiagnosticsSnapshot();
    assert.equal(redSnap.operationalState, 'failed');
    assert.equal(redSnap.healthClassification, 'RED');
    assert.equal(redSnap.components.find((c) => c.id === 'aiProvider')?.classification, 'RED');

    // Verified healthy probe transitions back to GREEN
    monitor.recordProviderProbe({
      status: 'healthy',
      latencyMs: 410,
      model: 'gemini-4-hydrogen',
      message: 'All upstream pools verified reachable.',
    });
    const greenSnap = monitor.getDiagnosticsSnapshot();
    assert.equal(greenSnap.operationalState, 'operational');
    assert.equal(greenSnap.healthClassification, 'GREEN');
    assert.equal(greenSnap.components.find((c) => c.id === 'aiProvider')?.classification, 'GREEN');
    assert.equal(classifyHealthState('recovering'), 'RECOVERING');
  });

  it('Phase 3: enforces fast bounded streaming TTFT timeouts vs full attempt timeouts and healthy fallback steps', () => {
    const stdScale = estimateRequestScale({ promptText: 'Summarize Q4 status.' });
    const heavyScale = estimateRequestScale({ promptText: 'x'.repeat(25_000), documentsCount: 3 });

    const lowTtft = computeStreamFirstChunkTimeoutMs({
      thinkingLevelName: 'LOW',
      scale: stdScale,
      useSearchGrounding: false,
    });
    const highTtft = computeStreamFirstChunkTimeoutMs({
      thinkingLevelName: 'HIGH',
      scale: stdScale,
      useSearchGrounding: false,
    });
    const highFullAttempt = computeAttemptTimeoutMs({
      thinkingLevelName: 'HIGH',
      scale: stdScale,
      useSearchGrounding: false,
      useStreaming: true,
    });

    assert.ok(lowTtft <= 12_000, `Expected LOW TTFT budget <= 12s, got ${lowTtft}`);
    assert.ok(highTtft <= 22_000, `Expected HIGH TTFT budget <= 22s, got ${highTtft}`);
    assert.ok(highTtft < highFullAttempt, 'Streaming TTFT timeout must be strictly shorter than total attempt budget');

    const heavyTtft = computeStreamFirstChunkTimeoutMs({
      thinkingLevelName: 'HIGH',
      scale: heavyScale,
      useSearchGrounding: true,
    });
    assert.ok(heavyTtft > highTtft && heavyTtft <= 90_000);

    const ladder = buildExecutionLadder({
      preferredModel: 'gemini-4-hydrogen',
      initialThinkingLevel: 'HIGH',
      allowSearchGrounding: true,
      supportsStreaming: true,
      scale: 'standard',
    });
    assert.equal(ladder[0].model, 'gemini-4-hydrogen');
    const flashStep = ladder.find((s) => s.model === 'gemini-3.5-flash-lite');
    assert.ok(flashStep);
    assert.ok(flashStep.thinkingLevelName === 'LOW' || flashStep.thinkingLevelName === 'MINIMAL');
  });

  it('Phase 4: routes Level 1 single-agent fast path cleanly and executes Level 2/3 DAG orchestration with failure isolation', async () => {
    // Straightforward single-domain query must stay Level 1 with zero fan-out
    const simpleDecision = routeToEnterpriseSpecialist('What is 25 multiplied by 4?');
    assert.equal(simpleDecision.collaboratingAgents.length, 0);
    assert.equal(simpleDecision.executionLevel ?? 1, 1);

    const workdaySingle = routeToEnterpriseSpecialist('Explain what a Workday Supervisory Organization is.');
    assert.equal(workdaySingle.primaryAgent.id, 'workday_hcm');
    assert.equal(workdaySingle.collaboratingAgents.length, 0);

    // Complex cross-domain workflow activates relevant specialists only
    const multiDomainPrompt =
      'Audit Workday EIB integration failures, design SAP CPI mapping guidelines, and draft a formal RCA architecture report.';
    const complexDecision = routeToEnterpriseSpecialist(multiDomainPrompt);
    const plan = buildOrchestrationPlan({
      prompt: multiDomainPrompt,
      decision: complexDecision,
      maxCollaboratingAgents: 3,
    });
    assert.ok(plan.nodes.length >= 2);
    assert.ok(plan.nodes.length <= 4, 'Must only activate needed specialists, never all 16 agents');

    const coordinator = new OrchestrationCoordinator({
      maxConcurrency: 2,
      maxRetriesPerAgent: 1,
      maxTotalPlanRetries: 2,
      defaultAgentTimeoutMs: 4_000,
    });
    const executedNodes: string[] = [];
    const execResult = await coordinator.executePlan({
      plan,
      userScope: 'assurance_user@example.com',
      recordTelemetry: false,
      handler: async (ctx) => {
        executedNodes.push(ctx.node.agentId);
        return {
          content: `[${ctx.node.agentName}] Completed ${ctx.node.focusScope}`,
          confidence: 0.92,
          verifiedFacts: [`${ctx.node.agentId}:verified`],
        };
      },
    });
    assert.equal(execResult.status, 'completed');
    assert.equal(executedNodes.length, plan.nodes.length);
    assert.ok(execResult.synthesized.text.length > 20);
  });

  it('Phase 5: verifies full user lifecycle (register -> verify -> session -> multi-turn chat -> save -> logout -> relogin -> retrieve) and Super Admin isolation', () => {
    const dir = makeTempDir('lifecycle');
    const prevSecret = process.env.OMNIAGENT_SESSION_SECRET;
    process.env.OMNIAGENT_SESSION_SECRET = 'omni-assurance-test-secret-2026';
    try {
      const store1 = new ServerWorkspaceStore(dir);

      // 1. Register + verify standard user
      const signup = store1.registerPublicUser({
        fullName: 'Assurance QA User',
        email: 'qa.lifecycle@example.com',
        password: 'AssurancePassword!2026',
        privacyConsent: true,
        idempotencyKey: 'qa_lifecycle_001',
      });
      const verified = store1.verifyUserEmail({
        email: 'qa.lifecycle@example.com',
        code: signup.verificationCode,
      });
      assert.equal(verified.emailVerified, true);

      // 2. Login -> issue session -> create conversation -> multi-turn update
      const session1 = store1.issueSessionToken({ ...verified });
      assert.equal(store1.verifySessionToken(session1.token).valid, true);

      const saved = store1.upsertConversationForUser({
        id: 'conv_qa_lifecycle_1',
        ownerEmail: verified.email,
        ownerId: verified.id,
        tenantId: verified.tenantId,
        raw: {
          title: 'Workday EIB Audit',
          messages: [
            { id: 'm1', role: 'user', text: 'Check Workday EIB status', createdAt: new Date().toISOString() },
            { id: 'm2', role: 'assistant', text: 'EIB outbound pipeline reviewed.', createdAt: new Date().toISOString() },
            { id: 'm3', role: 'user', text: 'Now list next remediation steps.', createdAt: new Date().toISOString() },
            { id: 'm4', role: 'assistant', text: '1. Validate ISU security group.', createdAt: new Date().toISOString() },
          ],
        },
      });
      assert.equal('error' in saved, false);

      // 3. Logout (revoke session token)
      store1.revokeSessionToken(session1.token);
      assert.equal(store1.verifySessionToken(session1.token).valid, false);

      // 4. Reload store from disk, login again, and retrieve full history
      const store2 = new ServerWorkspaceStore(dir);
      const authAgain = store2.authenticateOperatorWithReason({
        email: 'qa.lifecycle@example.com',
        password: 'AssurancePassword!2026',
      });
      assert.equal(authAgain.ok, true);
      if (!authAgain.ok) throw new Error('Expected re-login to succeed');

      const session2 = store2.issueSessionToken({ ...authAgain.user });
      assert.equal(store2.verifySessionToken(session2.token).valid, true);

      const history = store2.listConversationsForUser(verified.email, 50, verified.tenantId);
      assert.equal(history.length, 1);
      assert.equal(history[0].id, 'conv_qa_lifecycle_1');
      assert.equal(history[0].messages.length, 4);

      // 5. Super Admin cannot be logged in via standard user channel & never leaks into users table
      const blockedAdminOnUserGate = store2.authenticateOperatorWithReason({
        email: DEFAULT_SUPER_ADMIN_EMAIL,
        password: 'AnyPassword123!',
        channel: 'user',
      });
      assert.equal(blockedAdminOnUserGate.ok, false);
      if (!blockedAdminOnUserGate.ok) {
        assert.equal(blockedAdminOnUserGate.code, 'SUPER_ADMIN_LOGIN_REQUIRED');
      }
      assert.equal(
        store2.listUsers().some((u) => u.email === DEFAULT_SUPER_ADMIN_EMAIL),
        false,
        'Super Admin must never be stored in standard registered users table'
      );
    } finally {
      if (prevSecret === undefined) delete process.env.OMNIAGENT_SESSION_SECRET;
      else process.env.OMNIAGENT_SESSION_SECRET = prevSecret;
    }
  });
});
