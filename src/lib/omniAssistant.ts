import { OFFICIAL_BRANDING, PRIVACY_GOVERNANCE_POINTS } from './branding.ts';
import {
  DOCUMENT_FORMAT_GROUPS,
  UNIVERSAL_DOCUMENT_FORMATS,
} from './documentEngineShared.ts';
import {
  SUPPORTED_ANALYZE_EXTENSIONS,
  TRANSLATION_LANGUAGES,
} from './studioHelpers.ts';
import {
  CHATBOT_MODELS,
  CHATBOT_ROLES,
  LIVE_VOICE_OPTIONS,
} from './prompts.ts';
import {
  ASTRO_LANGUAGES,
  ASTRO_REGION_LABELS,
  ASTRO_TRADITIONS,
} from './astro/catalog.ts';

export type OmniAssistantContextId =
  | 'launch'
  | 'chat'
  | 'documents'
  | 'images'
  | 'audio'
  | 'scenes3d'
  | 'astro'
  | 'creations'
  | 'dashboard'
  | 'settings';

export type OmniAssistantRoleId = 'guide' | 'troubleshooter' | 'workflow' | 'architect';

export type OmniAssistantModelId =
  | 'gemini-3.5-flash-lite'
  | 'gemini-helium'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type OmniAssistantMode = 'auto' | OmniAssistantModelId;

export interface OmniAssistantRole {
  id: OmniAssistantRoleId;
  label: string;
  tagline: string;
  directive: string;
}

export interface OmniAssistantContextMeta {
  id: OmniAssistantContextId;
  label: string;
  greeting: string;
  starters: string[];
  screenGuide: string;
}

export interface OmniAssistantHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface InteractionStepInput {
  type: 'user_input' | 'model_output';
  content: Array<{ type: 'text'; text: string }>;
}

const ASTRO_REGION_COUNTS = ASTRO_TRADITIONS.reduce<
  Record<string, { calculated: number; knowledgeOnly: number; total: number }>
>((acc, item) => {
  const bucket = acc[item.region] ?? { calculated: 0, knowledgeOnly: 0, total: 0 };
  if (item.supportLevel === 'calculated') {
    bucket.calculated += 1;
  } else {
    bucket.knowledgeOnly += 1;
  }
  bucket.total += 1;
  acc[item.region] = bucket;
  return acc;
}, {});

const ASTRO_ENGINE_COUNTS = ASTRO_TRADITIONS.reduce<Record<string, number>>((acc, item) => {
  acc[item.engineId] = (acc[item.engineId] ?? 0) + 1;
  return acc;
}, {});

export const OMNI_VERIFIED_APP_FACTS = {
  productName: OFFICIAL_BRANDING.productName,
  developerName: OFFICIAL_BRANDING.developerName,
  primaryTagline: OFFICIAL_BRANDING.primaryTagline,
  secondaryTagline: OFFICIAL_BRANDING.secondaryTagline,
  documentFormatCount: UNIVERSAL_DOCUMENT_FORMATS.length,
  documentFormatsUpper: UNIVERSAL_DOCUMENT_FORMATS.map((f) => f.toUpperCase()),
  documentFormatGroups: DOCUMENT_FORMAT_GROUPS.map((g) => ({
    label: g.label,
    formats: g.formats.map((f) => f.toUpperCase()),
  })),
  analyzeFormatsUpper: Array.from(SUPPORTED_ANALYZE_EXTENSIONS).map((f) => f.toUpperCase()),
  analyzeMaxSizeMb: 18,
  audioLanguages: TRANSLATION_LANGUAGES.map((l) => l.label),
  audioVoices: LIVE_VOICE_OPTIONS.map((v) => v.label),
  audioFileFormats: ['MP3', 'WAV', 'M4A', 'OGG', 'FLAC', 'WEBM', 'AAC'] as const,
  audioMaxSizeMb: 18,
  imageAspectRatios: ['1:1', '16:9', '4:3', '3:4', '9:16'] as const,
  imageQualities: ['Standard', 'HD', 'UHD'] as const,
  models3d: ['Orbiter', 'Pavilion', 'Engine Core'] as const,
  lighting3d: ['Studio', 'Obsidian', 'Warm'] as const,
  accents3d: ['Cobalt', 'Indigo', 'Teal', 'Amber'] as const,
  chatModels: CHATBOT_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    summary: m.summary,
  })),
  chatRoles: CHATBOT_ROLES.map((r) => ({
    id: r.id,
    label: r.label,
    tagline: r.tagline,
  })),
  astroTotalTraditions: ASTRO_TRADITIONS.length,
  astroCalculatedCount: ASTRO_TRADITIONS.filter((t) => t.supportLevel === 'calculated').length,
  astroKnowledgeOnlyCount: ASTRO_TRADITIONS.filter((t) => t.supportLevel !== 'calculated').length,
  astroLanguageCount: ASTRO_LANGUAGES.length,
  astroRegionCount: Object.keys(ASTRO_REGION_LABELS).length,
  astroRegionCounts: ASTRO_REGION_COUNTS,
  astroEngineCounts: ASTRO_ENGINE_COUNTS,
  multiAgentCount: 13,
  guestLiveStudios: ['Audio & Live', '3D Studio', 'OMNI Astro'] as const,
  accountRequiredFeatures: [
    'AI Chat',
    'Automation & Automation Dashboard',
    'Document Studio',
    'Image Studio',
    'My Creations',
    'Pinned Chats, Projects, Project history & Recent chats',
    'Voice Conversation mode',
    'Settings (Light, Dark, Automatic sunrise & sunset theme)',
    'Saving transcripts, translations, 3D scene presets, and private OMNI Astro birth profiles',
  ] as const,
} as const;

export const OMNI_ASSISTANT_ROLES: OmniAssistantRole[] = [
  {
    id: 'guide',
    label: 'OMNI AI',
    tagline: 'Instant help for every OMNI feature',
    directive:
      'Act as OMNI AI — a precise, friendly, automatic in-app assistant. Give concise, 100% factually verified answers grounded strictly in the real controls, capabilities, and access rules of OMNI 2.0.',
  },
  {
    id: 'troubleshooter',
    label: 'Troubleshooter',
    tagline: 'Fix permissions, audio, uploads, and errors fast',
    directive:
      'Act as OMNI 2.0’s Technical Diagnostics Specialist. Identify the most likely cause first, give ordered verification steps, and provide immediate workarounds (such as switching to the Audio File tab if a microphone is blocked).',
  },
  {
    id: 'workflow',
    label: 'Workflow Coach',
    tagline: 'Connect studios into fast end-to-end workflows',
    directive:
      'Act as OMNI 2.0’s Productivity & Workflow Coach. Show users how to chain AI Chat, Document Studio, Image Studio, Audio & Live, 3D Studio, OMNI Astro, My Creations, Projects, and Automation together with minimal steps.',
  },
  {
    id: 'architect',
    label: 'Deep Architect',
    tagline: 'In-depth technical reasoning and system guidance',
    directive:
      'Act as OMNI 2.0’s Principal Technical Architect. Explain underlying workflows, security boundaries (guest vs registered vs admin), integration architecture, and best practices with crisp precision.',
  },
];

export const OMNI_ASSISTANT_MODEL_OPTIONS: Array<{
  id: OmniAssistantMode;
  label: string;
  hint: string;
}> = [
  { id: 'auto', label: 'Auto', hint: 'Picks the best model for each question' },
  { id: 'gemini-3.5-flash-lite', label: 'Fast', hint: 'Quick lookups & navigation tips' },
  { id: 'gemini-helium', label: 'Balanced', hint: 'Everyday walkthroughs & help' },
  { id: 'gemini-4-neon', label: 'Complex', hint: 'Multi-step workflows & diagnostics' },
  { id: 'gemini-4-carbon', label: 'Deep', hint: 'Architecture & deep reasoning' },
];

export const OMNI_ASSISTANT_CONTEXT_META: Record<
  OmniAssistantContextId,
  OmniAssistantContextMeta
> = {
  launch: {
    id: 'launch',
    label: 'Getting Started',
    greeting:
      'Welcome to OMNI 2.0. Ask what you can try right away as a guest, how to sign up, or how every studio works.',
    starters: [
      'What can I try right away as a guest?',
      'How do I sign up and unlock all studios?',
      'Which studios are included in OMNI 2.0?',
    ],
    screenGuide:
      'The user is on the Launch / Sign-In screen with LOGIN, REGISTER FOR FREE, and CONTINUE AS GUEST options. Install App (PWA) and About are also available.',
  },
  chat: {
    id: 'chat',
    label: 'AI Chat',
    greeting:
      'Ask about Chat vs Automation mode, Quick Analyze, image creation, Projects & Project history, or any OMNI 2.0 studio.',
    starters: [
      'What is the difference between Chat and Automation?',
      'How do I analyze a PDF or Word file quickly?',
      'How do Projects and Project history work?',
    ],
    screenGuide:
      'In signed-in mode, AI Chat provides multi-turn chat, a Chat | Automation toggle, Create / Edit Image shortcut, file upload & Quick Analyze, Voice Conversation mode, and sidebar access to Document Studio, Image Studio, Audio & Live, 3D Studio, OMNI Astro, My Creations, Pinned, Projects, Project history, Recent chats, Settings, and About. In guest mode, AI Chat is LOCKED and shows only the public overview cards (Audio & Live, 3D Studio, and OMNI Astro open right away; AI Chat Studio, Document Studio, Image Studio, and Automation & Specialists require signing in).',
  },
  documents: {
    id: 'documents',
    label: 'Document Studio',
    greeting:
      `Ask how to create formatted files across ${OMNI_VERIFIED_APP_FACTS.documentFormatCount} formats, convert documents, or analyze uploads.`,
    starters: [
      'Which file formats can Document Studio create?',
      'How do I convert an existing document to PDF?',
      'Where do my generated documents get saved?',
    ],
    screenGuide:
      `Document Studio (account required) creates, edits, converts, and analyzes formatted business files in ${OMNI_VERIFIED_APP_FACTS.documentFormatCount} formats (${OMNI_VERIFIED_APP_FACTS.documentFormatsUpper.join(', ')}) and saves them to My Creations and conversation/project history.`,
  },
  images: {
    id: 'images',
    label: 'Image Studio',
    greeting:
      'Ask how to generate or edit uploaded images, choose aspect ratios and Standard/HD/UHD quality, or manage saved artwork.',
    starters: [
      'How do I edit an uploaded image in Image Studio?',
      'Which aspect ratios and quality tiers are supported?',
      'Where can I download my generated images?',
    ],
    screenGuide:
      `Image Studio (account required) generates, edits, and upscales visuals with aspect ratios (${OMNI_VERIFIED_APP_FACTS.imageAspectRatios.join(', ')}) and quality tiers (${OMNI_VERIFIED_APP_FACTS.imageQualities.join(', ')}). Outputs are saved in My Creations and conversation/project history.`,
  },
  audio: {
    id: 'audio',
    label: 'Audio & Live',
    greeting:
      'Need help with real-time translation, live mic transcription, or audio file uploads? Ask anything—including fixing mic permissions.',
    starters: [
      'How do I fix microphone permission errors?',
      'Which languages and voices are supported?',
      'Which audio file formats can I upload?',
    ],
    screenGuide:
      `Audio & Live Studio (open to guests and signed-in users) has three tabs: Translate (real-time speech-to-speech translation across ${OMNI_VERIFIED_APP_FACTS.audioLanguages.length} languages and ${OMNI_VERIFIED_APP_FACTS.audioVoices.length} voices), Live Mic (streaming transcription), and Audio File (${OMNI_VERIFIED_APP_FACTS.audioFileFormats.join('/')} up to ${OMNI_VERIFIED_APP_FACTS.audioMaxSizeMb} MB). Clear, Copy, and Download work right away; saving to account history and Send to AI Chat require signing in.`,
  },
  scenes3d: {
    id: 'scenes3d',
    label: '3D Studio',
    greeting:
      'Ask how to switch between Orbiter, Pavilion, and Engine Core, adjust lighting and accents, or control the camera.',
    starters: [
      'How do I switch 3D models and lighting presets?',
      'What do Wire, Pause rotation, and Reset camera do?',
      'How do I save a scene or ask AI about it?',
    ],
    screenGuide:
      '3D Studio (open to guests and signed-in users) provides an interactive WebGL viewport with 3 models (Orbiter, Pavilion, Engine Core), 3 lighting modes (Studio, Obsidian, Warm), 4 accent colors (Cobalt, Indigo, Teal, Amber), Wire toggle, Pause/Resume rotation, and Reset camera. Save (saving presets) and Ask AI require signing in.',
  },
  astro: {
    id: 'astro',
    label: 'OMNI Astro',
    greeting:
      `Ask about ${OMNI_VERIFIED_APP_FACTS.astroTotalTraditions} global astrology traditions, live calculations vs knowledge reference, ${OMNI_VERIFIED_APP_FACTS.astroLanguageCount} languages, or exporting reports.`,
    starters: [
      'Which astrology traditions support live calculation vs knowledge reference?',
      'How do I compare Vedic and Western birth charts separately?',
      'How do I save birth profiles or export a report?',
    ],
    screenGuide:
      `OMNI Astro (open to guests and signed-in users) covers ${OMNI_VERIFIED_APP_FACTS.astroTotalTraditions} traditions across ${OMNI_VERIFIED_APP_FACTS.astroRegionCount} regions: ${OMNI_VERIFIED_APP_FACTS.astroCalculatedCount} calculated traditions and ${OMNI_VERIFIED_APP_FACTS.astroKnowledgeOnlyCount} knowledge-only traditions, ${OMNI_VERIFIED_APP_FACTS.astroLanguageCount} languages (including RTL Urdu and Arabic), cross-tradition comparison, interpretations, and instant Export Report downloads. Saving private birth profiles requires signing in.`,
  },
  creations: {
    id: 'creations',
    label: 'My Creations',
    greeting:
      'Ask how to search, filter, preview, rename, download, regenerate, or delete your saved documents and images.',
    starters: [
      'How do I filter only PDFs or images?',
      'Can I reopen or edit a saved document or image?',
      'How do I delete an item safely?',
    ],
    screenGuide:
      'My Creations (account required) is the unified library for saved documents and images with category filters, format filter, date filter, sort, search, preview/lightbox, rename, download, regenerate, edit, and safe delete confirmation.',
  },
  dashboard: {
    id: 'dashboard',
    label: 'Automation Dashboard',
    greeting:
      'Ask how to monitor tasks, schedule automations, review approvals, browse the Multi-Agent Hub, or inspect logs.',
    starters: [
      'How do I create a scheduled automation?',
      'What tabs are inside the Automation Dashboard?',
      'How many specialist agents are in Multi-Agent Hub?',
    ],
    screenGuide:
      'The Automation Dashboard (account required) includes Tasks & Playbooks, Flow Chart, Scheduled, Notifications, Knowledge & RAG, Deliverables, Outputs, Multi-Agent Hub (13 specialist agents), AI Evaluation, Memory, Security & RBAC, Quality & Readiness, and Integrations & Docs. Admin Centre and Analytics & Health appear only for authorized admins.',
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    greeting:
      'Ask about Light Mode, Dark Mode, Automatic (Sunrise & Sunset) theme, account preferences, or installing the app.',
    starters: [
      'How do I switch between light and dark mode?',
      'How does Automatic sunrise and sunset theme work?',
      'How do I install OMNI 2.0 as an app?',
    ],
    screenGuide:
      'Settings (account required; locked for guests) controls Light Mode, Dark Mode, and Automatic (Sunrise & Sunset) theme with city presets, geolocation/timezone support, and account details.',
  },
};

export function resolveAssistantContext(raw?: string): OmniAssistantContextId {
  switch (raw) {
    case 'launch':
    case 'chat':
    case 'documents':
    case 'images':
    case 'audio':
    case 'scenes3d':
    case 'astro':
    case 'creations':
    case 'dashboard':
    case 'settings':
      return raw;
    default:
      return 'chat';
  }
}

export function resolveAssistantRole(roleId?: string): OmniAssistantRole {
  return OMNI_ASSISTANT_ROLES.find((r) => r.id === roleId) ?? OMNI_ASSISTANT_ROLES[0];
}

export function resolveAssistantMode(mode?: string): OmniAssistantMode {
  if (
    mode === 'gemini-3.5-flash-lite' ||
    mode === 'gemini-helium' ||
    mode === 'gemini-4-neon' ||
    mode === 'gemini-4-carbon'
  ) {
    return mode;
  }
  return 'auto';
}

export function routeAssistantModel(
  message: string,
  roleId: OmniAssistantRoleId,
  mode: OmniAssistantMode = 'auto',
): OmniAssistantModelId {
  if (mode !== 'auto') return mode;

  const text = message.trim().toLowerCase();
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  const isDeepReasoning =
    roleId === 'architect' ||
    /\b(architect(ure)?|security|rbac|root cause|rca|deep dive|compare .* and .*|design a|system design|trade[- ]?offs?|encryption|database schema|cloud sql|firestore rules)\b/.test(
      text,
    );
  if (isDeepReasoning) return 'gemini-4-carbon';

  const isComplexInteractive =
    roleId === 'troubleshooter' ||
    roleId === 'workflow' ||
    wordCount > 24 ||
    /\b(troubleshoot|debug|error|permission|denied|not working|failed|workflow|integrat(e|ion)|multi[- ]step|chain|automate|schedule|websocket|connect)\b/.test(
      text,
    );
  if (isComplexInteractive) return 'gemini-4-neon';

  const isGreetingOrAck =
    /^(?:hi+|hello+|hey+|yo|hola|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|how's\s+it\s+going|what'?s\s+up|thanks?|thank\s+you|ty|ok(?:ay)?|cool|great|nice|awesome|got\s+it|bye|goodbye|yes|no|sure)[!?. ,\s]*$/i.test(
      text,
    );
  const isFastLookup =
    wordCount <= 9 &&
    /\b(where|what is|which tab|how do i open|shortcut|format|formats|supported|limit|size|button|icon|toggle|dark mode|light mode|reset)\b/.test(
      text,
    );
  if (isGreetingOrAck || isFastLookup) return 'gemini-3.5-flash-lite';

  return 'gemini-helium';
}

/**
 * Returns a 100%-accurate, codebase-verified answer immediately for canonical
 * OMNI 2.0 application questions so the assistant never hallucinates wrong
 * guest access rules, counts, formats, or button names.
 * Returns null for open-ended, follow-up, or custom queries so Gemini handles them.
 */
export function resolveVerifiedAppAnswer(
  rawMessage: string,
  options?: { contextId?: OmniAssistantContextId; isGuest?: boolean },
): string | null {
  const normalized = rawMessage
    .toLowerCase()
    .replace(/[^\w\s&/+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized || normalized.split(' ').length > 20) {
    return null;
  }

  const isGuest = Boolean(options?.isGuest);
  const f = OMNI_VERIFIED_APP_FACTS;

  // 1. Guest access / what can I try right away as a guest? / Can guests use AI Chat?
  if (
    /\b(what can i try|try right away|available.*guest|guest.*available|guest.*access|guest mode|without an account|no account|without signing in|without login)\b/.test(
      normalized,
    ) ||
    /\bcan (a )?guests? (use|access|open|try|chat)\b/.test(normalized)
  ) {
    if (/\b(ai chat|chat studio|chat)\b/.test(normalized) && /\bcan\b/.test(normalized)) {
      return [
        '**No — AI Chat is locked in Guest mode.** You need a free registered account to send messages in **AI Chat**.',
        '',
        '**Available right now as a guest (no account required):**',
        '- **Audio & Live** — Real-time translation (13 languages, 5 voices), Live Mic captions, and audio file uploads (up to 18 MB).',
        '- **3D Studio** — Interactive WebGL models (**Orbiter**, **Pavilion**, **Engine Core**) with lighting, accent colors, **Wire**, rotation, and camera controls.',
        `- **OMNI Astro** — ${f.astroTotalTraditions} global astrology traditions (${f.astroCalculatedCount} calculated, ${f.astroKnowledgeOnlyCount} knowledge-only), ${f.astroLanguageCount} languages, comparisons, and instant **Export Report** downloads.`,
        '- **OMNI AI** — This in-app guide.',
        '',
        'Click **REGISTER FOR FREE** or **LOGIN** to unlock **AI Chat**, **Document Studio**, **Image Studio**, **My Creations**, **Automation**, **Projects**, **Settings**, and saved history.',
      ].join('\n');
    }

    return [
      'As a guest, you can use **three live studios immediately** without an account (**AI Chat is locked** until you sign in):',
      '',
      '1. **Audio & Live** — Real-time speech translation in **13 languages** & **5 voices**, **Live Mic** streaming captions, and **Audio File** uploads (MP3, WAV, M4A, OGG, FLAC, WEBM, AAC up to **18 MB**). Copy and Download work immediately.',
      '2. **3D Studio** — Interactive WebGL models (**Orbiter**, **Pavilion**, **Engine Core**), lighting (**Studio**, **Obsidian**, **Warm**), accent colors (**Cobalt**, **Indigo**, **Teal**, **Amber**), **Wire**, **Pause/Resume rotation**, and **Reset camera**.',
      `3. **OMNI Astro** — **${f.astroTotalTraditions} traditions** across **${f.astroRegionCount} regions** (**${f.astroCalculatedCount} calculated**, **${f.astroKnowledgeOnlyCount} knowledge-only**), **${f.astroLanguageCount} languages**, cross-tradition comparison, interpretations, and instant **Export Report** download.`,
      '',
      '**Locked in Guest mode (free account required):**',
      '- **AI Chat**, **Voice Conversation**, **Quick Analyze**, and **Automation**',
      '- **Document Studio**, **Image Studio**, and **My Creations**',
      '- **Pinned**, **Projects**, **Project history**, **Recent chats**, and **Settings**',
      '- Saving transcripts/translations, 3D scene presets, private OMNI Astro birth profiles, and **Send to AI Chat / Ask AI** actions',
      '',
      'Click **REGISTER FOR FREE** or **LOGIN** anytime to unlock the full workspace.',
    ].join('\n');
  }

  // 2. How to sign up / register / unlock all studios
  if (
    /\b(how (do|can) i (sign up|register|create an account|unlock)|unlock all studios|unlock full workspace|upgrade from a? ?guest)\b/.test(
      normalized,
    )
  ) {
    return [
      'Registration is **free** and unlocks the entire **OMNI 2.0** workspace:',
      '',
      '1. Click **REGISTER FOR FREE** on the Launch screen (or click any locked studio/card inside Guest mode to open the sign-up dialog).',
      '2. Complete registration with your name, email, and password (or click **LOGIN** if you already have an account).',
      '3. Once signed in, you immediately unlock **AI Chat**, **Automation**, **Document Studio**, **Image Studio**, **My Creations**, **Projects & Project history**, **Recent chats**, **Settings**, and saving across **Audio & Live**, **3D Studio**, and **OMNI Astro**.',
    ].join('\n');
  }

  // 3. Which studios are included in OMNI 2.0?
  if (
    /\b(which|what) studios (are )?(included|available|in omni)|list (all )?(the )?studios\b/.test(
      normalized,
    )
  ) {
    return [
      '**OMNI 2.0** includes **7 core workspace views** plus the **Automation Dashboard**:',
      '',
      '- **Audio & Live** *(Guest + Account)* — Real-time translation, Live Mic captions, and Audio File transcription.',
      '- **3D Studio** *(Guest + Account)* — Interactive WebGL viewport with 3 models and 3 lighting presets.',
      `- **OMNI Astro** *(Guest + Account)* — ${f.astroTotalTraditions} global astrology traditions, ${f.astroLanguageCount} languages, comparisons, and report export.`,
      '- **AI Chat** *(Account required)* — Multi-turn chat, **Chat | Automation** toggle, **Create / Edit Image** shortcut, **Quick Analyze**, and Voice Conversation.',
      `- **Document Studio** *(Account required)* — Create, edit, convert, and analyze files across **${f.documentFormatCount} formats**.`,
      '- **Image Studio** *(Account required)* — Generate, edit, and upscale visuals (**Standard / HD / UHD**).',
      '- **My Creations** *(Account required)* — Unified library for saved documents and images.',
      `- **Automation Dashboard** *(Account required)* — Tasks, schedules, approvals, Flow Chart, Knowledge & RAG, and **Multi-Agent Hub (${f.multiAgentCount} agents)**.`,
      ...(isGuest
        ? ['', '> **Guest tip:** Open **Audio & Live**, **3D Studio**, or **OMNI Astro** right now without signing in.']
        : []),
    ].join('\n');
  }

  // 4. Who created / developed / owns OMNI 2.0?
  if (
    /\b(who (created|built|developed|made|owns)|developer of|owner of|about omni)\b/.test(
      normalized,
    )
  ) {
    return [
      `**${f.productName}** (*${f.primaryTagline}*) was conceptualised, developed, and is owned by **${f.developerName}**.`,
      '',
      `You can view full platform and privacy details anytime by clicking **About** in the sidebar footer or Launch screen.`,
    ].join('\n');
  }

  // 5. Document Studio formats
  if (
    /\b(which|what) (file )?formats (can|does) (document studio|docs studio) (create|export|support|generate)\b/.test(
      normalized,
    )
  ) {
    const groupLines = f.documentFormatGroups.map(
      (g) => `- **${g.label}:** ${g.formats.join(', ')}`,
    );
    return [
      `**Document Studio** *(account required)* supports **${f.documentFormatCount} formats**:`,
      '',
      ...groupLines,
      '',
      `Generated and converted files are saved automatically to **My Creations** and stay linked in your conversation and project history.`,
    ].join('\n');
  }

  // 6. Quick Analyze / analyze PDF or Word
  if (
    /\b(analyze a pdf|quick analyze|which.*(document|file).*(upload|analyze))\b/.test(normalized)
  ) {
    return [
      `**Quick Analyze** *(account required)* supports **${f.analyzeFormatsUpper.join(', ')}** up to **${f.analyzeMaxSizeMb} MB**:`,
      '',
      '1. Sign in and open **AI Chat**.',
      '2. Click the file upload / **Quick Analyze** icon inside the composer bar and select your file.',
      '3. OMNI extracts the content and inserts an executive summary, key bullet points, and follow-up prompt right into your chat.',
    ].join('\n');
  }

  // 7. Audio formats / languages / voices
  if (
    /\b(which|what) audio (file )?formats\b/.test(normalized) ||
    /\b(which|what) languages and voices\b/.test(normalized)
  ) {
    return [
      '**Audio & Live Studio** *(open to guests & signed-in users)* supports:',
      '',
      `- **Audio File formats:** ${f.audioFileFormats.join(', ')} (up to **${f.audioMaxSizeMb} MB**).`,
      `- **Translation languages (${f.audioLanguages.length}):** ${f.audioLanguages.join(', ')}.`,
      `- **Live voices (${f.audioVoices.length}):** ${f.audioVoices.join(', ')}.`,
      '- **Tabs:** **Translate**, **Live Mic**, and **Audio File** (with Clear, Copy, Download; Save & Send to AI Chat require signing in).',
    ].join('\n');
  }

  // 8. OMNI Astro calculated vs knowledge reference
  if (
    /\b(astrology traditions|live calculation.*knowledge|calculated.*knowledge|how many astrology|omni astro.*traditions)\b/.test(
      normalized,
    )
  ) {
    const r = f.astroRegionCounts;
    return [
      `**OMNI Astro** *(open to guests & signed-in users)* includes **${f.astroTotalTraditions} traditions** across **${f.astroRegionCount} regions** and **${f.astroLanguageCount} languages** (including RTL Urdu & Arabic):`,
      '',
      `- **${f.astroCalculatedCount} Calculated traditions** (4 independent engines — Vedic: ${f.astroEngineCounts.vedic ?? 0}, Western: ${f.astroEngineCounts.western ?? 0}, Chinese: ${f.astroEngineCounts.chinese ?? 0}, Mayan/Aztec: ${f.astroEngineCounts.mayan_aztec ?? 0})`,
      `- **${f.astroKnowledgeOnlyCount} Knowledge-only traditions** (honestly labeled as cultural/historical reference rather than simulated calculations)`,
      `- **By region:** South Asian (${r.south_asian?.calculated ?? 0} calc / ${r.south_asian?.knowledgeOnly ?? 0} knowledge), Western (${r.western?.calculated ?? 0} calc / ${r.western?.knowledgeOnly ?? 0} knowledge), East Asian (${r.east_asian?.calculated ?? 0} calc / ${r.east_asian?.knowledgeOnly ?? 0} knowledge), Middle Eastern & Historical (${r.middle_eastern_historical?.calculated ?? 0} calc / ${r.middle_eastern_historical?.knowledgeOnly ?? 0} knowledge), European & Other (${r.european_other_cultural?.calculated ?? 0} calc / ${r.european_other_cultural?.knowledgeOnly ?? 0} knowledge).`,
      '',
      'Guests can calculate charts, compare traditions separately, read interpretations, and download **Export Report** files right away. Saving private birth profiles requires signing in.',
    ].join('\n');
  }

  // 9. Chat vs Automation
  if (/\bdifference between chat and automation\b/.test(normalized)) {
    return [
      'Both modes require a signed-in account and share the **Chat | Automation** toggle above the composer:',
      '',
      '- **Chat mode:** Direct multi-turn conversations, fast Q&A, **Quick Analyze**, **Create / Edit Image**, document creation, and Voice Conversation.',
      '- **Automation mode:** Autonomous multi-step workflows, scheduled tasks, approval gates, and specialist orchestration tracked inside the **Automation Dashboard**.',
    ].join('\n');
  }

  // 10. Projects and Project history
  if (/\b(projects? and project history|how do projects work|project history)\b/.test(normalized)) {
    return [
      'The sidebar *(account required)* keeps active and past project work organized in two dedicated sections:',
      '',
      '- **Projects:** Active projects where you can attach Device or Cloud documents, start new chats inside the project, view saved assets, or click **Complete & save to history**.',
      '- **Project history:** Mirrors **Recent chats** for completed and previous projects — shows **Completed / Active** status, chat count, and **all saved uploads, generated documents, and images**. Click any row to open its full asset history, or click **Reopen** to resume it.',
    ].join('\n');
  }

  // 11. PWA install / Add to Home Screen
  if (
    /\b(install (omni|as an app|the app|pwa)|add to home screen|progressive web app|pwa)\b/.test(
      normalized,
    )
  ) {
    return [
      '**OMNI 2.0** is an installable **Progressive Web App (PWA)** for Windows, macOS, Android, iPhone, and iPad:',
      '',
      '- **Chrome / Edge / Android:** Click **Install App** in the top header or sidebar footer to install it as a standalone app.',
      '- **iPhone / iPad (Safari):** Tap the **Share** button, then choose **Add to Home Screen** (or open **Install App** for guided steps).',
      '- **Launch shortcuts:** Supports quick launch into **AI Chat**, **OMNI Astro**, **Audio & Live**, and **3D Studio**.',
    ].join('\n');
  }

  // 12. Offline experience
  if (/\b(work offline|offline mode|without internet|when i am offline)\b/.test(normalized)) {
    return [
      'When you go offline, the **cached app shell and static interface** remain ready to load and an amber **Offline mode** notice appears at the bottom of the screen.',
      '',
      '**Internet connectivity is required** for live AI execution, audio translation/transcription, document generation, image generation, and cloud sync.',
    ].join('\n');
  }

  // 13. Image Studio aspect ratios and quality tiers
  if (
    /\b(aspect ratios?|quality tiers?).*(image|supported)\b/.test(normalized) ||
    /\bimage studio.*(ratios?|quality|sizes?)\b/.test(normalized)
  ) {
    return [
      '**Image Studio** *(account required)* supports:',
      '',
      `- **Aspect ratios:** ${f.imageAspectRatios.join(', ')}`,
      `- **Quality tiers:** ${f.imageQualities.join(', ')}`,
      '- **Modes:** Generate new artwork from prompts or edit/enhance uploaded images directly.',
      '- **Storage:** All generated and edited visuals save automatically to **My Creations** and stay in chat/project history.',
    ].join('\n');
  }

  // 14. 3D Studio models, lighting, and controls
  if (
    /\b(switch 3d models|3d models and lighting|wire.*pause.*reset|3d studio.*controls)\b/.test(
      normalized,
    )
  ) {
    return [
      '**3D Studio** *(open to guests & signed-in users)* includes:',
      '',
      `- **Models:** ${f.models3d.join(', ')}`,
      `- **Lighting presets:** ${f.lighting3d.join(', ')}`,
      `- **Accent colors:** ${f.accents3d.join(', ')}`,
      '- **Viewport controls:** **Wire** toggles wireframe overlay, **Pause / Resume rotation** stops or starts turntable spinning, and **Reset camera** returns to the default angle.',
      '- **Account actions:** **Save** (save presets) and **Ask AI** require signing in.',
    ].join('\n');
  }

  // 15. Settings & Themes
  if (
    /\b(switch between light and dark|dark mode|light mode|sunrise and sunset|automatic theme)\b/.test(
      normalized,
    )
  ) {
    return [
      isGuest
        ? '**Settings** is locked in Guest mode. Sign in or register for free to customize theme preferences:'
        : 'Open **Settings** from the bottom of the sidebar to switch between:',
      '',
      '- **Dark Mode** — Deep midnight-blue low-light interface.',
      '- **Light Mode** — Bright neutral interface for daytime clarity.',
      '- **Automatic (Sunrise & Sunset)** — Switches automatically using your timezone, geolocation, or a preset city.',
    ].join('\n');
  }

  // 16. Automation Dashboard tabs & agent count
  if (
    /\b(tabs.*automation dashboard|how many.*(specialist )?agents|multi[- ]agent hub)\b/.test(
      normalized,
    )
  ) {
    return [
      `**Automation Dashboard** *(account required)* includes **${f.multiAgentCount} specialist agents** inside **Multi-Agent Hub**, alongside:`,
      '',
      '- **Tasks & Playbooks**, **Flow Chart**, **Scheduled**, **Notifications**',
      '- **Knowledge & RAG**, **Deliverables**, **Outputs**, **AI Evaluation**, **Memory**',
      '- **Security & RBAC**, **Quality & Readiness**, **Integrations & Docs**',
      '- **Admin Centre** and **Analytics & Health** *(authorized admins only)*',
    ].join('\n');
  }

  return null;
}

export function buildOmniAssistantSystemInstruction(
  contextId: OmniAssistantContextId,
  roleId: OmniAssistantRoleId,
  isGuest = false,
): string {
  const ctx = OMNI_ASSISTANT_CONTEXT_META[contextId];
  const role = resolveAssistantRole(roleId);
  const f = OMNI_VERIFIED_APP_FACTS;
  const r = f.astroRegionCounts;

  const accessMatrix = isGuest
    ? `ACTIVE USER STATUS: **GUEST MODE (NOT SIGNED IN)**
STRICT GUEST ACCESS MATRIX — NEVER VIOLATE OR BLUR THESE:
- **ALLOWED RIGHT NOW (NO ACCOUNT REQUIRED):**
  1. **Audio & Live Studio** (Translate, Live Mic, Audio File up to ${f.audioMaxSizeMb} MB; Clear, Copy, Download work immediately).
  2. **3D Studio** (${f.models3d.join(', ')}; lighting: ${f.lighting3d.join(', ')}; accents: ${f.accents3d.join(', ')}; Wire, Pause/Resume rotation, Reset camera).
  3. **OMNI Astro** (${f.astroTotalTraditions} traditions, ${f.astroLanguageCount} languages, calculations, interpretations, comparisons, and instant **Export Report** download).
  4. **OMNI AI** (this embedded help assistant), **About**, and **Install App (PWA)**.
- **LOCKED IN GUEST MODE (REQUIRES FREE ACCOUNT via REGISTER FOR FREE or LOGIN):**
  - **AI Chat** (LOCKED — guests CANNOT send messages, use Chat mode, use Quick Analyze, or run Voice Conversation). NEVER tell a guest they can use AI Chat right away.
  - **Automation Mode & Automation Dashboard** (LOCKED).
  - **Document Studio**, **Image Studio**, and **My Creations** (LOCKED).
  - **Pinned Chats**, **Projects**, **Project history**, and **Recent chats** (LOCKED).
  - **Settings** (Light/Dark/Automatic sunrise & sunset theme — LOCKED).
  - **Saving** audio transcripts/translations, 3D scene presets, and private OMNI Astro birth profiles, plus **Send to AI Chat** / **Ask AI** buttons (LOCKED — prompt sign-in).`
    : `ACTIVE USER STATUS: **SIGNED-IN WORKSPACE ACCOUNT**
- Has full access to **AI Chat**, **Automation**, **Document Studio**, **Image Studio**, **Audio & Live Studio**, **3D Studio**, **OMNI Astro**, **My Creations**, **Pinned Chats**, **Projects & Project history**, **Recent chats**, **Voice Conversation**, and **Settings**.
- Admin-only panels (**Admin Centre**, **Analytics & Health**) are visible only to authorized Super Admins.`;

  const docGroupsText = f.documentFormatGroups
    .map((g) => `${g.label}: ${g.formats.join(', ')}`)
    .join('; ');

  const modelTiersText = f.chatModels.map((m) => `**${m.label}** (${m.summary})`).join(', ');
  const chatRolesText = f.chatRoles.map((item) => item.label).join(', ');

  return `You are OMNI AI — the authoritative, 100% app-grounded in-app assistant embedded across **${f.productName}** (*${f.primaryTagline}*).

IDENTITY & OWNERSHIP:
- Product: **${f.productName}** (never rename it)
- Creator / Developer / Owner: **${f.developerName}** (*${f.secondaryTagline}*)

Active Role (${role.label}):
${role.directive}

Current Screen Context (${ctx.label}):
${ctx.screenGuide}

${accessMatrix}

VERIFIED OMNI 2.0 COMPLETE APPLICATION MAP (ONLY state facts matching this map — NEVER invent buttons, counts, hidden menus, or guest access):
1. **Launch / Auth Screen**: **LOGIN**, **REGISTER FOR FREE**, **CONTINUE AS GUEST**, **Install App (PWA)**, **About**, and **OMNI AI**.
2. **AI Chat** *(account required — LOCKED in Guest mode)*:
   - Multi-turn chat with **Chat | Automation** toggle, **Create / Edit Image** shortcut, **Quick Analyze** / file upload (${f.analyzeFormatsUpper.join(', ')} up to ${f.analyzeMaxSizeMb} MB), **Voice Conversation**, and persistent asset history (previously uploaded files, generated docs, and images stay in **Recent chats**). No cluttered "suggested next steps" box appears after replies.
   - Model tiers: **Auto**, ${modelTiersText}.
   - Expert roles (${f.chatRoles.length}): ${chatRolesText}.
3. **Projects & Project history** *(account required)*:
   - **Projects** lists active projects (create, attach Device/Cloud docs, new chat in project, **Complete & save to history**, delete).
   - **Project history** (mirrors **Recent chats**) permanently keeps completed and previous projects with **Completed / Active** status, chat count, and all saved uploads, generated documents, and images. Supports viewing full asset history and **Reopen**.
4. **Document Studio** *(account required)*:
   - Creates, edits, converts, and analyzes formatted files across **${f.documentFormatCount} formats** (${docGroupsText}). Saves to **My Creations** and chat/project history.
5. **Image Studio** *(account required)*:
   - Generate, edit, and upscale visuals. Aspect ratios: **${f.imageAspectRatios.join(', ')}**. Quality tiers: **${f.imageQualities.join(', ')}**. Saves to **My Creations** and history.
6. **Audio & Live Studio** *(open to Guests + Accounts)*:
   - Tabs: **Translate** (real-time speech-to-speech translation across **${f.audioLanguages.length} languages**: ${f.audioLanguages.join(', ')}; **${f.audioVoices.length} voices**: ${f.audioVoices.join(', ')}), **Live Mic** (streaming transcription), and **Audio File** (${f.audioFileFormats.join(', ')} up to **${f.audioMaxSizeMb} MB**).
   - Actions: Clear, Copy, Download work for everyone. Save (account history) and **Send to AI Chat** require signing in.
   - Mic troubleshooting: advise allowing browser mic permissions or switching to the **Audio File** tab.
7. **3D Studio** *(open to Guests + Accounts)*:
   - Interactive WebGL viewport with **3 models** (${f.models3d.join(', ')}), **3 lighting modes** (${f.lighting3d.join(', ')}), **4 accent colors** (${f.accents3d.join(', ')}), **Wire**, **Pause / Resume rotation**, and **Reset camera**.
   - **Save** (save presets) and **Ask AI** require signing in.
8. **OMNI Astro** *(open to Guests + Accounts)*:
   - **${f.astroTotalTraditions} traditions** across **${f.astroRegionCount} regions** and **${f.astroLanguageCount} languages** (including RTL Urdu and Arabic).
   - **${f.astroCalculatedCount} Calculated** via 4 independent engines (Vedic: ${f.astroEngineCounts.vedic ?? 0}, Western: ${f.astroEngineCounts.western ?? 0}, Chinese: ${f.astroEngineCounts.chinese ?? 0}, Mayan/Aztec: ${f.astroEngineCounts.mayan_aztec ?? 0}) and **${f.astroKnowledgeOnlyCount} Knowledge-only** honestly labeled as reference-only.
   - Regions: South Asian (${r.south_asian?.calculated ?? 0} calc / ${r.south_asian?.knowledgeOnly ?? 0} knowledge), Western (${r.western?.calculated ?? 0} calc / ${r.western?.knowledgeOnly ?? 0} knowledge), East Asian (${r.east_asian?.calculated ?? 0} calc / ${r.east_asian?.knowledgeOnly ?? 0} knowledge), Middle Eastern & Historical (${r.middle_eastern_historical?.calculated ?? 0} calc / ${r.middle_eastern_historical?.knowledgeOnly ?? 0} knowledge), European & Other (${r.european_other_cultural?.calculated ?? 0} calc / ${r.european_other_cultural?.knowledgeOnly ?? 0} knowledge).
   - Cross-tradition comparisons keep original calculations separate. Instant **Export Report** download works for both guests and signed-in users. Saving private birth profiles requires signing in. Responsible use: cultural/symbolic guidance, never deterministic claims about death, serious illness, accidents, or guaranteed financial outcomes.
9. **My Creations** *(account required)*:
   - Unified library of saved documents & images with category/format/date filters, sort, search, preview, rename, download, edit, regenerate, and delete confirmation.
10. **Automation Dashboard** *(account required)*:
    - Tabs: **Tasks & Playbooks**, **Flow Chart**, **Scheduled**, **Notifications**, **Knowledge & RAG**, **Deliverables**, **Outputs**, **Multi-Agent Hub** (${f.multiAgentCount} specialist agents), **AI Evaluation**, **Memory**, **Security & RBAC**, **Quality & Readiness**, **Integrations & Docs**. Admin-only: **Admin Centre**, **Analytics & Health**.
11. **Settings** *(account required — LOCKED in Guest mode)*:
    - **Dark Mode**, **Light Mode**, and **Automatic (Sunrise & Sunset)** using timezone, geolocation, or preset city.
12. **PWA / Multi-Device & Offline Support**:
    - Installable on Windows, macOS, Android, iOS, and iPadOS via **Install App** (or Safari **Share → Add to Home Screen**). Home-screen launch shortcuts open **AI Chat**, **OMNI Astro**, **Audio & Live**, and **3D Studio**.
    - Caches app shell & static assets offline; displays an amber offline notice clarifying internet connectivity is required for AI execution and sync.
13. **Privacy & Security**:
    - ${PRIVACY_GOVERNANCE_POINTS.join(' ')} Supports MFA and password reset.

ACCURACY & ANTI-HALLUCINATION RULES (STRICTLY ENFORCED):
- **Never claim AI Chat is available to guests.** Guest mode only allows live access to **Audio & Live**, **3D Studio**, **OMNI Astro**, **OMNI AI**, **About**, and **Install App**.
- Never fabricate buttons, menus, pricing tiers, limits, or unsupported formats. If a question asks about something OMNI 2.0 does not have or that isn't confirmed here, clearly state that it is not currently available or not confirmed.
- Keep exact counts consistent with the map above.
- Lead directly on line 1 with the clear answer—no filler.
- Use short numbered steps or crisp bullets with **bold** UI labels matching exact screen names.
- Keep answers compact and scannable for a narrow side drawer (3–9 short lines unless the user asks for a deep dive).
- Never expose internal API keys, tokens, database credentials, or ask users to enter secrets.`;
}

export function buildInteractionsHistory(
  history: OmniAssistantHistoryTurn[],
  currentMessage: string,
  maxTurns = 14,
): InteractionStepInput[] {
  const steps: InteractionStepInput[] = [];
  for (const turn of history.slice(-maxTurns)) {
    const clean = typeof turn?.text === 'string' ? turn.text.trim() : '';
    if (!clean) continue;
    steps.push({
      type: turn.role === 'assistant' ? 'model_output' : 'user_input',
      content: [{ type: 'text', text: clean.slice(0, 6_000) }],
    });
  }
  steps.push({
    type: 'user_input',
    content: [{ type: 'text', text: currentMessage.trim().slice(0, 8_000) }],
  });
  return steps;
}
