import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Content } from '@google/genai';
import {
  AiExecutionQueue,
  AiQueueAbortedError,
  AiQueueFullError,
} from '../aiQueue.ts';
import {
  classifyAiFailureReason,
  extractRetryAfterMs,
  isAbortOrCancelError,
  isNonRetryableConfigError,
  isPayloadTooLargeOrContextError,
  isTransientHighDemandError,
  toUserFriendlyError,
} from '../errors.ts';
import {
  TokenBudgetManager,
  classifyRequestForItms,
  getModelProfile,
} from '../itms/index.ts';
import { routeToEnterpriseSpecialist } from '../multiAgentRouter.ts';
import {
  OrchestrationCoordinator,
  ScopedInFlightCoalescer,
  buildOrchestrationPlan,
  runWithConcurrencyLimit,
  synthesizeAgentOutputs,
  type AgentOutputContract,
} from '../orchestrationEngine.ts';
import {
  CircuitBreaker,
  buildExecutionLadder,
  compactContentsForRetry,
  computeRetryDelayMs,
  computeStreamIdleTimeoutMs,
  createModelCircuitBreakers,
  selectActiveExecutionSteps,
} from '../resilience.ts';
import { SystemMonitor } from '../systemTelemetry.ts';

function makeTurn(role: 'user' | 'model', text: string): Content {
  return { role, parts: [{ text }] };
}

describe('OMNI AGENT 2.0 Performance & Reliability Engine (12 Scenarios)', () => {
  // 1. Simple conversational fast-path
  it('1. routes simple conversational prompt through Economy fast-path skipping RAG and multi-agent fan-out', () => {
    const prompt = 'Hello, how are you today?';
    const decision = routeToEnterpriseSpecialist(prompt);
    const classification = classifyRequestForItms({
      prompt,
      modelProfile: getModelProfile('gemini-3.5-flash-lite'),
      specialistDecision: decision,
    });

    assert.equal(classification.mode, 'economy');
    assert.equal(classification.shouldRetrieveRag, false);
    assert.equal(classification.needsMultiAgent, false);
    assert.equal(classification.maxCollaboratingAgents, 0);
    assert.equal(decision.collaboratingAgents.length, 0);
    assert.equal(decision.executionLevel, 1);
  });

  // 2. Complex enterprise analysis path
  it('2. routes complex cross-platform enterprise analysis to Advanced mode with bounded multi-agent plan', () => {
    const prompt =
      'Design an end-to-end integration architecture between Workday HCM, SAP S/4HANA FICO, and ServiceNow HRSD with reconciliation framework, SOX compliance controls, and failover design.';
    const decision = routeToEnterpriseSpecialist(prompt);
    const classification = classifyRequestForItms({
      prompt,
      modelProfile: getModelProfile('gemini-4-hydrogen'),
      specialistDecision: decision,
    });
    const plan = buildOrchestrationPlan({
      prompt,
      decision,
      maxCollaboratingAgents: classification.maxCollaboratingAgents,
    });

    assert.equal(classification.mode, 'advanced');
    assert.equal(classification.shouldRetrieveRag, true);
    assert.equal(classification.needsMultiAgent, true);
    assert.ok(plan.level >= 2);
    assert.equal(plan.governanceValidated, true);
    assert.ok(plan.nodes.length >= 2);
  });

  // 3. Long context progressive compaction
  it('3. progressively compacts long multi-turn conversation history while preserving active user prompt', () => {
    const longFiller = 'Historical background log entry. '.repeat(400);
    const contents: Content[] = [];
    for (let i = 0; i < 16; i++) {
      contents.push(makeTurn('user', `Turn ${i}: ${longFiller}`));
      contents.push(makeTurn('model', `Response ${i}: ${longFiller}`));
    }
    const activePrompt = 'Summarize the root cause from the last deployment step concisely.';
    contents.push(makeTurn('user', activePrompt));

    const moderate = compactContentsForRetry(contents, 'moderate');
    const aggressive = compactContentsForRetry(contents, 'aggressive');

    assert.ok(moderate.length <= 12);
    assert.ok(aggressive.length <= 6);
    const aggressiveActiveText = aggressive[aggressive.length - 1]?.parts?.[0]?.text ?? '';
    assert.ok(aggressiveActiveText.includes('Summarize the root cause'));

    const manager = new TokenBudgetManager();
    const prepared = manager.prepareChatExecution({
      requestId: 'req_long_ctx',
      modelId: 'gemini-4-hydrogen',
      contents,
      latestPrompt: activePrompt,
      specialistDecision: routeToEnterpriseSpecialist(activePrompt),
    });
    assert.ok(prepared.budget.estimatedTotalInputTokens <= prepared.budget.usableInputWindowTokens);
    assert.ok(prepared.budget.estimatedInputTokensSaved > 0);
  });

  // 4. Multi-agent parallel vs sequential execution & failure isolation
  it('4. executes independent agents concurrently within limit and isolates failures without aborting healthy siblings', async () => {
    let active = 0;
    let peakActive = 0;
    const items = [0, 1, 2, 3, 4];

    const out = await runWithConcurrencyLimit(items, 2, async (item) => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      await new Promise((r) => setTimeout(r, 15));
      active -= 1;
      return item * 2;
    });

    assert.deepEqual(out, [0, 2, 4, 6, 8]);
    assert.ok(peakActive <= 2 && peakActive >= 2);

    // Sequential failure isolation: failing upstream skips dependent child, preserves completed sibling branch
    const prompt =
      'Analyze Workday HCM security policies and ServiceNow HRSD workflows, then draft an FDD report.';
    const decision = routeToEnterpriseSpecialist(prompt);
    const plan = buildOrchestrationPlan({ prompt, decision });
    const coordinator = new OrchestrationCoordinator({
      maxRetriesPerAgent: 0,
      defaultAgentTimeoutMs: 5_000,
    });

    // Inject predictable failure on first wave collaborator or doc step
    const targetFailNode = plan.nodes[plan.nodes.length - 1];
    const exec = await coordinator.executePlan({
      plan,
      userScope: 'test_user_iso',
      recordTelemetry: false,
      handler: async (ctx) => {
        if (ctx.node.nodeId === targetFailNode.nodeId) {
          throw Object.assign(new Error('Validation rejected bad node schema'), { status: 400 });
        }
        return {
          content: `Verified analysis from ${ctx.node.agentName}.`,
          confidence: 0.9,
          verifiedFacts: ['Fact 1'],
        };
      },
    });

    assert.equal(exec.status, 'partial');
    assert.equal(exec.synthesized.partialResult, true);
    assert.ok(exec.synthesized.contributingAgents.length >= 1);
    assert.ok(exec.synthesized.failedAgents.length >= 1);

    const syntheticCheck = synthesizeAgentOutputs([
      {
        nodeId: 'n1',
        agentId: 'workday_hcm',
        agentName: 'Workday HCM Agent',
        status: 'completed',
        content: 'Core HCM checks passed.',
        verifiedFacts: ['HCM ok'],
        confidence: 0.92,
        durationMs: 120,
        attempts: 1,
        inputTokens: 100,
        outputTokens: 50,
      } satisfies AgentOutputContract,
      {
        nodeId: 'n2',
        agentId: 'sap_agent',
        agentName: 'SAP Agent',
        status: 'failed',
        content: '',
        verifiedFacts: [],
        confidence: 0,
        durationMs: 25,
        attempts: 1,
        inputTokens: 80,
        outputTokens: 0,
        errorMessage: 'Upstream timeout',
      },
    ]);
    assert.equal(syntheticCheck.partialResult, true);
    assert.ok(syntheticCheck.text.includes('Core HCM checks passed.'));
    assert.ok(syntheticCheck.text.includes('Scope Limitations'));
  });

  // 5. Concurrent multi-user fair queue isolation, priority ordering & bounded limits
  it('5. enforces bounded concurrency, per-user fairness, priority ordering (realtime_stream > autonomous), and queue capacity errors', async () => {
    const queue = new AiExecutionQueue({
      maxGlobalConcurrent: 2,
      maxPerUserConcurrent: 1,
      maxQueueSize: 4,
      defaultQueueTimeoutMs: 2_000,
    });

    const releaseHandles: Array<() => void> = [];
    const acquireManual = async (userKey: string, priority: 'realtime_stream' | 'chat' | 'autonomous') => {
      const slot = await queue.acquireSlot({ userKey, priority });
      releaseHandles.push(slot.release);
      return slot;
    };

    // Fill global capacity (2 active slots across userA and userB)
    await acquireManual('userA', 'autonomous');
    await acquireManual('userB', 'autonomous');

    const order: string[] = [];
    const pUserASecond = queue
      .run({ userKey: 'userA', priority: 'autonomous' }, async () => {
        order.push('userA_autonomous');
      })
      .catch((err) => err);
    const pUserCRealtime = queue.run(
      { userKey: 'userC', priority: 'realtime_stream' },
      async () => {
        order.push('userC_realtime');
      }
    );
    const pUserDChat = queue.run({ userKey: 'userD', priority: 'chat' }, async () => {
      order.push('userD_chat');
    });
    const pUserEAuto = queue.run({ userKey: 'userE', priority: 'autonomous' }, async () => {
      order.push('userE_autonomous');
    });

    // Queue size is now 4 (at capacity): 5th waiter must reject immediately with AiQueueFullError
    await assert.rejects(
      () => queue.run({ userKey: 'userF', priority: 'chat' }, async () => 'never'),
      (err: unknown) => err instanceof AiQueueFullError
    );

    // Release active slots
    releaseHandles[0]();
    releaseHandles[1]();

    await Promise.all([pUserASecond, pUserCRealtime, pUserDChat, pUserEAuto]);
    // realtime_stream must dispatch before chat, which dispatches before autonomous
    assert.equal(order[0], 'userC_realtime');
    assert.equal(order[1], 'userD_chat');

    const snap = queue.getSnapshot();
    assert.equal(snap.activeCount, 0);
    assert.equal(snap.queuedCount, 0);
    assert.equal(snap.totalRejected, 1);
    assert.ok(snap.totalCompleted >= 6);
  });

  // 6. Transient 429 + Retry-After jittered backoff recovery
  it('6. parses Retry-After hints on 429 rate-limit faults and uses fast pool-switch delay without Retry-After', () => {
    const errWithSeconds = Object.assign(
      new Error('429 Resource exhausted. Please retry after 2.5s.'),
      { status: 429 }
    );
    const errWithMs = Object.assign(new Error('Too many requests. Retry in: 1200ms'), {
      status: 429,
    });
    const retryAfterSec = extractRetryAfterMs(errWithSeconds);
    const retryAfterMs = extractRetryAfterMs(errWithMs);

    assert.equal(retryAfterSec, 2500);
    assert.equal(retryAfterMs, 1200);
    assert.equal(isTransientHighDemandError(errWithSeconds), true);
    assert.equal(classifyAiFailureReason(errWithSeconds), 'rate_limit_429');

    const respectedDelay = computeRetryDelayMs(0, {
      retryAfterMs: retryAfterSec,
      random: () => 0.5,
    });
    assert.ok(respectedDelay >= 2500);

    // Switching pools without explicit Retry-After stays ultra-fast (300-550ms)
    const switchDelay = computeRetryDelayMs(1, {
      switchedModel: true,
      random: () => 0.5,
    });
    assert.ok(switchDelay >= 300 && switchDelay <= 550);
  });

  // 7. Transient 503 triggering CircuitBreaker -> alternate pool failover -> half-open -> closed recovery
  it('7. opens model circuit breaker after repeated 503 failures, jumps immediately to alternate pool, and recovers via half-open probe', () => {
    const breakers = createModelCircuitBreakers();
    const hydrogenBreaker = breakers.get('gemini-4-hydrogen')!;
    let t = 1_000_000;

    for (let i = 0; i < 3; i++) {
      assert.equal(hydrogenBreaker.canExecute(t).allowed, true);
      hydrogenBreaker.recordFailure(t + i * 100, '503 service unavailable');
    }

    assert.equal(hydrogenBreaker.getSnapshot(t + 500).state, 'open');

    const rawLadder = buildExecutionLadder({
      preferredModel: 'gemini-4-hydrogen',
      initialThinkingLevel: 'HIGH',
      allowSearchGrounding: true,
      supportsStreaming: true,
      scale: 'standard',
    });

    const selected = selectActiveExecutionSteps(rawLadder, breakers, t + 1_000);
    assert.ok(selected.bypassedModels.includes('gemini-4-hydrogen'));
    assert.ok(selected.steps.length >= 1);
    assert.equal(selected.steps[0].model, 'gemini-3.5-flash-lite');

    // Cooldown elapses -> half-open probe succeeds -> breaker returns to closed
    const probeTime = t + 40_000;
    const probeCheck = hydrogenBreaker.canExecute(probeTime);
    assert.equal(probeCheck.allowed, true);
    assert.equal(probeCheck.state, 'half_open');

    // Second concurrent probe rejected while half_open probe in flight
    const concurrentCheck = hydrogenBreaker.canExecute(probeTime + 10);
    assert.equal(concurrentCheck.allowed, false);

    hydrogenBreaker.recordSuccess();
    assert.equal(hydrogenBreaker.getSnapshot(probeTime + 20).state, 'closed');
    assert.equal(hydrogenBreaker.getSnapshot(probeTime + 20).totalRecovered, 1);

    // Test standalone CircuitBreaker reset behavior
    const standalone = new CircuitBreaker({ name: 'test-pool', failureThreshold: 2, cooldownMs: 5_000 });
    standalone.recordFailure(t, '503');
    standalone.recordFailure(t + 1, '503');
    assert.equal(standalone.getSnapshot(t + 100).state, 'open');
    standalone.reset();
    assert.equal(standalone.getSnapshot(t + 100).state, 'closed');
  });

  // 8. Mid-stream stall timeout & transient classification
  it('8. computes bounded mid-stream stall watchdogs by thinking depth/scale and classifies stall timeouts as transient 504', () => {
    const fastIdle = computeStreamIdleTimeoutMs({
      thinkingLevelName: 'MINIMAL',
      scale: { scale: 'standard', totalTextChars: 120, inlineBinaryCount: 0, inlineBinaryBytes: 0, messageCount: 1 },
    });
    const deepMassiveIdle = computeStreamIdleTimeoutMs({
      thinkingLevelName: 'XHIGH',
      scale: { scale: 'massive', totalTextChars: 80_000, inlineBinaryCount: 2, inlineBinaryBytes: 1_000_000, messageCount: 12 },
    });

    assert.equal(fastIdle, 15_000);
    assert.equal(deepMassiveIdle, 36_000);
    assert.ok(deepMassiveIdle <= 40_000);

    const stallErr = Object.assign(new Error('Streaming response stalled mid-stream for 22000ms'), {
      status: 504,
    });
    assert.equal(isTransientHighDemandError(stallErr), true);
    assert.equal(classifyAiFailureReason(stallErr), 'timeout_504');
  });

  // 9. Token-limit overflow (413) reactive compaction
  it('9. detects 413 token/context overflow and compacts both chat and autonomous single-prompt payloads reactively', () => {
    const overflowErr = Object.assign(
      new Error('Request payload size exceeds the maximum number of tokens (413).'),
      { status: 413 }
    );
    assert.equal(isPayloadTooLargeOrContextError(overflowErr), true);
    assert.equal(classifyAiFailureReason(overflowErr), 'context_overflow');

    const manager = new TokenBudgetManager();
    const decision = routeToEnterpriseSpecialist('Analyze logs');
    const hugeDoc = 'Error trace line with stack context details. '.repeat(900);
    const contents = [
      makeTurn('user', `Old context: ${hugeDoc}`),
      makeTurn('model', `Old answer: ${hugeDoc}`),
      makeTurn('user', 'Explain what failed right now.'),
    ];

    const initialChat = manager.prepareChatExecution({
      requestId: 'req_413_chat',
      modelId: 'gemini-4-hydrogen',
      contents,
      latestPrompt: 'Explain what failed right now.',
      specialistDecision: decision,
    });

    const compactedChat = manager.compactForTokenLimitError(initialChat, {
      requestId: 'req_413_chat',
      modelId: 'gemini-4-hydrogen',
      contents,
      latestPrompt: 'Explain what failed right now.',
      specialistDecision: decision,
    });
    assert.ok(
      compactedChat.budget.estimatedTotalInputTokens < initialChat.budget.estimatedTotalInputTokens
    );
    assert.ok(compactedChat.userNotice);

    // Single-prompt compaction for autonomous runner
    const hugeSinglePrompt = 'Task step background evidence data. '.repeat(800);
    const sysInst = 'You are an enterprise autonomous worker.';
    const initialSingle = manager.prepareSinglePromptExecution({
      requestId: 'req_413_auto',
      modelId: 'gemini-3.5-flash-lite',
      prompt: hugeSinglePrompt,
      systemInstruction: sysInst,
      agentId: 'worker_1',
      agentName: 'Autonomous Worker',
    });
    const compactedSingle = manager.compactSinglePromptForTokenLimitError(
      initialSingle,
      hugeSinglePrompt,
      sysInst
    );
    assert.ok(compactedSingle.estimatedInputTokens < initialSingle.estimatedInputTokens);
    assert.ok(['moderate', 'aggressive', 'emergency'].includes(compactedSingle.compactionStage));
  });

  // 10. Duplicate request coalescing
  it('10. coalesces identical simultaneous requests per user scope without cross-user leakage', async () => {
    const coalescer = new ScopedInFlightCoalescer();
    let invocations = 0;

    const keyUser1 = ScopedInFlightCoalescer.buildScopedKey({
      userScope: 'alice@example.com',
      namespace: 'chat',
      payload: 'Explain Workday EIB',
    });
    const keyUser2 = ScopedInFlightCoalescer.buildScopedKey({
      userScope: 'bob@example.com',
      namespace: 'chat',
      payload: 'Explain Workday EIB',
    });

    assert.notEqual(keyUser1, keyUser2);

    const [a1, a2, b1] = await Promise.all([
      coalescer.run(keyUser1, async () => {
        invocations += 1;
        await new Promise((r) => setTimeout(r, 20));
        return 'resp_alice';
      }),
      coalescer.run(keyUser1, async () => {
        invocations += 1;
        return 'resp_alice_dup';
      }),
      coalescer.run(keyUser2, async () => {
        invocations += 1;
        return 'resp_bob';
      }),
    ]);

    assert.equal(invocations, 2);
    assert.equal(a1.value, 'resp_alice');
    assert.equal(a2.value, 'resp_alice');
    assert.equal(a1.deduplicated, false);
    assert.equal(a2.deduplicated, true);
    assert.equal(b1.value, 'resp_bob');
    assert.equal(b1.deduplicated, false);
  });

  // 11. Request cancellation via AbortSignal
  it('11. aborts queued AI requests cleanly via AbortSignal and never classifies user cancellation as retryable failure', async () => {
    const queue = new AiExecutionQueue({
      maxGlobalConcurrent: 1,
      maxPerUserConcurrent: 1,
      maxQueueSize: 8,
    });

    const activeSlot = await queue.acquireSlot({ userKey: 'busy_user', priority: 'chat' });
    const ac = new AbortController();

    const queuedPromise = queue.run(
      { userKey: 'cancel_user', priority: 'chat', signal: ac.signal },
      async () => 'should_not_run'
    );

    ac.abort();

    await assert.rejects(
      () => queuedPromise,
      (err: unknown) => err instanceof AiQueueAbortedError && isAbortOrCancelError(err)
    );
    activeSlot.release();

    const cancelErr = Object.assign(new Error('REQUEST_CANCELLED by user'), { status: 499 });
    assert.equal(isAbortOrCancelError(cancelErr), true);
    assert.equal(isTransientHighDemandError(cancelErr), false);
    assert.equal(classifyAiFailureReason(cancelErr), 'cancelled');
    const friendly = toUserFriendlyError(cancelErr);
    assert.ok(friendly.message.toLowerCase().includes('stopped'));
  });

  // 12. Permanent config/auth errors & SystemMonitor performance metrics accuracy
  it('12. identifies non-retryable auth/config errors accurately and computes TTFT, p95, availability, and queue telemetry', () => {
    const missingKeyErr = Object.assign(new Error('GEMINI_API_KEY is not configured'), { status: 503 });
    const forbiddenErr = Object.assign(new Error('PERMISSION_DENIED: invalid API key'), { status: 403 });
    const validationErr = Object.assign(new Error('Invalid argument: unsupported mime type'), { status: 400 });

    assert.equal(isNonRetryableConfigError(missingKeyErr), true);
    assert.equal(isTransientHighDemandError(missingKeyErr), false);
    assert.equal(classifyAiFailureReason(missingKeyErr), 'auth_config');

    assert.equal(isNonRetryableConfigError(forbiddenErr), true);
    assert.equal(isTransientHighDemandError(forbiddenErr), false);
    assert.equal(classifyAiFailureReason(forbiddenErr), 'auth_config');

    assert.equal(isNonRetryableConfigError(validationErr), true);
    assert.equal(classifyAiFailureReason(validationErr), 'validation_400');

    const monitor = new SystemMonitor(Date.now() - 60_000);
    monitor.setDependencyChecks({ aiConfigured: true, storageHealthy: true, workerRunning: true });

    // Record 3 provider attempts (2 succeeded, 1 hit 503) -> 66.7% provider availability
    monitor.recordAiAttempt({ succeeded: false, failureReason: 'service_unavailable_503' });
    monitor.recordAiAttempt({ succeeded: true });
    monitor.recordAiAttempt({ succeeded: true });

    // Record 2 completed generations + 1 cancelled generation
    monitor.recordAiGeneration({
      durationMs: 1200,
      ttftMs: 240,
      succeeded: true,
      retriesUsed: 1,
      fallbackUsed: true,
    });
    monitor.recordAiGeneration({
      durationMs: 2400,
      ttftMs: 420,
      succeeded: true,
    });
    monitor.recordAiGeneration({
      durationMs: 300,
      succeeded: false,
      cancelled: true,
    });

    const queue = new AiExecutionQueue();
    const snapshot = monitor.getDiagnosticsSnapshot({
      aiQueue: queue.getSnapshot(),
      circuitBreakers: [...createModelCircuitBreakers().values()].map((b) => b.getSnapshot()),
    });

    assert.equal(snapshot.metrics.totalAiGenerations, 2);
    assert.equal(snapshot.metrics.successfulAiGenerations, 2);
    assert.equal(snapshot.metrics.cancelledAiGenerations, 1);
    assert.equal(snapshot.metrics.aiCompletionRatePct, 100);
    assert.equal(snapshot.metrics.aiFallbackRatePct, 50);
    assert.equal(snapshot.metrics.aiProviderAvailabilityPct, 66.7);
    assert.equal(snapshot.metrics.aiTtftAvgMs, 330);
    assert.equal(snapshot.metrics.aiTtftP95Ms, 420);
    assert.equal(snapshot.metrics.aiP95Ms, 2400);
    assert.equal(snapshot.metrics.aiFailureReasons.service_unavailable_503, 1);
    assert.equal(snapshot.metrics.aiFailureReasons.cancelled, 1);
    assert.ok(snapshot.phase2.aiQueue);
    assert.equal(snapshot.phase2.aiQueue.maxGlobalConcurrent, 8);
  });
});
