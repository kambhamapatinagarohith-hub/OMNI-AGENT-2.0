export type UniversalDocumentFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'md'
  | 'txt'
  | 'rtf'
  | 'html'
  | 'json'
  | 'xml'
  | 'ods'
  | 'odp';

export const UNIVERSAL_DOCUMENT_FORMATS: readonly UniversalDocumentFormat[] = [
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'csv',
  'md',
  'txt',
  'rtf',
  'html',
  'json',
  'xml',
  'ods',
  'odp',
] as const;

export const DOCUMENT_FORMAT_GROUPS: ReadonlyArray<{
  label: string;
  formats: readonly UniversalDocumentFormat[];
}> = [
  { label: 'Documents', formats: ['pdf', 'docx', 'rtf', 'md', 'txt'] },
  { label: 'Spreadsheets', formats: ['xlsx', 'csv', 'ods'] },
  { label: 'Presentations', formats: ['pptx', 'odp'] },
  { label: 'Structured & Web', formats: ['html', 'json', 'xml'] },
] as const;

export type DocumentCategory =
  | 'report'
  | 'proposal'
  | 'business_plan'
  | 'resume'
  | 'cover_letter'
  | 'technical_doc'
  | 'sop'
  | 'meeting_minutes'
  | 'project_plan'
  | 'invoice'
  | 'quotation'
  | 'spreadsheet'
  | 'presentation'
  | 'template'
  | 'general';

export interface DocumentFormatMeta {
  id: UniversalDocumentFormat;
  label: string;
  shortLabel: string;
  extension: string;
  mimeType: string;
  sublabel: string;
}

export const DOCUMENT_FORMAT_META: Record<UniversalDocumentFormat, DocumentFormatMeta> = {
  pdf: {
    id: 'pdf',
    label: 'PDF Document',
    shortLabel: 'PDF',
    extension: 'pdf',
    mimeType: 'application/pdf',
    sublabel: 'Print-ready paginated layout',
  },
  docx: {
    id: 'docx',
    label: 'Word Document',
    shortLabel: 'DOCX',
    extension: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sublabel: 'Formatted Microsoft Word file',
  },
  xlsx: {
    id: 'xlsx',
    label: 'Excel Workbook',
    shortLabel: 'XLSX',
    extension: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    sublabel: 'Multi-sheet Excel spreadsheet',
  },
  pptx: {
    id: 'pptx',
    label: 'PowerPoint Deck',
    shortLabel: 'PPTX',
    extension: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    sublabel: 'Structured presentation slides',
  },
  csv: {
    id: 'csv',
    label: 'CSV Dataset',
    shortLabel: 'CSV',
    extension: 'csv',
    mimeType: 'text/csv; charset=utf-8',
    sublabel: 'Comma-separated tabular file',
  },
  md: {
    id: 'md',
    label: 'Markdown',
    shortLabel: 'MD',
    extension: 'md',
    mimeType: 'text/markdown; charset=utf-8',
    sublabel: 'Structured Markdown source',
  },
  txt: {
    id: 'txt',
    label: 'Plain Text',
    shortLabel: 'TXT',
    extension: 'txt',
    mimeType: 'text/plain; charset=utf-8',
    sublabel: 'Universal clean text file',
  },
  rtf: {
    id: 'rtf',
    label: 'Rich Text Document',
    shortLabel: 'RTF',
    extension: 'rtf',
    mimeType: 'application/rtf',
    sublabel: 'Cross-editor formatted rich text',
  },
  html: {
    id: 'html',
    label: 'HTML Report',
    shortLabel: 'HTML',
    extension: 'html',
    mimeType: 'text/html; charset=utf-8',
    sublabel: 'Standalone responsive web report',
  },
  json: {
    id: 'json',
    label: 'Structured JSON',
    shortLabel: 'JSON',
    extension: 'json',
    mimeType: 'application/json; charset=utf-8',
    sublabel: 'Machine-readable structured schema',
  },
  xml: {
    id: 'xml',
    label: 'Structured XML',
    shortLabel: 'XML',
    extension: 'xml',
    mimeType: 'application/xml; charset=utf-8',
    sublabel: 'Standard XML document tree',
  },
  ods: {
    id: 'ods',
    label: 'OpenDocument Sheet',
    shortLabel: 'ODS',
    extension: 'ods',
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
    sublabel: 'OpenDocument Calc spreadsheet',
  },
  odp: {
    id: 'odp',
    label: 'OpenDocument Slides',
    shortLabel: 'ODP',
    extension: 'odp',
    mimeType: 'application/vnd.oasis.opendocument.presentation',
    sublabel: 'OpenDocument Impress presentation',
  },
};

export interface StructuredDocumentSheet {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export interface StructuredDocumentSlide {
  title: string;
  subtitle?: string;
  bullets: string[];
  speakerNotes?: string;
}

export interface StructuredDocumentChart {
  title: string;
  chartType: 'bar' | 'line' | 'breakdown';
  labels: string[];
  values: number[];
  unit?: string;
}

export interface EmbeddedDocumentVisual {
  id: string;
  title: string;
  caption?: string;
  mimeType: string;
  svgMarkup?: string;
  dataUrl?: string;
  aspectRatio?: string;
  quality?: string;
  url?: string;
}

export interface StructuredDocumentSpec {
  title: string;
  subtitle?: string;
  category: DocumentCategory;
  summary: string;
  markdownContent: string;
  sheets: StructuredDocumentSheet[];
  slides: StructuredDocumentSlide[];
  chart?: StructuredDocumentChart;
  embeddedVisuals?: EmbeddedDocumentVisual[];
  version?: number;
  variantLabel?: string;
}

export interface GeneratedDocumentRecord {
  id: string;
  title: string;
  subtitle?: string;
  fileName: string;
  format: UniversalDocumentFormat;
  mimeType: string;
  category: DocumentCategory;
  sizeBytes: number;
  verified: boolean;
  verificationSummary: string;
  downloadUrl: string;
  previewUrl: string;
  groupId?: string;
  version?: number;
  versionId?: string;
  variantLabel?: string;
  sourcePrompt?: string;
  summary?: string;
  conversationId?: string;
  sourceStudio?: 'ai_chat' | 'document_studio' | 'image_studio';
  saveStatus?: 'saving' | 'saved' | 'pending' | 'failed';
  storageReference?: string;
  isDeleted?: boolean;
  idempotencyKey?: string;
  hasEmbeddedVisuals?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface DocumentPreviewPayload {
  document: GeneratedDocumentRecord;
  spec: StructuredDocumentSpec;
  extractedText?: string;
}

export interface DocumentIntentDetection {
  isDocumentRequest: boolean;
  confidence: number;
  formats: UniversalDocumentFormat[];
  category: DocumentCategory;
  suggestedTitle: string;
  reason: string;
}

export function isUniversalDocumentFormat(value: unknown): value is UniversalDocumentFormat {
  return (
    typeof value === 'string' &&
    UNIVERSAL_DOCUMENT_FORMATS.includes(value.toLowerCase().trim() as UniversalDocumentFormat)
  );
}

export function normalizeUniversalFormat(value: unknown): UniversalDocumentFormat | null {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase().trim();
  if (isUniversalDocumentFormat(lower)) return lower;
  if (lower === 'word' || lower === 'doc') return 'docx';
  if (lower === 'excel' || lower === 'xls' || lower === 'spreadsheet') return 'xlsx';
  if (lower === 'powerpoint' || lower === 'ppt' || lower === 'slides' || lower === 'deck') {
    return 'pptx';
  }
  if (lower === 'markdown') return 'md';
  if (lower === 'text' || lower === 'plain') return 'txt';
  if (lower === 'rich text' || lower === 'richtext') return 'rtf';
  if (lower === 'htm' || lower === 'webpage' || lower === 'web') return 'html';
  if (lower === 'calc') return 'ods';
  if (lower === 'impress') return 'odp';
  return null;
}

export function getDocumentCategoryLabel(category: DocumentCategory): string {
  switch (category) {
    case 'report':
      return 'Analytical Report';
    case 'proposal':
      return 'Proposal';
    case 'business_plan':
      return 'Business Plan';
    case 'resume':
      return 'Resume / CV';
    case 'cover_letter':
      return 'Cover Letter';
    case 'technical_doc':
      return 'Technical Doc';
    case 'sop':
      return 'SOP & Runbook';
    case 'meeting_minutes':
      return 'Meeting Minutes';
    case 'project_plan':
      return 'Project Plan';
    case 'invoice':
      return 'Invoice';
    case 'quotation':
      return 'Quotation';
    case 'spreadsheet':
      return 'Spreadsheet';
    case 'presentation':
      return 'Presentation';
    case 'template':
      return 'Structured Template';
    case 'general':
    default:
      return 'Document';
  }
}

export function buildDocumentFileName(
  title: string,
  format: UniversalDocumentFormat,
  variantLabel?: string
): string {
  const raw = `${title || 'omni-document'}${variantLabel ? `-${variantLabel}` : ''}`
    .trim()
    .toLowerCase()
    .replace(/\.(pdf|docx?|xlsx?|pptx?|csv|md|markdown|txt|rtf|html?|json|xml|ods|odp)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const base = raw || 'omni-document';
  return `${base}.${DOCUMENT_FORMAT_META[format].extension}`;
}

export function detectRequestedDocumentCategory(prompt: string): DocumentCategory {
  const lower = prompt.toLowerCase();
  if (/\b(cover\s+letter)\b/.test(lower)) return 'cover_letter';
  if (/\b(resume|curriculum\s+vitae|\bcv\b)\b/.test(lower)) return 'resume';
  if (/\b(invoice|billing\s+statement|tax\s+invoice)\b/.test(lower)) return 'invoice';
  if (/\b(quotation|price\s+quote|quote\s+template)\b/.test(lower)) return 'quotation';
  if (/\b(meeting\s+minutes|minutes\s+of\s+meeting|\bmom\b)\b/.test(lower)) {
    return 'meeting_minutes';
  }
  if (/\b(sop|standard\s+operating\s+procedure|runbook|playbook)\b/.test(lower)) return 'sop';
  if (/\b(business\s+plan)\b/.test(lower)) return 'business_plan';
  if (/\b(proposal|rfp\s+response|statement\s+of\s+work|\bsow\b)\b/.test(lower)) {
    return 'proposal';
  }
  if (/\b(project\s+plan|roadmap|implementation\s+plan|milestone\s+schedule|gantt)\b/.test(lower)) {
    return 'project_plan';
  }
  if (
    /\b(presentation|pitch\s+deck|slide\s+deck|slides|powerpoint|pptx|odp|keynote)\b/.test(lower)
  ) {
    return 'presentation';
  }
  if (
    /\b(excel|xlsx|ods|spreadsheet|workbook|financial\s+model|budget\s+tracker|expense\s+sheet|csv)\b/.test(
      lower
    )
  ) {
    return 'spreadsheet';
  }
  if (
    /\b(technical\s+doc|architecture\s+doc|implementation\s+guide|api\s+spec|system\s+design\s+doc|fdd|tdd)\b/.test(
      lower
    )
  ) {
    return 'technical_doc';
  }
  if (/\b(template|checklist|intake\s+form|structured\s+form|questionnaire)\b/.test(lower)) {
    return 'template';
  }
  if (/\b(report|whitepaper|briefing|executive\s+summary|audit|analysis)\b/.test(lower)) {
    return 'report';
  }
  return 'general';
}

export function extractRequestedDocumentFormats(prompt: string): UniversalDocumentFormat[] {
  const lower = prompt.toLowerCase();
  const matches: Array<{ format: UniversalDocumentFormat; index: number }> = [];

  const detectors: Array<{ format: UniversalDocumentFormat; regex: RegExp }> = [
    { format: 'pdf', regex: /\bpdf\b|\.pdf\b/i },
    { format: 'docx', regex: /\b(docx|word\s+doc(?:ument)?|ms\s+word|microsoft\s+word)\b|\.docx?\b/i },
    { format: 'xlsx', regex: /\b(xlsx|excel|spreadsheet|workbook)\b|\.xlsx?\b/i },
    { format: 'pptx', regex: /\b(pptx|powerpoint|slide\s+deck|pitch\s+deck|slides|presentation\s+deck)\b|\.pptx?\b/i },
    { format: 'csv', regex: /\bcsv\b|\.csv\b/i },
    { format: 'md', regex: /\b(markdown|md\s+file|as\s+md|in\s+md)\b|\.md\b/i },
    { format: 'txt', regex: /\b(txt\s+file|text\s+file|plain\s+text\s+file|as\s+txt|in\s+txt|\.txt)\b/i },
    { format: 'rtf', regex: /\b(rtf|rich\s+text(?:\s+file|\s+document)?)\b|\.rtf\b/i },
    { format: 'html', regex: /\b(html|webpage)\b|\.html?\b/i },
    { format: 'json', regex: /\bjson\b|\.json\b/i },
    { format: 'xml', regex: /\bxml\b|\.xml\b/i },
    { format: 'ods', regex: /\b(ods|opendocument\s+spreadsheet|openoffice\s+calc)\b|\.ods\b/i },
    { format: 'odp', regex: /\b(odp|opendocument\s+presentation|openoffice\s+impress)\b|\.odp\b/i },
  ];

  for (const detector of detectors) {
    const m = detector.regex.exec(lower);
    if (m) {
      matches.push({ format: detector.format, index: m.index });
    }
  }

  matches.sort((a, b) => a.index - b.index);
  const unique: UniversalDocumentFormat[] = [];
  for (const item of matches) {
    if (!unique.includes(item.format)) unique.push(item.format);
  }
  return unique;
}

function inferTitleFromPrompt(prompt: string, category: DocumentCategory): string {
  const clean = prompt
    .replace(/\s+/g, ' ')
    .trim()
    .replace(
      /^(please\s+|can\s+you\s+|could\s+you\s+|kindly\s+|help\s+me\s+)?(create|generate|make|build|prepare|draft|write|produce|export|compile|design)\s+(an?\s+)?/i,
      ''
    )
    .replace(
      /\b(in|as)\s+(pdf|docx|word|excel|xlsx|pptx|powerpoint|csv|markdown|md|txt|rtf|html|json|xml|ods|odp)(\s+(?:and|,)\s*(pdf|docx|word|excel|xlsx|pptx|powerpoint|csv|markdown|md|txt|rtf|html|json|xml|ods|odp))*\s*$/i,
      ''
    )
    .replace(/[?.!]+$/, '')
    .trim();

  if (clean.length >= 6) {
    const clipped = clean.length > 72 ? `${clean.slice(0, 69).trimEnd()}...` : clean;
    return clipped.charAt(0).toUpperCase() + clipped.slice(1);
  }
  return getDocumentCategoryLabel(category);
}

/**
 * Deterministic prompt-to-document intent classifier.
 * Identifies natural-language document generation requests while avoiding false
 * positives on explanatory questions ("What is a PDF?"), pure code requests,
 * or image-generation prompts.
 */
export function detectDocumentGenerationIntent(rawPrompt: string): DocumentIntentDetection {
  const prompt = String(rawPrompt || '').trim();
  const category = detectRequestedDocumentCategory(prompt);
  const explicitFormats = extractRequestedDocumentFormats(prompt);

  const emptyResult: DocumentIntentDetection = {
    isDocumentRequest: false,
    confidence: 0,
    formats: [],
    category,
    suggestedTitle: getDocumentCategoryLabel(category),
    reason: 'Conversational request',
  };

  if (prompt.length < 10) return emptyResult;

  const lower = prompt.toLowerCase();

  const isPureQuestion =
    /^(what\s+is|what\s+are|why\s+does|how\s+does|explain\s+what|define\s+|difference\s+between|compare\s+)/i.test(
      lower
    ) && !/\b(create|generate|export|download|prepare|draft|build|make)\b/i.test(lower);
  if (isPureQuestion) return emptyResult;

  const isVisualOnly =
    /\b(generate\s+(an?\s+)?image|draw\s+(an?\s+)?illustration|create\s+(an?\s+)?(image|logo|wallpaper|photo|portrait))\b/i.test(
      lower
    ) && explicitFormats.length === 0;
  if (isVisualOnly) return emptyResult;

  const hasCreationVerb =
    /\b(create|generate|make|build|prepare|draft|write|produce|export|compile|design|put\s+together|turn\s+this\s+into|convert\s+.{0,40}\s+(?:to|into))\b/i.test(
      lower
    );

  const hasDownloadOrFileHint =
    /\b(downloadable|file|document|doc|workbook|spreadsheet|deck|slides|template|form|sheet)\b/i.test(
      lower
    );

  const hasStrongArtifactNoun =
    /\b(resume|curriculum\s+vitae|\bcv\b|cover\s+letter|invoice|quotation|business\s+plan|project\s+proposal|standard\s+operating\s+procedure|\bsop\b|meeting\s+minutes|implementation\s+guide|analytical\s+report|project\s+plan|pitch\s+deck|slide\s+deck|financial\s+model|budget\s+tracker)\b/i.test(
      lower
    );

  const isPureCodePrompt =
    /\b(typescript|javascript|python|react\s+component|sql\s+query|regex|unit\s+test|function|algorithm)\b/i.test(
      lower
    ) &&
    explicitFormats.length === 0 &&
    !hasStrongArtifactNoun;
  if (isPureCodePrompt) return emptyResult;

  let isDoc = false;
  let confidence = 0;
  let reason = 'Conversational request';

  if (explicitFormats.length > 0 && (hasCreationVerb || hasDownloadOrFileHint || hasStrongArtifactNoun)) {
    isDoc = true;
    confidence = 0.95;
    reason = `Explicit document format(s) requested: ${explicitFormats.map((f) => f.toUpperCase()).join(', ')}`;
  } else if (hasCreationVerb && hasStrongArtifactNoun) {
    isDoc = true;
    confidence = 0.88;
    reason = `Structured ${getDocumentCategoryLabel(category)} generation requested`;
  } else if (
    /\b(export|download|save)\s+(this|that|the\s+above|as)\b/i.test(lower) &&
    explicitFormats.length > 0
  ) {
    isDoc = true;
    confidence = 0.92;
    reason = `Export to ${explicitFormats.map((f) => f.toUpperCase()).join(', ')} requested`;
  }

  if (!isDoc) return emptyResult;

  let formats = explicitFormats;
  if (formats.length === 0) {
    if (category === 'presentation') formats = ['pptx'];
    else if (category === 'spreadsheet') formats = ['xlsx'];
    else if (category === 'resume' || category === 'cover_letter' || category === 'invoice' || category === 'quotation') {
      formats = ['pdf'];
    } else {
      formats = ['docx'];
    }
  }

  return {
    isDocumentRequest: true,
    confidence,
    formats,
    category,
    suggestedTitle: inferTitleFromPrompt(prompt, category),
    reason,
  };
}
