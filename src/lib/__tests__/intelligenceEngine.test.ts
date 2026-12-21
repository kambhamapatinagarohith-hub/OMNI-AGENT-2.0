import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPromptComplexity,
  extractGroundingSources,
  isSmallGeneralMessage,
  resolveAdaptiveThinkingPlan,
  resolveOptimalModelForAutoMode,
  resolveThinkingMode,
  shouldEnableSearchGrounding,
} from '../intelligenceEngine.ts';

test('resolveThinkingMode normalizes valid modes and defaults to auto', () => {
  assert.equal(resolveThinkingMode('deep'), 'deep');
  assert.equal(resolveThinkingMode('fast'), 'fast');
  assert.equal(resolveThinkingMode('auto'), 'auto');
  assert.equal(resolveThinkingMode('invalid'), 'auto');
  assert.equal(resolveThinkingMode(undefined), 'auto');
});

test('classifyPromptComplexity differentiates simple, analytical, and deep multi-domain queries', () => {
  assert.equal(classifyPromptComplexity('Hello!'), 'simple');
  assert.equal(
    classifyPromptComplexity('Explain how photosynthesis works in plants'),
    'analytical'
  );
  assert.equal(
    classifyPromptComplexity(
      'Architect an end-to-end distributed microservices integration between Workday HCM and SAP S/4HANA using OAuth 2.0, error handling, and reconciliation.',
      { roleId: 'integration_architect' }
    ),
    'deep'
  );
  assert.equal(
    classifyPromptComplexity('Analyze attached financials and summarize risks', {
      hasDocuments: true,
    }),
    'deep'
  );
});

test('resolveAdaptiveThinkingPlan obeys model-specific ThinkingLevel constraints', () => {
  const deepHydrogen = resolveAdaptiveThinkingPlan({
    model: 'gemini-4-hydrogen',
    prompt: 'Prove why RSA encryption relies on prime factorization and write a TypeScript implementation.',
    thinkingMode: 'auto',
  });
  assert.equal(deepHydrogen.thinkingLevelName, 'HIGH');
  assert.ok(deepHydrogen.firstChunkTimeoutMs >= 25000);
  assert.equal(deepHydrogen.useSearchGrounding, false);

  const liveDeepHydrogen = resolveAdaptiveThinkingPlan({
    model: 'gemini-4-hydrogen',
    prompt: 'Analyze the latest 2026 Workday release notes and compare integration changes.',
    thinkingMode: 'deep',
  });
  assert.equal(liveDeepHydrogen.thinkingLevelName, 'XHIGH');
  assert.ok(liveDeepHydrogen.firstChunkTimeoutMs >= 90000);
  assert.equal(liveDeepHydrogen.useSearchGrounding, true);

  const simpleHydrogen = resolveAdaptiveThinkingPlan({
    model: 'gemini-4-hydrogen',
    prompt: 'What is the capital of Japan?',
    thinkingMode: 'auto',
  });
  assert.equal(simpleHydrogen.thinkingLevelName, 'LOW');
  assert.notEqual(simpleHydrogen.thinkingLevelName, 'MINIMAL');

  const forcedDeepFlashLite = resolveAdaptiveThinkingPlan({
    model: 'gemini-3.5-flash-lite',
    prompt: 'Architect a distributed system',
    thinkingMode: 'deep',
  });
  // flash-lite must never receive XHIGH
  assert.equal(forcedDeepFlashLite.thinkingLevelName, 'LOW');

  const fastFlashLite = resolveAdaptiveThinkingPlan({
    model: 'gemini-3.5-flash-lite',
    prompt: 'Say hi',
    thinkingMode: 'fast',
  });
  assert.equal(fastFlashLite.thinkingLevelName, 'MINIMAL');
});

test('shouldEnableSearchGrounding triggers for live/current web queries and skips self-contained or local queries', () => {
  assert.equal(shouldEnableSearchGrounding('What is the current time?', 'auto'), false);
  assert.equal(shouldEnableSearchGrounding('Read my notes', 'auto'), false);
  assert.equal(shouldEnableSearchGrounding('245 * 18 / 3', 'auto'), false);
  assert.equal(shouldEnableSearchGrounding('Compare CRISPR-Cas9 and prime editing accuracy', 'auto'), false);
  assert.equal(shouldEnableSearchGrounding('What are the latest 2026 TypeScript release notes?', 'auto'), true);
  assert.equal(shouldEnableSearchGrounding('Check today news headline on fusion energy', 'deep'), true);
});

test('extractGroundingSources validates URLs, deduplicates, and caps output cleanly', () => {
  const sources = extractGroundingSources([
    { web: { uri: 'https://example.com/a', title: 'Example A' } },
    { web: { uri: 'https://example.com/a', title: 'Duplicate Example A' } },
    { web: { uri: 'javascript:alert(1)', title: 'Bad Protocol' } },
    { web: { uri: 'https://docs.python.org/3/', title: '' } },
    null,
    { maps: { uri: 'https://maps.google.com/?q=1' } },
  ]);

  assert.equal(sources.length, 2);
  assert.deepEqual(sources[0], { title: 'Example A', url: 'https://example.com/a' });
  assert.deepEqual(sources[1], { title: 'docs.python.org', url: 'https://docs.python.org/3/' });
});

test('isSmallGeneralMessage separates quick everyday chats from heavy orchestration tasks', () => {
  assert.equal(isSmallGeneralMessage('Hi'), true);
  assert.equal(isSmallGeneralMessage('How are you?'), true);
  assert.equal(isSmallGeneralMessage('What is a REST API in 2 lines?'), true);
  assert.equal(
    isSmallGeneralMessage(
      'Architect an end-to-end distributed microservices integration between Workday HCM and SAP S/4HANA'
    ),
    false
  );
  assert.equal(isSmallGeneralMessage('Summarize this', { hasDocuments: true }), false);
  assert.equal(isSmallGeneralMessage('Hi', { thinkingMode: 'deep' }), false);

  assert.equal(
    resolveOptimalModelForAutoMode({
      requestedModel: 'gemini-helium',
      thinkingMode: 'auto',
      itmsMode: 'balanced',
      complexity: 'analytical',
      needsMultiAgent: false,
      hasDocuments: false,
      isSmallGeneral: true,
    }),
    'gemini-3.5-flash-lite'
  );
  assert.equal(
    resolveOptimalModelForAutoMode({
      requestedModel: 'gemini-4-hydrogen',
      thinkingMode: 'auto',
      itmsMode: 'advanced',
      complexity: 'deep',
      needsMultiAgent: true,
      hasDocuments: false,
      isRequestedModelInCooldown: true,
    }),
    'gemini-3.5-flash-lite'
  );
});
