export interface TranslationLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { code: 'es', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português' },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
];

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/webm',
  'audio/flac',
  'audio/aac',
]);

export const SUPPORTED_ANALYZE_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'csv',
  'txt',
  'md',
]);

export function resolveTranslationLanguage(code?: string | null): TranslationLanguageOption {
  const normalized = (code ?? '').trim().toLowerCase();
  return TRANSLATION_LANGUAGES.find((lang) => lang.code === normalized) ?? TRANSLATION_LANGUAGES[0];
}

export function normalizeAudioMimeType(fileName: string, rawMime?: string): string {
  const clean = (rawMime ?? '').trim().toLowerCase().split(';')[0];
  if (ALLOWED_AUDIO_MIME_TYPES.has(clean)) {
    return clean === 'audio/mp3' ? 'audio/mpeg' : clean === 'audio/x-wav' ? 'audio/wav' : clean === 'audio/x-m4a' || clean === 'audio/m4a' ? 'audio/mp4' : clean;
  }
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
    case 'mp4':
      return 'audio/mp4';
    case 'ogg':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'aac':
      return 'audio/aac';
    case 'webm':
      return 'audio/webm';
    default:
      return 'audio/webm';
  }
}

export function extractDocExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() ?? '' : '';
}

export function isSupportedAnalyzeDoc(fileName: string): boolean {
  return SUPPORTED_ANALYZE_EXTENSIONS.has(extractDocExtension(fileName));
}

export function parseStructuredAnalysisBullets(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const bullets: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (/^[-*•]\s+/.test(line)) {
      const cleaned = line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim();
      if (cleaned.length > 6 && cleaned.length < 240) {
        bullets.push(cleaned);
      }
    }
    if (bullets.length >= 10) break;
  }
  return bullets;
}
