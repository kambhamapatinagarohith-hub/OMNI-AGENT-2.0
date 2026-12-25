import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
  validateGeneratedDocumentBuffer,
} from '../universalDocumentEngine.ts';
import { UNIVERSAL_DOCUMENT_FORMATS } from '../documentEngineShared.ts';
import { ConfinedMediaStore } from '../imageService.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { CreationsManager } from '../creationsManager.ts';
import { sanitizeSessionAssetUrls, type ChatSession } from '../sessions.ts';

function makeMinimalPngBuffer(): Buffer {
  // Valid 1x1 transparent PNG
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

test('Lifecycle: all 13 document formats + generated/edited/uploaded images persist across store restarts, date jumps, and re-login owner ID changes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-perm-lifecycle-'));
  try {
    const docsDir = path.join(tmpDir, 'docs');
    const mediaDir = path.join(tmpDir, 'media');
    const wsDir = path.join(tmpDir, 'ws');

    const docStore = new ConfinedDocumentStore(docsDir);
    const mediaStore = new ConfinedMediaStore(mediaDir);
    const wsStore = new ServerWorkspaceStore(wsDir);
    const manager = new CreationsManager({ documentStore: docStore, mediaStore, workspaceStore: wsStore });

    const owner = {
      ownerId: 'usr_session_1',
      ownerEmail: 'Architect@Example.COM',
      ownerClass: 'registered' as const,
      tenantId: 'tenant_1',
    };

    const createdDocIds: string[] = [];
    for (const fmt of UNIVERSAL_DOCUMENT_FORMATS) {
      const spec = normalizeStructuredDocumentSpec(
        {
          title: `Lifecycle Spec ${fmt.toUpperCase()}`,
          summary: `Permanent test record in ${fmt}`,
          markdownContent: `## Section 1\n\nValidated format: **${fmt}**.\n`,
        },
        `Lifecycle Spec ${fmt.toUpperCase()}`,
        'report'
      );
      const buffer = renderStructuredDocumentToBuffer(spec, fmt);
      const qa = validateGeneratedDocumentBuffer(fmt, buffer, `lifecycle.${fmt}`);
      const rec = docStore.saveDocument({
        spec,
        format: fmt,
        buffer,
        verified: qa.verified,
        verificationSummary: qa.summary,
        owner,
        conversationId: 'conv_life_1',
        sourceStudio: 'document_studio',
        idempotencyKey: `life_doc_${fmt}`,
      });
      assert.equal(rec.saveStatus, 'saved', `Format ${fmt} must auto-save as saved`);
      assert.ok(rec.storageReference?.startsWith('vault://documents/'));
      assert.ok(!/^\d{4}-\d{2}-\d{2}/.test(rec.id), 'ID must never be date-based');
      createdDocIds.push(rec.id);
    }
    assert.equal(UNIVERSAL_DOCUMENT_FORMATS.length, 13);

    const imgGenerated = mediaStore.saveMediaBuffer({
      buffer: makeMinimalPngBuffer(),
      mimeType: 'image/png',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Generated Raster',
      source: 'generated',
      sourceStudio: 'image_studio',
      conversationId: 'conv_life_1',
      idempotencyKey: 'life_img_gen',
    });
    const imgEdited = mediaStore.saveMediaBuffer({
      buffer: makeMinimalSvgBuffer('Edited'),
      mimeType: 'image/svg+xml',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Edited Vector',
      source: 'edited',
      sourceStudio: 'image_studio',
      revisedFromId: imgGenerated.attachment.id,
      conversationId: 'conv_life_1',
      idempotencyKey: 'life_img_edit',
    });
    const imgUploaded = mediaStore.saveMediaBuffer({
      buffer: makeMinimalPngBuffer(),
      mimeType: 'image/png',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Uploaded Asset',
      source: 'uploaded',
      sourceStudio: 'image_studio',
      conversationId: 'conv_life_1',
      idempotencyKey: 'life_img_up',
    });

    // Simulate full store restart + different internal ownerId on re-login (same normalized email)
    const restartedDocs = new ConfinedDocumentStore(docsDir);
    const restartedMedia = new ConfinedMediaStore(mediaDir);
    const restartedWs = new ServerWorkspaceStore(wsDir);
    const restartedManager = new CreationsManager({
      documentStore: restartedDocs,
      mediaStore: restartedMedia,
      workspaceStore: restartedWs,
    });

    const reloggedUser = {
      requesterId: 'usr_relogged_new_uid',
      requesterEmail: 'architect@example.com',
      isGuest: false,
    };

    // Simulate date jumps (+1 year and +5 years)
    const plusOneYear = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const plusFiveYears = Date.now() + 5 * 365 * 24 * 60 * 60 * 1000;

    for (const nowMs of [plusOneYear, plusFiveYears]) {
      const listAll = restartedManager.listUnifiedCreations(reloggedUser, {
        category: 'all',
        dateFilter: 'all',
        nowMs,
      });
      assert.equal(listAll.counts.documents, 13);
      assert.equal(listAll.counts.images, 3);
      assert.equal(listAll.counts.all, 16);
      assert.equal(listAll.counts.recent, 0, 'Recent filter uses metadata only without expiring records');

      const docsOnly = restartedManager.listUnifiedCreations(reloggedUser, {
        category: 'documents',
        nowMs,
      });
      assert.equal(docsOnly.creations.length, 13);

      const imgsOnly = restartedManager.listUnifiedCreations(reloggedUser, {
        category: 'images',
        nowMs,
      });
      assert.equal(imgsOnly.creations.length, 3);
    }

    // Confirm every single document and image binary reads back cleanly after re-login + restart
    for (const docId of createdDocIds) {
      const read = restartedDocs.getOwnedDocument({ docId, ...reloggedUser });
      assert.equal(read.ok, true);
      if (read.ok) assert.ok(read.buffer.byteLength > 0);
    }
    for (const imgId of [imgGenerated.attachment.id, imgEdited.attachment.id, imgUploaded.attachment.id]) {
      const read = restartedMedia.getOwnedMedia({ mediaId: imgId, ...reloggedUser });
      assert.equal(read.ok, true);
      if (read.ok) assert.ok(read.buffer.byteLength > 0);
    }

    // Duplicate prevention across re-login using normalized email idempotency
    const dupDoc = restartedDocs.saveDocument({
      spec: normalizeStructuredDocumentSpec({ title: 'Dup PDF' }, 'Dup PDF', 'report'),
      format: 'pdf',
      buffer: renderStructuredDocumentToBuffer(
        normalizeStructuredDocumentSpec({ title: 'Dup PDF' }, 'Dup PDF', 'report'),
        'pdf'
      ),
      verified: true,
      verificationSummary: 'Valid PDF',
      owner: {
        ownerId: reloggedUser.requesterId,
        ownerEmail: reloggedUser.requesterEmail,
        ownerClass: 'registered',
        tenantId: owner.tenantId,
      },
      idempotencyKey: 'life_doc_pdf',
    });
    assert.equal(dupDoc.id, createdDocIds[UNIVERSAL_DOCUMENT_FORMATS.indexOf('pdf')]);

    // Verify original manager also still sees 16 total (no duplicates)
    assert.equal(
      restartedManager.listUnifiedCreations(reloggedUser, { category: 'all' }).counts.all,
      16
    );
    void manager;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Scale & No Truncation: >250 documents and >250 images are all persisted and returned accurately', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-perm-scale-'));
  try {
    const docsDir = path.join(tmpDir, 'docs');
    const mediaDir = path.join(tmpDir, 'media');
    const wsDir = path.join(tmpDir, 'ws');

    const docStore = new ConfinedDocumentStore(docsDir);
    const mediaStore = new ConfinedMediaStore(mediaDir);
    const wsStore = new ServerWorkspaceStore(wsDir);

    const owner = {
      ownerId: 'usr_scale',
      ownerEmail: 'scale@example.com',
      ownerClass: 'registered' as const,
      tenantId: 'tenant_scale',
    };
    const user = { requesterId: owner.ownerId, requesterEmail: owner.ownerEmail, isGuest: false };

    const txtSpec = normalizeStructuredDocumentSpec(
      { title: 'Bulk Doc', markdownContent: 'Persistent content.' },
      'Bulk Doc',
      'general'
    );
    const txtBuf = Buffer.from('Persistent bulk text content.\n', 'utf8');
    const pngBuf = makeMinimalPngBuffer();

    for (let i = 0; i < 255; i++) {
      docStore.saveDocument({
        spec: { ...txtSpec, title: `Bulk Doc ${i}` },
        format: 'txt',
        buffer: txtBuf,
        verified: true,
        verificationSummary: 'Valid TXT',
        owner,
        sourceStudio: 'document_studio',
      });
      mediaStore.saveMediaBuffer({
        buffer: pngBuf,
        mimeType: 'image/png',
        ownerId: owner.ownerId,
        ownerEmail: owner.ownerEmail,
        ownerClass: 'registered',
        tenantId: owner.tenantId,
        title: `Bulk Image ${i}`,
        source: 'generated',
        sourceStudio: 'image_studio',
      });
    }

    const restartedManager = new CreationsManager({
      documentStore: new ConfinedDocumentStore(docsDir),
      mediaStore: new ConfinedMediaStore(mediaDir),
      workspaceStore: wsStore,
    });
    const res = restartedManager.listUnifiedCreations(user, { category: 'all' });
    assert.equal(res.counts.documents, 255);
    assert.equal(res.counts.images, 255);
    assert.equal(res.counts.all, 510);
    assert.equal(res.creations.length, 510, 'Must never silently truncate at 200 or 300');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Integrity, Recovery & Honest Failure Reporting: recovers from .bak index and .spec.json, never fakes recovery when file is missing', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-perm-integrity-'));
  try {
    const docsDir = path.join(tmpDir, 'docs');
    const mediaDir = path.join(tmpDir, 'media');
    const wsDir = path.join(tmpDir, 'ws');

    const docStore = new ConfinedDocumentStore(docsDir);
    const mediaStore = new ConfinedMediaStore(mediaDir);
    const wsStore = new ServerWorkspaceStore(wsDir);

    const owner = {
      ownerId: 'usr_rec',
      ownerEmail: 'rec@example.com',
      ownerClass: 'registered' as const,
      tenantId: 'tenant_rec',
    };
    const user = { requesterId: owner.ownerId, requesterEmail: owner.ownerEmail, isGuest: false };

    const specA = normalizeStructuredDocumentSpec(
      { title: 'Recoverable Report', markdownContent: '## Summary\n\nStill in spec JSON.' },
      'Recoverable Report',
      'report'
    );
    const docA = docStore.saveDocument({
      spec: specA,
      format: 'pdf',
      buffer: renderStructuredDocumentToBuffer(specA, 'pdf'),
      verified: true,
      verificationSummary: 'Valid PDF',
      owner,
      idempotencyKey: 'rec_pdf_a',
    });

    const specB = normalizeStructuredDocumentSpec(
      { title: 'Unrecoverable Report', markdownContent: '## Lost\n\nNo backup.' },
      'Unrecoverable Report',
      'report'
    );
    const docB = docStore.saveDocument({
      spec: specB,
      format: 'pdf',
      buffer: renderStructuredDocumentToBuffer(specB, 'pdf'),
      verified: true,
      verificationSummary: 'Valid PDF',
      owner,
      idempotencyKey: 'rec_pdf_b',
    });

    // Save a third image so docs-index.json.bak is definitely written with at least docA
    const imgC = mediaStore.saveMediaBuffer({
      buffer: makeMinimalPngBuffer(),
      mimeType: 'image/png',
      ownerId: owner.ownerId,
      ownerEmail: owner.ownerEmail,
      ownerClass: 'registered',
      tenantId: owner.tenantId,
      title: 'Missing Binary Image',
      source: 'generated',
    });

    // 1. Corrupt primary docs-index.json and verify .bak recovery preserves docA AND keeps .bak valid JSON
    const docsIdxPath = path.join(docStore.docsRootDir, 'docs-index.json');
    const docsBakPath = path.join(docStore.docsRootDir, 'docs-index.json.bak');
    assert.ok(fs.existsSync(docsBakPath), 'Atomic .bak backup should exist after second save');
    fs.writeFileSync(docsIdxPath, '{corrupted json', 'utf8');
    const recoveredFromBak = new ConfinedDocumentStore(docsDir);
    assert.ok(
      recoveredFromBak.listOwnerDocuments({ ...user }).some((d) => d.id === docA.id),
      'Must recover index entries from .bak when primary index is corrupted'
    );
    const bakAfterRecovery = JSON.parse(fs.readFileSync(docsBakPath, 'utf8')) as unknown;
    assert.ok(Array.isArray(bakAfterRecovery) && bakAfterRecovery.length >= 1, '.bak must never be overwritten by corrupted primary JSON');

    // Re-add docB cleanly onto recoveredFromBak (since primary index was restored from .bak with docA only)
    const cleanIdx = JSON.parse(fs.readFileSync(docsIdxPath, 'utf8')) as Array<{
      id: string;
      relativeFilePath: string;
      relativeSpecPath: string;
    }>;
    if (!cleanIdx.some((d) => d.id === docB.id)) {
      recoveredFromBak.saveDocument({
        spec: specB,
        format: 'pdf',
        buffer: renderStructuredDocumentToBuffer(specB, 'pdf'),
        verified: true,
        verificationSummary: 'Valid PDF',
        owner,
        idempotencyKey: 'rec_pdf_b',
      });
    }

    const freshDocStore = new ConfinedDocumentStore(docsDir);
    const allIdx = JSON.parse(
      fs.readFileSync(path.join(freshDocStore.docsRootDir, 'docs-index.json'), 'utf8')
    ) as Array<{ id: string; relativeFilePath: string; relativeSpecPath: string }>;
    const entryA = allIdx.find((d) => d.id === docA.id)!;
    // Remove ONLY the binary of docA (keep .spec.json) -> MUST recover under same ID
    fs.unlinkSync(path.join(freshDocStore.docsRootDir, entryA.relativeFilePath));

    // Remove BOTH binary and spec of docB -> MUST honestly report missing_file / 422
    const entryB = allIdx.find((d) => d.id !== docA.id)!;
    fs.unlinkSync(path.join(freshDocStore.docsRootDir, entryB.relativeFilePath));
    fs.unlinkSync(path.join(freshDocStore.docsRootDir, entryB.relativeSpecPath));

    // Remove binary of imgC -> MUST honestly report missing_file / 422
    const mediaIdx = JSON.parse(
      fs.readFileSync(path.join(mediaStore.mediaRootDir, 'media-index.json'), 'utf8')
    ) as Array<{ id: string; relativePath: string }>;
    const entryC = mediaIdx.find((m) => m.id === imgC.attachment.id)!;
    fs.unlinkSync(path.join(mediaStore.mediaRootDir, entryC.relativePath));

    const manager = new CreationsManager({
      documentStore: freshDocStore,
      mediaStore: new ConfinedMediaStore(mediaDir),
      workspaceStore: wsStore,
    });

    const report = manager.auditAndRepairIntegrity(user);
    assert.equal(report.documentsRecovered, 1, 'docA must recover from its stored .spec.json');
    assert.equal(report.documentsMissing, 1, 'docB must be honestly reported missing');
    assert.equal(report.imagesMissing, 1, 'imgC must be honestly reported missing');
    assert.ok(fs.existsSync(path.join(freshDocStore.docsRootDir, entryA.relativeFilePath)));

    const checkUnrecoverableDoc = manager.verifyAndPersistCreation({
      requester: user,
      owner,
      kind: 'document',
      assetId: entryB.id,
    });
    assert.equal(checkUnrecoverableDoc.ok, false);
    if (!checkUnrecoverableDoc.ok) assert.equal(checkUnrecoverableDoc.status, 422);

    const checkUnrecoverableImg = manager.verifyAndPersistCreation({
      requester: user,
      owner,
      kind: 'image',
      assetId: imgC.attachment.id,
    });
    assert.equal(checkUnrecoverableImg.ok, false);
    if (!checkUnrecoverableImg.ok) assert.equal(checkUnrecoverableImg.status, 422);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Chat History Sanitization: replaces accidental blob: URLs with persistent server artifact endpoints', () => {
  const session: ChatSession = {
    id: 'chat_blob_test',
    title: 'Blob cleanup',
    pinned: false,
    projectId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    messages: [
      {
        id: 'm1',
        role: 'assistant',
        text: 'Generated assets',
        createdAt: '2026-01-01T00:00:00.000Z',
        generatedDocuments: [
          {
            id: 'doc_abc123',
            title: 'Report',
            subtitle: '',
            fileName: 'report.pdf',
            format: 'pdf',
            mimeType: 'application/pdf',
            category: 'report',
            sizeBytes: 1200,
            verified: true,
            verificationSummary: 'OK',
            downloadUrl: 'blob:http://localhost:3000/temp-uuid',
            previewUrl: 'blob:http://localhost:3000/temp-uuid-prev',
            version: 1,
            summary: 'Summary',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        images: [
          {
            id: 'med_xyz789',
            url: 'blob:http://localhost:3000/temp-img',
            mimeType: 'image/png',
            source: 'generated',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    ],
  };

  const sanitized = sanitizeSessionAssetUrls(session);
  const doc = sanitized.messages[0]!.generatedDocuments![0]!;
  const img = sanitized.messages[0]!.images![0]!;
  assert.equal(doc.downloadUrl, '/api/documents/doc_abc123/download');
  assert.equal(doc.previewUrl, '/api/documents/doc_abc123/preview');
  assert.equal(doc.storageReference, 'vault://documents/doc_abc123');
  assert.equal(img.url, '/api/media/med_xyz789');
  assert.equal(img.storageReference, 'vault://media/med_xyz789');
});
