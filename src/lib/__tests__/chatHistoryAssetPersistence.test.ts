import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeClientAndServerConversations,
  sanitizeIncomingConversation,
} from '../acprs.ts';
import type { AttachedDocument } from '../documents.ts';
import type { GeneratedDocumentRecord } from '../documentEngineShared.ts';
import {
  compactAttachedDocsForFirestore,
  compactGeneratedDocsForFirestore,
} from '../firebaseIdentity.ts';
import {
  addDocumentsToSession,
  buildConversationSyncFingerprint,
  collectSessionAssets,
  loadSessionsFromStorage,
  saveSessionsToStorage,
  searchSessions,
  SESSIONS_STORAGE_KEY,
  type ChatSession,
} from '../sessions.ts';
import type { ChatImageAttachment } from '../../types/chat.ts';

function makeUploadedDoc(id: string, name: string, extra?: Partial<AttachedDocument>): AttachedDocument {
  return {
    id,
    name,
    mimeType: 'application/pdf',
    extension: 'pdf',
    sizeBytes: 24_576,
    source: 'device',
    formatLabel: 'PDF',
    category: 'pdf',
    textContent: 'Quarterly financial highlights and projections.',
    addedAt: '2026-12-20T10:00:00.000Z',
    ...extra,
  };
}

function makeGeneratedDoc(id: string, title: string, fileName: string): GeneratedDocumentRecord {
  return {
    id,
    title,
    fileName,
    format: 'pdf',
    mimeType: 'application/pdf',
    category: 'report',
    sizeBytes: 42_000,
    verified: true,
    verificationSummary: 'Verified PDF output',
    downloadUrl: `/api/documents/${id}/download`,
    previewUrl: `/api/documents/${id}/preview`,
    createdAt: '2026-12-20T10:01:00.000Z',
  };
}

function makeImage(id: string, fileName: string, source: ChatImageAttachment['source'] = 'uploaded'): ChatImageAttachment {
  return {
    id,
    url: `/api/media/${id}`,
    mimeType: 'image/png',
    title: fileName.replace(/\.\w+$/, ''),
    fileName,
    source,
    createdAt: '2026-12-20T10:02:00.000Z',
  };
}

test('collectSessionAssets aggregates and deduplicates uploads, generated docs, images, and artifacts', () => {
  const docUpload = makeUploadedDoc('doc_u1', 'Budget-Q4.pdf');
  const docGen = makeGeneratedDoc('gen_1', 'Executive Brief', 'executive-brief.pdf');
  const imgUp = makeImage('img_1', 'receipt.png', 'uploaded');
  const imgGen = makeImage('img_2', 'chart-cover.png', 'generated');

  const session: ChatSession = {
    id: 'chat_assets_1',
    title: 'Budget Review',
    pinned: false,
    projectId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:05:00.000Z',
    attachedDocuments: [docUpload],
    artifacts: [
      {
        id: 'gen_1',
        fileName: 'executive-brief.pdf',
        mimeType: 'application/pdf',
        downloadUrl: '/api/documents/gen_1/download',
        createdAt: '2026-12-20T10:01:00.000Z',
      },
      {
        id: 'art_2',
        fileName: 'appendix-data.csv',
        mimeType: 'text/csv',
        downloadUrl: '/api/artifacts/art_2/download',
        createdAt: '2026-12-20T10:03:00.000Z',
      },
    ],
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Review this budget PDF and receipt',
        createdAt: '2026-12-20T10:00:30.000Z',
        attachedDocuments: [docUpload],
        images: [imgUp],
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Here is your brief and chart.',
        createdAt: '2026-12-20T10:01:30.000Z',
        generatedDocuments: [docGen],
        images: [imgGen],
      },
    ],
  };

  const summary = collectSessionAssets(session);
  assert.equal(summary.uploadCount, 1);
  assert.equal(summary.docCount, 2); // gen_1 + deduplicated art_2
  assert.equal(summary.imageCount, 2);
  assert.equal(summary.totalCount, 5);
});

test('searchSessions matches chats by uploaded file name, generated document title, image filename, and artifact', () => {
  const s1: ChatSession = {
    id: 'chat_s1',
    title: 'Quick review',
    pinned: false,
    projectId: null,
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:10:00.000Z',
    attachedDocuments: [makeUploadedDoc('doc_a', 'VendorContract2026.pdf')],
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Check this file',
        createdAt: '2026-12-20T09:00:00.000Z',
        images: [makeImage('img_a', 'architecture-blueprint.png')],
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Done',
        createdAt: '2026-12-20T09:05:00.000Z',
        generatedDocuments: [makeGeneratedDoc('gen_a', 'Compliance Summary', 'compliance-matrix.xlsx')],
      },
    ],
  };

  assert.equal(searchSessions([s1], 'vendorcontract').length, 1);
  assert.equal(searchSessions([s1], 'blueprint').length, 1);
  assert.equal(searchSessions([s1], 'compliance-matrix').length, 1);
  assert.equal(searchSessions([s1], 'nonexistent-file').length, 0);
});

test('addDocumentsToSession and buildConversationSyncFingerprint track asset mutations cleanly', () => {
  const base: ChatSession = {
    id: 'chat_fp',
    title: 'FP Test',
    pinned: false,
    projectId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    messages: [
      { id: 'm1', role: 'user', text: 'Hello', createdAt: '2026-12-20T10:00:00.000Z' },
    ],
  };
  const fp0 = buildConversationSyncFingerprint(base);
  const withDoc = addDocumentsToSession([base], base.id, [makeUploadedDoc('u1', 'Notes.md')])[0];
  const fp1 = buildConversationSyncFingerprint(withDoc);
  assert.notEqual(fp0, fp1);
  assert.equal(withDoc.attachedDocuments?.length, 1);
});

test('sanitizeIncomingConversation preserves attachedDocuments, images, and generatedDocuments without base64Data', () => {
  const raw = {
    id: 'chat_acprs',
    title: 'Asset Chat',
    pinned: false,
    projectId: null,
    attachedDocuments: [makeUploadedDoc('u1', 'Spec.pdf', { base64Data: 'data:application/pdf;base64,AAA=' })],
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Analyze',
        createdAt: '2026-12-20T10:00:00.000Z',
        attachedDocuments: [makeUploadedDoc('u1', 'Spec.pdf', { base64Data: 'data:application/pdf;base64,BBB=' })],
        images: [makeImage('img_u1', 'photo.png')],
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Ready',
        createdAt: '2026-12-20T10:01:00.000Z',
        generatedDocuments: [makeGeneratedDoc('gen_u1', 'Report', 'report.pdf')],
      },
    ],
  };

  const sanitized = sanitizeIncomingConversation({
    id: raw.id,
    raw,
    ownerEmail: 'user@example.com',
    ownerId: 'usr_1',
  });
  assert.ok(sanitized);
  assert.equal(sanitized.attachedDocuments?.[0]?.name, 'Spec.pdf');
  assert.equal(sanitized.attachedDocuments?.[0]?.base64Data, undefined);
  assert.equal(sanitized.messages[0]?.attachedDocuments?.[0]?.id, 'u1');
  assert.equal(sanitized.messages[0]?.attachedDocuments?.[0]?.base64Data, undefined);
  assert.equal(sanitized.messages[0]?.images?.[0]?.id, 'img_u1');
  assert.equal(sanitized.messages[1]?.generatedDocuments?.[0]?.id, 'gen_u1');
});

test('mergeClientAndServerConversations restores stripped assets from older snapshot but respects explicit newer deletes', () => {
  const localWithAssets: ChatSession = {
    id: 'chat_merge',
    title: 'Merge Test',
    pinned: false,
    projectId: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:01:00.000Z',
    attachedDocuments: [makeUploadedDoc('u_keep', 'KeepMe.pdf')],
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Hi',
        createdAt: '2026-12-20T10:00:00.000Z',
        attachedDocuments: [makeUploadedDoc('u_keep', 'KeepMe.pdf')],
        images: [makeImage('img_keep', 'keep.png')],
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Here',
        createdAt: '2026-12-20T10:00:30.000Z',
        generatedDocuments: [makeGeneratedDoc('gen_keep', 'Keep Doc', 'keep.pdf')],
      },
    ],
  };

  // Case 1: newer remote record lost generatedDocuments/attachedDocuments (undefined) — restore them!
  const remoteStripped = sanitizeIncomingConversation({
    id: 'chat_merge',
    raw: {
      id: 'chat_merge',
      title: 'Merge Test',
      pinned: false,
      projectId: null,
      updatedAt: '2026-12-20T10:02:00.000Z',
      messages: [
        { id: 'm1', role: 'user', text: 'Hi', createdAt: '2026-12-20T10:00:00.000Z' },
        { id: 'm2', role: 'assistant', text: 'Here', createdAt: '2026-12-20T10:00:30.000Z' },
      ],
    },
    ownerEmail: 'user@example.com',
    ownerId: 'usr_1',
  })!;

  const mergedRestored = mergeClientAndServerConversations([localWithAssets], [remoteStripped])[0];
  assert.equal(mergedRestored.attachedDocuments?.[0]?.id, 'u_keep');
  assert.equal(mergedRestored.messages[0]?.attachedDocuments?.[0]?.id, 'u_keep');
  assert.equal(mergedRestored.messages[0]?.images?.[0]?.id, 'img_keep');
  assert.equal(mergedRestored.messages[1]?.generatedDocuments?.[0]?.id, 'gen_keep');
});

test('compactGeneratedDocsForFirestore and compactAttachedDocsForFirestore strip binary blobs and unsafe URLs', () => {
  const gen = compactGeneratedDocsForFirestore([
    makeGeneratedDoc('gen_fs1', 'Cloud Doc', 'cloud-doc.pdf'),
    { ...makeGeneratedDoc('gen_bad', 'Bad', 'bad.pdf'), downloadUrl: 'javascript:alert(1)' },
  ]);
  assert.equal(gen?.length, 1);
  assert.equal(gen?.[0]?.id, 'gen_fs1');

  const att = compactAttachedDocsForFirestore([
    makeUploadedDoc('att_fs1', 'Plan.docx', {
      base64Data: 'data:application/octet-stream;base64,ZZZ=',
      cloudUrl: 'https://docs.google.com/document/d/abc',
    }),
    makeUploadedDoc('att_bad', 'Bad.txt', {
      cloudUrl: 'javascript:evil()',
    }),
  ]);
  assert.equal(att?.length, 2);
  assert.equal(att?.[0]?.base64Data, undefined);
  assert.equal(att?.[0]?.cloudUrl, 'https://docs.google.com/document/d/abc');
  assert.equal(att?.[1]?.cloudUrl, undefined);
});

test('saveSessionsToStorage preserves images, generatedDocuments, and attachedDocuments even under quota fallback', () => {
  const store = new Map<string, string>();
  let failOnce = true;
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k.startsWith(SESSIONS_STORAGE_KEY) && failOnce) {
        failOnce = false;
        throw new Error('QuotaExceededError');
      }
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: fakeStorage };

  try {
    const olderWithAssets: ChatSession = {
      id: 'chat_old',
      title: 'Old Chat With Files',
      pinned: false,
      projectId: null,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:05:00.000Z',
      attachedDocuments: [makeUploadedDoc('doc_old', 'Archive.pdf', { base64Data: 'data:application/pdf;base64,HUGE=' })],
      messages: [
        {
          id: 'old_m1',
          role: 'user',
          text: 'Keep these assets safe',
          createdAt: '2026-12-19T10:00:00.000Z',
          attachedDocuments: [makeUploadedDoc('doc_old', 'Archive.pdf')],
          images: [makeImage('img_old', 'old-diagram.png')],
        },
        {
          id: 'old_m2',
          role: 'assistant',
          text: 'Generated report',
          createdAt: '2026-12-19T10:01:00.000Z',
          generatedDocuments: [makeGeneratedDoc('gen_old', 'Old Report', 'old-report.pdf')],
        },
      ],
    };

    saveSessionsToStorage([olderWithAssets], 'tester@example.com');
    const loaded = loadSessionsFromStorage('tester@example.com');
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.attachedDocuments?.[0]?.name, 'Archive.pdf');
    assert.equal(loaded[0]?.attachedDocuments?.[0]?.base64Data, undefined);
    assert.equal(loaded[0]?.messages[0]?.images?.[0]?.id, 'img_old');
    assert.equal(loaded[0]?.messages[0]?.attachedDocuments?.[0]?.id, 'doc_old');
    assert.equal(loaded[0]?.messages[1]?.generatedDocuments?.[0]?.id, 'gen_old');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});
