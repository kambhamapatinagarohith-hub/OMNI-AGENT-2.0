import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatGeminiError,
  isTransientHighDemandError,
  parseNestedErrorPayload,
} from '../errors.ts';

test('parseNestedErrorPayload unwraps double-nested @google/genai JSON error messages', () => {
  const doubleNested = JSON.stringify({
    error: {
      code: 503,
      message: JSON.stringify(
        {
          error: {
            code: 503,
            message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary.',
            status: 'UNAVAILABLE',
          },
        },
        null,
        2
      ),
      status: 'UNAVAILABLE',
    },
  });

  const parsed = parseNestedErrorPayload(`got status: 503 UNAVAILABLE. ${doubleNested}`);
  assert.equal(parsed.code, 503);
  assert.ok(parsed.message.includes('currently experiencing high demand'));
  assert.notEqual(parsed.message, '{');

  const formatted = formatGeminiError(new Error(`got status: 503 UNAVAILABLE. ${doubleNested}`));
  assert.equal(formatted.httpCode, 503);
  assert.ok(formatted.message.includes('currently experiencing high demand'));
  assert.equal(isTransientHighDemandError(new Error(doubleNested)), true);
});

test('formatGeminiError maps 429 and 400 errors to user-friendly messages', () => {
  const rateLimit = formatGeminiError(
    new Error('{"error":{"code":429,"message":"Quota exceeded"}}')
  );
  assert.equal(rateLimit.httpCode, 429);
  assert.ok(rateLimit.message.includes('Rate limit reached'));

  const badReq = formatGeminiError(
    new Error('{"error":{"code":400,"message":"API key not valid"}}')
  );
  assert.equal(badReq.httpCode, 400);
  assert.ok(badReq.message.includes('API key not valid'));
});
