import assert from 'node:assert/strict';
import test from 'node:test';
import type { Content } from '@google/genai';
import {
  extractRetryAfterMs,
  isPayloadTooLargeOrContextError,
  isTransientHighDemandError,
} from '../errors.ts';
import {
  buildCompactSystemInstruction,
  buildSystemInstruction,
} from '../prompts.ts';
import {
  buildExecutionLadder,
  compactContentsForRetry,
  compactTextPreservingEnds,
  computeAttemptTimeoutMs,
  computeRetryDelayMs,
  estimateRequestScale,
  sanitizeThinkingLevelForModel,
} from '../resilience.ts';

test('buildExecutionLadder validates bidirectional model fallback and thinking constraints', () => {
  const hydrogenLadder = buildExecutionLadder({
    preferredModel: 'gemini-4-hydrogen',
    initialThinkingLevel: 'XHIGH',
    allowSearchGrounding: true,
    supportsStreaming: true,
    scale: 'heavy',
  });

  assert.ok(hydrogenLadder.length >= 6);
  assert.equal(hydrogenLadder[0].model, 'gemini-4-hydrogen');
  assert.equal(hydrogenLadder[0].thinkingLevelName, 'XHIGH');
  assert.equal(hydrogenLadder[0].useStreaming, true);

  for (const step of hydrogenLadder) {
    if (step.model === 'gemini-4-hydrogen') {
      assert.notEqual(step.thinkingLevelName, 'MINIMAL');
    } else {
      assert.ok(
        step.thinkingLevelName === 'LOW' || step.thinkingLevelName === 'MINIMAL',
        `Unexpected level ${step.thinkingLevelName} for flash-lite`
      );
    }
  }

  assert.ok(hydrogenLadder.some((s) => s.model === 'gemini-3.5-flash-lite'));
  assert.ok(hydrogenLadder.some((s) => s.useStreaming === false && s.compaction === 'aggressive'));

  const flashLiteLadder = buildExecutionLadder({
    preferredModel: 'gemini-3.5-flash-lite',
    initialThinkingLevel: 'LOW',
    allowSearchGrounding: false,
    supportsStreaming: true,
    scale: 'standard',
  });

  assert.equal(flashLiteLadder[0].model, 'gemini-3.5-flash-lite');
  assert.ok(flashLiteLadder.some((s) => s.model === 'gemini-4-hydrogen' && s.thinkingLevelName === 'LOW'));
});

test('sanitizeThinkingLevelForModel enforces allowed depths per model', () => {
  assert.equal(sanitizeThinkingLevelForModel('gemini-4-hydrogen', 'MINIMAL'), 'HIGH');
  assert.equal(sanitizeThinkingLevelForModel('gemini-4-hydrogen', 'XHIGH'), 'XHIGH');
  assert.equal(sanitizeThinkingLevelForModel('gemini-3.5-flash-lite', 'XHIGH'), 'LOW');
  assert.equal(sanitizeThinkingLevelForModel('gemini-3.5-flash-lite', 'MINIMAL'), 'MINIMAL');
  assert.equal(sanitizeThinkingLevelForModel('gemini-3.1-flash-lite', 'XHIGH'), 'LOW');
});

test('estimateRequestScale and computeAttemptTimeoutMs give generous budgets to heavy multimodal tasks', () => {
  const smallScale = estimateRequestScale({
    contents: [{ role: 'user', parts: [{ text: 'Hello world' }] }],
    documentsCount: 0,
  });
  assert.equal(smallScale.scale, 'standard');

  const massiveScale = estimateRequestScale({
    contents: [
      {
        role: 'user',
        parts: [
          { text: 'x'.repeat(70_000) },
          { inlineData: { mimeType: 'application/pdf', data: 'A'.repeat(2_000_000) } },
        ],
      },
    ],
    documentsCount: 2,
  });
  assert.equal(massiveScale.scale, 'massive');
  assert.equal(massiveScale.inlineBinaryCount, 1);

  const highMassiveTimeout = computeAttemptTimeoutMs({
    thinkingLevelName: 'HIGH',
    scale: massiveScale,
    useSearchGrounding: true,
    useStreaming: true,
  });
  assert.ok(highMassiveTimeout >= 130_000);

  const standardLowTimeout = computeAttemptTimeoutMs({
    thinkingLevelName: 'LOW',
    scale: smallScale,
    useSearchGrounding: false,
    useStreaming: true,
  });
  assert.ok(standardLowTimeout >= 30_000);
});

test('computeRetryDelayMs applies equal jitter and respects Retry-After bounds', () => {
  const d0Low = computeRetryDelayMs(0, { random: () => 0 });
  const d0High = computeRetryDelayMs(0, { random: () => 1 });
  assert.ok(d0Low >= 300 && d0Low <= d0High);

  const withRetryAfter = computeRetryDelayMs(0, {
    retryAfterMs: 4200,
    random: () => 0,
  });
  assert.equal(withRetryAfter, 4200);

  const capped = computeRetryDelayMs(8, {
    retryAfterMs: 25_000,
    maxMs: 7500,
    random: () => 1,
  });
  assert.equal(capped, 7500);
});

test('compactContentsForRetry preserves prompt, recent context, and primary binary without mutating source', () => {
  const bigHistory: Content[] = Array.from({ length: 14 }, (_, idx) => ({
    role: idx % 2 === 0 ? 'user' : 'model',
    parts: [{ text: `Turn ${idx}: ${'detail '.repeat(600)}` }],
  }));
  const largePdfData = 'B'.repeat(4_000_000);
  bigHistory.push({
    role: 'user',
    parts: [
      { text: 'Analyze this urgent enterprise architecture PDF thoroughly.' },
      { inlineData: { mimeType: 'application/pdf', data: largePdfData } },
      { inlineData: { mimeType: 'image/png', data: 'C'.repeat(4_000_000) } },
    ],
  });

  const compacted = compactContentsForRetry(bigHistory, 'aggressive');
  assert.equal(bigHistory.length, 15);
  assert.equal(compacted.length, 6);
  const lastTurn = compacted[compacted.length - 1];
  const lastText = lastTurn.parts?.[0]?.text ?? '';
  assert.ok(lastText.includes('Analyze this urgent enterprise architecture PDF'));
  // Primary attachment kept even under aggressive compaction
  assert.ok(lastTurn.parts?.some((p) => Boolean(p.inlineData?.data)));
  // Secondary oversized attachment was compacted to metadata summary
  assert.ok(
    lastTurn.parts?.some((p) => typeof p.text === 'string' && p.text.includes('compacted during retry'))
  );

  const shortened = compactTextPreservingEnds('HEAD_' + 'm'.repeat(2000) + '_TAIL', 400);
  assert.ok(shortened.startsWith('HEAD_'));
  assert.ok(shortened.endsWith('_TAIL'));
});

test('errors helpers classify transient demand spikes, Retry-After hints, and payload limits', () => {
  assert.equal(isTransientHighDemandError(new Error('503 UNAVAILABLE high demand')), true);
  assert.equal(isTransientHighDemandError(new Error('DEADLINE_EXCEEDED: upstream timed out')), true);
  assert.equal(isTransientHighDemandError(new Error('HTTP 529 model is overloaded, try again')), true);
  assert.equal(isPayloadTooLargeOrContextError(new Error('413 Request payload size exceeds limit')), true);
  assert.equal(
    isPayloadTooLargeOrContextError(new Error('Input exceeds the maximum number of tokens')),
    true
  );
  assert.equal(extractRetryAfterMs(new Error('Please retry in 3.5s')), 3500);
  assert.equal(extractRetryAfterMs(new Error('{"retryDelay": "6s"}')), 6000);
});

test('buildCompactSystemInstruction trims prompt token overhead while keeping role identity', () => {
  const full = buildSystemInstruction('integration_architect');
  const compact = buildCompactSystemInstruction('integration_architect');
  assert.ok(compact.length < full.length / 4);
  assert.ok(compact.includes('Integration Architect'));
  assert.ok(compact.includes('Rohith OmniAgent 2.0'));
});
