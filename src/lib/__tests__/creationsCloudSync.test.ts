import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeCreationSyncDiff,
  MAX_CLOUD_BINARY_BYTES,
  partitionPayloadIntoChunks,
  reassemblePayloadChunks,
  shouldSkipCloudMirror,
} from '../creationsCloudSyncShared.ts';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
  validateGeneratedDocumentBuffer,
} from '../universalDocumentEngine.ts';
import { ConfinedMediaStore } from '../imageService.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { CreationsManager } from '../creationsManager.ts';

function makeMinimalPngBuffer(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
}

function makeMinimalSvgBuffer(label: string): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="#0f172a"/><text x="12" y="44" fill="#38bdf8">${label}</text></svg>`,
    'utf8'
  );
}

test('partitionPayloadIntoChunks and reassemblePayloadChunks round-trip accurately including out-of-order chunks', () => {
  const original = 'A'.repeat(1500) + 'B'.repeat(1500) + 'C'.repeat(777);
  const parts = partitionPayloadIntoChunks(original, 1024);
  assert.equal(parts.length, 4);

  const shuffled = [
    { chunkType: 'binary' as const, chunkIndex: 2, data: parts[2] },
    { chunkType: 'binary' as const, chunkIndex: 0, data: parts[0] },
    { chunkType: 'spec' as const, chunkIndex: 0, data: '{"title":"Spec"}' },
    { chunkType: 'binary' as const, chunkIndex: 3, data: parts[3] },
    { chunkType: 'binary' as const, chunkIndex: 1, data: parts[1] },
  ];

  assert.equal(reassemblePayloadChunks(shuffled, 'binary'), original);
  assert.equal(reassemblePayloadChunks(shuffled, 'spec'), '{"title":"Spec"}');

  // Missing chunk index must fail cleanly with null (never silently truncate)
  const missingMiddle = shuffled.filter((c) => !(c.chunkType === 'binary' && c.chunkIndex === 1));
  assert.equal(reassemblePayloadChunks(missingMiddle, 'binary'), null);
});

test('shouldSkipCloudMirror enforces positive and max binary bounds', () => {
  assert.equal(shouldSkipCloudMirror(0), true);
  assert.equal(shouldSkipCloudMirror(-12), true);
  assert.equal(shouldSkipCloudMirror(Number.NaN), true);
  assert.equal(shouldSkipCloudMirror(1024), false);
  assert.equal(shouldSkipCloudMirror(MAX_CLOUD_BINARY_BYTES), false);
  assert.equal(shouldSkipCloudMirror(MAX_CLOUD_BINARY_BYTES + 1), true);
});

test('computeCreationSyncDiff detects wiped containers, failed local files, new uploads, and newer updates', () => {
  const cloud = [
    {
      id: 'doc_cloud_missing',
      kind: 'document' as const,
      checksumSha256: 'a'.repeat(64),
      chunkCount: 2,
      updatedAtIso: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'img_local_failed',
      kind: 'image' as const,
      checksumSha256: 'b'.repeat(64),
      chunkCount: 1,
      updatedAtIso: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'doc_synced',
      kind: 'document' as const,
      checksumSha256: 'c'.repeat(64),
      chunkCount: 1,
      updatedAtIso: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'doc_local_newer',
      kind: 'document' as const,
      checksumSha256: 'd'.repeat(64),
      chunkCount: 1,
      updatedAtIso: '2026-01-10T00:00:00.000Z',
    },
  ];

  const local = [
    {
      id: 'img_local_failed',
      kind: 'image' as const,
      saveStatus: 'failed' as const,
      sizeBytes: 1200,
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'doc_synced',
      kind: 'document' as const,
      saveStatus: 'saved' as const,
      sizeBytes: 1200,
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'doc_local_newer',
      kind: 'document' as const,
      saveStatus: 'saved' as const,
      sizeBytes: 1200,
      updatedAt: '2026-01-10T00:05:00.000Z',
    },
    {
      id: 'doc_local_only',
      kind: 'document' as const,
      saveStatus: 'saved' as const,
      sizeBytes: 2400,
      updatedAt: '2026-01-10T00:02:00.000Z',
    },
    {
      id: 'doc_too_large',
      kind: 'document' as const,
      saveStatus: 'saved' as const,
      sizeBytes: MAX_CLOUD_BINARY_BYTES + 500,
      updatedAt: '2026-01-10T00:02:00.000Z',
    },
  ];

  const diff = computeCreationSyncDiff(local, cloud);
  assert.deepEqual(
    diff.toRestore.map((c) => c.id),
    ['doc_cloud_missing', 'img_local_failed']
  );
  assert.deepEqual(
    diff.toUpload.map((c) => c.id),
    ['doc_local_newer', 'doc_local_only']
  );
  assert.equal(diff.alreadySynced, 2);
});

test('Full Container Wipe E2E: PDF, DOCX, PNG, and SVG survive complete disk wipe via chunked cloud backup & restore', () => {
  const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-wipe-src-'));
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-wipe-dst-'));
  try {
    const owner = {
      ownerId: 'usr_google_verified_1',
      ownerEmail: 'creator@example.com',
      ownerClass: 'registered' as const,
      tenantId: 'tenant_cloud',
    };
    const requester = {
      requesterId: owner.ownerId,
      requesterEmail: owner.ownerEmail,
      isGuest: false,
    };

    const docStore1 = new ConfinedDocumentStore(path.join(tmp1, 'docs'));
    const mediaStore1 = new ConfinedMediaStore(path.join(tmp1, 'media'));
    const wsStore1 = new ServerWorkspaceStore(path.join(tmp1, 'ws'));
    const manager1 = new CreationsManager({
      documentStore: docStore1,
      mediaStore: mediaStore1,
      workspaceStore: wsStore1,
    });

    const pdfSpec = normalizeStructuredDocumentSpec(
      {
        title: 'Cloud Wipe Proof PDF',
        summary: 'Must survive full container wipe.',
        markdownContent: '## Integrity\n\nRestored intact from chunked cloud storage.\n',
      },
      'Cloud Wipe Proof PDF',
      'report'
    );
    const pdfBuf = renderStructuredDocumentToBuffer(pdfSpec, 'pdf');
    const pdfQa = validateGeneratedDocumentBuffer('pdf', pdfBuf, 'cloud-wipe.pdf');
    const pdfRec = docStore1.saveDocument({
      spec: pdfSpec,
      format: 'pdf',
      buffer: pdfBuf,
      verified: pdfQa.verified,
      verificationSummary: pdfQa.summary,
      owner,
      conversationId: 'conv_cloud_1',
      sourceStudio: 'document_studio',
      idempotencyKey: 'cloud_wipe_pdf',
    });

    const docxSpec = normalizeStructuredDocumentSpec(
      {
        title: 'Cloud Wipe Proof DOCX',
        summary: 'Word document backup verification.',
        markdownContent: '## Executive Brief\n\nZero data loss across fresh redeploy.\n',
      },
      'Cloud Wipe Proof DOCX',
      'report'
    );
    const docxBuf = renderStructuredDocumentToBuffer(docxSpec, 'docx');
    const docxQa = validateGeneratedDocumentBuffer('docx', docxBuf, 'cloud-wipe.docx');
    const docxRec = docStore1.saveDocument({
      spec: docxSpec,
      format: 'docx',
      buffer: docxBuf,
      verified: docxQa.verified,
      verificationSummary: docxQa.summary,
      owner,
      conversationId: 'conv_cloud_1',
      sourceStudio: 'document_studio',
      idempotencyKey: 'cloud_wipe_docx',
    });

    const pngSaved = mediaStore1.saveMediaBuffer({
      buffer: makeMinimalPngBuffer(),
      mimeType: 'image/png',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Cloud Wipe Proof PNG',
      source: 'generated',
      sourceStudio: 'image_studio',
      conversationId: 'conv_cloud_1',
      idempotencyKey: 'cloud_wipe_png',
    });

    const svgSaved = mediaStore1.saveMediaBuffer({
      buffer: makeMinimalSvgBuffer('Cloud Proof'),
      mimeType: 'image/svg+xml',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Cloud Wipe Proof SVG',
      source: 'edited',
      sourceStudio: 'image_studio',
      conversationId: 'conv_cloud_1',
      idempotencyKey: 'cloud_wipe_svg',
    });

    // Export all 4 into simulated Firestore chunk storage
    const cloudRecords: Array<{
      kind: 'document' | 'image';
      id: string;
      title: string;
      fileName: string;
      format: string;
      mimeType: string;
      category?: string;
      sourceStudio: 'ai_chat' | 'document_studio' | 'image_studio';
      source?: 'generated' | 'uploaded' | 'edited';
      version: number;
      versionId: string;
      storageReference: string;
      conversationId?: string;
      idempotencyKey?: string;
      sourcePrompt?: string;
      summary?: string;
      checksumSha256: string;
      createdAt: string;
      updatedAt: string;
      originalBuffer: Buffer;
      chunks: Array<{ chunkType: 'binary' | 'spec'; chunkIndex: number; data: string }>;
    }> = [];

    const targets: Array<{ kind: 'document' | 'image'; id: string; originalBuffer: Buffer }> = [
      { kind: 'document', id: pdfRec.id, originalBuffer: pdfBuf },
      { kind: 'document', id: docxRec.id, originalBuffer: docxBuf },
      { kind: 'image', id: pngSaved.attachment.id, originalBuffer: makeMinimalPngBuffer() },
      { kind: 'image', id: svgSaved.attachment.id, originalBuffer: makeMinimalSvgBuffer('Cloud Proof') },
    ];

    for (const target of targets) {
      const exported = manager1.exportCreationCloudBundle({
        requester,
        kind: target.kind,
        id: target.id,
      });
      assert.equal(exported.ok, true, `Export failed for ${target.kind}:${target.id}`);
      if (!exported.ok) continue;

      const binParts = partitionPayloadIntoChunks(exported.bundle.binaryBase64, 1024);
      const specParts = exported.bundle.specJson
        ? partitionPayloadIntoChunks(exported.bundle.specJson, 1024)
        : [];
      const chunks = [
        ...binParts.map((data, chunkIndex) => ({ chunkType: 'binary' as const, chunkIndex, data })),
        ...specParts.map((data, chunkIndex) => ({ chunkType: 'spec' as const, chunkIndex, data })),
      ];
      cloudRecords.push({
        kind: exported.bundle.kind,
        id: exported.bundle.id,
        title: exported.bundle.title,
        fileName: exported.bundle.fileName,
        format: exported.bundle.format,
        mimeType: exported.bundle.mimeType,
        category: exported.bundle.category,
        sourceStudio: exported.bundle.sourceStudio,
        source: exported.bundle.source,
        version: exported.bundle.version,
        versionId: exported.bundle.versionId,
        storageReference: exported.bundle.storageReference,
        conversationId: exported.bundle.conversationId,
        idempotencyKey: exported.bundle.idempotencyKey,
        sourcePrompt: exported.bundle.sourcePrompt,
        summary: exported.bundle.summary,
        checksumSha256: exported.bundle.checksumSha256,
        createdAt: exported.bundle.createdAt,
        updatedAt: exported.bundle.updatedAt,
        originalBuffer: target.originalBuffer,
        chunks,
      });
    }

    // Simulate FULL container wipe: brand-new empty storage directories & fresh store instances
    fs.rmSync(tmp1, { recursive: true, force: true });

    const docStore2 = new ConfinedDocumentStore(path.join(tmp2, 'docs'));
    const mediaStore2 = new ConfinedMediaStore(path.join(tmp2, 'media'));
    const wsStore2 = new ServerWorkspaceStore(path.join(tmp2, 'ws'));
    const manager2 = new CreationsManager({
      documentStore: docStore2,
      mediaStore: mediaStore2,
      workspaceStore: wsStore2,
    });

    assert.equal(manager2.listUnifiedCreations(requester, { category: 'all' }).creations.length, 0);

    // Tampered checksum MUST be rejected with 422
    const tampered = cloudRecords[0];
    const tamperedBin = reassemblePayloadChunks(tampered.chunks, 'binary');
    assert.ok(tamperedBin);
    const badRestore = manager2.restoreCreationFromCloud({
      owner,
      payload: {
        kind: tampered.kind,
        id: tampered.id,
        title: tampered.title,
        fileName: tampered.fileName,
        format: tampered.format,
        mimeType: tampered.mimeType,
        category: tampered.category,
        sourceStudio: tampered.sourceStudio,
        version: tampered.version,
        versionId: tampered.versionId,
        checksumSha256: '0'.repeat(64),
        binaryBase64: tamperedBin,
        createdAt: tampered.createdAt,
        updatedAt: tampered.updatedAt,
      },
    });
    assert.equal(badRestore.ok, false);
    if (!badRestore.ok) assert.equal(badRestore.status, 422);

    // Valid restore for all 4 items
    for (const item of cloudRecords) {
      const binaryBase64 = reassemblePayloadChunks(item.chunks, 'binary');
      assert.ok(binaryBase64);
      const specJson = reassemblePayloadChunks(item.chunks, 'spec') ?? undefined;
      const payload = {
        kind: item.kind,
        id: item.id,
        title: item.title,
        fileName: item.fileName,
        format: item.format,
        mimeType: item.mimeType,
        category: item.category,
        sourceStudio: item.sourceStudio,
        source: item.source,
        version: item.version,
        versionId: item.versionId,
        storageReference: item.storageReference,
        conversationId: item.conversationId,
        idempotencyKey: item.idempotencyKey,
        sourcePrompt: item.sourcePrompt,
        summary: item.summary,
        checksumSha256: item.checksumSha256,
        binaryBase64,
        specJson,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      };
      const first = manager2.restoreCreationFromCloud({ owner, payload });
      assert.equal(first.ok, true, `Restore failed for ${item.kind}:${item.id}`);
      if (!first.ok) continue;
      assert.equal(first.restored, true);
      assert.equal(first.creation.id, item.id);
      assert.equal(first.creation.createdAt, item.createdAt);
      assert.equal(first.creation.saveStatus, 'saved');

      // Second restore is idempotent
      const second = manager2.restoreCreationFromCloud({ owner, payload });
      assert.equal(second.ok, true);
      if (second.ok) {
        assert.equal(second.restored, false);
        assert.equal(second.creation.id, item.id);
      }

      // Verify exact binary bytes on disk in fresh container
      if (item.kind === 'document') {
        const fetched = docStore2.getOwnedDocument({
          docId: item.id,
          requesterId: owner.ownerId,
          requesterEmail: owner.ownerEmail,
          isGuest: false,
        });
        assert.equal(fetched.ok, true);
        if (fetched.ok) {
          assert.deepEqual(fetched.buffer, item.originalBuffer);
        }
      } else {
        const fetched = mediaStore2.getOwnedMedia({
          mediaId: item.id,
          requesterId: owner.ownerId,
          requesterEmail: owner.ownerEmail,
          isGuest: false,
        });
        assert.equal(fetched.ok, true);
        if (fetched.ok) {
          assert.ok(fetched.buffer.length > 0);
          if (item.format === 'png') {
            assert.deepEqual(fetched.buffer, item.originalBuffer);
          } else {
            assert.ok(fetched.buffer.toString('utf8').includes('Cloud Proof'));
          }
        }
      }
    }

    const listed = manager2.listUnifiedCreations(requester, { category: 'all' });
    assert.equal(listed.creations.length, 4);
    assert.equal(listed.counts.documents, 2);
    assert.equal(listed.counts.images, 2);
  } finally {
    fs.rmSync(tmp1, { recursive: true, force: true });
    fs.rmSync(tmp2, { recursive: true, force: true });
  }
});

test('firestore.rules includes hardened creations & payload_chunks rules under users and super_admins without wildcard open access', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.ok(!/allow\s+read\s*,\s*write\s*:\s*if\s+true\s*;/.test(rulesText));
  assert.ok(rulesText.includes('function isParentCreationOwned(uid, creationId)'));
  assert.ok(rulesText.includes('function isParentSuperAdminCreationOwned(uid, creationId)'));
  assert.ok(rulesText.includes('function isValidCreationRecord(data, pathUid, pathCreationId)'));
  assert.ok(rulesText.includes('function isValidCreationPayloadChunk(data, pathUid, pathCreationId, pathChunkId)'));
  assert.equal((rulesText.match(/match \/creations\/\{creationId\}/g) || []).length, 2);
  assert.equal((rulesText.match(/match \/payload_chunks\/\{chunkId\}/g) || []).length, 2);
});
