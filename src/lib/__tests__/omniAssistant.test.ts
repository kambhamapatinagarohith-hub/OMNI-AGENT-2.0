import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInteractionsHistory,
  buildOmniAssistantSystemInstruction,
  OMNI_ASSISTANT_CONTEXT_META,
  OMNI_VERIFIED_APP_FACTS,
  resolveAssistantContext,
  resolveAssistantMode,
  resolveAssistantRole,
  resolveVerifiedAppAnswer,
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

test('buildOmniAssistantSystemInstruction enforces accurate guest access and never allows AI Chat for guests', () => {
  const guestAudio = buildOmniAssistantSystemInstruction('audio', 'troubleshooter', true);
  assert.match(guestAudio, /Audio & Live/);
  assert.match(guestAudio, /OMNI Astro/);
  assert.match(guestAudio, /Troubleshooter/);
  assert.match(guestAudio, /GUEST MODE/);
  assert.match(guestAudio, /AI Chat.*LOCKED/i);
  assert.doesNotMatch(guestAudio, /AI Chat overview/i);
  assert.match(guestAudio, /Audio File/);
  assert.match(guestAudio, /K\. Naga Rohith/);
  assert.doesNotMatch(guestAudio, /GEMINI_API_KEY/);

  const guestAstro = buildOmniAssistantSystemInstruction('astro', 'guide', true);
  assert.match(guestAstro, /OMNI Astro/);
  assert.match(guestAstro, /41 traditions/);
  assert.match(guestAstro, /28 Calculated/);
  assert.match(guestAstro, /13 Knowledge-only/);
  assert.match(guestAstro, /Saving private birth profiles requires signing in/);

  const auth3d = buildOmniAssistantSystemInstruction('scenes3d', 'guide', false);
  assert.match(auth3d, /3D Studio/);
  assert.match(auth3d, /Orbiter/);
  assert.match(auth3d, /Project history/);
  assert.match(auth3d, /SIGNED-IN WORKSPACE ACCOUNT/);
});

test('resolveVerifiedAppAnswer returns 100% accurate guest and feature answers directly from live facts', () => {
  const guestAnswer = resolveVerifiedAppAnswer('What can I try right away as a guest?', {
    contextId: 'launch',
    isGuest: true,
  });
  assert.ok(guestAnswer);
  assert.match(guestAnswer, /Audio & Live/);
  assert.match(guestAnswer, /3D Studio/);
  assert.match(guestAnswer, /OMNI Astro/);
  assert.match(guestAnswer, /AI Chat is locked/i);
  assert.match(guestAnswer, /Locked in Guest mode/i);
  assert.match(guestAnswer, /Settings/);

  const canGuestChat = resolveVerifiedAppAnswer('Can guests use AI Chat?', {
    contextId: 'chat',
    isGuest: true,
  });
  assert.ok(canGuestChat);
  assert.match(canGuestChat, /^(\*\*)?No/i);
  assert.match(canGuestChat, /AI Chat is locked in Guest mode/i);

  const studiosAnswer = resolveVerifiedAppAnswer('Which studios are included in OMNI 2.0?', {
    contextId: 'launch',
    isGuest: true,
  });
  assert.ok(studiosAnswer);
  assert.match(studiosAnswer, /13 formats/);
  assert.match(studiosAnswer, /41 global astrology traditions/);

  const astroAnswer = resolveVerifiedAppAnswer(
    'Which astrology traditions support live calculation vs knowledge reference?',
    { contextId: 'astro', isGuest: true },
  );
  assert.ok(astroAnswer);
  assert.match(astroAnswer, /41 traditions/);
  assert.match(astroAnswer, /28 Calculated/i);
  assert.match(astroAnswer, /13 Knowledge-only/i);

  const docFormats = resolveVerifiedAppAnswer('Which file formats can Document Studio create?', {
    contextId: 'documents',
    isGuest: false,
  });
  assert.ok(docFormats);
  assert.match(docFormats, /13 formats/);
  assert.match(docFormats, /PDF/);
  assert.match(docFormats, /DOCX/);
  assert.match(docFormats, /XLSX/);
  assert.match(docFormats, /PPTX/);
  assert.match(docFormats, /ODP/);

  const creator = resolveVerifiedAppAnswer('Who created OMNI 2.0?');
  assert.ok(creator);
  assert.match(creator, /K\. Naga Rohith/);

  const pwa = resolveVerifiedAppAnswer('How do I install OMNI 2.0 as an app?');
  assert.ok(pwa);
  assert.match(pwa, /Install App/);
  assert.match(pwa, /Add to Home Screen/);

  const projects = resolveVerifiedAppAnswer('How do Projects and Project history work?');
  assert.ok(projects);
  assert.match(projects, /Project history/);
  assert.match(projects, /Reopen/);

  // Open-ended/custom question should fall through to Gemini (returns null)
  assert.equal(
    resolveVerifiedAppAnswer(
      'Can you help me brainstorm a five-step plan to prepare for my Workday integration interview next Tuesday?',
    ),
    null,
  );
  assert.equal(OMNI_VERIFIED_APP_FACTS.documentFormatCount, 13);
  assert.equal(OMNI_VERIFIED_APP_FACTS.astroTotalTraditions, 41);
  assert.equal(OMNI_VERIFIED_APP_FACTS.astroCalculatedCount, 28);
  assert.equal(OMNI_VERIFIED_APP_FACTS.astroKnowledgeOnlyCount, 13);
  assert.equal(OMNI_VERIFIED_APP_FACTS.astroLanguageCount, 26);
  assert.equal(OMNI_VERIFIED_APP_FACTS.audioLanguages.length, 13);
  assert.equal(OMNI_VERIFIED_APP_FACTS.audioVoices.length, 5);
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
