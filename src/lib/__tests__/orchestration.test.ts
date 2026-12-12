import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Content } from '@google/genai';
import {
  buildOrchestrationPlan,
  classifyExecutionLevel,
  compressIntermediateOutput,
  isTransientOrchestrationError,
  OrchestrationCoordinator,
  OrchestrationTelemetryMonitor,
  runWithConcurrencyLimit,
  ScopedInFlightCoalescer,
  synthesizeAgentOutputs,
  validateOrchestrationGraph,
  type AgentInputContract,
  type AgentOutputContract,
} from '../orchestrationEngine.ts';
import {
  getEnterpriseSpecialist,
  routeToEnterpriseSpecialist,
} from '../multiAgentRouter.ts';
import { planMultiAgentBudgets, TokenBudgetManager } from '../itms/index.ts';
import { CircuitBreaker } from '../resilience.ts';
import { hasPermission, type EnterpriseRole } from '../securityGuard.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import type { AutonomousTask } from '../autonomous.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeDummyTask(id: string, status: AutonomousTask['status'] = 'pending'): AutonomousTask {
  const now = '2026-12-08T12:00:00.000Z';
  return {
    id,
    objective: `Test objective ${id}`,
    modelId: 'gemini-3-flash-preview',
    roleId: 'default',
    triggerSource: 'manual',
    status,
    createdAt: now,
    updatedAt: now,
    steps: [],
    outputs: [],
    executionLogs: [],
    requiredResources: [],
    missingResources: [],
    planRationale: 'Unit test task fixture',
    ownerEmail: 'admin@example.com',
  };
}

describe('OMNI AGENT 2.0 — Multi-Agent Orchestration Validation Suite (Tests A–J)', () => {
  it('Test A: routes straightforward requests to Level 1 single agent with zero unnecessary fan-out', () => {
    const simpleEib = routeToEnterpriseSpecialist('What is a Workday EIB report error?');
    assert.equal(simpleEib.primaryAgent.id, 'workday_integrations');
    assert.equal(simpleEib.executionLevel, 1);
    assert.equal(simpleEib.executionCategory, 'single_agent');
    assert.equal(simpleEib.collaboratingAgents.length, 0);
    assert.ok(
      (simpleEib.skippedCollaborators?.length ?? 0) >= 1,
      'Expected unnecessary same-platform sibling to be pruned'
    );
    assert.ok(
      simpleEib.orchestratorDirective.length < 400,
      `Expected compact Level 1 directive (< 400 chars), got ${simpleEib.orchestratorDirective.length}`
    );

    const greeting = routeToEnterpriseSpecialist('What is Workday?');
    assert.equal(greeting.executionLevel, 1);
    assert.equal(greeting.collaboratingAgents.length, 0);
  });

  it('Test B: routes complex requests to Level 2 (parallel) & Level 3 (sequential) with unique non-duplicate agents', () => {
    const crossPrompt = 'Compare Workday Core HCM and ServiceNow HRSD security models';
    const crossDecision = routeToEnterpriseSpecialist(crossPrompt);
    assert.equal(crossDecision.isCrossPlatform, true);
    assert.equal(crossDecision.executionLevel, 2);
    assert.equal(crossDecision.executionCategory, 'parallel_multi_agent');
    assert.ok(crossDecision.collaboratingAgents.length >= 1);

    const crossPlan = buildOrchestrationPlan({
      prompt: crossPrompt,
      decision: crossDecision,
    });
    assert.equal(crossPlan.level, 2);
    assert.equal(crossPlan.governanceValidated, true);
    assert.equal(crossPlan.waves.length, 1, 'Independent cross-platform agents must share wave 1');
    assert.ok(crossPlan.waves[0].length >= 2);

    const seqPrompt =
      'First analyze our Workday Studio integration failure logs, then draft an FDD remediation plan and UAT test script';
    const seqDecision = routeToEnterpriseSpecialist(seqPrompt);
    assert.equal(seqDecision.executionLevel, 3);
    assert.equal(seqDecision.executionCategory, 'sequential_multi_agent');

    const seqPlan = buildOrchestrationPlan({
      prompt: seqPrompt,
      decision: seqDecision,
    });
    assert.equal(seqPlan.level, 3);
    assert.equal(seqPlan.governanceValidated, true);
    assert.ok(seqPlan.waves.length >= 2, 'Dependent deliverable agent must execute after upstream analysis');

    // Duplicate collaborator prevention in classifyExecutionLevel and ITMS budget planner
    const wdInt = getEnterpriseSpecialist('workday_integrations')!;
    const snow = getEnterpriseSpecialist('servicenow_agent')!;
    const dupDecision = {
      ...crossDecision,
      primaryAgent: wdInt,
      collaboratingAgents: [wdInt, snow, snow],
    };
    const classified = classifyExecutionLevel({
      prompt: 'Compare Workday EIB and ServiceNow IntegrationHub architecture and retry limits in detail',
      decision: dupDecision,
    });
    assert.equal(classified.selectedCollaborators.length, 1);
    assert.equal(classified.selectedCollaborators[0].id, 'servicenow_agent');
    assert.equal(classified.skippedAgents.length, 2);

    const budgetPlan = planMultiAgentBudgets({
      decision: dupDecision,
      classification: {
        mode: 'advanced',
        modeLabel: 'Advanced',
        detailPreference: 'auto',
        explicitWordTarget: undefined,
        confidence: 0.9,
        needsMultiAgent: true,
        maxCollaboratingAgents: 2,
        shouldRetrieveRag: true,
        ragChunkLimit: 6,
        ragMinScore: 0.35,
        recommendedThinkingLevel: 'MEDIUM',
        reasons: ['test'],
        signals: {
          promptChars: 90,
          promptTokens: 20,
          wordCount: 14,
          questionCount: 1,
          messageCount: 1,
          hasDocuments: false,
          hasCodeBlockOrSnippet: false,
          hasErrorOrLogSnippet: false,
          detectedPlatformsCount: 2,
          isCrossPlatform: true,
          isGreetingOrAck: false,
          isSimpleDefinitionOrMath: false,
          isDeliverableRequest: false,
          isSpecialistRole: true,
          collaboratingAgentCount: 3,
        },
      },
      totalInputBudgetTokens: 6000,
      totalOutputBudgetTokens: 2400,
      totalThinkingBudgetTokens: 1000,
    });
    assert.equal(budgetPlan.activeCollaborators.length, 1);
    assert.ok(budgetPlan.skippedCollaborators.length >= 2);
  });

  it('Test C: executes independent parallel tasks faster than sequential baseline while enforcing concurrency cap', async () => {
    const items = [0, 1, 2, 3];
    let running = 0;
    let peak = 0;

    const startCap = performance.now();
    const resCap = await runWithConcurrencyLimit(items, 2, async (idx) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 40));
      running -= 1;
      return idx * 10;
    });
    const capMs = performance.now() - startCap;
    assert.deepEqual(resCap, [0, 10, 20, 30]);
    assert.equal(peak, 2, 'Concurrency limit of 2 must be strictly respected');
    assert.ok(capMs < 145, `Expected 4x40ms @ limit 2 to finish < 145ms, took ${capMs.toFixed(1)}ms`);

    // 3 parallel agents @ 55ms each vs 165ms sequential baseline
    const coordinator = new OrchestrationCoordinator({ maxConcurrency: 3 });
    const nodes: AgentInputContract[] = ['workday_hcm', 'servicenow_agent', 'sap_agent'].map(
      (id, idx) => ({
        nodeId: `p_${idx}`,
        agentId: id,
        agentName: getEnterpriseSpecialist(id)!.name,
        role: idx === 0 ? 'primary' : 'collaborator',
        responsibilityKey: `vendor:${id}`,
        focusScope: `Analyze ${id}`,
        isolationRule: 'Strict vendor scope.',
        dependsOn: [],
        maxInputTokens: 1000,
        maxOutputTokens: 500,
        timeoutMs: 3000,
        maxRetries: 0,
        depth: 1,
        authorizedBy: 'orchestrator',
      })
    );
    const plan = {
      planId: 'plan_par_c',
      level: 2 as const,
      category: 'parallel_multi_agent' as const,
      categoryLabel: 'Level 2 · Parallel Multi-Agent',
      rationale: 'Parallel benchmark',
      nodes,
      waves: [nodes.map((n) => n.nodeId)],
      skippedAgents: [],
      maxConcurrency: 3,
      overallDeadlineMs: 5000,
      totalTokenBudget: 4500,
      maxDepth: 4,
      governanceValidated: true,
    };

    const result = await coordinator.executePlan({
      plan,
      userScope: 'bench@example.com',
      recordTelemetry: false,
      handler: async ({ node }) => {
        await new Promise((r) => setTimeout(r, 55));
        const payloads: Record<string, string> = {
          workday_hcm: 'Workday HCM Agent: Supervisory Org staffing models and Domain Security Policies validated.',
          servicenow_agent: 'ServiceNow Agent: HRSD Lifecycle Events, ACL tables, and IntegrationHub spokes verified.',
          sap_agent: 'SAP Agent: S/4HANA Company Code OData APIs, CDS Views, and Clean Core BTP links checked.',
        };
        return { content: payloads[node.agentId] ?? `Verified finding for ${node.agentName}.` };
      },
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.maxObservedConcurrency, 3);
    assert.ok(
      result.totalDurationMs < 130,
      `Expected 3x55ms parallel run < 130ms (vs 165ms sequential), got ${result.totalDurationMs}ms`
    );
    assert.equal(result.synthesized.contributingAgents.length, 3);
    assert.ok(result.synthesized.text.includes('Workday HCM Agent'));
    assert.ok(result.synthesized.text.includes('ServiceNow Agent'));
    assert.ok(result.synthesized.text.includes('SAP Agent'));
  });

  it('Test D: isolates agent failure so healthy siblings complete and ONLY dependent child is skipped', async () => {
    const coordinator = new OrchestrationCoordinator({ maxConcurrency: 3 });
    const nodes: AgentInputContract[] = [
      {
        nodeId: 'n_wd',
        agentId: 'workday_hcm',
        agentName: 'Workday HCM Agent',
        role: 'primary',
        responsibilityKey: 'vendor:workday',
        focusScope: 'Workday analysis',
        isolationRule: 'Workday only',
        dependsOn: [],
        maxInputTokens: 1000,
        maxOutputTokens: 500,
        timeoutMs: 2000,
        maxRetries: 1,
        depth: 1,
        authorizedBy: 'orchestrator',
      },
      {
        nodeId: 'n_sap_fail',
        agentId: 'sap_agent',
        agentName: 'SAP Agent',
        role: 'collaborator',
        responsibilityKey: 'vendor:sap',
        focusScope: 'SAP analysis',
        isolationRule: 'SAP only',
        dependsOn: [],
        maxInputTokens: 1000,
        maxOutputTokens: 500,
        timeoutMs: 2000,
        maxRetries: 1,
        depth: 1,
        authorizedBy: 'orchestrator',
      },
      {
        nodeId: 'n_snow',
        agentId: 'servicenow_agent',
        agentName: 'ServiceNow Agent',
        role: 'collaborator',
        responsibilityKey: 'vendor:servicenow',
        focusScope: 'ServiceNow analysis',
        isolationRule: 'ServiceNow only',
        dependsOn: [],
        maxInputTokens: 1000,
        maxOutputTokens: 500,
        timeoutMs: 2000,
        maxRetries: 1,
        depth: 1,
        authorizedBy: 'orchestrator',
      },
      {
        nodeId: 'n_dep_sap',
        agentId: 'documentation_report_agent',
        agentName: 'Documentation & Report Generation Agent',
        role: 'collaborator',
        responsibilityKey: 'deliverable:sap_doc',
        focusScope: 'Format SAP output',
        isolationRule: 'Docs only',
        dependsOn: ['n_sap_fail'],
        maxInputTokens: 1000,
        maxOutputTokens: 500,
        timeoutMs: 2000,
        maxRetries: 0,
        depth: 2,
        authorizedBy: 'orchestrator',
      },
    ];

    const res = await coordinator.executePlan({
      plan: {
        planId: 'plan_fail_iso',
        level: 3,
        category: 'sequential_multi_agent',
        categoryLabel: 'Level 3 · Sequential Multi-Agent',
        rationale: 'Failure isolation test',
        nodes,
        waves: [['n_wd', 'n_sap_fail', 'n_snow'], ['n_dep_sap']],
        skippedAgents: [],
        maxConcurrency: 3,
        overallDeadlineMs: 5000,
        totalTokenBudget: 6000,
        maxDepth: 4,
        governanceValidated: true,
      },
      userScope: 'iso@example.com',
      recordTelemetry: false,
      handler: async ({ node }) => {
        if (node.nodeId === 'n_sap_fail') {
          throw Object.assign(new Error('Invalid SAP table query'), { status: 400 });
        }
        return { content: `Verified output from ${node.agentName}.`, confidence: 0.92 };
      },
    });

    assert.equal(res.status, 'partial');
    assert.equal(res.outputs.find((o) => o.nodeId === 'n_wd')?.status, 'completed');
    assert.equal(res.outputs.find((o) => o.nodeId === 'n_snow')?.status, 'completed');
    assert.equal(res.outputs.find((o) => o.nodeId === 'n_sap_fail')?.status, 'failed');
    assert.equal(res.outputs.find((o) => o.nodeId === 'n_sap_fail')?.attempts, 1, 'Permanent 400 error must NOT be retried');
    assert.equal(res.outputs.find((o) => o.nodeId === 'n_dep_sap')?.status, 'skipped');
    assert.equal(res.synthesized.partialResult, true);
    assert.ok(res.synthesized.text.includes('Workday HCM Agent'));
    assert.ok(res.synthesized.text.includes('ServiceNow Agent'));
    assert.ok(res.synthesized.text.includes('Scope Limitations'));
  });

  it('Test E: retries transient 503/429 with backoff, fails fast on permanent 400, enforces timeout & circuit breaker', async () => {
    assert.equal(isTransientOrchestrationError({ status: 503, message: 'Service Unavailable' }), true);
    assert.equal(isTransientOrchestrationError({ status: 429, message: 'Too Many Requests' }), true);
    assert.equal(isTransientOrchestrationError({ code: 'ETIMEDOUT' }), true);
    assert.equal(isTransientOrchestrationError({ status: 400, message: 'Bad Request' }), false);
    assert.equal(isTransientOrchestrationError({ status: 401, message: 'Unauthorized' }), false);
    assert.equal(isTransientOrchestrationError({ status: 403, message: 'Forbidden' }), false);
    assert.equal(isTransientOrchestrationError(new Error('HUMAN_APPROVAL_REQUIRED')), false);

    const coordinator = new OrchestrationCoordinator({
      retryBaseDelayMs: 15,
      retryMaxDelayMs: 60,
    });
    let transientCalls = 0;
    const transientRes = await coordinator.executePlan({
      plan: {
        planId: 'plan_retry_503',
        level: 1,
        category: 'single_agent',
        categoryLabel: 'Level 1 · Single Agent',
        rationale: 'Transient retry',
        nodes: [
          {
            nodeId: 'n1',
            agentId: 'workday_hcm',
            agentName: 'Workday HCM Agent',
            role: 'primary',
            responsibilityKey: 'primary:workday:workday_hcm',
            focusScope: 'Explain staffing models',
            isolationRule: 'Workday only',
            dependsOn: [],
            maxInputTokens: 1000,
            maxOutputTokens: 500,
            timeoutMs: 1000,
            maxRetries: 2,
            depth: 1,
            authorizedBy: 'orchestrator',
          },
        ],
        waves: [['n1']],
        skippedAgents: [],
        maxConcurrency: 1,
        overallDeadlineMs: 3000,
        totalTokenBudget: 1500,
        maxDepth: 4,
        governanceValidated: true,
      },
      userScope: 'retry@example.com',
      recordTelemetry: false,
      handler: async () => {
        transientCalls += 1;
        if (transientCalls === 1) {
          throw Object.assign(new Error('503 High Demand'), { status: 503 });
        }
        if (transientCalls === 2) {
          throw Object.assign(new Error('429 Rate limited'), { status: 429 });
        }
        return { content: 'Recovered successfully on attempt 3.' };
      },
    });
    assert.equal(transientRes.status, 'completed');
    assert.equal(transientCalls, 3);
    assert.equal(transientRes.totalRetries, 2);

    // Per-agent timeout
    const timeoutRes = await coordinator.executePlan({
      plan: {
        planId: 'plan_timeout',
        level: 1,
        category: 'single_agent',
        categoryLabel: 'Level 1 · Single Agent',
        rationale: 'Timeout enforcement',
        nodes: [
          {
            nodeId: 'n_slow',
            agentId: 'sap_agent',
            agentName: 'SAP Agent',
            role: 'primary',
            responsibilityKey: 'primary:sap:sap_agent',
            focusScope: 'Slow task',
            isolationRule: 'SAP only',
            dependsOn: [],
            maxInputTokens: 500,
            maxOutputTokens: 256,
            timeoutMs: 60,
            maxRetries: 0,
            depth: 1,
            authorizedBy: 'orchestrator',
          },
        ],
        waves: [['n_slow']],
        skippedAgents: [],
        maxConcurrency: 1,
        overallDeadlineMs: 1000,
        totalTokenBudget: 756,
        maxDepth: 4,
        governanceValidated: true,
      },
      userScope: 'timeout@example.com',
      recordTelemetry: false,
      handler: async () => {
        await new Promise((r) => setTimeout(r, 250));
        return { content: 'Too late' };
      },
    });
    assert.equal(timeoutRes.status, 'failed');
    assert.equal(timeoutRes.outputs[0].status, 'timed_out');

    // Circuit breaker isolation after repeated failures
    const breaker = new CircuitBreaker({ name: 'test-model', failureThreshold: 2, cooldownMs: 5000 });
    assert.equal(breaker.canExecute().allowed, true);
    breaker.recordFailure();
    assert.equal(breaker.canExecute().allowed, true);
    breaker.recordFailure();
    assert.equal(breaker.canExecute().allowed, false, 'Circuit must open after threshold failures');
    assert.equal(breaker.getSnapshot().state, 'open');
  });

  it('Test F: handles high concurrency with strict per-user isolation and same-user deduplication', async () => {
    const coalescer = new ScopedInFlightCoalescer();
    let backendExecutions = 0;

    const invokeForUser = (email: string, prompt: string) => {
      const key = ScopedInFlightCoalescer.buildScopedKey({
        userScope: `${email}|viewer`,
        namespace: 'chat_api',
        payload: prompt,
      });
      return coalescer.run(key, async () => {
        backendExecutions += 1;
        await new Promise((r) => setTimeout(r, 35));
        return `private-answer-for:${email}:${prompt}`;
      });
    };

    const sharedPrompt = 'Show my Workday org chart summary';
    // Alice submits 2 identical requests simultaneously; Bob submits 2; Carol & Dave submit 1 each
    const results = await Promise.all([
      invokeForUser('alice@a.com', sharedPrompt),
      invokeForUser('alice@a.com', sharedPrompt),
      invokeForUser('bob@b.com', sharedPrompt),
      invokeForUser('bob@b.com', sharedPrompt),
      invokeForUser('carol@c.com', sharedPrompt),
      invokeForUser('dave@d.com', sharedPrompt),
    ]);

    assert.equal(results[0].value, `private-answer-for:alice@a.com:${sharedPrompt}`);
    assert.equal(results[1].value, `private-answer-for:alice@a.com:${sharedPrompt}`);
    assert.equal(results[2].value, `private-answer-for:bob@b.com:${sharedPrompt}`);
    assert.equal(results[3].value, `private-answer-for:bob@b.com:${sharedPrompt}`);
    assert.equal(results[4].value, `private-answer-for:carol@c.com:${sharedPrompt}`);
    assert.equal(results[5].value, `private-answer-for:dave@d.com:${sharedPrompt}`);

    // Zero cross-user leakage (4 distinct users -> 4 backend calls, 2 same-user coalesced!)
    assert.equal(backendExecutions, 4);
    assert.equal(coalescer.getStats().coalescedCalls, 2);
    assert.equal(coalescer.getStats().inFlightCount, 0);

    // Ensure opaque key never embeds raw email or prompt text
    const sampleKey = ScopedInFlightCoalescer.buildScopedKey({
      userScope: 'secret.user@corp.com',
      namespace: 'chat_api',
      payload: 'confidential payroll salary data',
    });
    assert.equal(sampleKey.includes('secret.user'), false);
    assert.equal(sampleKey.includes('payroll'), false);
  });

  it('Test G: manages 36-turn long conversations within bounded token budgets and compresses handoffs', () => {
    const manager = new TokenBudgetManager();
    const contents: Content[] = [
      { role: 'user', parts: [{ text: 'CONSTRAINT: Keep all audit timestamps in UTC ISO-8601.' }] },
      { role: 'model', parts: [{ text: 'Confirmed. All audit timestamps will use UTC ISO-8601.' }] },
    ];
    for (let i = 0; i < 17; i += 1) {
      contents.push({ role: 'user', parts: [{ text: `Routine follow-up check #${i}: thanks, continue.` }] });
      contents.push({
        role: 'model',
        parts: [{ text: `Status checkpoint #${i}. ${'Repeated operational summary text. '.repeat(22)}` }],
      });
    }
    const activePrompt = 'Summarize the final Workday EIB reconciliation steps.';
    contents.push({ role: 'user', parts: [{ text: activePrompt }] });

    const decision = routeToEnterpriseSpecialist(activePrompt);
    const t0 = performance.now();
    const prepared = manager.prepareChatExecution({
      requestId: 'req_long_36',
      modelId: 'gemini-3-flash-preview',
      modelProfileOverride: {
        contextWindowTokens: 8192,
        maxInputTokens: 6144,
        maxOutputTokens: 2048,
      },
      contents,
      latestPrompt: activePrompt,
      specialistDecision: decision,
    });
    const elapsedMs = performance.now() - t0;

    assert.ok(elapsedMs < 250, `Expected fast context budgeting (<250ms), took ${elapsedMs.toFixed(1)}ms`);
    assert.ok(prepared.context.retainedTurnCount < contents.length);
    assert.ok(prepared.budget.estimatedTotalInputTokens <= 6144);

    // Intermediate handoff compression preserves critical bullet facts & error codes
    const bulky = [
      '## Root Cause Summary',
      '- HTTP 503 returned by SFTP gateway after 3 retries (1200ms).',
      '- Critical warning: ISU_Payroll_Outbound lacks Domain Security Policy Get permission.',
      ...Array.from({ length: 60 }, (_, i) => `Verbose filler paragraph sentence number ${i} discussing general background context without new metrics.`),
    ].join('\n');
    const compressed = compressIntermediateOutput(bulky, 700);
    assert.equal(compressed.compressed, true);
    assert.ok(compressed.text.length <= 700);
    assert.ok(compressed.estimatedTokensSaved > 500);
    assert.ok(compressed.text.includes('HTTP 503'));
    assert.ok(compressed.text.includes('ISU_Payroll_Outbound'));
  });

  it('Test H: batches writes into 1 fsync, skips redundant writes, and rolls back cleanly on simulated disk failure', () => {
    const tmpDir = makeTempDir('omni-orch-store-');
    try {
      const store = new ServerWorkspaceStore(tmpDir);
      // Seed baseline write so checksum is initialized
      store.upsertTask(makeDummyTask('task_seed', 'completed'));
      const before = store.getStorageHealth();
      const writesBefore = before.persistedWrites ?? 0;

      // Batch 11 operations (6 upserts + 2 redundant identical upserts + 3 audit records) in 1 transaction
      store.runInTransaction(() => {
        for (let i = 1; i <= 6; i += 1) {
          store.upsertTask(makeDummyTask(`task_b_${i}`, 'running'));
        }
        store.upsertTask(makeDummyTask('task_b_6', 'running'));
        store.upsertTask(makeDummyTask('task_b_6', 'running'));
        for (let i = 1; i <= 3; i += 1) {
          store.recordAudit({
            actor: 'admin@example.com',
            action: `step.check_${i}`,
            category: 'execution',
            outcome: 'completed',
            detail: `Batched audit ${i}`,
          });
        }
      });

      const afterBatch = store.getStorageHealth();
      assert.equal(
        (afterBatch.persistedWrites ?? 0) - writesBefore,
        1,
        '11 mutations inside runInTransaction must produce exactly 1 disk persist'
      );
      assert.equal(afterBatch.batchedTransactions, 1);

      // Verify identical standalone upserts short-circuit via SHA-256 checksum (zero disk writes!)
      const writesPreDup = afterBatch.persistedWrites ?? 0;
      const skippedPreDup = afterBatch.skippedRedundantWrites ?? 0;
      store.upsertTask(makeDummyTask('task_b_6', 'running'));
      store.upsertTask(makeDummyTask('task_b_6', 'running'));
      const afterDup = store.getStorageHealth();
      assert.equal(afterDup.persistedWrites, writesPreDup, 'Identical writes must NOT flush to disk');
      assert.equal((afterDup.skippedRedundantWrites ?? 0) - skippedPreDup, 2);

      // Simulate disk interruption during atomic rename and verify full in-memory rollback + intact file
      const stateFile = path.join(tmpDir, 'workspace-state.json');
      const diskBeforeFault = fs.readFileSync(stateFile, 'utf8');
      const taskCountBeforeFault = store.listTasks().length;

      const origRename = fs.renameSync;
      (fs as { renameSync: typeof fs.renameSync }).renameSync = () => {
        throw Object.assign(new Error('Simulated ENOSPC disk full'), { code: 'ENOSPC' });
      };
      try {
        assert.throws(() => {
          store.runInTransaction(() => {
            store.upsertTask(makeDummyTask('task_should_rollback', 'running'));
          });
        }, /Failed to persist workspace state reliably/);
      } finally {
        (fs as { renameSync: typeof fs.renameSync }).renameSync = origRename;
      }

      assert.equal(store.listTasks().length, taskCountBeforeFault, 'Failed write must roll back in-memory tasks');
      assert.equal(store.getTask('task_should_rollback'), undefined);
      assert.equal(fs.readFileSync(stateFile, 'utf8'), diskBeforeFault, 'Persisted state file must remain uncorrupted');
      assert.ok((store.getStorageHealth().failedWrites ?? 0) >= 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Test I: synthesizes accurate responses (strips raw logs, deduplicates, flags conflicts) and rejects circular graphs', () => {
    const outputs: AgentOutputContract[] = [
      {
        nodeId: 'a1',
        agentId: 'workday_hcm',
        agentName: 'Workday HCM Agent',
        status: 'completed',
        content: [
          '[DEBUG] internal raw trace should never leak',
          'AGENT_TO_AGENT: ping servicenow',
          'Workday Domain Security Policies require ISU membership assigned to an ISSG with Get/Put permissions.',
          '',
          'SLA: 99.9% uptime target applies to production Core HCM tenants.',
        ].join('\n'),
        verifiedFacts: ['ISU requires ISSG'],
        confidence: 0.94,
        durationMs: 120,
        attempts: 1,
        inputTokens: 200,
        outputTokens: 90,
      },
      {
        nodeId: 'a2',
        agentId: 'servicenow_agent',
        agentName: 'ServiceNow Agent',
        status: 'completed',
        content: [
          'Workday Domain Security Policies require ISU membership assigned to an ISSG with Get/Put permissions.',
          '',
          'ServiceNow IntegrationHub spokes authenticate via OAuth 2.0 connection aliases.',
          '',
          'SLA: 99.5% uptime target listed in legacy runbook.',
        ].join('\n'),
        verifiedFacts: ['OAuth 2.0 alias'],
        confidence: 0.88,
        durationMs: 140,
        attempts: 1,
        inputTokens: 210,
        outputTokens: 95,
      },
    ];

    const synth = synthesizeAgentOutputs(outputs);
    assert.equal(synth.text.includes('[DEBUG]'), false);
    assert.equal(synth.text.includes('AGENT_TO_AGENT:'), false);
    assert.ok(synth.duplicatesRemoved >= 1, 'Expected duplicate paragraph across agents to be removed');
    assert.ok(synth.text.includes('OAuth 2.0 connection aliases'));
    assert.ok(synth.text.includes('Workday Domain Security Policies'));
    assert.ok(synth.conflictsDetected.some((c) => c.topic === 'sla'), 'Expected numeric SLA conflict to be flagged');
    assert.ok(synth.text.includes('Notes Requiring Verification'));

    // Governance: circular dependency detection (A -> B -> A)
    const baseNode = (nodeId: string, agentId: string, dependsOn: string[]): AgentInputContract => ({
      nodeId,
      agentId,
      agentName: agentId,
      role: 'collaborator',
      responsibilityKey: `k:${nodeId}`,
      focusScope: 'scope',
      isolationRule: 'rule',
      dependsOn,
      maxInputTokens: 500,
      maxOutputTokens: 256,
      timeoutMs: 1000,
      maxRetries: 0,
      depth: 1,
      authorizedBy: 'orchestrator',
    });

    const cycleCheck = validateOrchestrationGraph([
      baseNode('A', 'workday_hcm', ['B']),
      baseNode('B', 'sap_agent', ['A']),
    ]);
    assert.equal(cycleCheck.valid, false);
    assert.ok(cycleCheck.errors.some((e) => /circular dependency/i.test(e)));

    const selfCheck = validateOrchestrationGraph([baseNode('A', 'workday_hcm', ['A'])]);
    assert.equal(selfCheck.valid, false);

    const unauthNode = {
      ...baseNode('A', 'workday_hcm', []),
      authorizedBy: 'peer_agent' as unknown as 'orchestrator',
    };
    assert.equal(validateOrchestrationGraph([unauthNode]).valid, false);

    const deepChain = [
      baseNode('n1', 'workday_hcm', []),
      baseNode('n2', 'sap_agent', ['n1']),
      baseNode('n3', 'oracle_fusion_agent', ['n2']),
      baseNode('n4', 'salesforce_agent', ['n3']),
      baseNode('n5', 'servicenow_agent', ['n4']),
    ];
    const depthCheck = validateOrchestrationGraph(deepChain, { maxDepth: 4 });
    assert.equal(depthCheck.valid, false);
    assert.ok(depthCheck.errors.some((e) => /depth exceeds limit/i.test(e)));
  });

  it('Test J: enforces strict admin-only RBAC for orchestration analytics & detects telemetry bottlenecks', () => {
    assert.equal(hasPermission('admin', 'analytics.admin'), true);
    const nonAdminRoles: EnterpriseRole[] = ['viewer', 'operator', 'architect'];
    for (const role of nonAdminRoles) {
      assert.equal(
        hasPermission(role, 'analytics.admin'),
        false,
        `Role "${role}" must be denied analytics.admin`
      );
    }
    assert.equal(hasPermission('editor' as unknown as EnterpriseRole, 'analytics.admin'), false);

    const monitor = new OrchestrationTelemetryMonitor();
    for (let i = 0; i < 5; i += 1) {
      monitor.recordRun({
        source: 'chat',
        level: i % 2 === 0 ? 1 : 2,
        status: i === 4 ? 'partial' : 'completed',
        agentsActivated: i % 2 === 0 ? 1 : 2,
        agentsSkipped: i % 2 === 0 ? 1 : 0,
        totalDurationMs: 15_000,
        initialResponseMs: 650,
        synthesisDurationMs: 18,
        retries: 2,
        apiFailures: i === 4 ? 1 : 0,
        inputTokens: 800,
        outputTokens: 400,
        tokensSaved: 350,
        agentDurations: [
          {
            agentId: 'sap_agent',
            agentName: 'SAP Agent',
            durationMs: 14_000,
            ok: i !== 4,
            retries: 1,
            tokens: 1200,
          },
        ],
      });
    }

    const snap = monitor.getSnapshot({
      databaseHealth: { healthy: false, message: 'Disk pressure detected', failedWrites: 2 },
      circuitBreakers: [
        {
          name: 'gemini-3.1-pro-preview',
          state: 'open',
          consecutiveFailures: 3,
          failureThreshold: 3,
          openedAt: new Date().toISOString(),
          cooldownMs: 30_000,
          nextProbeAt: new Date(Date.now() + 10_000).toISOString(),
          totalTrips: 1,
          totalRejected: 4,
          totalRecovered: 0,
        },
      ],
    });

    assert.equal(snap.totalRuns, 5);
    assert.equal(snap.levelDistribution.level1Single, 3);
    assert.equal(snap.levelDistribution.level2Parallel, 2);
    assert.ok(snap.bottlenecks.some((b) => b.id === 'db_unhealthy'));
    assert.ok(snap.bottlenecks.some((b) => b.id === 'circuit_gemini-3.1-pro-preview'));
    assert.ok(snap.bottlenecks.some((b) => b.id === 'high_retry_rate'));
    assert.ok(snap.bottlenecks.some((b) => b.id === 'slow_agent_sap_agent'));
  });
});
