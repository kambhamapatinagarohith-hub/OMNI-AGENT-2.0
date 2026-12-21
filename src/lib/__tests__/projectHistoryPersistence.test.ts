import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildProjectSyncFingerprint,
  collectProjectAssets,
  completeProject,
  createProject,
  partitionProjects,
  reopenProject,
  snapshotProjectAssets,
  updateProjectMeta,
  type ChatSession,
  type ProjectItem,
} from '../sessions.ts';
import {
  mergeClientAndServerProjects,
  sanitizeIncomingProject,
  toClientProjectItem,
} from '../projectPersistence.ts';

test('Project lifecycle: create, attach multi-chat assets, complete, snapshot, reopen', () => {
  const { projects, project } = createProject([], 'Q4 Strategy Launch', [
    {
      id: 'doc_proj_1',
      name: 'brief.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      formatLabel: 'PDF',
      extension: 'pdf',
      category: 'document',
      source: 'device',
      addedAt: '2026-12-01T10:00:00.000Z',
    },
  ]);
  assert.ok(project);
  assert.equal(project.status, 'active');

  const sessions: ChatSession[] = [
    {
      id: 'chat_1',
      title: 'Deck Draft',
      pinned: false,
      projectId: project.id,
      createdAt: '2026-12-01T11:00:00.000Z',
      updatedAt: '2026-12-02T11:00:00.000Z',
      attachedDocuments: [
        {
          id: 'doc_chat_1',
          name: 'metrics.csv',
          mimeType: 'text/csv',
          sizeBytes: 512,
          formatLabel: 'CSV',
          extension: 'csv',
          category: 'spreadsheet',
          source: 'device',
          addedAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          text: 'Generated report and cover visual.',
          createdAt: '2026-12-02T11:00:00.000Z',
          generatedDocuments: [
            {
              id: 'gen_1',
              title: 'Executive Deck',
              fileName: 'exec-deck.pdf',
              format: 'pdf',
              category: 'report',
              mimeType: 'application/pdf',
              sizeBytes: 4096,
              downloadUrl: '/api/documents/gen_1/download',
              previewUrl: '/api/documents/gen_1/preview',
              verified: true,
              verificationSummary: 'Verified',
              createdAt: '2026-12-02T11:00:00.000Z',
              summary: 'Q4 summary',
            },
          ],
          images: [
            {
              id: 'img_1',
              url: '/api/images/img_1/file',
              mimeType: 'image/png',
              source: 'generated',
              createdAt: '2026-12-02T11:00:00.000Z',
              title: 'Cover Banner',
              fileName: 'cover.png',
            },
          ],
        },
      ],
      artifacts: [
        {
          id: 'art_extra',
          fileName: 'export.zip',
          mimeType: 'application/zip',
          downloadUrl: '/api/artifacts/art_extra',
          createdAt: '2026-12-02T11:05:00.000Z',
        },
      ],
    },
  ];

  const assets = collectProjectAssets(project, sessions);
  assert.equal(assets.uploadCount, 2);
  assert.equal(assets.docCount, 1);
  assert.equal(assets.imageCount, 1);
  assert.equal(assets.artifactCount, 1);
  assert.equal(assets.chatCount, 1);
  assert.equal(assets.totalCount, 5);

  const completedList = completeProject(projects, sessions, project.id, 'Delivered on schedule.');
  const completed = completedList[0];
  assert.equal(completed.status, 'completed');
  assert.equal(completed.summary, 'Delivered on schedule.');
  assert.ok(completed.completedAt);
  // Snapshot retains all assets even if linked chats are later cleared
  const afterChatRemoval = collectProjectAssets(completed, []);
  assert.equal(afterChatRemoval.totalCount, 5);

  const partitioned = partitionProjects(completedList);
  assert.equal(partitioned.activeProjects.length, 0);
  assert.equal(partitioned.recentProjects.length, 1);

  const reopened = reopenProject(completedList, project.id)[0];
  assert.equal(reopened.status, 'active');
  assert.equal(reopened.completedAt, undefined);
  assert.equal(collectProjectAssets(reopened, []).totalCount, 5);

  const renamed = updateProjectMeta([reopened], project.id, {
    name: 'Q4 Strategy Final',
    summary: 'Updated notes',
  })[0];
  assert.equal(renamed.name, 'Q4 Strategy Final');
  assert.equal(renamed.summary, 'Updated notes');
});

test('Project persistence: sanitizeIncomingProject enforces owner isolation & safe URLs', () => {
  const sanitized = sanitizeIncomingProject({
    id: 'proj_abc',
    ownerEmail: 'User@Example.COM',
    tenantId: 'default',
    raw: {
      name: '  Research  Archive  ',
      status: 'completed',
      summary: 'Final findings',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
      images: [
        { id: 'img_ok', url: '/api/images/1/file', title: 'OK' },
        { id: 'img_bad', url: 'javascript:alert(1)', title: 'Bad' },
      ],
      generatedDocuments: [
        {
          id: 'g_ok',
          title: 'Report',
          fileName: 'report.pdf',
          format: 'pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          downloadUrl: '/api/documents/g_ok/download',
          createdAt: '2026-12-03T00:00:00.000Z',
          summary: 'ok',
        },
      ],
    },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.ownerEmail, 'user@example.com');
  assert.equal(sanitized.name, 'Research Archive');
  assert.equal(sanitized.status, 'completed');
  assert.ok(sanitized.completedAt);
  assert.equal(sanitized.images.length, 1);
  assert.equal(sanitized.images[0].id, 'img_ok');

  const clientItem = toClientProjectItem(sanitized);
  assert.equal(clientItem.images?.length, 1);
  assert.equal(buildProjectSyncFingerprint(clientItem).includes('proj_abc'), true);
});

test('Project persistence: mergeClientAndServerProjects preserves union of assets', () => {
  const local: ProjectItem[] = [
    {
      id: 'proj_1',
      name: 'Local Name',
      status: 'active',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      documents: [
        {
          id: 'd_local',
          name: 'local.txt',
          mimeType: 'text/plain',
          sizeBytes: 10,
          formatLabel: 'TXT',
          extension: 'txt',
          category: 'text',
          source: 'device',
          addedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
      images: [],
      generatedDocuments: [],
      artifacts: [],
    },
  ];
  const remote = [
    sanitizeIncomingProject({
      id: 'proj_1',
      ownerEmail: 'user@example.com',
      raw: {
        name: 'Server Completed Name',
        status: 'completed',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
        completedAt: '2026-12-05T00:00:00.000Z',
        images: [{ id: 'img_remote', url: '/api/images/r/file' }],
      },
    })!,
  ];

  const merged = mergeClientAndServerProjects(local, remote);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].status, 'completed');
  assert.equal(merged[0].name, 'Server Completed Name');
  assert.equal(merged[0].documents?.length, 1);
  assert.equal(merged[0].images?.length, 1);

  const snapped = snapshotProjectAssets(merged[0], []);
  assert.equal(snapped.documents?.length, 1);
  assert.equal(snapped.images?.length, 1);
});
