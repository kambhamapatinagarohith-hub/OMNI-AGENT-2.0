import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Content } from '@google/genai';
import {
  TokenBudgetManager,
  TokenUsageMonitor,
  classifyRequestForItms,
  detectIncompleteResponse,
  extractProviderTokenUsage,
  getModelProfile,
  registerModelProfile,
  unregisterModelProfile,
} from '../itms/index.ts';
import { routeToEnterpriseSpecialist } from '../multiAgentRouter.ts';
import type { RagQueryResult } from '../ragEngine.ts';

function makeTurn(role: 'user' | 'model', text: string): Content {
  return { role, parts: [{ text }] };
}

describe('ITMS — Intelligent Token Management System', () => {
  const manager = new TokenBudgetManager();

  it('classifies simple greetings into Economy mode and skips RAG', () => {
    const prompt = 'Hi!';
    const decision = routeToEnterpriseSpecialist(prompt);
    const prepared = manager.prepareChatExecution({
      requestId: 'req_greet_1',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', prompt)],
      latestPrompt: prompt,
      specialistDecision: decision,
    });

    assert.equal(prepared.classification.mode, 'economy');
    assert.equal(prepared.classification.shouldRetrieveRag, false);
    assert.equal(prepared.rag.skippedForEfficiency, true);
    assert.ok(prepared.system.optimizedTokens > 0);
    assert.ok(
      prepared.system.optimizedTokens <= prepared.system.baselineTokens,
      'Economy tier system instruction must not exceed baseline'
    );
  });

  it('classifies complex cross-platform architecture prompts into Advanced mode with multi-agent budgeting', () => {
    const prompt =
      'Design a complete end-to-end integration architecture connecting Workday HCM worker lifecycle events with SAP S/4HANA finance cost centers, ServiceNow ITSM onboarding workflows, and automated SOX audit compliance exception handling. Include reconciliation strategy, retry queues, rollback design, and security mapping.';
    const decision = routeToEnterpriseSpecialist(prompt);
    const prepared = manager.prepareChatExecution({
      requestId: 'req_arch_1',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', prompt)],
      latestPrompt: prompt,
      specialistDecision: decision,
    });

    assert.equal(prepared.classification.mode, 'advanced');
    assert.ok(prepared.budget.targetOutputTokens >= 2_500);
    assert.ok(prepared.multiAgent.allocations.length >= 1);
    assert.ok(prepared.multiAgent.totalAllocatedInputTokens > 0);
  });

  it('produces measurable baseline prompt token savings on standard requests', () => {
    const prompt = 'What is the difference between an SLA and an OLA?';
    const decision = routeToEnterpriseSpecialist(prompt);
    const prepared = manager.prepareChatExecution({
      requestId: 'req_save_1',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', prompt)],
      latestPrompt: prompt,
      specialistDecision: decision,
    });

    assert.ok(
      prepared.system.baselineTokens > prepared.system.optimizedTokens,
      `Expected baseline (${prepared.system.baselineTokens}) > optimized (${prepared.system.optimizedTokens})`
    );
    assert.ok(prepared.budget.estimatedInputTokensSaved > 0);
    assert.ok(prepared.budget.estimatedInputSavingsPct > 0);
  });

  it('retains critical user constraints while pruning redundant turns in a 40+ turn conversation', () => {
    const contents: Content[] = [
      makeTurn(
        'user',
        'CRITICAL CONSTRAINT: Always output currency in EUR, never modify production payroll tables directly, and target ISO 27001 compliance.'
      ),
      makeTurn('model', 'Understood. I will keep all amounts in EUR and honor ISO 27001 controls.'),
    ];

    for (let i = 0; i < 20; i += 1) {
      contents.push(makeTurn('user', i % 2 === 0 ? 'ok thanks' : 'got it, sounds good'));
      contents.push(
        makeTurn(
          'model',
          `Acknowledged update #${i}. ${'Background status recap without new requirements. '.repeat(24)}`
        )
      );
    }

    const activePrompt = 'Now outline the SAP invoice validation checklist following my earlier rules.';
    contents.push(makeTurn('user', activePrompt));

    const decision = routeToEnterpriseSpecialist(activePrompt);
    const prepared = manager.prepareChatExecution({
      requestId: 'req_long_44',
      modelId: 'gemini-3-flash-preview',
      modelProfileOverride: {
        contextWindowTokens: 8_192,
        maxInputTokens: 6_144,
        maxOutputTokens: 2_048,
      },
      contents,
      latestPrompt: activePrompt,
      specialistDecision: decision,
    });

    assert.equal(prepared.context.originalTurnCount, contents.length);
    assert.ok(prepared.context.retainedTurnCount < prepared.context.originalTurnCount);
    assert.ok(prepared.context.removedRedundantTurns > 0 || prepared.context.compactedTurnCount > 0);
    const combinedText = [
      prepared.systemInstruction,
      ...prepared.contents.map((c) =>
        (c.parts ?? []).map((p) => ('text' in p && p.text ? p.text : '')).join(' ')
      ),
    ].join('\n');
    assert.ok(
      combinedText.includes('EUR') || combinedText.includes('ISO 27001'),
      'Critical early user constraint must be preserved after optimization'
    );
    assert.ok(combinedText.includes('SAP invoice validation checklist'));
  });

  it('honors RAG budgeting, deduplication, and source citation preservation', () => {
    const prompt = 'Compare our Workday and ServiceNow incident escalation rules from the knowledge base.';
    const decision = routeToEnterpriseSpecialist(prompt);
    const ragResult: RagQueryResult = {
      query: prompt,
      filters: { limit: 6, includeOutdated: false, minScore: 0.1 },
      totalDocumentsScanned: 2,
      totalChunksScanned: 3,
      durationMs: 12,
      cacheHit: false,
      usedNeuralEmbeddings: false,
      outdatedWarnings: [],
      missingCoverageNotice: null,
      results: [
        {
          chunkId: 'c1',
          documentId: 'doc_wd',
          documentTitle: 'Workday Escalation Policy',
          fileName: 'workday-escalation.md',
          format: 'md',
          versionNumber: 2,
          versionLabel: 'v2.0',
          status: 'active',
          platform: 'workday',
          module: 'Payroll',
          businessProcess: 'Incident Escalation',
          heading: 'P1 Escalation',
          excerpt:
            'P1 Workday payroll incidents escalate to Payroll Ops lead within 15 minutes with audit ticket linkage.',
          matchedTerms: ['workday', 'incident', 'escalation'],
          keywordScore: 0.9,
          semanticScore: 0.95,
          combinedScore: 0.94,
          retrievalMode: 'hybrid_lexical',
          referenceCode: 'WD-ESC-1',
        },
        {
          chunkId: 'c1_dup',
          documentId: 'doc_wd',
          documentTitle: 'Workday Escalation Policy',
          fileName: 'workday-escalation.md',
          format: 'md',
          versionNumber: 2,
          versionLabel: 'v2.0',
          status: 'active',
          platform: 'workday',
          module: 'Payroll',
          businessProcess: 'Incident Escalation',
          heading: 'P1 Escalation',
          excerpt:
            'P1 Workday payroll incidents escalate to Payroll Ops lead within 15 minutes with audit ticket linkage.',
          matchedTerms: ['workday', 'incident', 'escalation'],
          keywordScore: 0.88,
          semanticScore: 0.92,
          combinedScore: 0.91,
          retrievalMode: 'hybrid_lexical',
          referenceCode: 'WD-ESC-1',
        },
        {
          chunkId: 'c2',
          documentId: 'doc_sn',
          documentTitle: 'ServiceNow ITSM Guide',
          fileName: 'servicenow-itsm.md',
          format: 'md',
          versionNumber: 1,
          versionLabel: 'v1.4',
          status: 'active',
          platform: 'servicenow',
          module: 'ITSM',
          businessProcess: 'Major Incident',
          heading: 'Bridge Creation',
          excerpt:
            'ServiceNow major incidents auto-create a bridge and notify the on-call CAB manager.',
          matchedTerms: ['servicenow', 'incident'],
          keywordScore: 0.85,
          semanticScore: 0.9,
          combinedScore: 0.89,
          retrievalMode: 'hybrid_lexical',
          referenceCode: 'SN-INC-1',
        },
      ],
    };

    const prepared = manager.prepareChatExecution({
      requestId: 'req_rag_1',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', prompt)],
      latestPrompt: prompt,
      specialistDecision: decision,
      ragResult,
    });

    assert.equal(prepared.rag.skippedForEfficiency, false);
    assert.ok(prepared.rag.deduplicatedChunkCount >= 1);
    assert.ok(prepared.sourceCitations.length >= 2);
  });

  it('honors explicit detailed, concise, and word-target user overrides', () => {
    const profile = getModelProfile('gemini-3-flash-preview');

    const detailed = classifyRequestForItms({
      prompt: 'Give me a comprehensive, in-depth 1200 word guide to OAuth 2.0 PKCE.',
      modelProfile: profile,
      messageCount: 1,
      specialistDecision: routeToEnterpriseSpecialist('OAuth 2.0 PKCE'),
    });
    assert.equal(detailed.detailPreference, 'detailed');
    assert.equal(detailed.explicitWordTarget, 1200);

    const concise = classifyRequestForItms({
      prompt: 'Briefly explain RBAC in 50 words.',
      modelProfile: profile,
      messageCount: 1,
      specialistDecision: routeToEnterpriseSpecialist('RBAC'),
    });
    assert.equal(concise.detailPreference, 'concise');
    assert.equal(concise.explicitWordTarget, 50);

    const preparedDetailed = manager.prepareChatExecution({
      requestId: 'req_det',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', 'Give me a comprehensive 1200 word guide to OAuth 2.0 PKCE.')],
      latestPrompt: 'Give me a comprehensive 1200 word guide to OAuth 2.0 PKCE.',
      specialistDecision: routeToEnterpriseSpecialist('OAuth 2.0 PKCE'),
    });
    const preparedConcise = manager.prepareChatExecution({
      requestId: 'req_con',
      modelId: 'gemini-3-flash-preview',
      contents: [makeTurn('user', 'Briefly explain RBAC in 50 words.')],
      latestPrompt: 'Briefly explain RBAC in 50 words.',
      specialistDecision: routeToEnterpriseSpecialist('RBAC'),
    });
    assert.ok(preparedDetailed.budget.targetOutputTokens > preparedConcise.budget.targetOutputTokens);
  });

  it('recovers reactively from token-limit errors via escalated compaction and detects incomplete outputs', () => {
    const bigHistory: Content[] = [];
    for (let i = 0; i < 12; i += 1) {
      bigHistory.push(makeTurn('user', `Context block ${i}: ${'Detailed technical specification. '.repeat(80)}`));
      bigHistory.push(makeTurn('model', `Response block ${i}: ${'Architecture trade-off notes. '.repeat(80)}`));
    }
    const latest = 'Summarize the migration risks.';
    bigHistory.push(makeTurn('user', latest));
    const decision = routeToEnterpriseSpecialist(latest);

    const initial = manager.prepareChatExecution({
      requestId: 'req_overflow_1',
      modelId: 'gemini-3-flash-preview',
      contents: bigHistory,
      latestPrompt: latest,
      specialistDecision: decision,
    });
    const compacted = manager.compactForTokenLimitError(initial, {
      requestId: 'req_overflow_1',
      modelId: 'gemini-3-flash-preview',
      contents: bigHistory,
      latestPrompt: latest,
      specialistDecision: decision,
    });

    assert.notEqual(compacted.budget.compactionStage, 'none');
    assert.ok(compacted.budget.estimatedTotalInputTokens < initial.budget.estimatedTotalInputTokens);
    assert.ok(Boolean(compacted.userNotice));

    const maxTokTrunc = detectIncompleteResponse('Here is the start of the list:\n1. First item', 'MAX_TOKENS');
    assert.equal(maxTokTrunc.isIncomplete, true);

    const cleanFinish = detectIncompleteResponse('Here is the complete summary.', 'STOP');
    assert.equal(cleanFinish.isIncomplete, false);
  });

  it('adapts smoothly across multiple registered model context windows (8K, 32K, 128K, 1M)', () => {
    const customModels = [
      { id: 'test-model-8k', window: 8_192, out: 2_048 },
      { id: 'test-model-32k', window: 32_768, out: 8_192 },
      { id: 'test-model-128k', window: 131_072, out: 16_384 },
      { id: 'test-model-1m', window: 1_048_576, out: 65_536 },
    ];

    try {
      const windows: number[] = [];
      for (const m of customModels) {
        registerModelProfile({
          id: m.id,
          provider: 'test-provider',
          displayName: m.id,
          contextWindowTokens: m.window,
          maxInputTokens: m.window,
          maxOutputTokens: m.out,
          supportedThinkingLevels: [],
          thinkingSharesOutputBudget: false,
          safetyMarginRatio: 0.08,
          minReservedOutputTokens: 256,
          enforceApiMaxOutputTokens: true,
        });
        const p = manager.prepareChatExecution({
          requestId: `req_${m.id}`,
          modelId: m.id,
          contents: [makeTurn('user', 'Explain microservices observability.')],
          latestPrompt: 'Explain microservices observability.',
          specialistDecision: routeToEnterpriseSpecialist('Explain microservices observability.'),
        });
        windows.push(p.budget.usableInputWindowTokens);
        assert.ok(p.budget.apiMaxOutputTokens && p.budget.apiMaxOutputTokens <= m.out);
      }
      assert.ok(windows[0] < windows[1] && windows[1] < windows[2] && windows[2] < windows[3]);
    } finally {
      for (const m of customModels) unregisterModelProfile(m.id);
    }
  });

  it('tracks session/task attribution, separates provider_actual vs estimated_only, detects exceptions, builds trends, and persists roundtrip state', () => {
    const monitor = new TokenUsageMonitor();
    monitor.setExceptionThresholdTokens(5_000);

    // 5 baseline requests with provider_actual usage ~400 total tokens
    for (let i = 0; i < 5; i += 1) {
      monitor.recordExecution({
        requestId: `req_base_${i}`,
        source: 'chat',
        sessionId: 'sess_alpha',
        orchestrationId: 'orch_1',
        taskId: 'task_1',
        model: 'gemini-3-flash-preview',
        mode: 'economy',
        primaryAgentId: 'orchestrator',
        primaryAgentName: 'Primary Assistant',
        baselineInputTokens: 600,
        estimatedInputTokens: 300,
        allocatedOutputTokens: 420,
        providerUsage: extractProviderTokenUsage({
          promptTokenCount: 290,
          candidatesTokenCount: 110,
          thoughtsTokenCount: 0,
          totalTokenCount: 400,
        }),
        ragSkippedForEfficiency: true,
        removedRedundantTurns: 2,
      });
    }

    // 1 estimated-only request (never pollutes provider actual totals)
    monitor.recordExecution({
      requestId: 'req_est_only',
      source: 'autonomous_step',
      sessionId: 'sess_beta',
      orchestrationId: 'orch_2',
      taskId: 'task_2',
      model: 'gemini-3-flash-preview',
      mode: 'balanced',
      primaryAgentId: 'workday_architect',
      primaryAgentName: 'Workday Architect',
      baselineInputTokens: 900,
      estimatedInputTokens: 500,
      allocatedOutputTokens: 800,
      providerUsage: null,
      insufficientBudgetNotice: true,
      tokenLimitRecovered: true,
    });

    // 1 spike + threshold violation request (> 5000 threshold AND > 2.5x rolling mean)
    monitor.recordExecution({
      requestId: 'req_spike',
      source: 'chat_stream',
      sessionId: 'sess_alpha',
      model: 'gemini-3-flash-preview',
      mode: 'advanced',
      primaryAgentId: 'sap_specialist',
      primaryAgentName: 'SAP Specialist',
      baselineInputTokens: 6_500,
      estimatedInputTokens: 4_800,
      allocatedOutputTokens: 4_000,
      providerUsage: {
        inputTokens: 4_600,
        outputTokens: 1_800,
        thinkingTokens: 400,
        totalTokens: 6_800,
        rawReported: true,
      },
    });

    const snap = monitor.getSnapshot(20);
    assert.equal(snap.totals.totalRequests, 7);
    assert.equal(snap.totals.providerReportedRequests, 6);
    assert.equal(snap.totals.estimatedOnlyRequests, 1);
    assert.equal(snap.totals.actualTotalTokens, 5 * 400 + 6_800);
    assert.equal(snap.totals.trackedSessionsCount, 2);
    assert.equal(snap.totals.trackedOrchestrationsCount, 2);
    assert.ok(snap.totals.avgTokensPerRequest > 0);
    assert.ok(snap.totals.avgTokensPerTask !== null && snap.totals.avgTokensPerTask > 0);
    assert.ok(snap.totals.inputOutputRatio !== null && snap.totals.inputOutputRatio > 0);
    assert.ok(snap.totals.contextOptimizationRatePct > 0);

    // Exceptions detected
    assert.ok(snap.exceptions.thresholdViolations >= 1);
    assert.ok(snap.exceptions.consumptionSpikes >= 1);
    assert.ok(snap.exceptions.allocationFailures >= 1);
    assert.ok(snap.exceptions.contextOverflows >= 1);

    // Trends contiguous (14 daily, 8 weekly)
    assert.equal(snap.trends.daily.length, 14);
    assert.equal(snap.trends.weekly.length, 8);
    assert.equal(snap.operationLogs.length, 7);

    // Export & hydrate roundtrip (simulates server restart)
    const exported = monitor.exportPersistedState();
    const rehydrated = new TokenUsageMonitor();
    rehydrated.setExceptionThresholdTokens(5_000);
    rehydrated.hydratePersistedState(exported);
    const snap2 = rehydrated.getSnapshot(20);
    assert.equal(snap2.totals.totalRequests, snap.totals.totalRequests);
    assert.equal(snap2.totals.actualTotalTokens, snap.totals.actualTotalTokens);
    assert.equal(snap2.totals.inputTokensSaved, snap.totals.inputTokensSaved);
    assert.equal(snap2.exceptions.totalCount, snap.exceptions.totalCount);
    assert.equal(snap2.operationLogs.length, snap.operationLogs.length);
  });
});
