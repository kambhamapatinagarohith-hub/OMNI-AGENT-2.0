import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isGoogleFastPool,
  ModelCooldownRegistry,
  PRIMARY_GOOGLE_FAST_POOLS,
  withTimedAttempt,
} from '../resilience.ts';

test('ModelCooldownRegistry isolates quota-exhausted models and fails over to Google fast pools', () => {
  const reg = new ModelCooldownRegistry();
  const t0 = 1_000_000;

  assert.equal(isGoogleFastPool('gemini-3.5-flash-lite'), true);
  assert.equal(isGoogleFastPool('gemini-3.1-flash-lite'), true);
  assert.equal(isGoogleFastPool('gemini-helium'), false);

  const tripped = reg.markFailure(
    'gemini-helium',
    Object.assign(new Error('429 RESOURCE_EXHAUSTED quota exceeded'), { status: 429 }),
    t0
  );
  assert.equal(tripped, true);
  assert.equal(reg.isInCooldown('gemini-helium', t0 + 1000), true);

  // Healthy selection skips cooled-down gemini-helium and goes straight to fast Google pools
  const selected = reg.selectHealthyGoogleCandidates(['gemini-helium'], t0 + 1000);
  assert.deepEqual(selected, [...PRIMARY_GOOGLE_FAST_POOLS]);

  // Snapshot honestly reports primaryProvider and cooledDownModels
  const snap = reg.getSnapshot(t0 + 1000);
  assert.equal(snap.primaryProvider, 'Google Gemini');
  assert.equal(snap.cooledDownModels.length, 1);
  assert.equal(snap.cooledDownModels[0].model, 'gemini-helium');
  assert.equal(snap.cooledDownModels[0].reason, 'quota_429');

  // Auto-recovers cleanly after cooldown expires (10 min for non-fast pool)
  assert.equal(reg.isInCooldown('gemini-helium', t0 + 10 * 60_000 + 1), false);
  const afterRecovery = reg.getSnapshot(t0 + 10 * 60_000 + 1);
  assert.equal(afterRecovery.cooledDownModels.length, 0);
  assert.equal(afterRecovery.totalAutoRecoveries, 1);
});

test('ModelCooldownRegistry uses short recovery window for fast Google pools and never returns empty list', () => {
  const reg = new ModelCooldownRegistry();
  const t0 = 2_000_000;

  reg.markFailure('gemini-helium', Object.assign(new Error('429 quota'), { status: 429 }), t0);
  reg.markFailure('gemini-3.5-flash-lite', Object.assign(new Error('Timed out'), { status: 504 }), t0);
  reg.markFailure('gemini-3.1-flash-lite', Object.assign(new Error('503 unavailable'), { status: 503 }), t0);

  // Even when every pool is temporarily cooled down, fast Google pools remain selectable for recovery
  const fallback = reg.selectHealthyGoogleCandidates(['gemini-helium'], t0 + 1000);
  assert.deepEqual(fallback, [...PRIMARY_GOOGLE_FAST_POOLS]);

  // Transient 503 on fast pool recovers after 15s
  assert.equal(reg.isInCooldown('gemini-3.1-flash-lite', t0 + 16_000), false);
  // Timeout 504 on fast pool still cooled at 16s, recovered after 30s
  assert.equal(reg.isInCooldown('gemini-3.5-flash-lite', t0 + 16_000), true);
  assert.equal(reg.isInCooldown('gemini-3.5-flash-lite', t0 + 31_000), false);
});

test('ModelCooldownRegistry never cools down models on non-transient 401/403 auth errors', () => {
  const reg = new ModelCooldownRegistry();
  const tripped = reg.markFailure(
    'gemini-3.5-flash-lite',
    Object.assign(new Error('API_KEY_INVALID'), { status: 401 })
  );
  assert.equal(tripped, false);
  assert.equal(reg.isInCooldown('gemini-3.5-flash-lite'), false);
});

test('withTimedAttempt rejects with HTTP 504 on stall and resolves fast promises cleanly', async () => {
  const fast = await withTimedAttempt(Promise.resolve('OK'), 1_000, 'fast-test');
  assert.equal(fast, 'OK');

  await assert.rejects(
    () => withTimedAttempt(new Promise(() => undefined), 25, 'stall-test'),
    (err: unknown) => {
      const e = err as Error & { status?: number };
      return e.status === 504 && /Timed out after 25ms \(stall-test\)/.test(e.message);
    }
  );
});
