export const MAX_CHAT_MESSAGES = 50_000;
export const MAX_PROMPT_CHARS = 120_000;
export const MAX_DOCUMENTS_PER_REQUEST = 20;
export const MAX_TOTAL_HISTORY_CHARS = 50_000_000;

export interface ChatValidationSuccess {
  ok: true;
  latestUserText: string;
  messageCount: number;
  documentCount: number;
}

export interface ChatValidationFailure {
  ok: false;
  httpStatus: number;
  code: 'invalid_payload' | 'empty_prompt' | 'too_many_messages' | 'prompt_too_long' | 'too_many_documents';
  message: string;
  field: string;
}

export type ChatValidationResult = ChatValidationSuccess | ChatValidationFailure;

export function validateChatRequestInput(body: unknown): ChatValidationResult {
  if (!body || typeof body !== 'object') {
    return {
      ok: false,
      httpStatus: 400,
      code: 'invalid_payload',
      message: 'Please send a valid message payload before submitting.',
      field: 'body',
    };
  }

  const candidate = body as {
    messages?: unknown;
    documents?: unknown;
    mediaIds?: unknown;
    cloudLibrary?: unknown;
  };

  if (!Array.isArray(candidate.messages) || candidate.messages.length === 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'empty_prompt',
      message: 'Please enter a message or attach a document before sending.',
      field: 'messages',
    };
  }

  if (candidate.messages.length > MAX_CHAT_MESSAGES) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'too_many_messages',
      message: `Single request array exceeds ${MAX_CHAT_MESSAGES.toLocaleString()} entries.`,
      field: 'messages',
    };
  }

  const docs = Array.isArray(candidate.documents) ? candidate.documents : [];
  const mediaIds = Array.isArray(candidate.mediaIds) ? candidate.mediaIds : [];
  if (docs.length > MAX_DOCUMENTS_PER_REQUEST) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'too_many_documents',
      message: `You can attach up to ${MAX_DOCUMENTS_PER_REQUEST} documents per request. Please remove extra files and try again.`,
      field: 'documents',
    };
  }

  let latestUserText = '';
  let hasUserMessage = false;

  for (const item of candidate.messages) {
    if (!item || typeof item !== 'object') {
      return {
        ok: false,
        httpStatus: 400,
        code: 'invalid_payload',
        message: 'One or more messages in the request have an invalid format.',
        field: 'messages',
      };
    }
    const msg = item as { role?: unknown; text?: unknown; content?: unknown };
    if (msg.role !== 'user' && msg.role !== 'assistant' && msg.role !== 'model') {
      return {
        ok: false,
        httpStatus: 400,
        code: 'invalid_payload',
        message: 'Message role must be either user or assistant.',
        field: 'messages',
      };
    }
    const content =
      typeof msg.text === 'string'
        ? msg.text
        : typeof msg.content === 'string'
          ? msg.content
          : '';
    if (msg.role === 'user') {
      hasUserMessage = true;
      latestUserText = content.trim();
    }
  }

  if (!hasUserMessage || (!latestUserText && docs.length === 0 && mediaIds.length === 0)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'empty_prompt',
      message: 'Please enter a question or attach a file before sending.',
      field: 'messages',
    };
  }

  if (latestUserText.length > MAX_PROMPT_CHARS) {
    return {
      ok: false,
      httpStatus: 413,
      code: 'prompt_too_long',
      message: `Your message is too long (${latestUserText.length.toLocaleString()} characters). Please keep individual prompts under ${MAX_PROMPT_CHARS.toLocaleString()} characters or upload long text as a document.`,
      field: 'messages',
    };
  }

  return {
    ok: true,
    latestUserText,
    messageCount: candidate.messages.length,
    documentCount: docs.length,
  };
}

export interface AiResponseValidationResult {
  text: string;
  isEmpty: boolean;
  wasNormalized: boolean;
  fixes: string[];
}

const BLOCK_HTML_WRAPPER_RE =
  /<\/?(?:div|section|article|header|footer|aside|main|nav|figure|figcaption|details|summary)(?:\s[^>]*)?>/gi;
const INLINE_HTML_STYLE_WRAPPER_RE =
  /<\/?(?:span|font|center|u)(?:\s[^>]*)?>/gi;
const STYLED_PARAGRAPH_TAG_RE = /<p\s+[^>]*>|<\/p>/gi;
const DANGEROUS_HTML_BLOCK_RE = /<(?:script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/(?:script|style|iframe|object|embed)>/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const HTML_BR_RE = /<br\s*\/?>/gi;

function sanitizeProseHtmlArtifacts(segment: string): { text: string; changed: boolean } {
  // Split further on inline backtick code spans so `<div>` inside prose stays intact
  const inlineParts = segment.split(/(`[^`\n]+`)/g);
  let changed = false;
  const cleaned = inlineParts.map((part, idx) => {
    if (idx % 2 === 1) return part; // inline code span
    const next = part
      .replace(DANGEROUS_HTML_BLOCK_RE, '')
      .replace(HTML_COMMENT_RE, '')
      .replace(HTML_BR_RE, '\n')
      .replace(BLOCK_HTML_WRAPPER_RE, '\n')
      .replace(STYLED_PARAGRAPH_TAG_RE, '\n')
      .replace(INLINE_HTML_STYLE_WRAPPER_RE, '');
    if (next !== part) changed = true;
    return next;
  });
  return { text: cleaned.join(''), changed };
}

/**
 * Removes leaked raw HTML layout tags (<div>, <section>, <span style=...>, <style>, <script>, <br>)
 * from AI prose while strictly preserving fenced code blocks (```...```) and inline code (`...`).
 */
export function stripLeakedHtmlArtifacts(input: string): { text: string; removed: boolean } {
  if (!input || !input.includes('<')) {
    return { text: input, removed: false };
  }
  const fenceParts = input.split(/(```[\s\S]*?```)/g);
  let removed = false;
  const out = fenceParts.map((chunk, idx) => {
    if (idx % 2 === 1) return chunk; // fenced code block — preserve verbatim
    const res = sanitizeProseHtmlArtifacts(chunk);
    if (res.changed) removed = true;
    return res.text;
  });
  return { text: out.join(''), removed };
}

export function validateAndNormalizeAiResponse(rawText: string): AiResponseValidationResult {
  const fixes: string[] = [];
  let text = typeof rawText === 'string' ? rawText : '';

  // Strip stray non-printable control characters while keeping tabs and newlines
  const withoutControls = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (withoutControls !== text) {
    text = withoutControls;
    fixes.push('stripped_control_chars');
  }

  // Check for unclosed triple-backtick code fences BEFORE HTML stripping so partial code blocks stay intact
  const preFenceMatches = text.match(/(^|\n)[ \t]*```/g);
  if (preFenceMatches && preFenceMatches.length % 2 === 1) {
    text = `${text.trimEnd()}\n\`\`\``;
    fixes.push('closed_unterminated_code_fence');
  }

  // Strip leaked raw HTML layout/styling tags outside fenced & inline code blocks
  const htmlCleaned = stripLeakedHtmlArtifacts(text);
  if (htmlCleaned.removed) {
    text = htmlCleaned.text;
    fixes.push('stripped_html_layout_artifacts');
  }

  // Collapse excessive blank lines (4+ newlines -> 3 newlines) for clean typography
  const collapsedNewlines = text.replace(/\n{4,}/g, '\n\n\n');
  if (collapsedNewlines !== text) {
    text = collapsedNewlines;
    fixes.push('normalized_blank_lines');
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return {
      text: '',
      isEmpty: true,
      wasNormalized: fixes.length > 0,
      fixes,
    };
  }

  return {
    text: trimmed,
    isEmpty: false,
    wasNormalized: fixes.length > 0,
    fixes,
  };
}

export function isSafeHref(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

export class InFlightDeduplicator {
  private readonly active = new Map<string, number>();

  private prune(nowMs: number): void {
    for (const [key, expiresAt] of this.active.entries()) {
      if (expiresAt <= nowMs) {
        this.active.delete(key);
      }
    }
  }

  tryAcquire(key: string, ttlMs = 15_000, nowMs = Date.now()): boolean {
    const cleanKey = key.trim();
    if (!cleanKey) return true;
    this.prune(nowMs);
    const existing = this.active.get(cleanKey);
    if (existing && existing > nowMs) {
      return false;
    }
    this.active.set(cleanKey, nowMs + Math.max(500, ttlMs));
    return true;
  }

  release(key: string): void {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    this.active.delete(cleanKey);
  }

  size(nowMs = Date.now()): number {
    this.prune(nowMs);
    return this.active.size;
  }
}

export function buildQuickRequestSignature(parts: Array<string | number | undefined>): string {
  const joined = parts.map((p) => String(p ?? '')).join('|');
  // Fast deterministic non-cryptographic FNV-1a 32-bit hash for short-window dedup
  let hash = 0x811c9dc5;
  for (let i = 0; i < joined.length; i++) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `sig_${(hash >>> 0).toString(16)}`;
}
