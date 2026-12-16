import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyUnifiedChatIntent } from '../unifiedAiCore.ts';
import { sanitizeGuestMessages } from '../guestAccess.ts';
import { sanitizeIncomingConversation } from '../acprs.ts';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
} from '../universalDocumentEngine.ts';
import { ConfinedMediaStore } from '../imageService.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';
import { CreationsManager } from '../creationsManager.ts';
import { extractOfficeTextFromBuffer } from '../officeExtract.ts';

test('classifyUnifiedChatIntent accurately routes Scenarios A through E without false positives', () => {
  // Scenario A: Normal AI chat & code prompts
  const normalChat = classifyUnifiedChatIntent({
    prompt: 'Explain the architectural trade-offs between CQRS and event sourcing.',
  });
  assert.equal(normalChat.kind, 'chat');

  const codePrompt = classifyUnifiedChatIntent({
    prompt: 'Write a TypeScript function to parse invoices and validate GST totals',
  });
  assert.equal(codePrompt.kind, 'chat');

  // Scenario B: Natural-language document generation
  const docGen = classifyUnifiedChatIntent({
    prompt: 'Create a Q4 enterprise security audit report in PDF and DOCX',
  });
  assert.equal(docGen.kind, 'document_generate');
  assert.deepEqual(docGen.docIntent.formats, ['pdf', 'docx']);

  // Scenario C: Natural-language image generation
  const imgGen = classifyUnifiedChatIntent({
    prompt: 'Create a futuristic AI technology poster in 16:9 UHD',
  });
  assert.equal(imgGen.kind, 'image_generate');
  assert.equal(imgGen.aspectRatio, '16:9');
  assert.equal(imgGen.quality, 'uhd');

  // Scenario D: Combined Document + Image generation
  const combined = classifyUnifiedChatIntent({
    prompt: 'Create a professional PowerPoint presentation about AI with relevant images',
  });
  assert.equal(combined.kind, 'combined_document_and_image');
  assert.equal(combined.docIntent.formats.includes('pptx'), true);
  assert.ok(combined.imagePrompt.length > 5);

  // Scenario E1: Natural-language edit of previously generated document
  const editDoc = classifyUnifiedChatIntent({
    prompt: 'Update the introduction of my previously generated business proposal to emphasize global expansion',
    hasPriorGeneratedDoc: true,
  });
  assert.equal(editDoc.kind, 'modify_document');
  assert.equal(editDoc.action, 'edit');

  // Scenario E2: Add cover image to document
  const coverDoc = classifyUnifiedChatIntent({
    prompt: 'Add a professional cover image to my proposal',
    hasPriorGeneratedDoc: true,
  });
  assert.equal(coverDoc.kind, 'modify_document');
  assert.equal(coverDoc.action, 'add_cover_image');

  // Scenario E3: Convert / finalize document to PDF
  const convertDoc = classifyUnifiedChatIntent({
    prompt: 'Generate the final PDF',
    hasPriorGeneratedDoc: true,
  });
  assert.equal(convertDoc.kind, 'modify_document');
  assert.equal(convertDoc.action, 'convert');
  assert.equal(convertDoc.targetFormat, 'pdf');

  // Scenario E4: Modify existing/uploaded image
  const editImg = classifyUnifiedChatIntent({
    prompt: 'Edit that image to add warm golden sunset lighting and a cobalt rim glow',
    hasPriorImage: true,
  });
  assert.equal(editImg.kind, 'modify_image');
});

test('image/svg+xml attachments persist cleanly across guest and registered conversation sanitizers', () => {
  const svgAttachment = {
    id: 'med_svg_1',
    url: '/api/media/med_svg_1',
    mimeType: 'image/svg+xml',
    title: 'Futuristic AI Poster',
    fileName: 'futuristic_ai_poster.svg',
    source: 'generated' as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const guestSanitized = sanitizeGuestMessages([
    {
      id: 'm1',
      role: 'assistant',
      text: 'Here is your visual.',
      createdAt: new Date().toISOString(),
      images: [svgAttachment],
    },
  ]);
  assert.equal(guestSanitized.length, 1);
  assert.equal(guestSanitized[0].images?.[0]?.mimeType, 'image/svg+xml');
  assert.equal(guestSanitized[0].images?.[0]?.title, 'Futuristic AI Poster');

  const registeredSanitized = sanitizeIncomingConversation({
    id: 'conv_1',
    ownerEmail: 'alice@example.com',
    ownerId: 'user_a',
    raw: {
      id: 'conv_1',
      title: 'Visual Session',
      messages: [
        {
          id: 'm2',
          role: 'assistant',
          text: 'Poster ready.',
          createdAt: new Date().toISOString(),
          images: [svgAttachment],
        },
      ],
    },
  });
  assert.ok(registeredSanitized);
  assert.equal(registeredSanitized?.messages[0]?.images?.[0]?.mimeType, 'image/svg+xml');
  assert.equal(registeredSanitized?.messages[0]?.images?.[0]?.fileName, 'futuristic_ai_poster.svg');
});

test('embeddedVisuals render cleanly inside HTML and PPTX documents without breaking verification', () => {
  const spec = normalizeStructuredDocumentSpec(
    {
      title: 'AI Strategy Deck',
      summary: 'Strategic overview with embedded visual highlights.',
      markdownContent: '## Overview\n\n- Unified chat, docs, and visuals.\n',
      slides: [
        { title: 'Overview', bullets: ['Unified platform architecture', 'Verified outputs'] },
      ],
      embeddedVisuals: [
        {
          id: 'med_vis_1',
          title: 'Neural Grid Visual',
          caption: 'Custom generated neural showcase',
          mimeType: 'image/svg+xml',
          svgMarkup:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"><rect width="800" height="450" fill="#0b1533"/><circle cx="400" cy="225" r="90" fill="#38bdf8"/></svg>',
        },
      ],
    },
    'AI Strategy Deck',
    'presentation'
  );

  const htmlBuffer = renderStructuredDocumentToBuffer(spec, 'html');
  const html = htmlBuffer.toString('utf8');
  assert.ok(html.includes('<svg'), 'HTML output should embed sanitized SVG visual');
  assert.ok(html.includes('Neural Grid Visual'), 'HTML output should include visual title');

  const pptxBuffer = renderStructuredDocumentToBuffer(spec, 'pptx');
  const pptxText = extractOfficeTextFromBuffer(pptxBuffer, 'ai-strategy-deck.pptx');
  assert.ok(pptxText.includes('Neural Grid Visual') || pptxText.includes('Visual Highlights'));
});

test('CreationsManager enforces ownership isolation, propagates renames, deletes safely without removing conversations, and handles cleanup_pending retries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-creations-test-'));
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
      requesterId: 'user_a',
      requesterEmail: 'alice@example.com',
      isGuest: false,
    };
    const userB = {
      requesterId: 'user_b',
      requesterEmail: 'bob@example.com',
      isGuest: false,
    };

    const spec = normalizeStructuredDocumentSpec(
      {
        title: 'Alice Confidential Plan',
        summary: 'Execution plan for Q1.',
        markdownContent: '## Plan\n\n- Milestone 1\n- Milestone 2',
      },
      'Alice Confidential Plan',
      'business_plan'
    );
    const pdfBuf = renderStructuredDocumentToBuffer(spec, 'pdf');
    const savedDoc = docStore.saveDocument({
      spec,
      format: 'pdf',
      buffer: pdfBuf,
      verified: true,
      verificationSummary: 'Verified',
      owner: {
        ownerId: userA.requesterId,
        ownerEmail: userA.requesterEmail,
        ownerClass: 'registered',
        tenantId: userA.requesterId,
      },
      conversationId: 'conv_alice_1',
      sourcePrompt: 'Create Q1 plan PDF',
    });

    const svgStr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#2563eb"/></svg>';
    const savedImg = mediaStore.saveMediaBuffer({
      buffer: Buffer.from(svgStr, 'utf8'),
      mimeType: 'image/svg+xml',
      ownerId: userA.requesterId,
      ownerEmail: userA.requesterEmail,
      ownerClass: 'registered',
      tenantId: userA.requesterId,
      title: 'Alice Neural Banner',
      prompt: 'Create a neural banner',
      aspectRatio: '16:9',
      quality: 'hd',
      source: 'generated',
      conversationId: 'conv_alice_1',
    });

    // Save a conversation referencing both created assets (plus an unrelated message)
    const upsertRes = workspaceStore.upsertConversationForUser({
      id: 'conv_alice_1',
      ownerEmail: userA.requesterEmail,
      ownerId: userA.requesterId,
      raw: {
        id: 'conv_alice_1',
        title: 'Alice Strategy Chat',
        messages: [
          {
            id: 'msg_u1',
            role: 'user',
            text: 'Create Q1 plan and banner',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'msg_a1',
            role: 'assistant',
            text: 'Here are your plan and banner.',
            createdAt: new Date().toISOString(),
            generatedDocuments: [savedDoc],
            images: [savedImg.attachment],
          },
          {
            id: 'msg_a2',
            role: 'assistant',
            text: '',
            createdAt: new Date().toISOString(),
            images: [savedImg.attachment],
          },
        ],
      },
    });
    assert.ok('confirmed' in upsertRes && upsertRes.confirmed);

    // 1. Listing & counts check
    const listedA = manager.listUnifiedCreations(userA);
    assert.equal(listedA.counts.all, 2);
    assert.equal(listedA.counts.documents, 1);
    assert.equal(listedA.counts.images, 1);

    const listedB = manager.listUnifiedCreations(userB);
    assert.equal(listedB.counts.all, 0);

    // 2. Cross-user rename & delete blocked (403)
    const crossRename = manager.renameOwnedCreation({
      requester: userB,
      kind: 'document',
      id: savedDoc.id,
      newTitle: 'Hijacked',
    });
    assert.equal(crossRename.ok, false);
    if (!crossRename.ok) assert.equal(crossRename.status, 403);

    const crossDelete = manager.deleteOwnedCreation({
      requester: userB,
      kind: 'image',
      id: savedImg.entry.id,
    });
    assert.equal(crossDelete.ok, false);
    assert.equal(crossDelete.status, 403);

    // 3. Owner rename propagates to asset store and conversation references
    const renamedDoc = manager.renameOwnedCreation({
      requester: userA,
      kind: 'document',
      id: savedDoc.id,
      newTitle: 'Alice Approved Roadmap',
    });
    assert.equal(renamedDoc.ok, true);
    if (renamedDoc.ok) {
      assert.equal(renamedDoc.result.title, 'Alice Approved Roadmap');
      assert.ok(renamedDoc.result.fileName.endsWith('.pdf'));
    }

    const renamedImg = manager.renameOwnedCreation({
      requester: userA,
      kind: 'image',
      id: savedImg.entry.id,
      newTitle: 'Hero Crest',
    });
    assert.equal(renamedImg.ok, true);
    if (renamedImg.ok) {
      assert.equal(renamedImg.result.title, 'Hero Crest');
      assert.equal(renamedImg.result.fileName, 'hero-crest.svg');
    }

    const convAfterRename = workspaceStore.getConversationForUser('conv_alice_1', userA.requesterEmail);
    assert.ok(convAfterRename);
    assert.equal(convAfterRename?.messages[1]?.generatedDocuments?.[0]?.title, 'Alice Approved Roadmap');
    assert.equal(convAfterRename?.messages[1]?.images?.[0]?.title, 'Hero Crest');

    // 4. Delete single image -> media blocked immediately (404), conversation PRESERVED, doc untouched
    const delImg = manager.deleteOwnedCreation({
      requester: userA,
      kind: 'image',
      id: savedImg.entry.id,
    });
    assert.equal(delImg.ok, true);
    assert.equal(delImg.storageCleaned, true);

    const readDeletedImg = mediaStore.getOwnedMedia({
      mediaId: savedImg.entry.id,
      requesterId: userA.requesterId,
      requesterEmail: userA.requesterEmail,
      isGuest: false,
    });
    assert.equal(readDeletedImg.ok, false);
    if (!readDeletedImg.ok) assert.equal(readDeletedImg.status, 404);

    const convAfterImgDel = workspaceStore.getConversationForUser('conv_alice_1', userA.requesterEmail);
    assert.ok(convAfterImgDel, 'Conversation MUST NOT be deleted when an image asset is deleted');
    assert.equal(convAfterImgDel?.messages.length, 3);
    assert.equal(convAfterImgDel?.messages[1]?.images, undefined);
    assert.equal(convAfterImgDel?.messages[1]?.generatedDocuments?.[0]?.id, savedDoc.id);
    assert.equal(convAfterImgDel?.messages[2]?.text, '_Generated image deleted._');

    // 5. Cleanup-pending resilience check when disk unlink throws
    const tempSpec = normalizeStructuredDocumentSpec(
      { title: 'Lock Test Doc', summary: 'Test', markdownContent: '## Test\n\nBody.' },
      'Lock Test Doc',
      'general'
    );
    const lockDoc = docStore.saveDocument({
      spec: tempSpec,
      format: 'txt',
      buffer: renderStructuredDocumentToBuffer(tempSpec, 'txt'),
      verified: true,
      verificationSummary: 'Verified',
      owner: {
        ownerId: userA.requesterId,
        ownerEmail: userA.requesterEmail,
        ownerClass: 'registered',
        tenantId: userA.requesterId,
      },
    });
    const origUnlink = fs.unlinkSync;
    fs.unlinkSync = (() => {
      throw new Error('EBUSY simulated lock');
    }) as typeof fs.unlinkSync;
    try {
      const pendingDel = docStore.deleteOwnedDocument({
        docId: lockDoc.id,
        requesterId: userA.requesterId,
        requesterEmail: userA.requesterEmail,
        isGuest: false,
      });
      assert.equal(pendingDel.ok, true);
      if (pendingDel.ok) {
        assert.equal(pendingDel.storageCleaned, false);
        assert.equal(pendingDel.cleanupPending, true);
      }
      // Immediately blocked from download/read even while cleanup_pending
      const readPending = docStore.getOwnedDocument({
        docId: lockDoc.id,
        requesterId: userA.requesterId,
        requesterEmail: userA.requesterEmail,
        isGuest: false,
      });
      assert.equal(readPending.ok, false);
      if (!readPending.ok) assert.equal(readPending.status, 404);
    } finally {
      fs.unlinkSync = origUnlink;
    }

    const retried = docStore.retryPendingCleanup();
    assert.equal(retried.cleaned, 1);
    assert.equal(retried.remaining, 0);

    // 6. Bulk delete remaining doc -> conversation STILL preserved!
    const bulkRes = manager.bulkDeleteOwnedCreations({
      requester: userA,
      items: [{ kind: 'document', id: savedDoc.id }],
    });
    assert.equal(bulkRes.ok, true);
    assert.equal(bulkRes.deleted.length, 1);

    const convFinal = workspaceStore.getConversationForUser('conv_alice_1', userA.requesterEmail);
    assert.ok(convFinal, 'Conversation MUST remain intact after bulk document delete');
    assert.equal(convFinal?.messages[1]?.generatedDocuments, undefined);
    assert.equal(manager.listUnifiedCreations(userA).counts.all, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('System prompts and ITMS adaptive optimizer expose all connected studio tools across every tier', async () => {
  const { buildSystemInstruction, buildCompactSystemInstruction, buildVoiceSystemInstruction } =
    await import('../prompts.ts');
  const { buildAdaptiveSystemInstruction } = await import('../itms/contextOptimizer.ts');

  const requiredTools = [
    'generate_document',
    'edit_document',
    'generate_image',
    'edit_image',
    'list_my_creations',
  ];

  const full = buildSystemInstruction('general');
  const compact = buildCompactSystemInstruction('general');
  const voice = buildVoiceSystemInstruction('general');

  for (const toolName of requiredTools) {
    assert.ok(full.includes(toolName), `Full instruction must include ${toolName}`);
    assert.ok(compact.includes(toolName), `Compact instruction must include ${toolName}`);
    assert.ok(voice.includes(toolName), `Voice instruction must include ${toolName}`);
  }

  for (const mode of ['economy', 'balanced', 'advanced'] as const) {
    const adaptive = buildAdaptiveSystemInstruction({
      roleId: 'general',
      mode,
      detectedPlatforms: ['general'],
    });
    for (const toolName of requiredTools) {
      assert.ok(
        adaptive.instruction.includes(toolName),
        `ITMS ${mode} mode must expose ${toolName}`
      );
    }
  }

  const emergency = buildAdaptiveSystemInstruction({
    roleId: 'general',
    mode: 'economy',
    detectedPlatforms: ['general'],
    forceEmergencyCompact: true,
  });
  for (const toolName of requiredTools) {
    assert.ok(
      emergency.instruction.includes(toolName),
      `ITMS emergency fallback must expose ${toolName}`
    );
  }
});

test('classifyUnifiedChatIntent handles conversational studio phrasings cleanly without breaking pure explanations', () => {
  const politeImg = classifyUnifiedChatIntent({
    prompt: 'Can you make a sleek cobalt tech poster for our cloud launch?',
  });
  assert.equal(politeImg.kind, 'image_generate');

  const explainImgGen = classifyUnifiedChatIntent({
    prompt: 'What tools do you have to generate images and documents?',
  });
  assert.equal(explainImgGen.kind, 'chat');

  const explainPoster = classifyUnifiedChatIntent({
    prompt: 'Explain how a modern design poster uses visual hierarchy.',
  });
  assert.equal(explainPoster.kind, 'chat');
});

