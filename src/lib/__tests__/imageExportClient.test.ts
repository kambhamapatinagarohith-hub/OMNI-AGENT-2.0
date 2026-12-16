import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_EXPORT_FORMAT_OPTIONS,
  sanitizeImageExportBaseName,
} from '../imageExportClient.ts';

test('IMAGE_EXPORT_FORMAT_OPTIONS exposes PNG, JPEG, WebP, and SVG formats', () => {
  assert.deepEqual(
    IMAGE_EXPORT_FORMAT_OPTIONS.map((opt) => opt.id),
    ['png', 'jpeg', 'webp', 'svg']
  );
  assert.deepEqual(
    IMAGE_EXPORT_FORMAT_OPTIONS.map((opt) => opt.ext),
    ['png', 'jpg', 'webp', 'svg']
  );
});

test('sanitizeImageExportBaseName strips extensions and unsafe characters cleanly', () => {
  assert.equal(sanitizeImageExportBaseName('Architectural Render.png'), 'Architectural-Render');
  assert.equal(sanitizeImageExportBaseName('  ***  ', 'fallback-id'), 'fallback-id');
  assert.equal(sanitizeImageExportBaseName(''), 'omni-visual');
});
