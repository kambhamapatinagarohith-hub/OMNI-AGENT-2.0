import test from 'node:test';
import assert from 'node:assert/strict';
import type { AttachedDocument } from '../documents.ts';
import type { GeneratedDocumentRecord } from '../documentEngineShared.ts';
import type { ChatImageAttachment } from '../../types/chat.ts';
import {
  collectSessionAssets,
  removeSessionAssetRef,
  type ChatSession,
} from '../sessions.ts';

function makeUploadedDoc(id: string, name: string): AttachedDocument {
  return {
    id,
    name,
    mimeType: 'application/pdf',
    extension: 'pdf',
    sizeBytes: 1200,
    source: 'device',
    formatLabel: 'PDF',
    category: 'pdf',
    textContent: 'hello',
    addedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeBrokenDoc(id: string): GeneratedDocumentRecord {
  return {
    id,
    title: 'Broken Report',
    fileName: 'broken-report.pdf',
    format: 'pdf',
    mimeType: 'application/pdf',
    category: 'report',
    sizeBytes: 0,
    verified: false,
    verificationSummary: 'Missing file',
    downloadUrl: `/api/documents/${id}/download`,
    previewUrl: `/api/documents/${id}/preview`,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeBrokenImage(id: string): ChatImageAttachment {
  return {
    id,
    url: `/api/media/${id}`,
    mimeType: 'image/png',
    title: 'Broken Visual',
    fileName: 'broken.png',
    source: 'generated',
    saveStatus: 'failed',
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

test('removeSessionAssetRef removes uploaded docs, artifacts, generated docs, and images cleanly without deleting messages', () => {
  const uploaded = makeUploadedDoc('up_1', 'brief.pdf');
  const brokenDoc = makeBrokenDoc('doc_broken_1');
  const brokenImg = makeBrokenImage('img_broken_1');

  const baseSession: ChatSession = {
    id: 'sess_assets_1',
    title: 'Asset Cleanup Test',
    pinned: false,
    projectId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    attachedDocuments: [uploaded],
    generatedDocuments: [brokenDoc],
    generatedImages: [brokenImg],
    artifacts: [
      {
        id: 'art_1',
        fileName: 'stale-export.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'doc_broken_1',
        fileName: 'broken-report.pdf',
        mimeType: 'application/pdf',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Review this brief',
        createdAt: '2026-12-01T00:00:00.000Z',
        attachedDocuments: [uploaded],
      },
      {
        id: 'm2',
        role: 'assistant',
        text: '',
        createdAt: '2026-12-01T00:00:01.000Z',
        generatedDocuments: [brokenDoc],
        images: [brokenImg],
      },
    ],
  };

  assert.equal(collectSessionAssets(baseSession).totalCount, 4);

  // 1. Remove uploaded doc (must strip from BOTH session.attachedDocuments AND msg.attachedDocuments)
  let sessions = removeSessionAssetRef([baseSession], 'sess_assets_1', {
    kind: 'uploaded',
    id: 'up_1',
  });
  assert.equal(collectSessionAssets(sessions[0]).uploadCount, 0);
  assert.equal(sessions[0].messages.length, 2);

  // 2. Remove stale artifact ref
  sessions = removeSessionAssetRef(sessions, 'sess_assets_1', {
    kind: 'artifact',
    id: 'art_1',
  });
  assert.equal(collectSessionAssets(sessions[0]).artifacts.length, 0);

  // 3. Remove broken generated doc (must also strip matching artifact ref)
  sessions = removeSessionAssetRef(sessions, 'sess_assets_1', {
    kind: 'document',
    id: 'doc_broken_1',
  });
  assert.equal(collectSessionAssets(sessions[0]).docCount, 0);
  assert.equal(sessions[0].artifacts?.length ?? 0, 0);

  // 4. Remove broken image (empty assistant message gets clean placeholder, never deleted)
  sessions = removeSessionAssetRef(sessions, 'sess_assets_1', {
    kind: 'image',
    id: 'img_broken_1',
  });
  assert.equal(collectSessionAssets(sessions[0]).totalCount, 0);
  assert.equal(sessions[0].messages.length, 2);
  assert.equal(sessions[0].messages[1].text, '_Generated image deleted._');
});
