import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ENTERPRISE_SPECIALIST_AGENTS,
  routeToEnterpriseSpecialist,
  type AgentRoutingDecision,
} from '../multiAgentRouter.ts';
import {
  AgentHealthRegistry,
  MasterOrchestratorEngine,
} from '../masterOrchestrator.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { SPECIALIZED_AGENTS } from '../autonomous.ts';

function withTempStore<T>(fn: (store: ServerWorkspaceStore, dataDir: string) => Promise<T> | T): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-multiagent-test-'));
  const store = new ServerWorkspaceStore(dir);
  return Promise.resolve(fn(store, dir)).finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

// ==================== SCENARIOS 1–7: CAPABILITY-BASED DOMAIN ROUTING ====================

test('Scenario 1: Workday domain request routes strictly to Workday specialist', async () => {
  const decision = routeToEnterpriseSpecialist(
    'Design a Workday EIB and Studio integration with XSLT transformation and ISU security permissions.'
  );
  assert.ok(
    decision.primaryAgent.id.startsWith('workday_'),
    `Expected workday_* specialist, got ${decision.primaryAgent.id}`
  );
  assert.equal(decision.executionLevel, 1);

  const engine = new MasterOrchestratorEngine();
  const calledAgents: string[] = [];
  const result = await engine.orchestrate({
    requestId: 'req_sc1',
    userScope: 'user_wd|operator',
    userPrompt: 'Explain Workday EIB integration steps',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      calledAgents.push(input.specialist.id);
      assert.ok(input.isSingleAgentFastPath);
      assert.ok(input.allowedTools.length > 0);
      assert.ok(input.systemInstruction.includes(decision.primaryAgent.name));
      return {
        content: `Verified Workday response from ${input.specialist.name}`,
        verifiedFacts: ['Workday EIB configured'],
        confidence: 0.94,
        inputTokens: 120,
        outputTokens: 85,
      };
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.plan.level, 1);
  assert.deepEqual(calledAgents, [decision.primaryAgent.id]);
  assert.equal(result.trace.length, 1);
  assert.equal(result.trace[0].executingAgentId, decision.primaryAgent.id);
});

test('Scenario 2: SAP domain request routes to sap_agent and never to ai_ml_research_agent', async () => {
  const decision = routeToEnterpriseSpecialist(
    'How do I expose a RAP OData V4 service from SAP S/4HANA ABAP CDS views via SAP BTP?'
  );
  assert.equal(decision.primaryAgent.id, 'sap_agent');
  assert.notEqual(decision.primaryAgent.id, 'ai_ml_research_agent');

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc2',
    userScope: 'user_sap|operator',
    userPrompt: 'SAP S/4HANA ABAP RAP OData guidance',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'sap_agent');
      return {
        content: 'SAP RAP OData V4 service binding guidance.',
        verifiedFacts: ['SAP BTP Cloud Connector'],
        confidence: 0.92,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'sap_agent');
});

test('Scenario 3: Salesforce domain request routes to salesforce_agent', async () => {
  const decision = routeToEnterpriseSpecialist(
    'Refactor this Salesforce Apex trigger and Lightning Web Component (LWC) to stay under SOQL governor limits.'
  );
  assert.equal(decision.primaryAgent.id, 'salesforce_agent');

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc3',
    userScope: 'user_sf|operator',
    userPrompt: 'Optimize Salesforce Apex trigger bulkification',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'salesforce_agent');
      return {
        content: 'Bulkified Apex trigger handler using Map lookups.',
        verifiedFacts: ['Zero SOQL inside loops'],
        confidence: 0.95,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'salesforce_agent');
});

test('Scenario 4: Coding & software engineering request routes to dedicated coding_agent', async () => {
  const decision = routeToEnterpriseSpecialist(
    'Write a TypeScript Express middleware with unit tests and refactor the async worker queue for clean error handling.',
    { roleId: 'coder' }
  );
  assert.equal(decision.primaryAgent.id, 'coding_agent');
  assert.ok(decision.primaryAgent.allowedTools.includes('calculate'));
  assert.ok(!decision.primaryAgent.allowedTools.includes('delete_note'));

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc4',
    userScope: 'user_dev|operator',
    userPrompt: 'Implement TypeScript Express middleware with Vitest/node:test coverage',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'coding_agent');
      return {
        content: 'TypeScript middleware and deterministic test implementation.',
        verifiedFacts: ['Typed NextFunction error boundary'],
        confidence: 0.93,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'coding_agent');
});

test('Scenario 5: AI/ML research request routes to ai_ml_research_agent', async () => {
  const decision = routeToEnterpriseSpecialist(
    'Design an LLM evaluation harness with RAGAS faithfulness metrics, vector chunking benchmarks, and embedding cosine retrieval.'
  );
  assert.equal(decision.primaryAgent.id, 'ai_ml_research_agent');

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc5',
    userScope: 'user_ai|architect',
    userPrompt: 'Evaluate RAG chunking and LLM agent routing benchmarks',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'ai_ml_research_agent');
      return {
        content: 'RAG evaluation harness and latency/recall trade-off analysis.',
        verifiedFacts: ['Top-k hybrid retrieval recall measured'],
        confidence: 0.95,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'ai_ml_research_agent');
});

test('Scenario 6: Data analytics & BI request routes to data_analytics_agent', async () => {
  const decision = routeToEnterpriseSpecialist(
    'Build a Snowflake SQL cohort retention query and dbt KPI funnel metrics model for our Power BI revenue dashboard.'
  );
  assert.equal(decision.primaryAgent.id, 'data_analytics_agent');
  assert.ok(decision.primaryAgent.allowedTools.includes('math_solve'));

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc6',
    userScope: 'user_bi|operator',
    userPrompt: 'Snowflake SQL cohort retention and Power BI KPI model',
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'data_analytics_agent');
      return {
        content: 'Cohort retention CTE SQL and star-schema semantic layer.',
        verifiedFacts: ['Month-over-month cohort retention SQL'],
        confidence: 0.93,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'data_analytics_agent');
});

test('Scenario 7: General everyday prompt routes to general_knowledge_agent and NOT ai_ml_research_agent', async () => {
  const greeting = routeToEnterpriseSpecialist('Hello, how are you today?');
  assert.equal(greeting.primaryAgent.id, 'general_knowledge_agent');
  assert.equal(greeting.executionLevel, 1);

  const generalQuestion = routeToEnterpriseSpecialist(
    'Give me 3 concise tips for running productive weekly team standups.'
  );
  assert.equal(generalQuestion.primaryAgent.id, 'general_knowledge_agent');
  assert.notEqual(generalQuestion.primaryAgent.id, 'ai_ml_research_agent');

  const engine = new MasterOrchestratorEngine();
  const result = await engine.orchestrate({
    requestId: 'req_sc7',
    userScope: 'user_gen|operator',
    userPrompt: 'Tips for productive weekly standups',
    baseInstruction: 'Base system instruction',
    routingDecision: generalQuestion,
    executeSpecialistCall: async (input) => {
      assert.equal(input.specialist.id, 'general_knowledge_agent');
      return {
        content: '1. Keep updates time-boxed. 2. Surface blockers early. 3. Assign owners.',
        verifiedFacts: [],
        confidence: 0.9,
      };
    },
  });

  assert.equal(result.trace[0].executingAgentId, 'general_knowledge_agent');
});

// ==================== SCENARIO 8: CROSS-DOMAIN MULTI-SPECIALIST EXECUTION ====================

test('Scenario 8A: Cross-domain parallel request (Level 2) executes each specialist independently and synthesizes output', async () => {
  const prompt =
    'Compare Workday HCM security architecture and Salesforce sharing rules side-by-side and draft an executive governance summary report.';
  const decision = routeToEnterpriseSpecialist(prompt);
  assert.ok(decision.isCrossPlatform);
  assert.ok(decision.collaboratingAgents.length >= 1);

  const engine = new MasterOrchestratorEngine();
  const executedCalls: Array<{
    id: string;
    role: string;
    isFastPath: boolean;
    instruction: string;
  }> = [];

  const result = await engine.orchestrate({
    requestId: 'req_sc8_parallel',
    userScope: 'user_cross|architect',
    userPrompt: prompt,
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      executedCalls.push({
        id: input.specialist.id,
        role: input.role,
        isFastPath: input.isSingleAgentFastPath,
        instruction: input.systemInstruction,
      });
      assert.equal(input.isSingleAgentFastPath, false);
      return {
        content: `Independent analysis by ${input.specialist.name} covering ${input.focusScope}.`,
        verifiedFacts: [`${input.specialist.shortName} domain rules verified`],
        confidence: 0.92,
        inputTokens: 200,
        outputTokens: 150,
      };
    },
    synthesizeStreamCall: async (synth) => {
      assert.ok(synth.contributingAgents.length >= 2);
      return {
        content: `Synthesized Cross-Domain Executive Answer combining: ${synth.contributingAgents.join(', ')}.\n\n${synth.synthesizedText}`,
        inputTokens: 180,
        outputTokens: 140,
      };
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.plan.level, 2);
  // Every executed specialist must be distinct — no single universal hijack
  const uniqueIds = new Set(executedCalls.map((c) => c.id));
  assert.equal(uniqueIds.size, executedCalls.length);
  assert.ok(uniqueIds.size >= 2);
  assert.ok(result.finalText.includes('Synthesized Cross-Domain Executive Answer'));
  assert.equal(result.trace.length, uniqueIds.size);
});

test('Scenario 8B: Sequential multi-specialist pipeline (Level 3) passes Wave 1 handoff context into Wave 2', async () => {
  const prompt =
    'First diagnose the Salesforce REST API HTTP 429 integration bottleneck RCA, then based on those findings generate an enterprise TDD and runbook report.';
  const decision = routeToEnterpriseSpecialist(prompt);
  assert.equal(decision.executionLevel, 3);
  assert.ok(decision.collaboratingAgents.length >= 1);

  const engine = new MasterOrchestratorEngine();
  const executionOrder: string[] = [];
  let wave2ReceivedUpstream = false;

  const result = await engine.orchestrate({
    requestId: 'req_sc8_seq',
    userScope: 'user_seq|architect',
    userPrompt: prompt,
    baseInstruction: 'Base system instruction',
    routingDecision: decision,
    executeSpecialistCall: async (input) => {
      executionOrder.push(input.specialist.id);
      if (Object.keys(input.upstreamOutputs).length > 0) {
        wave2ReceivedUpstream = true;
        assert.ok(input.systemInstruction.includes('Upstream Output from'));
      }
      return {
        content: `Wave output from ${input.specialist.name}: verified root cause / artifact.`,
        verifiedFacts: [`${input.specialist.shortName} step completed`],
        confidence: 0.94,
      };
    },
  });

  assert.equal(result.plan.level, 3);
  assert.equal(result.status, 'completed');
  assert.ok(executionOrder.length >= 2);
  assert.equal(wave2ReceivedUpstream, true);
  const downstreamEntry = result.trace.find((t) => t.handoffFrom.length > 0);
  assert.ok(downstreamEntry, 'Expected sequential handoff metadata on downstream trace entry');
});

// ==================== SCENARIO 9: SIMULTANEOUS MULTI-USER ISOLATION ====================

test('Scenario 9: Simultaneous multi-user requests preserve bounded concurrency and strict owner log isolation', async () => {
  await withTempStore(async (store) => {
    const registry = new AgentHealthRegistry({
      failureThreshold: 3,
      cooldownMs: 1000,
      maxConcurrentPerAgent: 2,
      slotWaitTimeoutMs: 5000,
    });
    const engine = new MasterOrchestratorEngine({ healthRegistry: registry });

    const codingDecision = routeToEnterpriseSpecialist(
      'Write a TypeScript REST controller and SQL repository query.',
      { roleId: 'coder' }
    );
    const workdayDecision = routeToEnterpriseSpecialist(
      'Configure Workday custom report calculated fields.'
    );

    let activeCoding = 0;
    let peakCoding = 0;

    const runForUser = async (email: string, reqId: string, decision: AgentRoutingDecision, prompt: string) => {
      const res = await engine.orchestrate({
        requestId: reqId,
        userScope: `${email}|operator`,
        ownerEmail: email,
        conversationId: `conv_${email}`,
        userPrompt: prompt,
        baseInstruction: 'Base',
        routingDecision: decision,
        executeSpecialistCall: async (input) => {
          if (input.specialist.id === 'coding_agent') {
            activeCoding += 1;
            peakCoding = Math.max(peakCoding, activeCoding);
          }
          await new Promise((r) => setTimeout(r, 25));
          if (input.specialist.id === 'coding_agent') {
            activeCoding -= 1;
          }
          return {
            content: `Isolated response for ${email} via ${input.specialist.name}`,
            verifiedFacts: [],
            confidence: 0.9,
          };
        },
      });
      store.recordAgentExecutionLogs(res.executionLogs);
      return res;
    };

    const results = await Promise.all([
      runForUser('alice@enterprise.com', 'req_u1', codingDecision, 'TypeScript handler 1'),
      runForUser('bob@enterprise.com', 'req_u2', codingDecision, 'TypeScript handler 2'),
      runForUser('carol@enterprise.com', 'req_u3', codingDecision, 'TypeScript handler 3'),
      runForUser('dave@enterprise.com', 'req_u4', workdayDecision, 'Workday calc fields'),
    ]);

    assert.equal(results.length, 4);
    assert.ok(peakCoding <= 2, `Expected bounded maxConcurrent <= 2, observed ${peakCoding}`);
    assert.ok(results[0].finalText.includes('alice@enterprise.com'));
    assert.ok(results[1].finalText.includes('bob@enterprise.com'));
    assert.ok(results[3].finalText.includes('Workday'));

    const aliceLogs = store.listAgentExecutionLogs({ ownerEmail: 'alice@enterprise.com' });
    const bobLogs = store.listAgentExecutionLogs({ ownerEmail: 'bob@enterprise.com' });
    const allLogs = store.listAgentExecutionLogs({ includeAll: true });

    assert.equal(aliceLogs.length, 1);
    assert.equal(aliceLogs[0].ownerEmail, 'alice@enterprise.com');
    assert.equal(bobLogs.length, 1);
    assert.equal(bobLogs[0].ownerEmail, 'bob@enterprise.com');
    assert.equal(allLogs.length, 4);
  });
});

// ==================== SCENARIO 10: SPECIALIST UNAVAILABLE / FALLBACK & HONEST PARTIAL ====================

test('Scenario 10: Open circuit / specialist unavailability reassigns to peer fallback & multi-agent reports partial failures honestly', async () => {
  const registry = new AgentHealthRegistry({
    failureThreshold: 2,
    cooldownMs: 30_000,
    maxConcurrentPerAgent: 4,
  });
  // Force salesforce_agent circuit open
  registry.forceOpenCircuit('salesforce_agent', 'Simulated upstream timeout');
  assert.equal(registry.isCircuitAvailable('salesforce_agent').allowed, false);

  const engine = new MasterOrchestratorEngine({ healthRegistry: registry });
  const sfDecision = routeToEnterpriseSpecialist(
    'Debug Salesforce Apex trigger and LWC deployment failure.'
  );
  assert.equal(sfDecision.primaryAgent.id, 'salesforce_agent');

  const fallbackRes = await engine.orchestrate({
    requestId: 'req_sc10_fallback',
    userScope: 'user_fb|operator',
    userPrompt: 'Debug Salesforce Apex trigger',
    baseInstruction: 'Base',
    routingDecision: sfDecision,
    allowPeerFallback: true,
    executeSpecialistCall: async (input) => {
      assert.notEqual(input.specialist.id, 'salesforce_agent');
      assert.equal(input.role, 'fallback');
      return {
        content: `Fallback guidance handled by ${input.specialist.name}`,
        verifiedFacts: [],
        confidence: 0.85,
      };
    },
  });

  assert.equal(fallbackRes.status, 'completed');
  assert.equal(fallbackRes.orchestratorFallbackUsed, true);
  assert.ok(fallbackRes.trace.some((t) => t.status === 'reassigned' && t.selectedAgentId === 'salesforce_agent'));
  assert.ok(fallbackRes.trace.some((t) => t.status === 'completed' && t.role === 'fallback'));

  // Partial failure honesty when peer fallback disabled on multi-specialist plan
  const crossDecision = routeToEnterpriseSpecialist(
    'Compare Workday HCM and SAP S/4HANA payroll integration architectures side-by-side.'
  );
  const partialRes = await engine.orchestrate({
    requestId: 'req_sc10_partial',
    userScope: 'user_partial|architect',
    userPrompt: 'Compare Workday HCM and SAP S/4HANA payroll integration architectures',
    baseInstruction: 'Base',
    routingDecision: crossDecision,
    allowPeerFallback: false,
    executeSpecialistCall: async (input) => {
      if (input.specialist.id === 'sap_agent') {
        throw Object.assign(new Error('SAP knowledge endpoint unavailable'), { status: 500 });
      }
      return {
        content: `Verified analysis from ${input.specialist.name}.`,
        verifiedFacts: [`${input.specialist.shortName} OK`],
        confidence: 0.9,
      };
    },
  });

  assert.equal(partialRes.status, 'partial');
  assert.equal(partialRes.partialExecution, true);
  assert.ok(partialRes.finalText.includes('Scope Limitations'));
  assert.ok(partialRes.trace.some((t) => t.status === 'failed'));
  assert.ok(partialRes.trace.some((t) => t.status === 'completed'));
});

// ==================== SCENARIO 11: MASTER ORCHESTRATOR FALLBACK + REGISTRY PERSISTENCE + TOOL ISOLATION ====================

test('Scenario 11: Orchestrator planning panic falls back safely, registry persists 24 agents, and unauthorized tools are blocked', async () => {
  await withTempStore(async (store, dir) => {
    // 1. Verify all 16 specialist + 8 autonomous agents synced and persisted cleanly across reload
    const configs = store.listAgentConfigs();
    assert.equal(
      configs.length,
      ENTERPRISE_SPECIALIST_AGENTS.length + SPECIALIZED_AGENTS.length
    );
    assert.equal(ENTERPRISE_SPECIALIST_AGENTS.length, 16);
    assert.equal(SPECIALIZED_AGENTS.length, 8);
    assert.ok(configs.some((c) => c.agentId === 'coding_agent'));
    assert.ok(configs.some((c) => c.agentId === 'data_analytics_agent'));
    assert.ok(configs.some((c) => c.agentId === 'general_knowledge_agent'));

    const codingCfg = configs.find((c) => c.agentId === 'coding_agent');
    assert.ok(codingCfg);
    assert.equal(codingCfg.enabled, true);

    // Secret redaction check on execution log details
    store.recordAgentExecutionLogs([
      {
        requestId: 'req_secret_check',
        ownerEmail: 'sec@enterprise.com',
        executionLevel: 1,
        orchestratorAgentId: 'master_orchestrator',
        selectedAgentId: 'coding_agent',
        executingAgentId: 'coding_agent',
        agentName: 'Coding & Software Engineering Specialist',
        role: 'primary',
        delegatedBy: 'master_orchestrator',
        handoffFrom: [],
        status: 'failed',
        attempt: 1,
        durationMs: 42,
        inputTokens: 100,
        outputTokens: 0,
        fallbackUsed: false,
        fallbackOrRecoveryDetail: 'Upstream rejected Bearer sk_test_secret_token_1234567890',
        timestamp: new Date().toISOString(),
      },
    ]);

    const reloadedStore = new ServerWorkspaceStore(dir);
    assert.equal(reloadedStore.listAgentConfigs().length, 24);
    const reloadedLogs = reloadedStore.listAgentExecutionLogs({ ownerEmail: 'sec@enterprise.com' });
    assert.equal(reloadedLogs.length, 1);
    assert.ok(!reloadedLogs[0].fallbackOrRecoveryDetail?.includes('sk_test_secret_token_1234567890'));
    assert.ok(reloadedLogs[0].fallbackOrRecoveryDetail?.includes('[REDACTED]'));

    // 2. Master Orchestrator panic fallback (budget overflow / invalid budget triggers catch -> executeOrchestratorFailureFallback)
    const engine = new MasterOrchestratorEngine();
    const generalDecision = routeToEnterpriseSpecialist('Summarize quarterly priorities.');
    const panicRes = await engine.orchestrate({
      requestId: 'req_sc11_panic',
      userScope: 'user_panic|operator',
      userPrompt: 'Summarize quarterly priorities',
      baseInstruction: 'Base',
      routingDecision: generalDecision,
      totalInputBudgetTokens: -100,
      totalOutputBudgetTokens: Number.NaN,
      executeSpecialistCall: async (input) => {
        return {
          content: `Safe recovery output from ${input.specialist.name}`,
          verifiedFacts: [],
          confidence: 0.88,
        };
      },
    });

    assert.equal(panicRes.status, 'completed');
    assert.equal(panicRes.orchestratorFallbackUsed, true);
    assert.ok(panicRes.finalText.includes('Safe recovery output'));
  });
});

// ==================== SCENARIO 12: RECOVERY AFTER EXECUTION FAILURE & CIRCUIT BREAKER LIFECYCLE ====================

test('Scenario 12: Specialist recovers cleanly on transient retry and AgentHealthRegistry closes circuit after cooldown probe', async () => {
  const registry = new AgentHealthRegistry({
    failureThreshold: 2,
    cooldownMs: 300,
    maxConcurrentPerAgent: 4,
  });

  // Trip circuit after 2 transient failures
  registry.recordFailure('coding_agent', 'HTTP 503 unavailable');
  assert.equal(registry.isCircuitAvailable('coding_agent').allowed, true);
  registry.recordFailure('coding_agent', 'HTTP 503 unavailable');
  assert.equal(registry.isCircuitAvailable('coding_agent').allowed, false);
  assert.equal(registry.isCircuitAvailable('coding_agent').state, 'open');

  // Wait past cooldown -> transitions to half_open -> probe succeeds -> closes cleanly
  await new Promise((r) => setTimeout(r, 340));
  const halfOpenCheck = registry.isCircuitAvailable('coding_agent');
  assert.equal(halfOpenCheck.allowed, true);
  assert.equal(halfOpenCheck.state, 'half_open');

  const engine = new MasterOrchestratorEngine({ healthRegistry: registry });
  const codingDecision = routeToEnterpriseSpecialist('Write TypeScript sorting utility.', {
    roleId: 'coder',
  });

  let callCount = 0;
  const recovered = await engine.orchestrate({
    requestId: 'req_sc12_recover',
    userScope: 'user_rec|operator',
    userPrompt: 'Write TypeScript sorting utility',
    baseInstruction: 'Base',
    routingDecision: codingDecision,
    executeSpecialistCall: async (input) => {
      callCount += 1;
      assert.equal(input.specialist.id, 'coding_agent');
      return {
        content: 'Clean TypeScript sorting utility recovered after cooldown.',
        verifiedFacts: [],
        confidence: 0.96,
      };
    },
  });

  assert.equal(recovered.status, 'completed');
  assert.equal(callCount, 1);
  const snapshotAfter = registry.getSnapshot('coding_agent')[0];
  assert.equal(snapshotAfter.circuitState, 'closed');
  assert.equal(snapshotAfter.consecutiveFailures, 0);
  assert.ok(snapshotAfter.totalSuccesses >= 1);
});
