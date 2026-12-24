import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  sanitizeIncomingConversation,
  type PersistedConversationRecord,
} from '../acprs.ts';
import {
  addGeneratedDocumentsToSession,
  addGeneratedImagesToSession,
  buildConversationSyncFingerprint,
  collectSessionAssets,
  type ChatSession,
} from '../sessions.ts';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
} from '../universalDocumentEngine.ts';
import { AutonomousOrchestrator } from '../autonomousRunner.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function makeEmptySession(id: string): ChatSession {
  return {
    id,
    title: 'New Chat',
    messages: [],
    pinned: false,
    projectId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

test('Session-level generated documents & images persist across ACPRS sanitization and fingerprint updates', () => {
  const doc = {
    id: 'doc_astro_001',
    title: 'OMNI ASTRO — Vedic Report',
    fileName: 'omni-astro-vedic.pdf',
    format: 'pdf' as const,
    mimeType: 'application/pdf',
    category: 'report' as const,
    sizeBytes: 4096,
    verified: true,
    verificationSummary: 'Verified PDF',
    downloadUrl: '/api/astro/report/doc_astro_001/download',
    previewUrl: '/api/documents/doc_astro_001/preview',
    sourceStudio: 'document_studio' as const,
    saveStatus: 'saved' as const,
    version: 1,
    versionId: 'v1',
    storageReference: 'vault://documents/doc_astro_001',
    conversationId: 'conv_test_1',
    createdAt: new Date().toISOString(),
  };
  const img = {
    id: 'img_001',
    mimeType: 'image/png',
    url: '/api/media/img_001/download',
    prompt: 'Solar chart motif',
    aspectRatio: '1:1' as const,
    source: 'generated' as const,
    sourceStudio: 'image_studio' as const,
    saveStatus: 'saved' as const,
    createdAt: new Date().toISOString(),
  };

  let sessions = [makeEmptySession('conv_test_1')];
  const fp0 = buildConversationSyncFingerprint(sessions[0]);
  sessions = addGeneratedDocumentsToSession(sessions, 'conv_test_1', [doc]);
  sessions = addGeneratedImagesToSession(sessions, 'conv_test_1', [img]);
  const fp1 = buildConversationSyncFingerprint(sessions[0]);
  assert.notEqual(fp0, fp1, 'Fingerprint must change when session-level assets are attached');

  const collected = collectSessionAssets(sessions[0]);
  assert.equal(collected.generatedDocuments.length, 1);
  assert.equal(collected.generatedDocuments[0].id, 'doc_astro_001');
  assert.equal(collected.images.length, 1);
  assert.equal(collected.images[0].id, 'img_001');

  // Round-trip through ACPRS server sanitization with messages: []
  const sanitized = sanitizeIncomingConversation({
    id: 'conv_test_1',
    ownerEmail: 'qa@omni.test',
    ownerId: 'usr_qa_1',
    tenantId: 'default',
    raw: sessions[0] as unknown as PersistedConversationRecord,
  });
  assert.ok(sanitized);
  assert.equal(sanitized.generatedDocuments?.length, 1);
  assert.equal(
    sanitized.generatedDocuments?.[0].downloadUrl,
    '/api/astro/report/doc_astro_001/download',
    'ACPRS must preserve /api/astro/report/:id/download URLs'
  );
  assert.equal(sanitized.generatedImages?.length, 1);
});

test('ConfinedDocumentStore persists Astro & Automation artifacts across store restarts with owner isolation', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-persist-qa-'));
  try {
    const store1 = new ConfinedDocumentStore(tmpDir);
    const workspaceStore = new ServerWorkspaceStore(tmpDir);
    const ownerA = {
      ownerId: 'usr_a',
      ownerEmail: 'a@omni.test',
      ownerClass: 'registered' as const,
      tenantId: 'default',
    };

    const spec = normalizeStructuredDocumentSpec(
      { title: 'QA Astrology Export', category: 'report', markdownContent: '# Hello\n\nVerified.' },
      'QA Astrology Export',
      'report'
    );
    const saved = store1.saveDocument({
      spec,
      format: 'md',
      buffer: Buffer.from('# Hello\n\nVerified.', 'utf8'),
      verified: true,
      verificationSummary: 'Verified Markdown',
      owner: ownerA,
      sourceStudio: 'document_studio',
      idempotencyKey: 'qa_idem_1',
    });

    // Idempotency returns same document ID
    const dup = store1.saveDocument({
      spec,
      format: 'md',
      buffer: Buffer.from('# Hello\n\nVerified.', 'utf8'),
      verified: true,
      verificationSummary: 'Verified Markdown',
      owner: ownerA,
      sourceStudio: 'document_studio',
      idempotencyKey: 'qa_idem_1',
    });
    assert.equal(dup.id, saved.id);

    // Invoke AutonomousOrchestrator's private persistence helper directly to verify My Creations integration
    const orchestrator = new AutonomousOrchestrator(workspaceStore, undefined, store1);
    const persistFn = (
      orchestrator as unknown as {
        persistAutomationArtifactToCreations: (p: Record<string, unknown>) => void;
      }
    ).persistAutomationArtifactToCreations.bind(orchestrator);

    persistFn({
      task: {
        id: 'task_qa_1',
        sessionId: 'conv_qa_1',
        objective: 'Create Q4 Executive Summary',
        ownerEmail: 'a@omni.test',
        tenantId: 'default',
      },
      runtime: { actor: 'a@omni.test' },
      artifactId: 'art_qa_001',
      title: 'Q4 Automation Report',
      format: 'md',
      buffer: Buffer.from('# Q4 Report\n\nMetrics verified.', 'utf8'),
      markdownContent: '# Q4 Report\n\nMetrics verified.',
      verified: true,
      verificationSummary: 'Verified Markdown summary',
      category: 'report',
    });

    // Simulate full server restart by instantiating a brand new ConfinedDocumentStore
    const storeAfterRestart = new ConfinedDocumentStore(tmpDir);
    const listA = storeAfterRestart.listOwnerDocuments({
      requesterId: 'usr_a',
      requesterEmail: 'a@omni.test',
      isGuest: false,
    });
    assert.equal(listA.length, 2, 'Both direct doc and automation artifact must survive restart');
    assert.ok(listA.some((d) => d.title === 'QA Astrology Export'));
    assert.ok(listA.some((d) => d.title === 'Q4 Automation Report'));

    // Owner isolation: User B sees zero documents from User A
    const listB = storeAfterRestart.listOwnerDocuments({
      requesterId: 'usr_b',
      requesterEmail: 'b@omni.test',
      isGuest: false,
    });
    assert.equal(listB.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
