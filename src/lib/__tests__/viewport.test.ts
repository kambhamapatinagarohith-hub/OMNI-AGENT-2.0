import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyViewport,
  getNextRotationMode,
  resolveEffectiveFrameDimensions,
} from '../viewport';

test('classifyViewport identifies phone, tablet, desktop, and compact landscape accurately', () => {
  const phonePortrait = classifyViewport(390, 844);
  assert.equal(phonePortrait.orientation, 'portrait');
  assert.equal(phonePortrait.deviceClass, 'phone');
  assert.equal(phonePortrait.isCompactLandscape, false);

  const phoneLandscape = classifyViewport(844, 390);
  assert.equal(phoneLandscape.orientation, 'landscape');
  assert.equal(phoneLandscape.deviceClass, 'phone');
  assert.equal(phoneLandscape.isCompactLandscape, true);

  const smallPhoneLandscape = classifyViewport(640, 360);
  assert.equal(smallPhoneLandscape.orientation, 'landscape');
  assert.equal(smallPhoneLandscape.deviceClass, 'phone');
  assert.equal(smallPhoneLandscape.isCompactLandscape, true);

  const tabletPortrait = classifyViewport(768, 1024);
  assert.equal(tabletPortrait.orientation, 'portrait');
  assert.equal(tabletPortrait.deviceClass, 'tablet');
  assert.equal(tabletPortrait.isCompactLandscape, false);

  const tabletLandscape = classifyViewport(1024, 768);
  assert.equal(tabletLandscape.orientation, 'landscape');
  assert.equal(tabletLandscape.deviceClass, 'tablet');
  assert.equal(tabletLandscape.isCompactLandscape, false);

  const desktop = classifyViewport(1440, 900);
  assert.equal(desktop.orientation, 'landscape');
  assert.equal(desktop.deviceClass, 'desktop');
  assert.equal(desktop.isCompactLandscape, false);
});

test('getNextRotationMode toggles opposite orientation in one click and returns to auto cleanly', () => {
  assert.equal(getNextRotationMode('auto', 'landscape'), 'portrait');
  assert.equal(getNextRotationMode('portrait', 'landscape'), 'auto');

  assert.equal(getNextRotationMode('auto', 'portrait'), 'landscape');
  assert.equal(getNextRotationMode('landscape', 'portrait'), 'auto');
});

test('resolveEffectiveFrameDimensions returns unframed fluid layout in auto and matching modes', () => {
  const desktopAuto = resolveEffectiveFrameDimensions(1440, 900, 'auto');
  assert.equal(desktopAuto.isFramedPreview, false);
  assert.equal(desktopAuto.effectiveOrientation, 'landscape');
  assert.equal(desktopAuto.useDrawerSidebar, false);

  const tabletPortraitAuto = resolveEffectiveFrameDimensions(768, 1024, 'auto');
  assert.equal(tabletPortraitAuto.isFramedPreview, false);
  assert.equal(tabletPortraitAuto.effectiveOrientation, 'portrait');
  assert.equal(tabletPortraitAuto.useDrawerSidebar, true);

  const phoneLandscapeAuto = resolveEffectiveFrameDimensions(844, 390, 'auto');
  assert.equal(phoneLandscapeAuto.isFramedPreview, false);
  assert.equal(phoneLandscapeAuto.isCompactLandscape, true);
  assert.equal(phoneLandscapeAuto.useDrawerSidebar, true);
});

test('resolveEffectiveFrameDimensions frames opposite orientation cleanly inside device bounds', () => {
  const desktopPortrait = resolveEffectiveFrameDimensions(1440, 900, 'portrait');
  assert.equal(desktopPortrait.isFramedPreview, true);
  assert.equal(desktopPortrait.effectiveOrientation, 'portrait');
  assert.equal(desktopPortrait.effectiveWidth, 430);
  assert.ok(desktopPortrait.effectiveHeight <= 876);
  assert.equal(desktopPortrait.useDrawerSidebar, true);
  assert.equal(desktopPortrait.isCompactLandscape, false);

  const phoneRotatedLandscape = resolveEffectiveFrameDimensions(390, 844, 'landscape');
  assert.equal(phoneRotatedLandscape.isFramedPreview, true);
  assert.equal(phoneRotatedLandscape.effectiveOrientation, 'landscape');
  assert.ok(phoneRotatedLandscape.effectiveWidth <= 374);
  assert.ok(phoneRotatedLandscape.effectiveHeight <= 540);
  assert.equal(phoneRotatedLandscape.isCompactLandscape, true);
  assert.equal(phoneRotatedLandscape.useDrawerSidebar, true);
});
