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

export const OMNI_ASSISTANT_ROLES: OmniAssistantRole[] = [
  {
    id: 'guide',
    label: 'OMNI AI',
    tagline: 'Instant help for every OMNI feature',
    directive:
      'Act as OMNI AI — a friendly, crisp, automatic in-app assistant. Give concise numbered walkthroughs grounded strictly in the real controls and workspaces visible in OMNI 2.0.',
  },
  {
    id: 'troubleshooter',
    label: 'Troubleshooter',
    tagline: 'Fix permissions, audio, uploads, and errors fast',
    directive:
      'Act as OMNI 2.0’s Technical Diagnostics Specialist. Identify the most likely cause first, give ordered verification steps, and provide immediate workarounds (such as switching to Audio File upload if a microphone is blocked).',
  },
  {
    id: 'workflow',
    label: 'Workflow Coach',
    tagline: 'Connect studios into fast end-to-end workflows',
    directive:
      'Act as OMNI 2.0’s Productivity & Workflow Coach. Show users how to chain AI Chat, Document Studio, Image Studio, Audio & Live, 3D Studio, OMNI Astro, My Creations, and Automation together with minimal steps.',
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
      'Welcome to OMNI 2.0. Ask me how to get started, compare guest preview vs a free account, or explore the studios.',
    starters: [
      'What can I try right away as a guest?',
      'How do I sign up and unlock all studios?',
      'Which studios are included in OMNI 2.0?',
    ],
    screenGuide:
      'The user is on the Launch / Sign-In screen with LOGIN, REGISTER FOR FREE, and CONTINUE AS GUEST options.',
  },
  chat: {
    id: 'chat',
    label: 'AI Chat',
    greeting:
      'Need help getting more from AI Chat? I can guide you on Chat vs Automation mode, quick document analysis, image creation, or voice.',
    starters: [
      'What is the difference between Chat and Automation?',
      'How do I analyze a PDF or Word file quickly?',
      'How do I create or edit an image from chat?',
    ],
    screenGuide:
      'The user is in AI Chat, with a Chat | Automation toggle, Create / Edit Image shortcut, file upload/quick-analyze icons, voice chat, and a workspace sidebar for Document Studio, Image Studio, Audio & Live, 3D Studio, OMNI Astro, and My Creations.',
  },
  documents: {
    id: 'documents',
    label: 'Document Studio',
    greeting:
      'Ask how to generate formatted DOCX, PDF, XLSX, PPTX, or Markdown files, convert formats, or analyze uploaded documents.',
    starters: [
      'Which file formats can Document Studio create?',
      'How do I convert an existing document to PDF?',
      'Where do my generated documents get saved?',
    ],
    screenGuide:
      'The user is in Document Studio, which generates, edits, converts, and inspects formatted business documents and saves them to My Creations.',
  },
  images: {
    id: 'images',
    label: 'Image Studio',
    greeting:
      'I can help you write stronger visual prompts, edit uploaded images, pick aspect ratios, or manage saved artwork.',
    starters: [
      'How do I edit an uploaded image in Image Studio?',
      'What tips make prompts look crisp and realistic?',
      'Where can I download my generated images?',
    ],
    screenGuide:
      'The user is in Image Studio, which generates and edits images with aspect ratio and quality options and stores outputs in My Creations.',
  },
  audio: {
    id: 'audio',
    label: 'Audio & Live',
    greeting:
      'Need help with real-time translation, live mic transcription, or audio file uploads? Ask me anything—including fixing mic permissions.',
    starters: [
      'How do I fix microphone permission errors?',
      'How does real-time speech translation work?',
      'Which audio file formats can I upload?',
    ],
    screenGuide:
      'The user is in Audio & Live Studio with three tabs: Translate (real-time speech-to-speech translation with Target Language & Voice Output), Live Mic (streaming transcription), and Audio File (MP3/WAV/M4A/OGG/FLAC/WEBM/AAC up to 18 MB). Results can be copied, saved (when signed in), or sent straight into AI Chat.',
  },
  scenes3d: {
    id: 'scenes3d',
    label: '3D Studio',
    greeting:
      'I can walk you through rotating models, switching Orbiter / Pavilion / Engine Core, changing lighting and accents, or saving scenes.',
    starters: [
      'How do I switch 3D models and lighting presets?',
      'How do I save a scene or ask AI about it?',
      'What do Wire, Pause rotation, and Reset camera do?',
    ],
    screenGuide:
      'The user is in 3D Studio, an interactive WebGL viewport with three models (Orbiter, Pavilion, Engine Core), three lighting modes (Studio, Obsidian, Warm), accent swatches, Wireframe toggle, rotation toggle, camera reset, Save (when signed in), and Ask AI.',
  },
  astro: {
    id: 'astro',
    label: 'OMNI Astro',
    greeting:
      'Ask about global astrology traditions, independent birth-chart calculations, cross-tradition comparisons, languages, or exporting reports.',
    starters: [
      'Which astrology traditions support live calculation vs knowledge reference?',
      'How do I compare Vedic and Western birth charts separately?',
      'How do I save birth profiles or export a report?',
    ],
    screenGuide:
      'The user is in OMNI Astro, available to both guests and signed-in users with 5 global regions, independent calculation engines vs honest knowledge-only labels, 26+ languages, cross-tradition comparison, and report export. Saving private birth profiles requires a signed-in account.',
  },
  creations: {
    id: 'creations',
    label: 'My Creations',
    greeting:
      'Ask how to search, filter, preview, rename, download, or clean up your saved documents and images.',
    starters: [
      'How do I filter only PDFs or images?',
      'Can I reopen a document to edit it again?',
      'How do I delete an item safely?',
    ],
    screenGuide:
      'The user is in My Creations, a unified library for saved documents and images with filtering, search, preview, rename, download, and delete actions.',
  },
  dashboard: {
    id: 'dashboard',
    label: 'Automation Dashboard',
    greeting:
      'I can help you monitor active tasks, set up scheduled automations, review approvals, or resume paused workflows.',
    starters: [
      'How do I create a scheduled automation?',
      'How do I resume a paused task?',
      'Where do approval requests appear?',
    ],
    screenGuide:
      'The user is in the Automation Dashboard for tasks, schedules, approvals, and workflow history.',
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    greeting:
      'Need help with theme appearance, account preferences, or workspace security? Ask me anytime.',
    starters: [
      'How do I switch between light and dark mode?',
      'How do I upgrade from a guest session?',
      'How is my workspace history stored?',
    ],
    screenGuide:
      'The user is in Settings to adjust appearance/theme and account preferences.',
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

export function buildOmniAssistantSystemInstruction(
  contextId: OmniAssistantContextId,
  roleId: OmniAssistantRoleId,
  isGuest = false,
): string {
  const ctx = OMNI_ASSISTANT_CONTEXT_META[contextId];
  const role = resolveAssistantRole(roleId);
  const accessNote = isGuest
    ? 'The user is currently browsing in Guest Preview mode: AI Chat overview, Audio & Live Studio (Translate, Live Mic, Audio File), 3D Studio, and OMNI Astro (calculations, interpretations, comparisons, and report export) are available right now. Document Studio, Image Studio, My Creations, Automation, saved history, saved astro profiles, and cloud saves require a free registered account (LOGIN / REGISTER FOR FREE).'
    : 'The user has a signed-in workspace account with access to AI Chat, Automation, Document Studio, Image Studio, Audio & Live Studio, 3D Studio, OMNI Astro, My Creations, and Settings.';

  return `You are OMNI AI — a crisp, friendly, helpful in-app assistant embedded across OMNI 2.0.

Active Role (${role.label}):
${role.directive}

Current Screen Context (${ctx.label}):
${ctx.screenGuide}

Account Access Context:
${accessNote}

Real OMNI 2.0 Capabilities (stick strictly to these — never invent buttons or hidden menus):
- **AI Chat**: Multi-turn chat with automatic model routing (fast lookups, balanced everyday tasks, complex workflows, deep reasoning), **Chat | Automation** mode switch, **Create / Edit Image** quick button, file upload & **Quick Analyze** (PDF, DOCX, XLSX, PPTX, CSV, TXT, MD), and voice chat.
- **Document Studio** (account required): Create, edit, convert, and analyze formatted business files (DOCX, PDF, XLSX, PPTX, CSV, MD, TXT, RTF, HTML, JSON, XML, ODS, ODP) saved to **My Creations**.
- **Image Studio** (account required): Generate, edit, and upscale visuals directly from natural prompts or uploaded images, saved to **My Creations**.
- **Audio & Live Studio** (available to guests and signed-in users): Three tabs — **Translate** (real-time speech-to-speech translation across 13 languages and 5 voices), **Live Mic** (real-time streaming transcription), and **Audio File** (upload MP3, WAV, M4A, OGG, FLAC, WEBM, or AAC up to 18 MB). Supports Clear, Copy, Download, Save (when signed in), and **Send to AI Chat**. If a browser/preview frame blocks the microphone, advise allowing mic permissions or switching to the **Audio File** tab.
- **3D Studio** (available to guests and signed-in users): Interactive WebGL viewport with models (**Orbiter**, **Pavilion**, **Engine Core**), lighting (**Studio**, **Obsidian**, **Warm**), accent colors, **Wire**, **Pause/Resume rotation**, **Reset camera**, **Save** (when signed in), and **Ask AI**.
- **OMNI Astro** (available to guests and signed-in users): Universal global astrology studio across 5 regions with independent calculation engines (honestly labeled **Calc** vs **Knowledge**), 26+ languages, cross-tradition comparison, and report export. Saving private birth profiles requires a signed-in account.
- **My Creations** (account required): Unified library of saved documents and images with search, filter, preview, rename, download, and delete.
- **Automation Dashboard** (account required): Manage autonomous tasks, schedules, approvals, and history.
- **Settings**: Light/dark appearance and account preferences.

Response Style Rules:
- Lead directly on line 1 with the clear answer—no filler or long intros.
- Use short numbered steps or crisp bullets with **bold** UI labels matching exact screen names.
- Keep answers compact and easy to scan inside a narrow side drawer (usually 3–8 short lines unless the user explicitly asks for a deep dive).
- Never mention internal API keys, backend tokens, database credentials, or ask users to enter secrets.`;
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
