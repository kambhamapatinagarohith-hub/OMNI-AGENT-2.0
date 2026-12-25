import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
} from '../universalDocumentEngine.ts';
import { ConfinedMediaStore } from '../imageService.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { CreationsManager } from '../creationsManager.ts';
import {
  AssetPersistenceEngine,
  type AssetSyncStorageAdapter,
} from '../assetPersistenceQueue.ts';
import type { PersistCreationResult } from '../creationsShared.ts';

function createMemoryStorage(): AssetSyncStorageAdapter & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function makePdfBuffer(title: string, body: string) {
  const spec = normalizeStructuredDocumentSpec(
    {
      title,
      summary: `${title} summary`,
      markdownContent: `## ${title}\n\n${body}\n`,
    },
    title,
    'report'
  );
  return { spec, buffer: renderStructuredDocumentToBuffer(spec, 'pdf') };
}

function makeSvgBuffer(label: string) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><rect width="200" height="120" fill="#0b1533"/><text x="20" y="64" fill="#38bdf8">${label}</text></svg>`,
    'utf8'
  );
}

test('Tests 1-6: Automatic document & image persistence stores real files immediately without manual Save, survives studio switches, server/store restarts, and saves multiple sequential assets independently', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-autopres-1-6-'));
  try {
    const docsDir = path.join(tmpDir, 'docs');
    const mediaDir = path.join(tmpDir, 'media');
    const workspaceDir = path.join(tmpDir, 'workspace');

    const docStore = new ConfinedDocumentStore(docsDir);
    const mediaStore = new ConfinedMediaStore(mediaDir);

    const userA = {
      requesterId: 'usr_alpha',
      requesterEmail: 'alpha@example.com',
      isGuest: false,
    };
    const ownerA = {
      ownerId: userA.requesterId,
      ownerEmail: userA.requesterEmail,
      ownerClass: 'registered' as const,
      tenantId: userA.requesterId,
    };

    // Test 1 & Test 3 & Test 5: Generate multiple documents without manual Save
    const { spec: spec1, buffer: buf1 } = makePdfBuffer('Alpha Quarterly Report', 'Revenue grew 22% YoY.');
    const doc1 = docStore.saveDocument({
      spec: spec1,
      format: 'pdf',
      buffer: buf1,
      verified: true,
      verificationSummary: 'Valid PDF',
      owner: ownerA,
      sourceStudio: 'document_studio',
      sourcePrompt: 'Create Alpha Quarterly Report',
      idempotencyKey: 'doc_idem_1',
    });

    const { spec: spec2, buffer: buf2 } = makePdfBuffer('Alpha Security Brief', 'Zero critical CVEs.');
    const doc2 = docStore.saveDocument({
      spec: spec2,
      format: 'pdf',
      buffer: buf2,
      verified: true,
      verificationSummary: 'Valid PDF',
      owner: ownerA,
      sourceStudio: 'ai_chat',
      conversationId: 'conv_alpha_1',
      sourcePrompt: 'Create Alpha Security Brief',
      idempotencyKey: 'doc_idem_2',
    });

    // Test 2 & Test 6: Generate multiple images without manual Save
    const img1 = mediaStore.saveMediaBuffer({
      buffer: makeSvgBuffer('Banner 1'),
      mimeType: 'image/svg+xml',
      ownerId: userA.requesterId,
      ownerEmail: userA.requesterEmail,
      ownerClass: 'registered',
      tenantId: userA.requesterId,
      title: 'Architecture Diagram 1',
      prompt: 'Draw architecture diagram 1',
      aspectRatio: '16:9',
      quality: 'hd',
      source: 'generated',
      sourceStudio: 'image_studio',
      idempotencyKey: 'img_idem_1',
    });
    const img2 = mediaStore.saveMediaBuffer({
      buffer: makeSvgBuffer('Banner 2'),
      mimeType: 'image/svg+xml',
      ownerId: userA.requesterId,
      ownerEmail: userA.requesterEmail,
      ownerClass: 'registered',
      tenantId: userA.requesterId,
      title: 'Edited Architecture Diagram 2',
      prompt: 'Edit banner 2 with cyan glow',
      aspectRatio: '16:9',
      quality: 'uhd',
      source: 'edited',
      sourceStudio: 'image_studio',
      revisedFromId: img1.attachment.id,
      idempotencyKey: 'img_idem_2',
    });

    assert.equal(doc1.saveStatus, 'saved');
    assert.equal(doc2.saveStatus, 'saved');
    assert.equal(img1.attachment.saveStatus, 'saved');
    assert.equal(img2.attachment.saveStatus, 'saved');
    assert.equal(img2.attachment.version, 2);
    assert.equal(img2.attachment.versionId, 'v2');

    // Simulate Test 4 / Server Restart / Refresh by instantiating brand-new store instances from disk
    const restartedDocStore = new ConfinedDocumentStore(docsDir);
    const restartedMediaStore = new ConfinedMediaStore(mediaDir);
    const restartedWorkspaceStore = new ServerWorkspaceStore(workspaceDir);
    const restartedManager = new CreationsManager({
      documentStore: restartedDocStore,
      mediaStore: restartedMediaStore,
      workspaceStore: restartedWorkspaceStore,
    });

    const list = restartedManager.listUnifiedCreations(userA, {
      category: 'all',
      dateFilter: 'today',
    });
    assert.equal(list.counts.all, 4);
    assert.equal(list.counts.documents, 2);
    assert.equal(list.counts.images, 2);

    const listedDoc1 = list.creations.find((c) => c.id === doc1.id);
    const listedImg2 = list.creations.find((c) => c.id === img2.attachment.id);
    assert.equal(listedDoc1?.saveStatus, 'saved');
    assert.equal(listedDoc1?.sourceStudio, 'document_studio');
    assert.equal(listedDoc1?.assetType, 'DOCUMENT');
    assert.ok(listedDoc1?.storageReference.startsWith('vault://documents/'));
    assert.equal(listedImg2?.saveStatus, 'saved');
    assert.equal(listedImg2?.sourceStudio, 'image_studio');
    assert.equal(listedImg2?.assetType, 'IMAGE');
    assert.equal(listedImg2?.versionId, 'v2');

    // Verify both doc and image actual stored binary buffers can be reopened & previewed after restart
    const readDoc = restartedDocStore.getOwnedDocument({ docId: doc1.id, ...userA });
    assert.equal(readDoc.ok, true);
    if (readDoc.ok) {
      assert.ok(readDoc.buffer.byteLength > 100);
    }
    const readImg = restartedMediaStore.getOwnedMedia({ mediaId: img1.attachment.id, ...userA });
    assert.equal(readImg.ok, true);
    if (readImg.ok) {
      assert.ok(readImg.buffer.toString('utf8').includes('Banner 1'));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Test 7 & Test 8 & Metadata Integrity: Logout/re-login queue isolation, offline/transient exponential retry recovery, and metadata-only 422 rejection', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-autopres-7-8-'));
  try {
    const docStore = new ConfinedDocumentStore(path.join(tmpDir, 'docs'));
    const mediaStore = new ConfinedMediaStore(path.join(tmpDir, 'media'));
    const workspaceStore = new ServerWorkspaceStore(path.join(tmpDir, 'workspace'));
    const manager = new CreationsManager({
      documentStore: docStore,
      mediaStore,
      workspaceStore,
    });

    const userA = {
      requesterId: 'usr_alpha',
      requesterEmail: 'alpha@example.com',
      isGuest: false,
    };
    const ownerA = {
      ownerId: userA.requesterId,
      ownerEmail: userA.requesterEmail,
      ownerClass: 'registered' as const,
      tenantId: userA.requesterId,
    };

    const storage = createMemoryStorage();
    let online = true;
    let transientFailuresRemaining = 2;

    const engine = new AssetPersistenceEngine({
      storage,
      isOnlineFn: () => online,
      baseDelayMs: 25,
      maxAttempts: 4,
      persistFn: async (input) => {
        if (transientFailuresRemaining > 0) {
          transientFailuresRemaining -= 1;
          const err = new Error('Simulated 503 transient failure') as Error & { status?: number };
          err.status = 503;
          throw err;
        }
        const res = manager.verifyAndPersistCreation({
          requester: userA,
          owner: ownerA,
          kind: input.kind,
          assetId: input.assetId,
          idempotencyKey: input.idempotencyKey,
          sourceStudio: input.sourceStudio,
          conversationId: input.conversationId,
          title: input.title,
          format: input.format,
          sourcePrompt: input.sourcePrompt,
          fallbackTextContent: input.fallbackTextContent,
          fallbackSvgOrBase64: input.fallbackSvgOrBase64,
          fallbackMimeType: input.fallbackMimeType,
        });
        if (!res.ok) {
          const err = new Error(res.error) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }
        return res as PersistCreationResult;
      },
    });

    // Simulate logout -> login user scope
    engine.setUserScope('usr_alpha');

    // Register a doc whose backend save temporarily fails twice before succeeding automatically via backoff
    const initial = await engine.registerGeneratedAsset({
      kind: 'document',
      title: 'Resilient Auto-Saved Plan',
      fileName: 'resilient-auto-saved-plan.md',
      format: 'md',
      sourceStudio: 'document_studio',
      idempotencyKey: 'retry_doc_idem_1',
      recoveryPayload: {
        format: 'md',
        sourcePrompt: 'Create resilient plan',
        fallbackTextContent: '## Executive Summary\n\nRecovered automatically.',
      },
    });
    assert.equal(initial.saveStatus, 'pending');

    // Wait for automatic exponential backoff retries to finish
    await new Promise((resolve) => setTimeout(resolve, 180));
    const afterRetry = engine.getSnapshot().find((item) => item.idempotencyKey === 'retry_doc_idem_1');
    assert.equal(afterRetry?.saveStatus, 'saved');
    assert.ok(afterRetry?.assetId);

    // Ensure exactly 1 record created in backend despite 3 attempts (no duplicates)
    const listAfterRetry = manager.listUnifiedCreations(userA, { category: 'documents' });
    assert.equal(listAfterRetry.counts.documents, 1);

    // Simulate logout (clears memory queue) then login as another user, then switch back
    engine.setUserScope(null);
    assert.equal(engine.getSnapshot().length, 0);
    engine.setUserScope('usr_beta');
    assert.equal(engine.getSnapshot().length, 0);
    engine.setUserScope('usr_alpha');
    assert.equal(manager.listUnifiedCreations(userA, { category: 'documents' }).counts.documents, 1);

    // Test offline queueing + recovery when back online
    online = false;
    const offlineItem = await engine.registerGeneratedAsset({
      kind: 'image',
      title: 'Offline Queued Visual',
      fileName: 'offline-visual.svg',
      format: 'svg',
      sourceStudio: 'image_studio',
      idempotencyKey: 'offline_img_idem_1',
      recoveryPayload: {
        fallbackMimeType: 'image/svg+xml',
        fallbackSvgOrBase64: makeSvgBuffer('Offline').toString('utf8'),
      },
    });
    assert.equal(offlineItem.saveStatus, 'pending');

    online = true;
    engine.handleOnline();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const recoveredImg = engine.getSnapshot().find((item) => item.idempotencyKey === 'offline_img_idem_1');
    assert.equal(recoveredImg?.saveStatus, 'saved');
    assert.equal(manager.listUnifiedCreations(userA, { category: 'images' }).counts.images, 1);

    // Critical integrity check: first remove only the binary (spec still exists) -> real recovery restores exact file
    const createdDoc = listAfterRetry.creations[0]!.documentRecord!;
    const rawIndexFile = path.join(docStore.docsRootDir, 'docs-index.json');
    const parsedIndex = JSON.parse(fs.readFileSync(rawIndexFile, 'utf8')) as Array<{
      id: string;
      relativeFilePath: string;
      relativeSpecPath: string;
    }>;
    const matchedIdx = parsedIndex.find((r) => r.id === createdDoc.id)!;
    fs.unlinkSync(path.join(docStore.docsRootDir, matchedIdx.relativeFilePath));

    const recoveryDocStore = new ConfinedDocumentStore(path.join(tmpDir, 'docs'));
    const recoveryManager = new CreationsManager({
      documentStore: recoveryDocStore,
      mediaStore,
      workspaceStore,
    });
    const recoveredCheck = recoveryManager.verifyAndPersistCreation({
      requester: userA,
      owner: ownerA,
      kind: 'document',
      assetId: createdDoc.id,
      idempotencyKey: 'retry_doc_idem_1',
      sourceStudio: 'document_studio',
    });
    assert.equal(recoveredCheck.ok, true);
    if (recoveredCheck.ok) {
      assert.equal(recoveredCheck.recovered, true);
      assert.equal(recoveredCheck.verified, true);
    }

    // Metadata-only rejection check: when BOTH binary and .spec.json are missing, reconcile must NEVER report saved
    fs.unlinkSync(path.join(docStore.docsRootDir, matchedIdx.relativeFilePath));
    fs.unlinkSync(path.join(docStore.docsRootDir, matchedIdx.relativeSpecPath));

    const verifyDocStore = new ConfinedDocumentStore(path.join(tmpDir, 'docs'));
    const verifyManager = new CreationsManager({
      documentStore: verifyDocStore,
      mediaStore,
      workspaceStore,
    });
    const missingDiskCheck = verifyManager.verifyAndPersistCreation({
      requester: userA,
      owner: ownerA,
      kind: 'document',
      assetId: createdDoc.id,
      idempotencyKey: 'retry_doc_idem_1',
      sourceStudio: 'document_studio',
    });
    assert.equal(missingDiskCheck.ok, false);
    if (!missingDiskCheck.ok) {
      assert.equal(missingDiskCheck.status, 422);
    }
    const listedWithMissingFile = verifyManager.listUnifiedCreations(userA, { category: 'documents' });
    assert.equal(listedWithMissingFile.creations[0]?.saveStatus, 'failed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tests 9-11: Strict multi-user & guest isolation, clean asset deletion without conversation loss, and idempotent reopening without duplicates', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-autopres-9-11-'));
  try {
    const docStore = new ConfinedDocumentStore(path.join(tmpDir, 'docs'));
    const mediaStore = new ConfinedMediaStore(path.join(tmpDir, 'media'));
    const workspaceStore = new ServerWorkspaceStore(path.join(tmpDir, 'workspace'));
    const manager = new CreationsManager({
      documentStore: docStore,
      mediaStore,
      workspaceStore,
    });

    const userA = { requesterId: 'usr_a', requesterEmail: 'a@example.com', isGuest: false };
    const ownerA = { ownerId: 'usr_a', ownerEmail: 'a@example.com', ownerClass: 'registered' as const, tenantId: 'usr_a' };
    const userB = { requesterId: 'usr_b', requesterEmail: 'b@example.com', isGuest: false };
    const ownerB = { ownerId: 'usr_b', ownerEmail: 'b@example.com', ownerClass: 'registered' as const, tenantId: 'usr_b' };
    const guest1 = { requesterId: 'guest:g_1', requesterEmail: 'guest:g_1', isGuest: true, guestSessionId: 'g_1' };

    const { spec, buffer } = makePdfBuffer('User A Private Doc', 'Confidential notes');
    const docA = docStore.saveDocument({
      spec,
      format: 'pdf',
      buffer,
      verified: true,
      verificationSummary: 'Valid PDF',
      owner: ownerA,
      conversationId: 'conv_a_1',
      sourceStudio: 'ai_chat',
      idempotencyKey: 'doc_a_idem',
    });

    workspaceStore.upsertConversationForUser({
      id: 'conv_a_1',
      ownerEmail: userA.requesterEmail,
      ownerId: userA.requesterId,
      tenantId: ownerA.tenantId,
      raw: {
        id: 'conv_a_1',
        title: 'User A Chat',
        messages: [
          {
            id: 'msg_1',
            role: 'assistant',
            text: 'Generated your confidential report.',
            createdAt: new Date().toISOString(),
            generatedDocuments: [docA],
          },
          {
            id: 'msg_2',
            role: 'user',
            text: 'Keep this follow-up message intact.',
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    // Test 9: User B & Guest cannot see, persist/reconcile, or delete User A's asset
    assert.equal(manager.listUnifiedCreations(userB).counts.all, 0);
    assert.equal(manager.listUnifiedCreations(guest1).counts.all, 0);
    const crossReconcile = manager.verifyAndPersistCreation({
      requester: userB,
      owner: ownerB,
      kind: 'document',
      assetId: docA.id,
    });
    assert.equal(crossReconcile.ok, false);
    if (!crossReconcile.ok) assert.equal(crossReconcile.status, 403);

    const crossDelete = manager.deleteOwnedCreation({ requester: userB, kind: 'document', id: docA.id });
    assert.equal(crossDelete.ok, false);
    assert.equal(crossDelete.status, 403);

    // Test 11: Re-opening conversation / repeated idempotent persistence produces zero duplicates
    const reopen1 = manager.verifyAndPersistCreation({
      requester: userA,
      owner: ownerA,
      kind: 'document',
      assetId: docA.id,
      idempotencyKey: 'doc_a_idem',
      sourceStudio: 'ai_chat',
      conversationId: 'conv_a_1',
    });
    assert.equal(reopen1.ok, true);
    if (reopen1.ok) {
      assert.equal(reopen1.deduplicated, true);
      assert.equal(reopen1.verified, true);
    }
    assert.equal(manager.listUnifiedCreations(userA).counts.documents, 1);

    // Test 10: Deletion cleans disk & unlinks message reference while preserving conversation
    const delRes = manager.deleteOwnedCreation({ requester: userA, kind: 'document', id: docA.id });
    assert.equal(delRes.ok, true);
    assert.equal(delRes.storageCleaned, true);
    assert.equal(manager.listUnifiedCreations(userA).counts.all, 0);

    const convAfterDel = workspaceStore.getConversationForUser('conv_a_1', userA.requesterEmail, ownerA.tenantId);
    assert.ok(convAfterDel, 'Conversation must stay intact after asset deletion');
    assert.equal(convAfterDel?.messages.length, 2);
    assert.equal(convAfterDel?.messages[0]?.generatedDocuments?.length ?? 0, 0);

    const readDeleted = docStore.getOwnedDocument({ docId: docA.id, ...userA });
    assert.equal(readDeleted.ok, false);
    if (!readDeleted.ok) assert.equal(readDeleted.status, 404);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
