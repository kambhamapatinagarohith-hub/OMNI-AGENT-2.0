import test from 'node:test';
import assert from 'node:assert/strict';
import { auditThemePalette, getContrastRatio } from '../contrastEngine';
import {
  OMNI_PALETTE,
  STATUS_TONE_STYLES,
  classifyErrorHeading,
  getStatusToneClasses,
  type SemanticStatusTone,
} from '../statusTone';

test('STATUS_TONE_STYLES provides 5 distinct semantic treatments with light & dark parity', () => {
  const tones: SemanticStatusTone[] = ['info', 'warning', 'error', 'success', 'processing'];
  const uniqueBanners = new Set<string>();
  const uniqueCards = new Set<string>();

  for (const tone of tones) {
    const cfg = getStatusToneClasses(tone);
    assert.equal(cfg.tone, tone);
    assert.ok(cfg.label.length > 0);
    assert.ok(cfg.banner.includes('dark:'), `${tone} banner must include dark mode styling`);
    assert.ok(cfg.card.includes('dark:'), `${tone} card must include dark mode styling`);
    for (const [surfaceName, cls] of [
      ['banner', cfg.banner],
      ['card', cfg.card],
    ] as const) {
      if (cls.includes('bg-gradient-')) {
        assert.ok(
          cls.includes('dark:from-') && cls.includes('dark:to-'),
          `${tone} ${surfaceName} gradient must override dark:from- and dark:to- stops`
        );
        if (/\bvia-/.test(cls)) {
          assert.ok(
            cls.includes('dark:via-'),
            `${tone} ${surfaceName} 3-stop gradient must override dark:via- to prevent light bleed`
          );
        }
      }
    }
    assert.ok(cfg.iconTile.includes('dark:'), `${tone} iconTile must include dark mode styling`);
    assert.ok(cfg.heading.includes('dark:'), `${tone} heading must include dark mode styling`);
    assert.ok(cfg.body.includes('dark:'), `${tone} body must include dark mode styling`);
    uniqueBanners.add(cfg.banner);
    uniqueCards.add(cfg.card);
  }

  assert.equal(uniqueBanners.size, 5, 'each semantic tone must have a distinct banner style');
  assert.equal(uniqueCards.size, 5, 'each semantic tone must have a distinct card style');
  assert.equal(STATUS_TONE_STYLES.error.ariaRole, 'alert');
  assert.equal(STATUS_TONE_STYLES.info.ariaRole, 'status');
  assert.equal(STATUS_TONE_STYLES.processing.ariaRole, 'status');
});

test('classifyErrorHeading maps common failure categories to calm, clear headings', () => {
  assert.deepEqual(
    classifyErrorHeading('You appear to be offline. Please check your internet connection.'),
    { heading: 'Connection interrupted', category: 'offline' }
  );
  assert.deepEqual(
    classifyErrorHeading('Rate limit exceeded (429). Please retry shortly.'),
    { heading: 'High demand — temporary pause', category: 'rate_limit' }
  );
  assert.deepEqual(
    classifyErrorHeading('The response timed out before completion.'),
    { heading: 'Request timed out', category: 'timeout' }
  );
  assert.deepEqual(
    classifyErrorHeading('Your session has expired. Please sign in again.'),
    { heading: 'Authentication required', category: 'auth' }
  );
  assert.deepEqual(
    classifyErrorHeading('Unsupported file format attached.'),
    { heading: 'Input needs adjustment', category: 'validation' }
  );
  assert.deepEqual(
    classifyErrorHeading('We encountered a temporary issue. Your request has not been completed.'),
    { heading: 'Unable to complete request', category: 'service' }
  );
  assert.deepEqual(classifyErrorHeading(''), {
    heading: 'Unable to complete request',
    category: 'service',
  });
});

test('OMNI_PALETTE meets WCAG 2.1 AA contrast (>= 4.5:1) across user bubbles, AI cards, and error states', () => {
  // User message bubble gradient stops with pure white text
  assert.ok(
    getContrastRatio('#ffffff', OMNI_PALETTE.midnightIndigoMid) >= 10,
    'white text on Midnight Indigo bubble start must exceed 10:1'
  );
  assert.ok(
    getContrastRatio('#ffffff', OMNI_PALETTE.indigoBridge) >= 7.5,
    'white text on Indigo bubble bridge must exceed 7.5:1'
  );
  assert.ok(
    getContrastRatio('#ffffff', OMNI_PALETTE.electricBlue) >= 4.5,
    'white text on Electric Blue bubble end must meet WCAG AA (4.5:1)'
  );

  // AI response card typography on lightly tinted Cool White surface
  assert.ok(
    getContrastRatio(OMNI_PALETTE.slateHeading, OMNI_PALETTE.coolWhiteAiCard) >= 12,
    'AI heading contrast must be high'
  );
  assert.ok(
    getContrastRatio(OMNI_PALETTE.slateBody, OMNI_PALETTE.coolWhiteAiCard) >= 9,
    'AI body prose contrast must be high'
  );
  assert.ok(
    getContrastRatio(OMNI_PALETTE.slateMuted, OMNI_PALETTE.coolWhiteCanvas) >= 5.5,
    'Muted metadata on cool-white canvas must exceed 5.5:1'
  );

  // Soft-rose error card typography & Retry CTA
  assert.ok(
    getContrastRatio(OMNI_PALETTE.errorHeading, OMNI_PALETTE.errorSurface) >= 8,
    'Error heading on soft rose surface must exceed 8:1'
  );
  assert.ok(
    getContrastRatio(OMNI_PALETTE.errorBody, OMNI_PALETTE.errorSurface) >= 8,
    'Error body on soft rose surface must exceed 8:1'
  );
  assert.ok(
    getContrastRatio('#ffffff', OMNI_PALETTE.errorPrimaryBg) >= 6,
    'Retry button white label on rose-crimson primary button must exceed 6:1'
  );

  // Dark mode equivalents
  assert.ok(
    getContrastRatio(OMNI_PALETTE.darkTextPrimary, OMNI_PALETTE.darkAiCard) >= 12,
    'Dark mode AI prose must exceed 12:1'
  );
  assert.ok(
    getContrastRatio('#ffffff', OMNI_PALETTE.darkUserBubbleStart) >= 8,
    'Dark mode user bubble start must exceed 8:1'
  );
  assert.ok(
    getContrastRatio(OMNI_PALETTE.darkErrorHeading, OMNI_PALETTE.darkErrorSurface) >= 10,
    'Dark mode error heading must exceed 10:1'
  );

  // Core theme engine palette audit passes all pairs
  assert.equal(auditThemePalette('light').passedAll, true);
  assert.equal(auditThemePalette('dark').passedAll, true);
});
