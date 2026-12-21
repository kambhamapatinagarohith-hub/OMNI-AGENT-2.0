import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInteractionsHistory,
  buildOmniAssistantSystemInstruction,
  OMNI_ASSISTANT_CONTEXT_META,
  resolveAssistantContext,
  resolveAssistantMode,
  resolveAssistantRole,
  routeAssistantModel,
} from '../omniAssistant.ts';

test('routeAssistantModel selects all four requested Gemini models automatically', () => {
  assert.equal(
    routeAssistantModel('Where is the dark mode button?', 'guide', 'auto'),
    'gemini-3.5-flash-lite',
  );
  assert.equal(routeAssistantModel('Hi', 'guide', 'auto'), 'gemini-3.5-flash-lite');
  assert.equal(routeAssistantModel('Hello!', 'guide', 'auto'), 'gemini-3.5-flash-lite');
  assert.equal(routeAssistantModel('Thanks!', 'guide', 'auto'), 'gemini-3.5-flash-lite');
  assert.equal(
    routeAssistantModel('How do I get started with OMNI 2.0?', 'guide', 'auto'),
    'gemini-helium',
  );
  assert.equal(
    routeAssistantModel(
      'My microphone permission is denied and live translation keeps failing, how do I troubleshoot it?',
      'guide',
      'auto',
    ),
    'gemini-4-neon',
  );
  assert.equal(
    routeAssistantModel(
      'Explain the security architecture and RBAC trade-offs between guest sessions and registered users.',
      'guide',
      'auto',
    ),
    'gemini-4-carbon',
  );
});

test('routeAssistantModel respects explicit role and manual mode overrides', () => {
  assert.equal(routeAssistantModel('Hello', 'architect', 'auto'), 'gemini-4-carbon');
  assert.equal(routeAssistantModel('Hello', 'troubleshooter', 'auto'), 'gemini-4-neon');
  assert.equal(
    routeAssistantModel('Explain architecture', 'architect', 'gemini-3.5-flash-lite'),
    'gemini-3.5-flash-lite',
  );
  assert.equal(resolveAssistantMode('invalid-model'), 'auto');
  assert.equal(resolveAssistantMode('gemini-4-carbon'), 'gemini-4-carbon');
});

test('resolveAssistantContext and resolveAssistantRole fall back safely', () => {
  assert.equal(resolveAssistantContext('audio'), 'audio');
  assert.equal(resolveAssistantContext('scenes3d'), 'scenes3d');
  assert.equal(resolveAssistantContext('astro'), 'astro');
  assert.equal(resolveAssistantContext('unknown'), 'chat');
  assert.equal(resolveAssistantRole('workflow').id, 'workflow');
  assert.equal(resolveAssistantRole('missing').id, 'guide');
  assert.equal(Object.keys(OMNI_ASSISTANT_CONTEXT_META).length, 10);
});

test('buildOmniAssistantSystemInstruction embeds current screen, role, and guest access rules', () => {
  const guestAudio = buildOmniAssistantSystemInstruction('audio', 'troubleshooter', true);
  assert.match(guestAudio, /Audio & Live/);
  assert.match(guestAudio, /OMNI Astro/);
  assert.match(guestAudio, /Troubleshooter/);
  assert.match(guestAudio, /Guest Preview mode/);
  assert.match(guestAudio, /Audio File/);
  assert.doesNotMatch(guestAudio, /GEMINI_API_KEY/);

  const guestAstro = buildOmniAssistantSystemInstruction('astro', 'guide', true);
  assert.match(guestAstro, /OMNI Astro/);
  assert.match(guestAstro, /Saving private birth profiles requires a signed-in account/);

  const auth3d = buildOmniAssistantSystemInstruction('scenes3d', 'guide', false);
  assert.match(auth3d, /3D Studio/);
  assert.match(auth3d, /Orbiter/);
  assert.match(auth3d, /signed-in workspace account/);
});

test('buildInteractionsHistory formats valid Interactions API steps and trims history', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    text: `Turn ${i}`,
  }));
  const steps = buildInteractionsHistory(history, 'Latest question', 6);
  assert.equal(steps.length, 7);
  assert.equal(steps[0].type, 'user_input');
  assert.equal(steps[0].content[0].text, 'Turn 14');
  assert.equal(steps[1].type, 'model_output');
  assert.equal(steps[6].type, 'user_input');
  assert.equal(steps[6].content[0].text, 'Latest question');
});
