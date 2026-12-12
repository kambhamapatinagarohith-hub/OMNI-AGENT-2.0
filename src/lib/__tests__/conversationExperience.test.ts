import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConversationalAdaptationDirective,
  classifyConversationalIntent,
  evaluateIntelligentFollowUps,
  formatReadyClockTime,
  resolveUnifiedAgentHeaderStatus,
} from '../conversationExperience';

test('resolveUnifiedAgentHeaderStatus produces minimal Ready Status / Ready Time without exposing models or thinking levels', () => {
  const iso = '2026-12-07T15:30:00.000Z';
  const expectedTime = formatReadyClockTime(iso);

  const chatReady = resolveUnifiedAgentHeaderStatus({
    surface: 'chat',
    isOnline: true,
    isBusy: false,
    readyAtIso: iso,
  });
  assert.equal(chatReady.state, 'ready');
  assert.equal(chatReady.label, 'Ready');
  assert.equal(chatReady.timeLabel, expectedTime);
  assert.ok(!/gemini|xhigh|medium|minimal|model|thinking/i.test(`${chatReady.label} ${chatReady.ariaLabel}`));

  const autoReady = resolveUnifiedAgentHeaderStatus({
    surface: 'automation',
    isOnline: true,
    isBusy: false,
    readyAtIso: iso,
  });
  assert.equal(autoReady.state, 'ready');
  assert.equal(autoReady.label, 'Ready');
  assert.equal(autoReady.timeLabel, expectedTime);

  const chatBusy = resolveUnifiedAgentHeaderStatus({
    surface: 'chat',
    isOnline: true,
    isBusy: true,
    readyAtIso: iso,
  });
  assert.equal(chatBusy.state, 'working');
  assert.equal(chatBusy.label, 'Responding');
  assert.equal(chatBusy.timeLabel, null);

  const autoBusy = resolveUnifiedAgentHeaderStatus({
    surface: 'automation',
    isOnline: true,
    isBusy: false,
    activeTaskCount: 1,
  });
  assert.equal(autoBusy.state, 'working');
  assert.equal(autoBusy.label, 'Running');

  const autoApproval = resolveUnifiedAgentHeaderStatus({
    surface: 'automation',
    isOnline: true,
    awaitingApprovalCount: 2,
  });
  assert.equal(autoApproval.state, 'awaiting_approval');
  assert.equal(autoApproval.label, 'Approval needed');

  const offline = resolveUnifiedAgentHeaderStatus({
    surface: 'chat',
    isOnline: false,
    isBusy: true,
  });
  assert.equal(offline.state, 'offline');
  assert.equal(offline.label, 'Offline');

  const completedCard = resolveUnifiedAgentHeaderStatus({
    surface: 'automation',
    taskStatus: 'completed',
    readTimeLabel: '2 min read',
  });
  assert.equal(completedCard.state, 'ready');
  assert.equal(completedCard.label, 'Ready');
  assert.equal(completedCard.timeLabel, '2 min read');

  const voiceReady = resolveUnifiedAgentHeaderStatus({
    surface: 'voice',
    voiceStatus: 'idle',
  });
  assert.equal(voiceReady.state, 'ready');
  assert.equal(voiceReady.label, 'Ready');
  assert.ok(!/gemini/i.test(voiceReady.ariaLabel));
});

test('classifyConversationalIntent distinguishes all 7 user intent categories accurately', () => {
  assert.equal(
    classifyConversationalIntent('Hello!').intent,
    'general_conversation'
  );
  assert.equal(
    classifyConversationalIntent('Thanks, got it!').intent,
    'general_conversation'
  );
  assert.equal(
    classifyConversationalIntent('What is 42 * 19?').intent,
    'simple_informational'
  );
  assert.equal(
    classifyConversationalIntent('What is the capital of Japan?').intent,
    'simple_informational'
  );
  assert.equal(
    classifyConversationalIntent('What is Workday EIB?').intent,
    'simple_informational'
  );
  assert.equal(
    classifyConversationalIntent('Why is my OAuth 2.0 refresh token returning HTTP 401 on retry?').intent,
    'technical_question'
  );
  assert.equal(
    classifyConversationalIntent('Draft a quarterly executive summary email for leadership on Q3 revenue targets.').intent,
    'business_professional'
  );
  assert.equal(
    classifyConversationalIntent('Design an end-to-end cross-platform architecture with idempotency and reconciliation between Workday HCM and SAP S/4HANA.').intent,
    'complex_engineering'
  );
  assert.equal(
    classifyConversationalIntent('Compare Workday EIB versus Workday Studio trade-offs and cost benchmarks.').intent,
    'research_analytical'
  );
  assert.equal(
    classifyConversationalIntent('Walk me through a step-by-step migration guide to configure SSO for our portal.').intent,
    'multi_step_implementation'
  );
});

test('buildConversationalAdaptationDirective adapts depth and avoids robotic boilerplate for simple queries', () => {
  const simple = buildConversationalAdaptationDirective({
    prompt: 'What is the capital of France?',
    mode: 'economy',
    detailPreference: 'auto',
  });
  assert.ok(simple.includes('DIRECT ANSWER'));
  assert.ok(simple.includes('1–3 natural sentences'));

  const greeting = buildConversationalAdaptationDirective({
    prompt: 'Hey there!',
    mode: 'economy',
    detailPreference: 'auto',
  });
  assert.ok(greeting.includes('NATURAL'));

  const deep = buildConversationalAdaptationDirective({
    prompt: 'Architect a distributed microservices reconciliation framework with failover design.',
    mode: 'advanced',
    detailPreference: 'auto',
  });
  assert.ok(deep.includes('ENGINEERING DEPTH'));
  assert.ok(deep.includes('Never sacrifice accuracy'));
});

test('evaluateIntelligentFollowUps suppresses follow-ups on simple, conversational, brief, and clarifying-question turns', () => {
  const greeting = evaluateIntelligentFollowUps({
    userPrompt: 'Hi!',
    assistantText: 'Hi! How can I help you today?',
  });
  assert.equal(greeting.shouldShow, false);
  assert.deepEqual(greeting.suggestions, []);

  const thanks = evaluateIntelligentFollowUps({
    userPrompt: 'Thanks, that worked!',
    assistantText: 'Glad that helped. Feel free to reach out anytime.',
  });
  assert.equal(thanks.shouldShow, false);

  const math = evaluateIntelligentFollowUps({
    userPrompt: 'What is 25 * 4?',
    assistantText: '25 × 4 equals 100.',
    toolNames: ['calculate'],
  });
  assert.equal(math.shouldShow, false);

  const simpleDef = evaluateIntelligentFollowUps({
    userPrompt: 'What is Workday EIB?',
    assistantText:
      'Workday Enterprise Interface Builder (EIB) is a guided, no-code tool for creating simple inbound and outbound bulk data integrations.',
    specialistName: 'Workday Integrations Agent',
  });
  assert.equal(simpleDef.shouldShow, false);

  const explicitBrief = evaluateIntelligentFollowUps({
    userPrompt: 'Compare REST vs GraphQL briefly in two sentences.',
    assistantText:
      'REST exposes resource-based endpoints with standard HTTP caching, whereas GraphQL uses a single endpoint so clients query exact fields. REST is simpler to cache and operate, while GraphQL reduces over-fetching in complex UIs.',
  });
  assert.equal(explicitBrief.shouldShow, false);
  assert.equal(explicitBrief.reason, 'explicit_brevity_request');

  const assistantAsked = evaluateIntelligentFollowUps({
    userPrompt: 'Help me troubleshoot our failing Workday integration webhook returning HTTP 500.',
    assistantText:
      'An HTTP 500 on a webhook usually stems from malformed XML/JSON payloads, expired credentials, or an unhandled downstream timeout. Could you share the timestamp and sample error payload from the integration event log?',
  });
  assert.equal(assistantAsked.shouldShow, false);
  assert.equal(assistantAsked.reason, 'assistant_already_asked_question');

  const shortTech = evaluateIntelligentFollowUps({
    userPrompt: 'Does HTTP 429 mean rate limit exceeded?',
    assistantText: 'Yes, HTTP 429 indicates the client sent too many requests in a given time window.',
  });
  assert.equal(shortTech.shouldShow, false);
});

test('evaluateIntelligentFollowUps surfaces 1–2 relevant, non-redundant next steps for complex queries', () => {
  const code = evaluateIntelligentFollowUps({
    userPrompt: 'Write a TypeScript debounce function with cancel support for search input handling.',
    assistantText: [
      'Here is a clean TypeScript debounce helper:',
      '```ts',
      'export function debounce<T extends (...args: unknown[]) => void>(fn: T, delayMs: number) {',
      '  let timer: ReturnType<typeof setTimeout> | null = null;',
      '  const wrapped = (...args: Parameters<T>) => {',
      '    if (timer) clearTimeout(timer);',
      '    timer = setTimeout(() => fn(...args), delayMs);',
      '  };',
      '  wrapped.cancel = () => { if (timer) clearTimeout(timer); timer = null; };',
      '  return wrapped;',
      '}',
      '```',
      'It clears any pending timeout on subsequent calls and exposes `.cancel()` for component unmount cleanup.',
    ].join('\n'),
  });
  assert.equal(code.shouldShow, true);
  assert.ok(code.suggestions.length >= 1 && code.suggestions.length <= 2);
  assert.ok(code.suggestions.every((q) => q.endsWith('?')));

  // Already has unit tests — should NOT suggest adding unit tests again!
  const codeWithTests = evaluateIntelligentFollowUps({
    userPrompt: 'Write a TypeScript debounce function with unit tests.',
    assistantText: [
      '```ts',
      'export function debounce(fn: () => void, ms: number) { return fn; }',
      'describe("debounce", () => { it("delays execution", () => { expect(true).toBe(true); }); });',
      '```',
      'This implementation includes unit test assertions covering timing behavior and cleanup cancellation.',
    ].join('\n'),
  });
  assert.ok(codeWithTests.suggestions.every((s) => !/\bunit tests?\b/i.test(s)));

  // Already has a comparison table — should NOT suggest turning it into a comparison table!
  const comparisonWithTable = evaluateIntelligentFollowUps({
    userPrompt: 'Compare MuleSoft versus Dell Boomi for enterprise SAP integration trade-offs.',
    assistantText: [
      '## Comparison Overview',
      '| Dimension | MuleSoft | Dell Boomi |',
      '| --- | --- | --- |',
      '| Architecture | API-led | Low-code Atom runtime |',
      '| SAP Connectivity | Certified SAP connector | SAP JCo & OData |',
      '| Governance | Heavyweight API Manager | Lightweight flow control |',
      '',
      'Choose MuleSoft when API reuse and strict enterprise governance dominate; choose Boomi when speed of delivery and lower operational overhead matter most for mid-to-large teams running batch and event syncs.',
    ].join('\n'),
  });
  assert.ok(comparisonWithTable.suggestions.length <= 2);
  assert.ok(
    comparisonWithTable.suggestions.every(
      (s) => !/\b(?:comparison table|decision matrix)\b/i.test(s)
    )
  );

  // Deduplicates against prior conversation prompts
  const rca = evaluateIntelligentFollowUps({
    userPrompt: 'Troubleshoot recurring OAuth 2.0 401 timeout errors during nightly Salesforce bulk sync.',
    assistantText:
      '## Root Causes\n1. Token TTL expiration mid-batch.\n2. Clock skew between worker nodes.\n3. Revoked refresh token after credential rotation.\n\n## Initial Checks\nVerify the connected app token expiry settings, inspect retry backoff intervals, and validate NTP sync across all background workers handling bulk API v2 jobs.',
    priorUserPrompts: [],
  });
  assert.equal(rca.shouldShow, true);
  assert.ok(rca.suggestions.length >= 1 && rca.suggestions.length <= 2);
  assert.ok(
    rca.suggestions.every(
      (s) => !/\bresolve\s+(?:troubleshoot|debug|fix|resolve|investigate)/i.test(s)
    ),
    `Expected no duplicate verb in troubleshooting suggestions, got: ${rca.suggestions.join(' | ')}`
  );
  assert.ok(
    rca.suggestions.every((s) => !/\bstop\s+recurring\b.*\bfrom recurring\b/i.test(s)),
    `Expected no repeated "recurring" wording, got: ${rca.suggestions.join(' | ')}`
  );

  const rcaRepeat = evaluateIntelligentFollowUps({
    userPrompt: 'Troubleshoot recurring OAuth 2.0 401 timeout errors during nightly Salesforce bulk sync.',
    assistantText:
      '## Root Causes\n1. Token TTL expiration mid-batch.\n2. Clock skew between worker nodes.\n3. Revoked refresh token after credential rotation.\n\n## Initial Checks\nVerify the connected app token expiry settings, inspect retry backoff intervals, and validate NTP sync across all background workers handling bulk API v2 jobs.',
    priorUserPrompts: [rca.suggestions[0]],
  });
  assert.ok(!rcaRepeat.suggestions.includes(rca.suggestions[0]));
});
