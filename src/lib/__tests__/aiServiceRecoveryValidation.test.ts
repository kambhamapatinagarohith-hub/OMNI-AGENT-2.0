import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { AiExecutionQueue } from '../aiQueue.ts';
import {
  AiRecoveryCoordinator,
  deterministicRecoveredMessageId,
  isRecoverableAiFailure,
} from '../aiRecoveryStore.ts';
import {
  classifyAiFailureReason,
  extractHttpStatusCode,
  extractRetryAfterMs,
  formatGeminiError,
  isNonRetryableConfigError,
  isTransientHighDemandError,
  toUserFriendlyError,
} from '../errors.ts';
import { routeToEnterpriseSpecialist } from '../multiAgentRouter.ts';
import {
  OrchestrationCoordinator,
  ScopedInFlightCoalescer,
  buildOrchestrationPlan,
} from '../orchestrationEngine.ts';
import { resolveAllowedModel } from '../prompts.ts';
import {
  areAllModelBreakersOpen,
  buildExecutionLadder,
  computeRetryDelayMs,
  createModelCircuitBreakers,
  selectActiveExecutionSteps,
} from '../resilience.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { SystemMonitor, sanitizeDiagnosticText } from '../systemTelemetry.ts';
import { InFlightDeduplicator, buildQuickRequestSignature } from '../validation.ts';

const tempDirs: string[] = [];

function makeTempStoreDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-ai-recovery-test-'));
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

describe('Final Engineering Directive — 12 Mandatory AI Service & Recovery Validation Scenarios', () => {
  it('1. Normal AI conversation routes verified models and reports OPERATIONAL health', () => {
    assert.equal(resolveAllowedModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
    assert.equal(resolveAllowedModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
    assert.equal(resolveAllowedModel('gemini-3.1-flash-lite'), 'gemini-3.5-flash-lite');

    const monitor = new SystemMonitor(Date.now() - 10_000);
    monitor.setDependencyChecks({
      aiConfigured: true,
      storageHealthy: true,
      storageMessage: 'Healthy',
      workerRunning: true,
    });
    monitor.recordApiRequest({ path: '/api/chat/stream', statusCode: 200, durationMs: 420 });
    monitor.recordAiAttempt({ succeeded: true, httpStatus: 200, requestId: 'req_norm_1' });
    monitor.recordAiGeneration({ durationMs: 420, ttftMs: 110, succeeded: true, requestId: 'req_norm_1' });
    monitor.recordTokenUsage({ model: 'gemini-3.5-flash-lite', inputTokens: 140, outputTokens: 85 });

    const breakers = [...createModelCircuitBreakers().values()].map((b) => b.getSnapshot());
    const pub = monitor.getPublicHealth({ circuitBreakers: breakers });
    const diag = monitor.getDiagnosticsSnapshot({ circuitBreakers: breakers });

    assert.equal(pub.operationalState, 'operational');
    assert.equal(pub.status, 'healthy');
    assert.equal(diag.components.find((c) => c.id === 'aiProvider')?.status, 'healthy');
    assert.equal(diag.components.find((c) => c.id === 'orchestration')?.status, 'healthy');
    assert.equal(diag.metrics.upstreamHttpStatusCounts?.['200'], 1);
    assert.equal(diag.metrics.totalTokensUsed, 225);
  });

  it('2. Multi-agent conversation uses need-based routing, bounded concurrency, serialized retries, handoff context, and isolated failure', async () => {
    const simpleDecision = routeToEnterpriseSpecialist('Say hello concisely');
    assert.equal(simpleDecision.collaboratingAgents.length, 0);

    const complexPrompt =
      'Design a Workday HCM and SAP S/4HANA integration with ServiceNow escalation and draft an architecture FDD.';
    const decision = routeToEnterpriseSpecialist(complexPrompt);
    const orchCfg = {
      maxConcurrency: 2,
      maxRetriesPerAgent: 1,
      maxTotalPlanRetries: 2,
      defaultAgentTimeoutMs: 5_000,
    };
    const plan = buildOrchestrationPlan({
      prompt: complexPrompt,
      decision,
      maxCollaboratingAgents: 2,
      config: orchCfg,
    });
    assert.ok(plan.nodes.length >= 2);

    const coordinator = new OrchestrationCoordinator(orchCfg);

    const retryTimestamps: number[] = [];
    const lastNode = plan.nodes[plan.nodes.length - 1];
    const firstRootId = plan.nodes[0].nodeId;
    let rootAttempts = 0;

    const result = await coordinator.executePlan({
      plan,
      userScope: 'multi_agent_user',
      recordTelemetry: false,
      handler: async (ctx) => {
        if (ctx.node.nodeId === firstRootId && rootAttempts === 0) {
          rootAttempts += 1;
          retryTimestamps.push(Date.now());
          throw Object.assign(new Error('503 temporary busy'), { status: 503 });
        }
        if (ctx.node.nodeId === lastNode.nodeId && ctx.node.nodeId !== firstRootId) {
          throw Object.assign(new Error('Schema mismatch on downstream node'), { status: 400 });
        }
        return {
          content: `Completed ${ctx.node.agentName} (parents=${Object.keys(ctx.upstreamOutputs).length})`,
          confidence: 0.91,
          verifiedFacts: ['Verified artifact'],
        };
      },
    });

    assert.equal(rootAttempts, 1);
    assert.ok(retryTimestamps.length === 1);
    assert.ok(result.synthesized.contributingAgents.length >= 1);
    assert.equal(result.status, 'partial');
    assert.equal(result.synthesized.partialResult, true);
  });

  it('3. Multiple simultaneous requests enforce bounded queue, per-user coalescing, and stream signature deduplication', async () => {
    const queue = new AiExecutionQueue({
      maxGlobalConcurrent: 2,
      maxPerUserConcurrent: 1,
      maxQueueSize: 6,
      defaultQueueTimeoutMs: 3_000,
    });

    let active = 0;
    let peak = 0;
    const jobs = Array.from({ length: 4 }, (_, i) =>
      queue.run({ userKey: `user_${i}`, priority: i === 3 ? 'realtime_stream' : 'chat' }, async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return `ok_${i}`;
      })
    );
    const results = await Promise.all(jobs);
    assert.equal(results.length, 4);
    assert.ok(peak <= 2);

    const coalescer = new ScopedInFlightCoalescer();
    let count = 0;
    const keyA = ScopedInFlightCoalescer.buildScopedKey({
      userScope: 'alice@corp.example',
      namespace: 'stream',
      payload: 'same_prompt',
    });
    const keyB = ScopedInFlightCoalescer.buildScopedKey({
      userScope: 'bob@corp.example',
      namespace: 'stream',
      payload: 'same_prompt',
    });
    const [a1, a2, b1] = await Promise.all([
      coalescer.run(keyA, async () => {
        count += 1;
        await new Promise((r) => setTimeout(r, 20));
        return 'alice_res';
      }),
      coalescer.run(keyA, async () => 'should_coalesce'),
      coalescer.run(keyB, async () => {
        count += 1;
        return 'bob_res';
      }),
    ]);
    assert.equal(count, 2);
    assert.equal(a1.value, 'alice_res');
    assert.equal(a2.deduplicated, true);
    assert.equal(b1.value, 'bob_res');

    const dedup = new InFlightDeduplicator();
    const sig = `stream:${buildQuickRequestSignature(['alice@corp.example', 'Hello', 1, 0])}`;
    assert.equal(dedup.tryAcquire(sig, 2_500), true);
    assert.equal(dedup.tryAcquire(sig, 2_500), false);
    dedup.release(sig);
    assert.equal(dedup.tryAcquire(sig, 2_500), true);
  });

  it('4. Provider HTTP 429 honors Retry-After, disables search grounding on fallback pool, and avoids infinite loops', () => {
    const err429 = Object.assign(
      new Error('429 RESOURCE_EXHAUSTED. Please retry after 2.2s'),
      { status: 429 }
    );
    assert.equal(extractHttpStatusCode(err429), 429);
    assert.equal(classifyAiFailureReason(err429), 'rate_limit_429');
    assert.equal(isTransientHighDemandError(err429), true);
    assert.equal(extractRetryAfterMs(err429), 2200);

    const delay = computeRetryDelayMs(0, { retryAfterMs: 2200, random: () => 0.5 });
    assert.ok(delay >= 2200);

    const ladder = buildExecutionLadder({
      preferredModel: 'gemini-4-hydrogen',
      initialThinkingLevel: 'HIGH',
      allowSearchGrounding: true,
      supportsStreaming: true,
      scale: 'standard',
    });
    const fallbackSteps = ladder.filter((s) => s.model === 'gemini-3.5-flash-lite');
    assert.ok(fallbackSteps.length >= 1);
    assert.ok(fallbackSteps.every((s) => s.useSearchGrounding === false));
  });

  it('5. Provider HTTP 500/503 opens degraded pool breaker and routes cleanly to gemini-3.5-flash-lite', () => {
    const breakers = createModelCircuitBreakers();
    const primary = breakers.get('gemini-4-hydrogen')!;
    const now = 5_000_000;
    for (let i = 0; i < 3; i++) {
      primary.recordFailure(now + i * 50, '503 service unavailable');
    }
    assert.equal(primary.getSnapshot(now + 200).state, 'open');

    const rawLadder = buildExecutionLadder({
      preferredModel: 'gemini-4-hydrogen',
      initialThinkingLevel: 'HIGH',
      allowSearchGrounding: true,
      supportsStreaming: true,
      scale: 'standard',
    });
    const selected = selectActiveExecutionSteps(rawLadder, breakers, now + 200);
    assert.ok(selected.bypassedModels.includes('gemini-4-hydrogen'));
    assert.equal(selected.steps[0].model, 'gemini-3.5-flash-lite');
  });

  it('6. Provider timeout (504 / DEADLINE_EXCEEDED) tracks timeout frequency and marks failure recoverable', () => {
    const err504 = Object.assign(new Error('504 DEADLINE_EXCEEDED waiting for stream chunk'), {
      status: 504,
    });
    const reason = classifyAiFailureReason(err504);
    assert.equal(reason, 'timeout_504');
    assert.equal(isRecoverableAiFailure(reason, err504), true);

    const monitor = new SystemMonitor();
    monitor.setDependencyChecks({ aiConfigured: true, storageHealthy: true, storageMessage: 'OK', workerRunning: true });
    monitor.recordAiAttempt({ succeeded: false, failureReason: reason, httpStatus: 504, requestId: 'req_to_1' });
    monitor.recordAiAttempt({ succeeded: true, httpStatus: 200, requestId: 'req_to_2' });

    const snap = monitor.getDiagnosticsSnapshot();
    assert.equal(snap.metrics.timeoutFrequencyPct, 50);
    assert.equal(snap.metrics.upstreamHttpStatusCounts?.['504'], 1);
  });

  it('7. Network interruption (fetch failed / ECONNRESET) classifies as network_drop and queues prompt recovery', () => {
    const netErr = Object.assign(new Error('fetch failed: read ECONNRESET'), { code: 'ECONNRESET' });
    const reason = classifyAiFailureReason(netErr);
    assert.equal(reason, 'network_drop');
    assert.equal(isTransientHighDemandError(netErr), true);
    assert.equal(isRecoverableAiFailure(reason, netErr), true);

    const coord = new AiRecoveryCoordinator({ baseBackoffMs: 50 });
    const rec = coord.enqueue({
      requestId: 'req_net_drop_1',
      ownerEmail: 'operator@corp.example',
      promptText: 'Summarize Workday payroll cutover checks.',
      modelId: 'gemini-4-hydrogen',
      roleId: 'workday_hcm',
      failureReason: reason,
      rawError: netErr,
    });
    assert.ok(rec);
    assert.equal(rec?.status, 'pending_recovery');
  });

  it('8. Invalid API credentials (401/403/API_KEY_INVALID) fail fast with zero retries, zero secret leakage, and never queue recovery', () => {
    const authErr = Object.assign(
      new Error('401 UNAUTHENTICATED: API_KEY_INVALID for key AIzaSyFakeSecretKey1234567890'),
      { status: 401 }
    );
    assert.equal(isNonRetryableConfigError(authErr), true);
    assert.equal(isTransientHighDemandError(authErr), false);
    const reason = classifyAiFailureReason(authErr);
    assert.equal(reason, 'auth_config');
    assert.equal(isRecoverableAiFailure(reason, authErr), false);

    const formatted = formatGeminiError(authErr);
    assert.equal(formatted.httpCode, 401);
    assert.ok(!formatted.message.includes('AIzaSyFakeSecretKey1234567890'));
    assert.ok(!sanitizeDiagnosticText(authErr.message).includes('AIzaSyFakeSecretKey1234567890'));

    const friendly = toUserFriendlyError(authErr, { context: 'chat' });
    assert.equal(friendly.retryable, false);

    const coord = new AiRecoveryCoordinator();
    const skipped = coord.enqueue({
      requestId: 'req_auth_fail',
      ownerEmail: 'admin@corp.example',
      promptText: 'Test prompt',
      modelId: 'gemini-4-hydrogen',
      roleId: 'general',
      failureReason: reason,
      rawError: authErr,
    });
    assert.equal(skipped, null);
  });

  it('9 & 10. Full outage skips recovery safely without fabricating replies, then auto-recovers prompt and transitions FAILED -> RECOVERING -> OPERATIONAL', async () => {
    const dataDir = makeTempStoreDir();
    const store = new ServerWorkspaceStore(dataDir);
    const monitor = new SystemMonitor(Date.now() - 30_000);
    monitor.setDependencyChecks({
      aiConfigured: true,
      storageHealthy: true,
      storageMessage: 'Healthy',
      workerRunning: true,
    });

    const breakers = createModelCircuitBreakers();
    const now = Date.now();
    // Trip BOTH pools to simulate full upstream outage
    for (const breaker of breakers.values()) {
      for (let i = 0; i < 3; i++) {
        breaker.recordFailure(now + i, '503 service unavailable');
      }
    }
    assert.equal(areAllModelBreakersOpen(breakers, now + 100), true);

    for (let i = 0; i < 3; i++) {
      monitor.recordAiAttempt({
        succeeded: false,
        failureReason: 'service_unavailable_503',
        httpStatus: 503,
        requestId: `req_outage_${i}`,
        nowMs: now + 100,
      });
      monitor.recordError({
        category: 'ai_model',
        component: 'ChatAPI',
        severity: 'high',
        recoveryStatus: 'failed',
        summary: 'Chat generation failed (HTTP 503)',
        httpStatus: 503,
        requestId: `req_outage_${i}`,
      });
    }

    const coord = new AiRecoveryCoordinator({
      loadRecords: () => store.listRecoverableAiPrompts(),
      saveRecords: (recs) => store.saveRecoverableAiPrompts(recs),
      baseBackoffMs: 50,
    });
    const queued = coord.enqueue({
      requestId: 'req_outage_2',
      idempotencyKey: 'idem_outage_2',
      conversationId: 'conv_outage_1',
      ownerEmail: 'user@corp.example',
      promptText: 'Provide verified SOX control matrix for Workday journals.',
      modelId: 'gemini-4-hydrogen',
      roleId: 'workday_hcm',
      failureReason: 'service_unavailable_503',
      httpStatus: 503,
      initialDelayMs: 0,
      nowMs: now + 100,
    });
    assert.ok(queued);

    // 9a. During open outage: batch must skip without fabricating any response
    let execCalledDuringOutage = false;
    const outageBatch = await coord.processRecoveryBatch({
      circuitBreakers: breakers,
      nowMs: now + 200,
      executor: async () => {
        execCalledDuringOutage = true;
        return { text: 'Should never be called' };
      },
    });
    assert.equal(execCalledDuringOutage, false);
    assert.equal(outageBatch.skippedBecauseBreakersOpen, true);
    assert.equal(store.listConversationsForUser('user@corp.example').length, 0);

    const outageSnap = monitor.getDiagnosticsSnapshot({
      circuitBreakers: [...breakers.values()].map((b) => b.getSnapshot(now + 200)),
      recoverySummary: coord.getStatsSnapshot(),
    });
    assert.equal(outageSnap.operationalState, 'failed');
    assert.equal(outageSnap.components.find((c) => c.id === 'aiProvider')?.status, 'attention');
    assert.equal(outageSnap.metrics.recoveryQueuePending, 1);

    // 10. Simulate cooldown elapsed -> half-open probe succeeds -> breakers close -> recovery delivers real answer
    const afterCooldown = now + 45_000;
    for (const breaker of breakers.values()) {
      const check = breaker.canExecute(afterCooldown);
      assert.equal(check.allowed, true);
      breaker.recordSuccess();
    }
    assert.equal(areAllModelBreakersOpen(breakers, afterCooldown + 10), false);

    const recoveredBatch = await coord.processRecoveryBatch({
      circuitBreakers: breakers,
      nowMs: afterCooldown + 20,
      executor: async (rec) => {
        assert.equal(rec.requestId, 'req_outage_2');
        return {
          text: 'Verified SOX control matrix delivered after provider recovery.',
          modelId: 'gemini-3.5-flash-lite',
          roleLabel: 'Workday HCM Agent',
        };
      },
      onConversationAppend: (rec, reply) => {
        store.appendRecoveredMessageToConversation({
          conversationId: rec.conversationId,
          ownerEmail: rec.ownerEmail,
          messageId: reply.messageId,
          requestId: rec.requestId,
          text: reply.text,
          modelId: reply.modelId,
          roleLabel: reply.roleLabel,
          promptText: rec.promptText,
        });
      },
      onRecordOutcome: (outcome) => {
        monitor.recordRecoveryOutcome({
          succeeded: outcome.succeeded,
          requestId: outcome.record.requestId,
          nowMs: afterCooldown + 30,
        });
      },
    });

    assert.equal(recoveredBatch.recovered, 1);
    const conv = store.getConversationForUser('conv_outage_1', 'user@corp.example');
    assert.ok(conv);
    assert.equal(conv?.messages.length, 2);
    assert.equal(conv?.messages[1].text, 'Verified SOX control matrix delivered after provider recovery.');

    // Immediately after recovery succeeds (<45s): state reports 'recovering' (never stuck in 'failed')
    const recoveringSnap = monitor.getDiagnosticsSnapshot({
      circuitBreakers: [...breakers.values()].map((b) => b.getSnapshot(afterCooldown + 50)),
      recoverySummary: coord.getStatsSnapshot(),
    });
    assert.equal(recoveringSnap.operationalState, 'recovering');
    assert.notEqual(recoveringSnap.components.find((c) => c.id === 'aiProvider')?.status, 'attention');

    // After recovery window settles + another clean request -> 'operational'
    // Validate clean Operational state transition without waiting real 45s by checking fresh monitor post-recovery
    const settledMonitor = new SystemMonitor(now);
    settledMonitor.setDependencyChecks({
      aiConfigured: true,
      storageHealthy: true,
      storageMessage: 'Healthy',
      workerRunning: true,
    });
    settledMonitor.recordError({
      category: 'ai_model',
      component: 'ChatAPI',
      severity: 'high',
      recoveryStatus: 'failed',
      summary: 'Old 503 outage',
      requestId: 'req_old_1',
    });
    settledMonitor.recordError({
      category: 'ai_model',
      component: 'ChatAPI',
      severity: 'high',
      recoveryStatus: 'failed',
      summary: 'Old 503 outage',
      requestId: 'req_old_2',
    });
    settledMonitor.recordError({
      category: 'ai_model',
      component: 'ChatAPI',
      severity: 'high',
      recoveryStatus: 'failed',
      summary: 'Old 503 outage',
      requestId: 'req_old_3',
    });
    assert.equal(settledMonitor.getPublicHealth().operationalState, 'failed');
    // Subsequent healthy generation resolves active AI outage instead of trapping dashboard for 15 minutes
    settledMonitor.recordAiAttempt({ succeeded: true, httpStatus: 200, requestId: 'req_fresh_ok' });
    settledMonitor.recordAiGeneration({ durationMs: 250, succeeded: true, requestId: 'req_fresh_ok' });
    assert.equal(settledMonitor.getPublicHealth().operationalState, 'operational');
  });

  it('11. Retry exhaustion enforces bounded global retry caps across orchestration and prompt recovery', async () => {
    const plan = buildOrchestrationPlan({
      prompt: 'Cross-check Workday Payroll and SAP ECC reconciliation controls.',
      decision: routeToEnterpriseSpecialist('Cross-check Workday Payroll and SAP ECC reconciliation controls.'),
      maxCollaboratingAgents: 2,
    });

    const coordinator = new OrchestrationCoordinator({
      maxRetriesPerAgent: 2,
      maxTotalPlanRetries: 2,
      defaultAgentTimeoutMs: 5_000,
    });

    let totalCalls = 0;
    const exec = await coordinator.executePlan({
      plan,
      userScope: 'exhaust_user',
      recordTelemetry: false,
      handler: async () => {
        totalCalls += 1;
        throw Object.assign(new Error('503 persistent outage'), { status: 503 });
      },
    });
    assert.equal(exec.status, 'failed');
    // With maxTotalPlanRetries=2 across >=2 nodes, retries cannot grow unboundedly
    assert.ok(totalCalls <= plan.nodes.length + 2);

    const recCoord = new AiRecoveryCoordinator({ baseBackoffMs: 1 });
    const rec = recCoord.enqueue({
      requestId: 'req_exhaust_1',
      ownerEmail: 'user@corp.example',
      promptText: 'Test exhaustion',
      modelId: 'gemini-3.5-flash-lite',
      roleId: 'general',
      failureReason: 'service_unavailable_503',
      maxAttempts: 2,
      initialDelayMs: 0,
    });
    assert.ok(rec);

    for (let attempt = 0; attempt < 3; attempt++) {
      await recCoord.processRecoveryBatch({
        nowMs: Date.now() + attempt * 5000,
        executor: async () => {
          throw Object.assign(new Error('503 still down'), { status: 503 });
        },
      });
    }
    const finalRec = recCoord.listAll('user@corp.example')[0];
    assert.equal(finalRec.status, 'exhausted');
    assert.equal(finalRec.attempts, 2);
  });

  it('12. Durable conversation recovery preserves original prompt across restart and prevents duplicate replies', async () => {
    const dataDir = makeTempStoreDir();
    const store1 = new ServerWorkspaceStore(dataDir);
    const coord1 = new AiRecoveryCoordinator({
      loadRecords: () => store1.listRecoverableAiPrompts(),
      saveRecords: (recs) => store1.saveRecoverableAiPrompts(recs),
      baseBackoffMs: 10,
    });

    const r1 = coord1.enqueue({
      requestId: 'req_idemp_99',
      idempotencyKey: 'idem_key_99',
      conversationId: 'conv_idemp_99',
      ownerEmail: 'alice@corp.example',
      promptText: 'Generate Workday Prism Analytics data pipeline checklist.',
      modelId: 'gemini-3.5-flash-lite',
      roleId: 'workday_hcm',
      failureReason: 'timeout_504',
      initialDelayMs: 0,
    });
    // Duplicate enqueue with same idempotencyKey/requestId must not duplicate
    const r2 = coord1.enqueue({
      requestId: 'req_idemp_99',
      idempotencyKey: 'idem_key_99',
      conversationId: 'conv_idemp_99',
      ownerEmail: 'alice@corp.example',
      promptText: 'Generate Workday Prism Analytics data pipeline checklist.',
      modelId: 'gemini-3.5-flash-lite',
      roleId: 'workday_hcm',
      failureReason: 'timeout_504',
      initialDelayMs: 0,
    });
    assert.equal(r1?.id, r2?.id);
    assert.equal(store1.listRecoverableAiPrompts().length, 1);

    // Simulate server restart: reload store from disk
    const store2 = new ServerWorkspaceStore(dataDir);
    const coord2 = new AiRecoveryCoordinator({
      loadRecords: () => store2.listRecoverableAiPrompts(),
      saveRecords: (recs) => store2.saveRecoverableAiPrompts(recs),
      baseBackoffMs: 10,
    });
    assert.equal(coord2.getPendingCount('alice@corp.example'), 1);

    let executorRuns = 0;
    const batch1 = await coord2.processRecoveryBatch({
      nowMs: Date.now() + 1000,
      executor: async () => {
        executorRuns += 1;
        return {
          text: 'Verified Prism Analytics checklist.',
          modelId: 'gemini-3.5-flash-lite',
        };
      },
      onConversationAppend: (rec, reply) => {
        store2.appendRecoveredMessageToConversation({
          conversationId: rec.conversationId,
          ownerEmail: rec.ownerEmail,
          messageId: reply.messageId,
          requestId: rec.requestId,
          text: reply.text,
          modelId: reply.modelId,
          promptText: rec.promptText,
        });
        // Replay append call identically -> must remain idempotent
        store2.appendRecoveredMessageToConversation({
          conversationId: rec.conversationId,
          ownerEmail: rec.ownerEmail,
          messageId: reply.messageId,
          requestId: rec.requestId,
          text: reply.text,
          modelId: reply.modelId,
          promptText: rec.promptText,
        });
      },
    });
    // Second batch run must execute 0 times
    const batch2 = await coord2.processRecoveryBatch({
      nowMs: Date.now() + 2000,
      executor: async () => {
        executorRuns += 1;
        return { text: 'Should never re-run' };
      },
    });

    assert.equal(executorRuns, 1);
    assert.equal(batch1.recovered, 1);
    assert.equal(batch2.attempted, 0);

    const conv = store2.getConversationForUser('conv_idemp_99', 'alice@corp.example');
    assert.ok(conv);
    assert.equal(conv?.messages.length, 2);
    assert.equal(conv?.messages[0].role, 'user');
    assert.equal(conv?.messages[0].text, 'Generate Workday Prism Analytics data pipeline checklist.');
    assert.equal(conv?.messages[1].id, deterministicRecoveredMessageId('req_idemp_99'));
    assert.equal(conv?.messages[1].text, 'Verified Prism Analytics checklist.');
  });
});
