import {
  detectDocumentGenerationIntent,
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  normalizeUniversalFormat,
  type DocumentIntentDetection,
  type EmbeddedDocumentVisual,
  type GeneratedDocumentRecord,
  type UniversalDocumentFormat,
} from './documentEngineShared.ts';
import {
  generateOrEditImageWithGemini,
  type ConfinedMediaStore,
} from './imageService.ts';
import {
  generateUniversalDocumentsFromPrompt,
  performDocumentAction,
  type ConfinedDocumentStore,
  type DocumentOwnerContext,
} from './universalDocumentEngine.ts';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from '../types/chat.ts';

export type UnifiedChatIntent =
  | { kind: 'chat' }
  | { kind: 'document_generate'; docIntent: DocumentIntentDetection }
  | {
      kind: 'image_generate';
      imagePrompt: string;
      aspectRatio: ImageAspectRatio;
      quality: ImageQualityTier;
    }
  | {
      kind: 'modify_image';
      instruction: string;
      aspectRatio: ImageAspectRatio;
      quality: ImageQualityTier;
      hint?: string;
    }
  | {
      kind: 'combined_document_and_image';
      docIntent: DocumentIntentDetection;
      imagePrompt: string;
      aspectRatio: ImageAspectRatio;
      quality: ImageQualityTier;
    }
  | {
      kind: 'modify_document';
      action: 'edit' | 'add_cover_image' | 'convert';
      instruction: string;
      targetFormat?: UniversalDocumentFormat;
      hint?: string;
    };

function inferAspectRatioAndQuality(
  prompt: string,
  opts?: { isSlideVisual?: boolean }
): { aspectRatio: ImageAspectRatio; quality: ImageQualityTier } {
  const lower = prompt.toLowerCase();
  let aspectRatio: ImageAspectRatio = opts?.isSlideVisual ? '16:9' : '1:1';
  if (/\b16:9\b|\bwidescreen\b|\blandscape\b|\bbanner\b|\bheader\b/.test(lower)) {
    aspectRatio = '16:9';
  } else if (/\b9:16\b|\bvertical\b|\bstory\b|\bmobile\b/.test(lower)) {
    aspectRatio = '9:16';
  } else if (/\b3:4\b|\bportrait\b|\bposter\b|\bflyer\b|\bbook cover\b/.test(lower)) {
    aspectRatio = '3:4';
  } else if (/\b4:3\b/.test(lower)) {
    aspectRatio = '4:3';
  }

  let quality: ImageQualityTier = 'hd';
  if (/\b(uhd|4k|ultra[- ]?hd|ultra high)\b/.test(lower)) {
    quality = 'uhd';
  } else if (/\b(standard|fast|draft)\b/.test(lower)) {
    quality = 'standard';
  }

  return { aspectRatio, quality };
}

function isCodeOrExplanationOnlyPrompt(lower: string): boolean {
  return (
    /\b(write|show|debug|explain|fix|refactor)\b.*\b(code|function|component|react|typescript|javascript|python|sql|css|regex|algorithm|error)\b/.test(
      lower
    ) && !/\b(poster|logo|artwork|illustration|banner|wallpaper)\b/.test(lower)
  );
}

function extractRequestedTargetFormat(prompt: string): UniversalDocumentFormat | undefined {
  const lower = prompt.toLowerCase();
  const formatMatch = lower.match(
    /\b(pdf|docx|word|xlsx|excel|pptx|powerpoint|csv|markdown|md|txt|rtf|html|json|xml|ods|odp)\b/i
  );
  if (!formatMatch) return undefined;
  return normalizeUniversalFormat(formatMatch[1]) ?? undefined;
}

export function classifyUnifiedChatIntent(params: {
  prompt: string;
  hasPriorGeneratedDoc?: boolean;
  hasPriorImage?: boolean;
  hasUploadedImages?: boolean;
}): UnifiedChatIntent {
  const prompt = (params.prompt || '').trim();
  const lower = prompt.toLowerCase();
  if (!prompt || prompt.length < 3) {
    return { kind: 'chat' };
  }

  const hasPriorDoc = Boolean(params.hasPriorGeneratedDoc);
  const hasPriorImg = Boolean(params.hasPriorImage || params.hasUploadedImages);

  // 1. Scenario E: Natural-language modification of an existing generated document
  const explicitPriorDocRef =
    /\b(previously generated|previous document|previous proposal|previous report|previous presentation|previous deck|that document|this document|that proposal|this proposal|that report|my proposal|my report|my presentation|my resume|my cv|the draft)\b/i.test(
      lower
    );
  const docEditActionVerb =
    /\b(update|change|revise|modify|edit|rewrite|polish|expand|shorten|add|insert|include|append|replace|convert|export|turn|save|generate the final|finalize)\b/i.test(
      lower
    );

  if ((hasPriorDoc && docEditActionVerb) || (explicitPriorDocRef && docEditActionVerb)) {
    const wantsCoverOrVisual =
      /\b(cover image|cover visual|cover artwork|cover illustration|add (?:a |an |some )?(?:professional |relevant )?(?:image|visual|illustration|artwork|graphic))\b/i.test(
        lower
      );
    const targetFormat = extractRequestedTargetFormat(prompt);

    if (wantsCoverOrVisual) {
      return {
        kind: 'modify_document',
        action: 'add_cover_image',
        instruction: prompt,
        targetFormat,
        hint: prompt,
      };
    }

    const isPureConvert =
      Boolean(targetFormat) &&
      (/\b(convert|export|generate the final|save as|make it a|turn it into)\b/i.test(lower) ||
        /^final\s+/i.test(lower)) &&
      !/\b(update|change|rewrite|edit|add section|revise introduction)\b/i.test(lower);

    if (isPureConvert && targetFormat) {
      return {
        kind: 'modify_document',
        action: 'convert',
        instruction: prompt,
        targetFormat,
        hint: prompt,
      };
    }

    const touchesDocContent =
      explicitPriorDocRef ||
      /\b(introduction|title|summary|conclusion|section|chapter|slide|agenda|timeline|budget|table|proposal|report|presentation|document|resume|sop|plan|final pdf|final docx|final pptx)\b/i.test(
        lower
      );

    if (touchesDocContent) {
      return {
        kind: 'modify_document',
        action: 'edit',
        instruction: prompt,
        targetFormat,
        hint: prompt,
      };
    }
  }

  // 2. Scenario E (Image): Natural-language modification of an existing/uploaded image
  const explicitPriorImgRef =
    /\b(that image|this image|previous image|last image|that poster|this poster|that visual|this visual|uploaded image|the picture|the photo|the logo|the banner)\b/i.test(
      lower
    );
  const imgEditVerb =
    /\b(edit|modify|change|adjust|recolor|make it|add|remove|replace|style|stylize|enhance|sharpen|brighten|darken|remix|update)\b/i.test(
      lower
    );
  if (hasPriorImg && (explicitPriorImgRef || (imgEditVerb && !hasPriorDoc && /\b(image|poster|visual|color|background|lighting|text|logo)\b/i.test(lower)))) {
    const { aspectRatio, quality } = inferAspectRatioAndQuality(prompt);
    return {
      kind: 'modify_image',
      instruction: prompt,
      aspectRatio,
      quality,
      hint: prompt,
    };
  }

  const docIntent = detectDocumentGenerationIntent(prompt);
  const requestsVisualAsset =
    /\b(image|images|visual|visuals|illustration|illustrations|poster|logo|artwork|cover art|cover image|concept art|infographic|graphic|graphics|banner|diagram)\b/i.test(
      lower
    );

  // 3. Scenario D: Combined Document + Image generation
  if (
    docIntent.isDocumentRequest &&
    docIntent.confidence >= 0.85 &&
    requestsVisualAsset &&
    /\b(with|including|alongside|plus|accompanied by|complete with)\b/i.test(lower)
  ) {
    const isPresentation = docIntent.formats.includes('pptx') || docIntent.category === 'presentation';
    const { aspectRatio, quality } = inferAspectRatioAndQuality(prompt, {
      isSlideVisual: isPresentation,
    });
    return {
      kind: 'combined_document_and_image',
      docIntent,
      imagePrompt: `Executive visual illustration for: ${docIntent.suggestedTitle}. ${prompt}`,
      aspectRatio,
      quality,
    };
  }

  // 4. Scenario B: Document generation
  if (docIntent.isDocumentRequest && docIntent.confidence >= 0.85) {
    return {
      kind: 'document_generate',
      docIntent,
    };
  }

  // 5. Scenario C: Image generation via natural language in chat
  const isPureQuestionOrExplanation =
    /^(?:what|why|how|when|where|who|which|is|are|explain|describe|compare|define)\b/i.test(
      lower
    ) && !/^(?:can|could|would)\s+you\b/i.test(lower);

  const explicitImageCreate =
    /\b(create|generate|draw|design|render|make|paint|illustrate|craft|produce|sketch)\s+(?:a|an|me\s+a|me\s+an|the|for\s+me\s+a|for\s+me\s+an)?\s*(?:[a-z0-9-]+\s+){0,5}(image|picture|photo|photograph|portrait|poster|logo|icon|emblem|banner|wallpaper|artwork|illustration|graphic|cover art|visual|diagram)\b/i.test(
      lower
    ) ||
    /\b(?:i\s+(?:want|need)|show\s+me|can\s+you\s+(?:please\s+)?(?:create|generate|draw|design|render|make)|could\s+you\s+(?:please\s+)?(?:create|generate|draw|design|render|make))\s+(?:a|an|me\s+a|me\s+an|the)?\s*(?:[a-z0-9-]+\s+){0,4}(image|picture|photo|poster|logo|icon|emblem|banner|wallpaper|artwork|illustration|graphic|cover art|visual)\b/i.test(
      lower
    ) ||
    /^(?:generate|create|draw|design|render|sketch)\s+(?:image|picture|poster|logo|illustration|artwork|wallpaper|banner|emblem)\b/i.test(
      lower
    );

  if (explicitImageCreate && !isPureQuestionOrExplanation && !isCodeOrExplanationOnlyPrompt(lower)) {
    const { aspectRatio, quality } = inferAspectRatioAndQuality(prompt);
    return {
      kind: 'image_generate',
      imagePrompt: prompt,
      aspectRatio,
      quality,
    };
  }

  return { kind: 'chat' };
}

export interface UnifiedChatOrchestrationResult {
  handled: boolean;
  text: string;
  generatedDocuments?: GeneratedDocumentRecord[];
  generatedImages?: ChatImageAttachment[];
  replacedDocumentId?: string;
  modelUsed: string;
  specialistId: string;
  specialistName: string;
  thinkingLabel: string;
  estimatedGuestTokens: number;
}

export async function executeUnifiedChatOrchestration(params: {
  intent: UnifiedChatIntent;
  prompt: string;
  contextExcerpt: string;
  rawMediaIds?: string[];
  conversationId?: string;
  sourceStudio?: 'ai_chat' | 'document_studio' | 'image_studio';
  idempotencyKey?: string;
  documentStore: ConfinedDocumentStore;
  mediaStore: ConfinedMediaStore;
  owner: DocumentOwnerContext;
  requester: { requesterId: string; requesterEmail: string; isGuest: boolean };
  onStatus?: (message: string) => void;
}): Promise<UnifiedChatOrchestrationResult | null> {
  const { intent } = params;
  if (intent.kind === 'chat') return null;
  const sourceStudio = params.sourceStudio ?? 'ai_chat';

  if (intent.kind === 'document_generate') {
    params.onStatus?.(
      `Generating ${intent.docIntent.formats.map((f: UniversalDocumentFormat) => f.toUpperCase()).join(' + ')} document…`
    );
    const generated = await generateUniversalDocumentsFromPrompt({
      store: params.documentStore,
      prompt: params.prompt,
      formats: intent.docIntent.formats,
      category: intent.docIntent.category,
      title: intent.docIntent.suggestedTitle,
      contextExcerpt: params.contextExcerpt,
      conversationId: params.conversationId,
      sourceStudio,
      idempotencyKey: params.idempotencyKey,
      owner: params.owner,
    });
    return {
      handled: true,
      text: generated.assistantSummary,
      generatedDocuments: generated.documents,
      modelUsed: generated.modelUsed,
      specialistId: 'documentation_report_agent',
      specialistName: 'Document Studio Engine',
      thinkingLabel: 'Document Engine',
      estimatedGuestTokens: 600,
    };
  }

  if (intent.kind === 'image_generate') {
    params.onStatus?.(
      `Creating ${intent.quality.toUpperCase()} (${intent.aspectRatio}) visual in Image Studio…`
    );
    const rendered = await generateOrEditImageWithGemini({
      mode: 'generate',
      prompt: intent.imagePrompt,
      aspectRatio: intent.aspectRatio,
      quality: intent.quality,
    });
    const saved = params.mediaStore.saveMediaBuffer({
      buffer: rendered.buffer,
      mimeType: rendered.mimeType,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail,
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      prompt: intent.imagePrompt,
      aspectRatio: intent.aspectRatio,
      quality: intent.quality,
      source: 'generated',
      sourceStudio,
      idempotencyKey: params.idempotencyKey,
      conversationId: params.conversationId,
    });
    const summaryText = [
      `I created your **${intent.quality.toUpperCase()} (${intent.aspectRatio})** visual and automatically saved it to **Image Studio** and **My Creations**.`,
      '',
      rendered.caption ? `> ${rendered.caption}` : '',
      '',
      'You can expand, edit, rename, export (PNG / JPEG / WebP / SVG), or delete it directly below or in **My Creations**.',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      handled: true,
      text: summaryText,
      generatedImages: [saved.attachment],
      modelUsed: rendered.modelUsed,
      specialistId: 'visual_studio_agent',
      specialistName: 'Image Studio Engine',
      thinkingLabel: 'Image Studio',
      estimatedGuestTokens: 650,
    };
  }

  if (intent.kind === 'modify_image') {
    const requestedId = params.rawMediaIds?.[0]?.trim();
    const targetEntry = requestedId
      ? (() => {
          const owned = params.mediaStore.getOwnedMedia({
            mediaId: requestedId,
            ...params.requester,
          });
          return owned.ok ? owned.entry : null;
        })()
      : params.mediaStore.findMostRecentOwnedMedia({
          ...params.requester,
          conversationId: params.conversationId,
          promptHint: intent.hint,
        });

    if (!targetEntry) {
      return null;
    }
    const owned = params.mediaStore.getOwnedMedia({
      mediaId: targetEntry.id,
      ...params.requester,
    });
    if (!owned.ok) return null;

    params.onStatus?.(`Editing visual "${owned.entry.title || owned.entry.fileName || owned.entry.id}"…`);
    const edited = await generateOrEditImageWithGemini({
      mode: 'edit',
      prompt: intent.instruction,
      aspectRatio: intent.aspectRatio || owned.entry.aspectRatio || '1:1',
      quality: intent.quality || owned.entry.quality || 'hd',
      sourceImageBuffer: owned.buffer,
      sourceImageMimeType: owned.entry.mimeType,
    });
    const saved = params.mediaStore.saveMediaBuffer({
      buffer: edited.buffer,
      mimeType: edited.mimeType,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail,
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      prompt: intent.instruction,
      aspectRatio: owned.entry.aspectRatio ?? intent.aspectRatio,
      quality: owned.entry.quality ?? intent.quality,
      source: 'edited',
      sourceStudio,
      idempotencyKey: params.idempotencyKey,
      revisedFromId: owned.entry.id,
      conversationId: params.conversationId ?? owned.entry.conversationId,
    });
    return {
      handled: true,
      text: `I updated your visual based on **"${intent.instruction.slice(0, 120)}"** and automatically saved the new version to **Image Studio** and **My Creations**.`,
      generatedImages: [saved.attachment],
      modelUsed: edited.modelUsed,
      specialistId: 'visual_studio_agent',
      specialistName: 'Image Studio Engine',
      thinkingLabel: 'Image Editor',
      estimatedGuestTokens: 700,
    };
  }

  if (intent.kind === 'combined_document_and_image') {
    params.onStatus?.(
      `Creating accompanying ${intent.quality.toUpperCase()} visuals & ${intent.docIntent.formats
        .map((f: UniversalDocumentFormat) => f.toUpperCase())
        .join(' + ')} document…`
    );
    const rendered = await generateOrEditImageWithGemini({
      mode: 'generate',
      prompt: intent.imagePrompt,
      aspectRatio: intent.aspectRatio,
      quality: intent.quality,
    });
    const savedImage = params.mediaStore.saveMediaBuffer({
      buffer: rendered.buffer,
      mimeType: rendered.mimeType,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail,
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      title: `${intent.docIntent.suggestedTitle} Cover Visual`,
      prompt: intent.imagePrompt,
      aspectRatio: intent.aspectRatio,
      quality: intent.quality,
      source: 'generated',
      sourceStudio,
      idempotencyKey: params.idempotencyKey ? `${params.idempotencyKey}:cover` : undefined,
      conversationId: params.conversationId,
    });

    const embeddedVisual: EmbeddedDocumentVisual = {
      id: savedImage.attachment.id,
      title: savedImage.attachment.title || `${intent.docIntent.suggestedTitle} Artwork`,
      caption: rendered.caption || intent.imagePrompt,
      mimeType: rendered.mimeType,
      svgMarkup: rendered.mimeType === 'image/svg+xml' ? rendered.buffer.toString('utf8') : undefined,
      aspectRatio: intent.aspectRatio,
      quality: intent.quality,
    };

    const generated = await generateUniversalDocumentsFromPrompt({
      store: params.documentStore,
      prompt: params.prompt,
      formats: intent.docIntent.formats,
      category: intent.docIntent.category,
      title: intent.docIntent.suggestedTitle,
      contextExcerpt: params.contextExcerpt,
      embeddedVisuals: [embeddedVisual],
      conversationId: params.conversationId,
      sourceStudio,
      idempotencyKey: params.idempotencyKey,
      owner: params.owner,
    });

    const formatList = generated.documents
      .map((d) => DOCUMENT_FORMAT_META[d.format].shortLabel)
      .join(', ');

    const combinedText = [
      `I generated **${generated.spec.title}** (${getDocumentCategoryLabel(
        generated.spec.category
      )}) in **${formatList}** together with custom **${intent.quality.toUpperCase()} (${
        intent.aspectRatio
      })** visual artwork.`,
      '',
      generated.spec.summary,
      '',
      'Both the document file(s) and companion visual are attached below and automatically saved to your **My Creations** records.',
    ].join('\n');

    return {
      handled: true,
      text: combinedText,
      generatedDocuments: generated.documents,
      generatedImages: [savedImage.attachment],
      modelUsed: `${generated.modelUsed} + ${rendered.modelUsed}`,
      specialistId: 'unified_studio_orchestrator',
      specialistName: 'OMNI Unified Studios',
      thinkingLabel: 'Docs + Image Studios',
      estimatedGuestTokens: 950,
    };
  }

  if (intent.kind === 'modify_document') {
    const targetDoc = params.documentStore.findMostRecentOwnedDocument({
      ...params.requester,
      conversationId: params.conversationId,
      hint: intent.hint,
    });
    if (!targetDoc) {
      return null;
    }

    if (intent.action === 'add_cover_image') {
      params.onStatus?.(`Generating cover visual for "${targetDoc.title}"…`);
      const coverPrompt = `Professional cover artwork for "${targetDoc.title}": ${intent.instruction}`;
      const rendered = await generateOrEditImageWithGemini({
        mode: 'generate',
        prompt: coverPrompt,
        aspectRatio: '16:9',
        quality: 'hd',
      });
      const savedImage = params.mediaStore.saveMediaBuffer({
        buffer: rendered.buffer,
        mimeType: rendered.mimeType,
        ownerId: params.owner.ownerId,
        ownerEmail: params.owner.ownerEmail,
        ownerClass: params.owner.ownerClass,
        tenantId: params.owner.tenantId,
        title: `${targetDoc.title} Cover`,
        prompt: coverPrompt,
        aspectRatio: '16:9',
        quality: 'hd',
        source: 'generated',
        sourceStudio,
        conversationId: params.conversationId ?? targetDoc.conversationId,
      });

      const attachVisual: EmbeddedDocumentVisual = {
        id: savedImage.attachment.id,
        title: `${targetDoc.title} Cover Visual`,
        caption: rendered.caption || coverPrompt,
        mimeType: rendered.mimeType,
        svgMarkup: rendered.mimeType === 'image/svg+xml' ? rendered.buffer.toString('utf8') : undefined,
        aspectRatio: '16:9',
        quality: 'hd',
      };

      const actionRes = await performDocumentAction({
        store: params.documentStore,
        docId: targetDoc.id,
        ...params.requester,
        owner: params.owner,
        action: 'edit',
        instruction: '',
        targetFormat: intent.targetFormat ?? targetDoc.format,
        attachVisuals: [attachVisual],
        conversationId: params.conversationId ?? targetDoc.conversationId,
        sourceStudio,
        idempotencyKey: params.idempotencyKey,
      });
      if (!actionRes.ok) return null;

      return {
        handled: true,
        text: `I generated a **16:9 HD** cover visual and added it to **${actionRes.payload.document.title}** (.${actionRes.payload.document.format.toUpperCase()}). Automatically saved to your records.`,
        generatedDocuments: [actionRes.payload.document],
        generatedImages: [savedImage.attachment],
        replacedDocumentId: targetDoc.id,
        modelUsed: rendered.modelUsed,
        specialistId: 'unified_studio_orchestrator',
        specialistName: 'OMNI Unified Studios',
        thinkingLabel: 'Document + Cover Art',
        estimatedGuestTokens: 800,
      };
    }

    params.onStatus?.(
      intent.action === 'convert'
        ? `Converting "${targetDoc.title}" to ${(intent.targetFormat || 'pdf').toUpperCase()}…`
        : `Updating "${targetDoc.title}" in Document Studio…`
    );

    const actionRes = await performDocumentAction({
      store: params.documentStore,
      docId: targetDoc.id,
      ...params.requester,
      owner: params.owner,
      action: intent.action,
      instruction: intent.instruction,
      targetFormat: intent.targetFormat,
      conversationId: params.conversationId ?? targetDoc.conversationId,
      sourceStudio,
      idempotencyKey: params.idempotencyKey,
    });
    if (!actionRes.ok) return null;

    const updatedDoc = actionRes.payload.document;
    return {
      handled: true,
      text:
        intent.action === 'convert'
          ? `Converted **${updatedDoc.title}** to **${DOCUMENT_FORMAT_META[updatedDoc.format].shortLabel}** and saved to your records. Download or preview the final file below.`
          : `Updated **${updatedDoc.title}** (v${updatedDoc.version ?? 1}, **${DOCUMENT_FORMAT_META[updatedDoc.format].shortLabel}**) and saved to your records.`,
      generatedDocuments: [updatedDoc],
      replacedDocumentId: intent.action === 'edit' ? targetDoc.id : undefined,
      modelUsed: actionRes.modelUsed || 'gemini-3.5-flash-lite',
      specialistId: 'documentation_report_agent',
      specialistName: 'Document Studio Engine',
      thinkingLabel: 'Document Editor',
      estimatedGuestTokens: 550,
    };
  }

  return null;
}
