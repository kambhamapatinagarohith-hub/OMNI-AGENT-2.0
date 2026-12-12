export type DocumentSource = 'device' | 'cloud' | 'workspace_note';

export type CloudProviderId =
  | 'google_docs'
  | 'google_sheets'
  | 'google_slides'
  | 'google_drive'
  | 'onedrive'
  | 'dropbox'
  | 'notion'
  | 'icloud'
  | 'cloud_url'
  | 'saved_note';

export type DocumentCategory =
  | 'pdf'
  | 'word'
  | 'spreadsheet'
  | 'presentation'
  | 'text'
  | 'code'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'document';

export interface AttachedDocument {
  id: string;
  name: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  source: DocumentSource;
  cloudProvider?: CloudProviderId;
  cloudUrl?: string;
  formatLabel: string;
  category: DocumentCategory;
  textContent?: string;
  base64Data?: string;
  addedAt: string;
}

export interface CloudFormatPreset {
  id: CloudProviderId;
  label: string;
  shortLabel: string;
  defaultExtension: string;
  defaultMimeType: string;
  placeholderUrl: string;
  description: string;
}

export const CLOUD_LIBRARY_STORAGE_KEY = 'omniagent_cloud_library_v1';
export const MAX_DOCUMENT_TEXT_CHARS = 60_000;
export const MAX_INLINE_BINARY_BYTES = 8 * 1024 * 1024; // 8 MB

export const ACCEPTED_DEVICE_DOCUMENT_INPUT =
  '.pdf,.doc,.docx,.xls,.xlsx,.csv,.tsv,.ppt,.pptx,.odt,.ods,.odp,.txt,.md,.markdown,.rtf,.json,.jsonl,.xml,.yaml,.yml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.java,.go,.rs,.rb,.php,.sql,.sh,.log,.svg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,.mp3,.wav,.m4a,.ogg,.flac,.aac,.mp4,.webm,.mov,.zip,*/*';

export const CLOUD_FORMAT_PRESETS: CloudFormatPreset[] = [
  {
    id: 'google_docs',
    label: 'Google Docs',
    shortLabel: 'G-Doc',
    defaultExtension: 'gdoc',
    defaultMimeType: 'application/vnd.google-apps.document',
    placeholderUrl: 'https://docs.google.com/document/d/...',
    description: 'Docs link or exported text document',
  },
  {
    id: 'google_sheets',
    label: 'Google Sheets',
    shortLabel: 'G-Sheet',
    defaultExtension: 'gsheet',
    defaultMimeType: 'application/vnd.google-apps.spreadsheet',
    placeholderUrl: 'https://docs.google.com/spreadsheets/d/...',
    description: 'Spreadsheet link or CSV export',
  },
  {
    id: 'google_slides',
    label: 'Google Slides',
    shortLabel: 'G-Slide',
    defaultExtension: 'gslides',
    defaultMimeType: 'application/vnd.google-apps.presentation',
    placeholderUrl: 'https://docs.google.com/presentation/d/...',
    description: 'Presentation deck link or text export',
  },
  {
    id: 'google_drive',
    label: 'Google Drive File',
    shortLabel: 'Drive',
    defaultExtension: 'pdf',
    defaultMimeType: 'application/pdf',
    placeholderUrl: 'https://drive.google.com/file/d/...',
    description: 'PDF, DOCX, or shared Drive file',
  },
  {
    id: 'onedrive',
    label: 'OneDrive / Microsoft 365',
    shortLabel: 'OneDrive',
    defaultExtension: 'docx',
    defaultMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    placeholderUrl: 'https://1drv.ms/... or SharePoint URL',
    description: 'Word, Excel, or PowerPoint cloud file',
  },
  {
    id: 'dropbox',
    label: 'Dropbox',
    shortLabel: 'Dropbox',
    defaultExtension: 'pdf',
    defaultMimeType: 'application/octet-stream',
    placeholderUrl: 'https://www.dropbox.com/s/...',
    description: 'Shared Dropbox file or document',
  },
  {
    id: 'notion',
    label: 'Notion Page / Doc',
    shortLabel: 'Notion',
    defaultExtension: 'md',
    defaultMimeType: 'text/markdown',
    placeholderUrl: 'https://www.notion.so/...',
    description: 'Cloud wiki page or markdown export',
  },
  {
    id: 'icloud',
    label: 'iCloud Drive',
    shortLabel: 'iCloud',
    defaultExtension: 'pdf',
    defaultMimeType: 'application/octet-stream',
    placeholderUrl: 'https://www.icloud.com/iclouddrive/...',
    description: 'Pages, Numbers, Keynote, or PDF',
  },
  {
    id: 'cloud_url',
    label: 'Direct Cloud File URL',
    shortLabel: 'Cloud URL',
    defaultExtension: 'txt',
    defaultMimeType: 'text/plain',
    placeholderUrl: 'https://example.com/report.pdf or .csv / .md / .json',
    description: 'Any HTTPS cloud-hosted document link',
  },
];

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'jsonl',
  'xml',
  'yaml',
  'yml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'env',
  'ini',
  'toml',
  'conf',
  'log',
  'svg',
  'rtf',
  'tex',
  'properties',
  'cfg',
  'proto',
  'graphql',
  'prisma',
  'vue',
  'svelte',
  'kt',
  'swift',
  'dart',
  'scala',
  'r',
  'lua',
  'bat',
  'cmd',
]);

const CODE_EXTENSIONS = new Set([
  'json',
  'jsonl',
  'xml',
  'yaml',
  'yml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'toml',
]);

export function generateDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `doc_${crypto.randomUUID()}`;
  }
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function extractFileExtension(fileName: string): string {
  const clean = fileName.split('?')[0].split('#')[0].trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function classifyDocumentFormat(
  fileName: string,
  mimeType = ''
): {
  extension: string;
  formatLabel: string;
  category: DocumentCategory;
} {
  const ext = extractFileExtension(fileName);
  const lowerMime = mimeType.toLowerCase();

  if (ext === 'pdf' || lowerMime === 'application/pdf') {
    return { extension: ext || 'pdf', formatLabel: 'PDF', category: 'pdf' };
  }
  if (
    ext === 'doc' ||
    ext === 'docx' ||
    ext === 'odt' ||
    ext === 'rtf' ||
    ext === 'pages' ||
    lowerMime.includes('wordprocessingml') ||
    lowerMime === 'application/msword'
  ) {
    return {
      extension: ext || 'docx',
      formatLabel: (ext || 'DOCX').toUpperCase(),
      category: 'word',
    };
  }
  if (
    ext === 'xls' ||
    ext === 'xlsx' ||
    ext === 'csv' ||
    ext === 'tsv' ||
    ext === 'ods' ||
    ext === 'numbers' ||
    lowerMime.includes('spreadsheetml') ||
    lowerMime === 'text/csv' ||
    lowerMime === 'application/vnd.ms-excel'
  ) {
    return {
      extension: ext || 'xlsx',
      formatLabel: (ext || 'XLSX').toUpperCase(),
      category: 'spreadsheet',
    };
  }
  if (
    ext === 'ppt' ||
    ext === 'pptx' ||
    ext === 'odp' ||
    ext === 'key' ||
    lowerMime.includes('presentationml') ||
    lowerMime === 'application/vnd.ms-powerpoint'
  ) {
    return {
      extension: ext || 'pptx',
      formatLabel: (ext || 'PPTX').toUpperCase(),
      category: 'presentation',
    };
  }
  if (
    lowerMime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'tiff', 'tif', 'heic', 'heif', 'avif', 'ico'].includes(ext)
  ) {
    return {
      extension: ext || 'img',
      formatLabel: (ext || 'IMG').toUpperCase(),
      category: 'image',
    };
  }
  if (lowerMime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) {
    return {
      extension: ext || 'audio',
      formatLabel: (ext || 'AUDIO').toUpperCase(),
      category: 'audio',
    };
  }
  if (lowerMime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv'].includes(ext)) {
    return {
      extension: ext || 'video',
      formatLabel: (ext || 'VIDEO').toUpperCase(),
      category: 'video',
    };
  }
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext) || lowerMime.includes('zip')) {
    return {
      extension: ext || 'zip',
      formatLabel: (ext || 'ZIP').toUpperCase(),
      category: 'archive',
    };
  }
  if (CODE_EXTENSIONS.has(ext) || lowerMime === 'application/json') {
    return {
      extension: ext || 'code',
      formatLabel: (ext || 'CODE').toUpperCase(),
      category: 'code',
    };
  }
  if (
    ext === 'txt' ||
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'log' ||
    lowerMime.startsWith('text/')
  ) {
    return {
      extension: ext || 'txt',
      formatLabel: ext === 'markdown' ? 'MD' : (ext || 'TXT').toUpperCase(),
      category: 'text',
    };
  }

  return {
    extension: ext || 'file',
    formatLabel: ext ? ext.toUpperCase() : 'FILE',
    category: 'document',
  };
}

export function isTextReadableFile(fileName: string, mimeType = ''): boolean {
  const ext = extractFileExtension(fileName);
  const lowerMime = mimeType.toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'application/javascript' ||
    lowerMime === 'application/typescript'
  ) {
    return true;
  }
  return false;
}

export function isOfficeExtractableFile(fileName: string, mimeType = ''): boolean {
  const ext = extractFileExtension(fileName);
  const lowerMime = mimeType.toLowerCase();
  return (
    ext === 'docx' ||
    ext === 'xlsx' ||
    ext === 'pptx' ||
    ext === 'odt' ||
    ext === 'ods' ||
    ext === 'odp' ||
    ext === 'zip' ||
    lowerMime.includes('officedocument') ||
    lowerMime.includes('zip')
  );
}

export function isGeminiInlineMimeType(mimeType = ''): boolean {
  const lower = mimeType.toLowerCase().split(';')[0].trim();
  return (
    lower === 'application/pdf' ||
    lower === 'image/png' ||
    lower === 'image/jpeg' ||
    lower === 'image/jpg' ||
    lower === 'image/webp' ||
    lower === 'image/gif' ||
    lower === 'image/heic' ||
    lower === 'image/heif' ||
    lower === 'audio/wav' ||
    lower === 'audio/mp3' ||
    lower === 'audio/mpeg' ||
    lower === 'audio/aac' ||
    lower === 'audio/ogg' ||
    lower === 'audio/flac' ||
    lower === 'audio/mp4' ||
    lower === 'audio/x-m4a' ||
    lower === 'audio/webm' ||
    lower === 'video/mp4' ||
    lower === 'video/webm' ||
    lower === 'video/quicktime'
  );
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Cloud ref';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function inferDocumentNameFromUrl(rawUrl: string, fallback = 'Cloud Document'): string {
  try {
    const url = new URL(rawUrl.trim());
    const segments = url.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && !['edit', 'view', 'preview', 'sharing'].includes(last.toLowerCase())) {
      return decodeURIComponent(last).slice(0, 80);
    }
    return `${url.hostname.replace(/^www\./, '')} document`;
  } catch {
    return fallback;
  }
}

export function normalizeCloudUrl(
  rawUrl: string,
  provider?: CloudProviderId
): {
  validUrl: string | null;
  exportUrl: string | null;
  detectedProvider: CloudProviderId;
} {
  const trimmed = rawUrl.trim();
  const fallbackProvider: CloudProviderId = provider ?? 'cloud_url';
  if (!trimmed) {
    return { validUrl: null, exportUrl: null, detectedProvider: fallbackProvider };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { validUrl: null, exportUrl: null, detectedProvider: fallbackProvider };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { validUrl: null, exportUrl: null, detectedProvider: fallbackProvider };
  }

  const host = parsed.hostname.toLowerCase();

  // Google Docs
  const docMatch = parsed.pathname.match(/^\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (host === 'docs.google.com' && docMatch) {
    return {
      validUrl: parsed.toString(),
      exportUrl: `https://docs.google.com/document/d/${docMatch[1]}/export?format=txt`,
      detectedProvider: 'google_docs',
    };
  }

  // Google Sheets
  const sheetMatch = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (host === 'docs.google.com' && sheetMatch) {
    return {
      validUrl: parsed.toString(),
      exportUrl: `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv`,
      detectedProvider: 'google_sheets',
    };
  }

  // Google Slides
  const slidesMatch = parsed.pathname.match(/^\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  if (host === 'docs.google.com' && slidesMatch) {
    return {
      validUrl: parsed.toString(),
      exportUrl: `https://docs.google.com/presentation/d/${slidesMatch[1]}/export/txt`,
      detectedProvider: 'google_slides',
    };
  }

  // Google Drive file
  const driveMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (host === 'drive.google.com' && driveMatch) {
    return {
      validUrl: parsed.toString(),
      exportUrl: `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`,
      detectedProvider: 'google_drive',
    };
  }

  if (host.includes('dropbox.com')) {
    const dropboxUrl = new URL(parsed.toString());
    dropboxUrl.searchParams.set('dl', '1');
    return {
      validUrl: parsed.toString(),
      exportUrl: dropboxUrl.toString(),
      detectedProvider: 'dropbox',
    };
  }

  if (host.includes('1drv.ms') || host.includes('onedrive.live.com') || host.includes('sharepoint.com')) {
    return {
      validUrl: parsed.toString(),
      exportUrl: parsed.toString(),
      detectedProvider: 'onedrive',
    };
  }

  if (host.includes('notion.so') || host.includes('notion.site')) {
    return {
      validUrl: parsed.toString(),
      exportUrl: parsed.toString(),
      detectedProvider: 'notion',
    };
  }

  if (host.includes('icloud.com')) {
    return {
      validUrl: parsed.toString(),
      exportUrl: parsed.toString(),
      detectedProvider: 'icloud',
    };
  }

  return {
    validUrl: parsed.toString(),
    exportUrl: parsed.toString(),
    detectedProvider: fallbackProvider,
  };
}

export function truncateDocumentText(text: string, maxChars = MAX_DOCUMENT_TEXT_CHARS): string {
  const normalized = text.trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars)}\n\n[Document truncated after ${maxChars.toLocaleString()} characters]`;
}

export function buildDocumentContextPrompt(
  documents: Array<
    Pick<
      AttachedDocument,
      'name' | 'formatLabel' | 'mimeType' | 'source' | 'cloudProvider' | 'cloudUrl' | 'textContent' | 'sizeBytes'
    >
  >,
  options?: { maxCharsPerDoc?: number; maxTotalChars?: number }
): string {
  if (!Array.isArray(documents) || documents.length === 0) return '';

  const maxTotalChars = options?.maxTotalChars ?? 90_000;
  const adaptivePerDocCap = Math.max(
    3_500,
    Math.min(options?.maxCharsPerDoc ?? 16_000, Math.floor(maxTotalChars / documents.length))
  );

  let remainingBudget = maxTotalChars;
  const blocks = documents.map((doc, idx) => {
    const sourceDesc =
      doc.source === 'cloud'
        ? `Cloud (${doc.cloudProvider ?? 'link'}${doc.cloudUrl ? `: ${doc.cloudUrl}` : ''})`
        : doc.source === 'workspace_note'
          ? 'Saved Workspace Note'
          : `Device file (${formatFileSize(doc.sizeBytes)})`;

    const header = `--- Attached Document ${idx + 1}: "${doc.name}" [${doc.formatLabel} · ${doc.mimeType} · ${sourceDesc}] ---`;
    const allowedForThisDoc = Math.max(1500, Math.min(adaptivePerDocCap, remainingBudget));
    const body = doc.textContent?.trim()
      ? truncateDocumentText(doc.textContent, allowedForThisDoc)
      : '(Binary/visual or linked cloud document; inspect inline attachment or metadata above.)';
    remainingBudget = Math.max(0, remainingBudget - body.length);
    return `${header}\n${body}`;
  });

  return `The user has attached ${documents.length} project/workspace document(s) for reference:\n\n${blocks.join('\n\n')}`;
}

export function getCloudPreset(provider?: CloudProviderId): CloudFormatPreset {
  return (
    CLOUD_FORMAT_PRESETS.find((p) => p.id === provider) ??
    CLOUD_FORMAT_PRESETS[CLOUD_FORMAT_PRESETS.length - 1]
  );
}

export function stripLargeBinaryForStorage(doc: AttachedDocument): AttachedDocument {
  if (!doc.base64Data) return doc;
  const copy = { ...doc };
  delete copy.base64Data;
  return copy;
}

export function loadCloudLibraryFromStorage(): AttachedDocument[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CLOUD_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AttachedDocument =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.formatLabel === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCloudLibraryToStorage(docs: AttachedDocument[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const compact = docs.map(stripLargeBinaryForStorage);
  try {
    window.localStorage.setItem(CLOUD_LIBRARY_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    const minimal = compact.map((d) => ({
      ...d,
      textContent: d.textContent ? d.textContent.slice(0, 8000) : undefined,
    }));
    try {
      window.localStorage.setItem(CLOUD_LIBRARY_STORAGE_KEY, JSON.stringify(minimal));
    } catch {
      // Ignore storage quota overflow gracefully
    }
  }
}
