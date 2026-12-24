import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ReasoningAnalysisCache,
  analyzeBlastRadius,
  analyzeSystemsReasoning,
  topologicalSequence,
} from '../systemsReasoningEngine.ts';
import {
  detectEnterpriseDomain,
  isSmallGeneralMessage,
  resolveAdaptiveThinkingPlan,
  resolveOptimalModelForAutoMode,
} from '../intelligenceEngine.ts';

describe('systemsReasoningEngine', () => {
  it('detects all 6 reasoning dimensions across ERP/CRM and non-ERP architecture prompts', () => {
    const erpPrompt =
      'In our Workday tenant, why is the Position to Worker relationship failing during our Hire BP rollout? Map all upstream dependencies, governor/security constraints, exact implementation sequence, and list what tenant config details are missing.';
    const analysis = analyzeSystemsReasoning(erpPrompt);

    assert.equal(analysis.isReasoningHeavy, true);
    assert.ok(analysis.activeDimensions.includes('object_relationships'));
    assert.ok(analysis.activeDimensions.includes('dependency_reasoning'));
    assert.ok(analysis.activeDimensions.includes('root_cause_analysis'));
    assert.ok(analysis.activeDimensions.includes('architectural_constraints'));
    assert.ok(analysis.activeDimensions.includes('implementation_sequence'));
    assert.ok(analysis.activeDimensions.includes('tenant_gap_detection'));
    assert.ok(analysis.matchedGraphs.some((g) => g.domainKey === 'workday'));
    assert.ok(analysis.tenantGaps.some((g) => g.id === 'workday_tenant'));
    assert.ok(analysis.directive?.includes('Workday Object Graph'));
    assert.ok(analysis.directive?.includes('Staffing Model'));
  });

  it('maintains strict vendor isolation for object relationship graphs across SAP, Salesforce, Oracle, D365, ServiceNow, and Software', () => {
    const sf = analyzeSystemsReasoning('Explain the relationship between Account, Opportunity, and Quote in Salesforce with governor limit constraints.');
    assert.deepEqual(sf.matchedGraphs.map((g) => g.domainKey), ['salesforce']);
    assert.ok(sf.directive?.includes('Governor Limits'));
    assert.ok(!sf.directive?.includes('Supervisory Org'));

    const sap = analyzeSystemsReasoning('Explain Company Code to Plant and Purchase Order to Invoice Receipt in SAP S/4HANA.');
    assert.deepEqual(sap.matchedGraphs.map((g) => g.domainKey), ['sap']);
    assert.ok(sap.directive?.includes('ACDOCA'));

    const snow = analyzeSystemsReasoning('What is the CMDB CSDM blast radius if a database CI fails in ServiceNow?');
    assert.deepEqual(snow.matchedGraphs.map((g) => g.domainKey), ['servicenow', 'software_distributed']);

    const sw = analyzeSystemsReasoning('Our Postgres microservice times out under high QPS due to deadlocks and missing foreign key indexes.');
    assert.ok(sw.matchedGraphs.some((g) => g.domainKey === 'software_distributed'));
    assert.ok(sw.tenantGaps.some((g) => g.id === 'software_cloud_env'));
  });

  it('flags missing context in non-ERP domains (finance and medicine)', () => {
    const med = analyzeSystemsReasoning('What dosage adjustment is required for this medication interaction?');
    assert.ok(med.tenantGaps.some((g) => g.id === 'clinical_patient'));

    const fin = analyzeSystemsReasoning('How should our company handle ASC 606 revenue recognition for our SaaS contracts?');
    assert.ok(fin.tenantGaps.some((g) => g.id === 'finance_jurisdiction'));
  });

  it('skips directive overhead on short greetings for maximum fast-path speed', () => {
    const greeting = analyzeSystemsReasoning('hi there', { skipFastGreeting: true });
    assert.equal(greeting.isReasoningHeavy, false);
    assert.equal(greeting.directive, null);
    assert.equal(greeting.activeDimensions.length, 0);
  });

  it('computes deterministic topological phases, detects missing dependencies, and detects cycles', () => {
    const valid = topologicalSequence([
      { id: 'cutover', label: 'Go-live cutover', dependsOn: ['uat', 'security'] },
      { id: 'uat', label: 'Run UAT suite', dependsOn: ['build'] },
      { id: 'security', label: 'Activate security policies', dependsOn: ['schema'] },
      { id: 'build', label: 'Deploy integration', dependsOn: ['schema'] },
      { id: 'schema', label: 'Create object schema', dependsOn: [] },
    ]);
    assert.equal(valid.isValid, true);
    assert.equal(valid.cycles.length, 0);
    assert.equal(valid.missingDependencies.length, 0);
    assert.equal(valid.ordered[0].id, 'schema');
    assert.equal(valid.ordered[0].phase, 1);
    assert.equal(valid.ordered[valid.ordered.length - 1].id, 'cutover');
    assert.equal(valid.ordered[valid.ordered.length - 1].phase, 4);

    const cyclic = topologicalSequence([
      { id: 'a', label: 'Task A', dependsOn: ['b'] },
      { id: 'b', label: 'Task B', dependsOn: ['c'] },
      { id: 'c', label: 'Task C', dependsOn: ['a'] },
    ]);
    assert.equal(cyclic.isValid, false);
    assert.ok(cyclic.cycles.length >= 1);

    const missing = topologicalSequence([
      { id: 'x', label: 'Task X', dependsOn: ['ghost'] },
    ]);
    assert.equal(missing.isValid, false);
    assert.deepEqual(missing.missingDependencies, [{ taskId: 'x', missingId: 'ghost' }]);
  });

  it('traces multi-hop blast radius and identifies critical dependency hubs', () => {
    const res = analyzeBlastRadius(
      [
        { from: 'AuthDB', to: 'AuthService', reason: 'credentials lookup' },
        { from: 'AuthService', to: 'ApiGateway', reason: 'token verification' },
        { from: 'AuthService', to: 'BillingService', reason: 'tenant claims' },
        { from: 'ApiGateway', to: 'WebApp', reason: 'edge proxy' },
        { from: 'ApiGateway', to: 'MobileApp', reason: 'edge proxy' },
      ],
      'AuthDB'
    );
    assert.equal(res.totalImpacted, 5);
    assert.equal(res.maxDepth, 3);
    assert.ok(res.criticalHubs.includes('AuthService'));
    assert.ok(res.criticalHubs.includes('ApiGateway'));
    assert.equal(res.impacted[0].nodeId, 'AuthService');
    assert.equal(res.impacted[0].depth, 1);
  });

  it('caches repeated reasoning analyses cleanly with LRU eviction', () => {
    const cache = new ReasoningAnalysisCache(16);
    const first = cache.analyze('Explain Workday Supervisory Org to Position dependency chain.');
    const second = cache.analyze('  explain workday supervisory org to position dependency chain.  ');
    assert.equal(cache.misses, 1);
    assert.equal(cache.hits, 1);
    assert.equal(first, second);
    for (let i = 0; i < 20; i += 1) {
      cache.analyze(`Unique prompt number ${i} about distributed database schema index`);
    }
    assert.equal(cache.size, 16);
  });
});

describe('intelligenceEngine universal domains and routing upgrades', () => {
  it('detects newly added universal domains accurately', () => {
    assert.equal(detectEnterpriseDomain('Calculate eigenvalues for this matrix in linear algebra').id, 'sciences_math');
    assert.equal(detectEnterpriseDomain('Explain pharmacokinetics half-life and drug interaction risks').id, 'medicine_health');
    assert.equal(detectEnterpriseDomain('Build a DCF model calculating WACC, NPV, and IRR under GAAP').id, 'finance_quant');
    assert.equal(detectEnterpriseDomain('Run an OWASP threat model for SSRF and RBAC controls under SOC 2').id, 'security_compliance');
    assert.equal(detectEnterpriseDomain('Design Kubernetes autoscaling and OpenTelemetry SLO alerting on GCP').id, 'cloud_devops');
    assert.equal(detectEnterpriseDomain('Design a dbt star schema on Snowflake with CDC lineage').id, 'data_analytics');
    assert.equal(detectEnterpriseDomain('Analyze indemnity and liability cap clauses in this contract').id, 'law_strategy');
  });

  it('elevates systems-reasoning-heavy prompts out of fast-pool downgrade while keeping greetings instant', () => {
    const plan = resolveAdaptiveThinkingPlan({
      model: 'gemini-4-hydrogen',
      prompt: 'Trace this dependency change.',
      thinkingMode: 'auto',
      isSystemsReasoningHeavy: true,
    });
    assert.notEqual(plan.thinkingLevelName, 'LOW');

    const heavyModel = resolveOptimalModelForAutoMode({
      requestedModel: 'gemini-helium',
      thinkingMode: 'auto',
      itmsMode: 'balanced',
      complexity: 'analytical',
      needsMultiAgent: false,
      hasDocuments: false,
      isSystemsReasoningHeavy: true,
    });
    assert.equal(heavyModel, 'gemini-helium');

    assert.equal(isSmallGeneralMessage('Hi there!'), true);
    assert.equal(isSmallGeneralMessage('Map the blast radius of changing this foreign key dependency'), false);
    const fastModel = resolveOptimalModelForAutoMode({
      requestedModel: 'gemini-helium',
      thinkingMode: 'auto',
      itmsMode: 'economy',
      complexity: 'simple',
      needsMultiAgent: false,
      hasDocuments: false,
      isSmallGeneral: true,
      isSystemsReasoningHeavy: false,
    });
    assert.equal(fastModel, 'gemini-3.5-flash-lite');
  });
});
