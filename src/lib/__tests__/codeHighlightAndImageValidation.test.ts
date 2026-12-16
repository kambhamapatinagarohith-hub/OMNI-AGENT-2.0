import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getCodeTokenClass,
  normalizeCodeLanguage,
  tokenizeCode,
} from '../codeHighlight.ts';
import {
  ConfinedMediaStore,
  FREE_IMAGE_MODEL_HD,
  FREE_IMAGE_MODEL_STANDARD,
  classifyImageGenerationError,
  detectImageMimeFromMagicBytes,
  extensionForImageMime,
  extractAndSanitizeSvg,
  getDimensionsForAspectRatio,
  getFreeImageModelCandidates,
  validateImageQuality,
  validateImageUploadPayload,
} from '../imageService.ts';

// Valid minimal 1x1 PNG bytes
const VALID_PNG_BUF = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

// Minimal JPEG magic-byte header (12+ bytes)
const VALID_JPEG_HEADER_BUF = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);

// Minimal WEBP RIFF....WEBP header (12 bytes)
const VALID_WEBP_HEADER_BUF = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

test('tokenizeCode handles TS, Python, JSON, SQL, Bash and preserves raw text without HTML injection', () => {
  assert.equal(normalizeCodeLanguage('ts'), 'typescript');
  assert.equal(normalizeCodeLanguage('py'), 'python');
  assert.equal(normalizeCodeLanguage('postgres'), 'sql');

  const tsCode = `const x: string = "<script>alert(1)</script>"; // safe`;
  const tsTokens = tokenizeCode(tsCode, 'ts');
  assert.equal(tsTokens.map((t) => t.value).join(''), tsCode);
  assert.ok(tsTokens.some((t) => t.type === 'keyword' && t.value === 'const'));
  assert.ok(tsTokens.some((t) => t.type === 'string' && t.value.includes('<script>')));
  assert.ok(tsTokens.some((t) => t.type === 'comment' && t.value === '// safe'));

  const sqlTokens = tokenizeCode('SELECT id FROM users WHERE active = 1;', 'sql');
  assert.ok(sqlTokens.some((t) => t.type === 'keyword' && t.value === 'SELECT'));
  assert.ok(sqlTokens.some((t) => t.type === 'number' && t.value === '1'));

  const jsonTokens = tokenizeCode('{"ok": true, "count": 42}', 'json');
  assert.ok(jsonTokens.some((t) => t.type === 'property' && t.value === '"ok"'));
  assert.ok(jsonTokens.some((t) => t.type === 'keyword' && t.value === 'true'));
  assert.equal(getCodeTokenClass('keyword'), 'omni-code-keyword');
});

test('validateImageUploadPayload enforces magic bytes, MIME match, and size limits', () => {
  assert.equal(detectImageMimeFromMagicBytes(VALID_PNG_BUF), 'image/png');
  assert.equal(detectImageMimeFromMagicBytes(VALID_JPEG_HEADER_BUF), 'image/jpeg');
  assert.equal(detectImageMimeFromMagicBytes(VALID_WEBP_HEADER_BUF), 'image/webp');
  assert.equal(detectImageMimeFromMagicBytes(Buffer.from('not-an-image-at-all')), null);
  assert.equal(extensionForImageMime('image/svg+xml'), 'svg');

  const okPng = validateImageUploadPayload({
    base64Data: `data:image/png;base64,${VALID_PNG_BUF.toString('base64')}`,
    declaredMimeType: 'image/png',
  });
  assert.equal(okPng.ok, true);
  if (okPng.ok) {
    assert.equal(okPng.mimeType, 'image/png');
    assert.equal(okPng.extension, 'png');
  }

  // Reject spoofed MIME mismatch (JPEG bytes claiming to be PNG)
  const spoofed = validateImageUploadPayload({
    base64Data: VALID_JPEG_HEADER_BUF.toString('base64'),
    declaredMimeType: 'image/png',
  });
  assert.equal(spoofed.ok, false);
  if (!spoofed.ok) assert.equal(spoofed.status, 400);

  // Reject arbitrary text payload
  const plainText = validateImageUploadPayload({
    base64Data: Buffer.from('<svg onload=alert(1)>').toString('base64'),
    declaredMimeType: 'image/png',
  });
  assert.equal(plainText.ok, false);
  if (!plainText.ok) assert.equal(plainText.status, 400);

  // Reject oversized payload
  const oversized = validateImageUploadPayload({
    base64Data: VALID_PNG_BUF.toString('base64'),
    maxBytes: 16,
  });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.status, 413);
});

test('ConfinedMediaStore enforces owner isolation, guest transfer, and purge', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-media-test-'));
  try {
    const store = new ConfinedMediaStore(tempRoot);
    const saved = store.saveMediaBuffer({
      buffer: VALID_PNG_BUF,
      mimeType: 'image/png',
      ownerId: 'gst_abc123',
      ownerEmail: 'guest_gst_abc123@guest.omni.local',
      ownerClass: 'guest',
      tenantId: 'guest_sandbox',
      fileName: 'sample.png',
      source: 'uploaded',
    });

    // Guest owner can read
    const ownerRead = store.getOwnedMedia({
      mediaId: saved.attachment.id,
      requesterId: 'gst_abc123',
      requesterEmail: 'guest_gst_abc123@guest.omni.local',
      isGuest: true,
    });
    assert.equal(ownerRead.ok, true);

    // Cross-user access denied (403)
    const crossRead = store.getOwnedMedia({
      mediaId: saved.attachment.id,
      requesterId: 'usr_other',
      requesterEmail: 'other@example.com',
      isGuest: false,
    });
    assert.equal(crossRead.ok, false);
    if (!crossRead.ok) assert.equal(crossRead.status, 403);

    // Ownership transfer moves access from guest to registered user
    const moved = store.transferGuestMediaOwnership({
      guestId: 'gst_abc123',
      targetUserId: 'usr_registered_1',
      targetEmail: 'alice@example.com',
      targetTenantId: 'default',
      allowedMediaIds: new Set([saved.attachment.id]),
    });
    assert.equal(moved, 1);

    const postTransferUserRead = store.getOwnedMedia({
      mediaId: saved.attachment.id,
      requesterId: 'usr_registered_1',
      requesterEmail: 'alice@example.com',
      isGuest: false,
    });
    assert.equal(postTransferUserRead.ok, true);

    // Old guest session no longer owns transferred asset
    const postTransferGuestRead = store.getOwnedMedia({
      mediaId: saved.attachment.id,
      requesterId: 'gst_abc123',
      requesterEmail: 'guest_gst_abc123@guest.omni.local',
      isGuest: true,
    });
    assert.equal(postTransferGuestRead.ok, false);

    // Purge cleans up remaining guest assets on fresh start
    const ephemeral = store.saveMediaBuffer({
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>', 'utf8'),
      mimeType: 'image/svg+xml',
      ownerId: 'gst_purge_me',
      ownerEmail: 'guest_gst_purge_me@guest.omni.local',
      ownerClass: 'guest',
      tenantId: 'guest_sandbox',
      source: 'generated',
    });
    assert.equal(store.purgeGuestMedia('gst_purge_me'), 1);
    const afterPurge = store.getOwnedMedia({
      mediaId: ephemeral.attachment.id,
      requesterId: 'gst_purge_me',
      requesterEmail: 'guest_gst_purge_me@guest.omni.local',
      isGuest: true,
    });
    assert.equal(afterPurge.ok, false);
    if (!afterPurge.ok) assert.equal(afterPurge.status, 404);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('free-model SVG generator helpers sanitize unsafe markup, enforce Standard/HD/UHD aspect ratio scaling, and embed safe source photos', () => {
  assert.equal(validateImageQuality('uhd'), 'uhd');
  assert.equal(validateImageQuality('hd'), 'hd');
  assert.equal(validateImageQuality('standard'), 'standard');
  assert.equal(validateImageQuality('invalid'), 'standard');

  assert.deepEqual(getFreeImageModelCandidates('standard'), [
    FREE_IMAGE_MODEL_STANDARD,
    FREE_IMAGE_MODEL_HD,
  ]);
  assert.deepEqual(getFreeImageModelCandidates('hd'), [
    FREE_IMAGE_MODEL_HD,
    FREE_IMAGE_MODEL_STANDARD,
  ]);
  assert.deepEqual(getFreeImageModelCandidates('uhd'), [
    FREE_IMAGE_MODEL_HD,
    FREE_IMAGE_MODEL_STANDARD,
  ]);

  assert.deepEqual(getDimensionsForAspectRatio('16:9', 'standard'), { width: 1280, height: 720 });
  assert.deepEqual(getDimensionsForAspectRatio('16:9', 'hd'), { width: 1920, height: 1080 });
  const dims = getDimensionsForAspectRatio('16:9', 'uhd');
  assert.deepEqual(dims, { width: 3840, height: 2160 });
  assert.deepEqual(getDimensionsForAspectRatio('1:1', 'uhd'), { width: 2560, height: 2560 });

  const maliciousOutput = [
    '```svg',
    '<svg viewBox="0 0 10 10" width="100%" height="100%" onload="alert(1)">',
    '<script>alert("xss")</script>',
    '<foreignObject><div>evil</div></foreignObject>',
    '<defs><linearGradient id="g"><stop offset="0%" stop-color="#2563eb"/></linearGradient></defs>',
    '<image href="{{SOURCE_IMAGE}}" x="0" y="0" width="3840" height="2160" />',
    '<image href="https://evil.example/track.png" width="10" height="10" />',
    '<a href="javascript:alert(1)"><circle cx="1920" cy="1080" r="320" fill="url(#g)" onclick="steal()" /></a>',
    '</svg>',
    '```',
  ].join('\n');

  const safeDataUri = `data:image/png;base64,${VALID_PNG_BUF.toString('base64')}`;
  const cleaned = extractAndSanitizeSvg(maliciousOutput, dims, safeDataUri);
  assert.ok(cleaned);
  assert.ok(cleaned.svg.includes('viewBox="0 0 3840 2160"'));
  assert.ok(cleaned.svg.includes('width="3840" height="2160"'));
  assert.ok(!cleaned.svg.includes('<script'));
  assert.ok(!cleaned.svg.includes('<foreignObject'));
  assert.ok(!cleaned.svg.includes('onload='));
  assert.ok(!cleaned.svg.includes('onclick='));
  assert.ok(!cleaned.svg.includes('javascript:'));
  assert.ok(!cleaned.svg.includes('https://evil.example'));
  assert.ok(cleaned.svg.includes(safeDataUri));

  // Verify edit scaling preserves source SVG coordinate viewBox while upgrading width/height to 4K UHD
  const editedScaled = extractAndSanitizeSvg(
    '<svg viewBox="0 0 1280 720" width="1280" height="720"><rect width="1280" height="720" fill="#111"/></svg>',
    dims,
    undefined,
    { preserveExistingViewBox: true }
  );
  assert.ok(editedScaled);
  assert.ok(editedScaled.svg.includes('viewBox="0 0 1280 720"'));
  assert.ok(editedScaled.svg.includes('width="3840" height="2160"'));
});

test('classifyImageGenerationError reports free-tier errors cleanly without paid-key gating', () => {
  const keyErr = classifyImageGenerationError(
    new Error('GEMINI_API_KEY is not configured.')
  );
  assert.equal(keyErr.status, 503);
  assert.ok(keyErr.message.includes('Settings > Secrets'));

  const quotaErr = classifyImageGenerationError(
    new Error('429 RESOURCE_EXHAUSTED quota limit exceeded')
  );
  assert.equal(quotaErr.status, 429);

  const safetyErr = classifyImageGenerationError(
    new Error('Response blocked by safety policy')
  );
  assert.equal(safetyErr.status, 400);
});
