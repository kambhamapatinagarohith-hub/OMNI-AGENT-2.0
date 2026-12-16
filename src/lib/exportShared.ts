import type { ChatMessage } from '../types/chat.ts';
import {
  DOCUMENT_FORMAT_META,
  type UniversalDocumentFormat,
} from './documentEngineShared.ts';

export type ExportDocumentFormat = UniversalDocumentFormat;
export type ExportDocumentScope = 'conversation' | 'selected' | 'single';

export interface ExportMessageInput {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  specialistName?: string;
  latencyMs?: number;
  images?: Array<{ fileName?: string; prompt?: string; source?: string; aspectRatio?: string }>;
}

export interface ConversationExportRequest {
  title: string;
  scope: ExportDocumentScope;
  format: ExportDocumentFormat;
  messages: ExportMessageInput[];
  exportedAt?: string;
  customFileName?: string;
}

export interface RichWordInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  color?: string;
}

export type RichWordBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'meta_banner'; label: string; timestamp?: string }
  | { type: 'paragraph'; runs: RichWordInlineRun[] }
  | { type: 'bullet'; runs: RichWordInlineRun[]; depth?: number }
  | { type: 'ordered'; index: number; runs: RichWordInlineRun[] }
  | { type: 'code'; language?: string; code: string }
  | { type: 'blockquote'; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' };

export function sanitizeExportBaseName(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'omni-conversation';
}

export function buildCleanExportFilename(params: {
  title: string;
  scope: ExportDocumentScope;
  format: ExportDocumentFormat;
  exportedAt?: string;
  customFileName?: string;
}): string {
  const base = params.customFileName?.trim()
    ? sanitizeExportBaseName(
        params.customFileName.replace(/\.(pdf|docx?|xlsx?|pptx?|csv|md|txt)$/i, '')
      )
    : sanitizeExportBaseName(
        params.scope === 'single'
          ? `${params.title || 'omni'}-response`
          : params.scope === 'selected'
            ? `${params.title || 'omni'}-selection`
            : params.title || 'omni-conversation'
      );
  const stampDate = params.exportedAt ? new Date(params.exportedAt) : new Date();
  const safeDate = Number.isNaN(stampDate.getTime()) ? new Date() : stampDate;
  const isoDay = safeDate.toISOString().slice(0, 10);
  const ext = DOCUMENT_FORMAT_META[params.format]?.extension ?? params.format;
  if (base.endsWith(`-${isoDay}`)) {
    return `${base}.${ext}`;
  }
  return `${base}-${isoDay}.${ext}`;
}

export function getExportMimeType(format: ExportDocumentFormat): string {
  return DOCUMENT_FORMAT_META[format]?.mimeType ?? 'application/octet-stream';
}

export function toExportMessageInputs(messages: ChatMessage[]): ExportMessageInput[] {
  return messages
    .filter((m) => !m.isError && (m.text.trim().length > 0 || (m.images && m.images.length > 0)))
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      createdAt: m.createdAt,
      specialistName: m.specialistName,
      latencyMs: m.latencyMs,
      images: m.images?.map((img) => ({
        fileName: img.fileName,
        prompt: img.prompt,
        source: img.source,
        aspectRatio: img.aspectRatio,
      })),
    }));
}

export function parseInlineMarkdownRuns(line: string): RichWordInlineRun[] {
  const runs: RichWordInlineRun[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: line.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ text: token.slice(2, -2).replace(/`([^`]+)`/g, '$1'), bold: true });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push({ text: token.slice(1, -1).replace(/`([^`]+)`/g, '$1'), italic: true });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push({ text: token.slice(1, -1), code: true });
    } else if (match[2]) {
      runs.push({ text: `${match[2]} (${match[3]})`, color: '1D4ED8' });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < line.length) {
    runs.push({ text: line.slice(lastIndex) });
  }
  return runs.length > 0 ? runs : [{ text: line }];
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?[\s:|-]+\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => stripInlineMarkdown(cell.trim()));
}

export function parseMarkdownToBlocks(markdown: string): RichWordBlock[] {
  const lines = String(markdown || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const blocks: RichWordBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    const hMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = Math.min(3, hMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, text: stripInlineMarkdown(hMatch[2].trim()) });
      i++;
      continue;
    }

    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(raw);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(stripInlineMarkdown(lines[i].trim().replace(/^>\s?/, '')));
        i++;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      continue;
    }

    const bulletMatch = /^(\s*)([-*+])\s+(.+)$/.exec(raw);
    if (bulletMatch) {
      const depth = Math.min(3, Math.floor(bulletMatch[1].length / 2));
      blocks.push({
        type: 'bullet',
        depth,
        runs: parseInlineMarkdownRuns(bulletMatch[3].trim()),
      });
      i++;
      continue;
    }

    const ordMatch = /^\s*(\d+)[.)]\s+(.+)$/.exec(raw);
    if (ordMatch) {
      blocks.push({
        type: 'ordered',
        index: Number(ordMatch[1]) || 1,
        runs: parseInlineMarkdownRuns(ordMatch[2].trim()),
      });
      i++;
      continue;
    }

    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        /^#{1,6}\s+/.test(nextTrimmed) ||
        /^(\s*)[-*+]\s+/.test(next) ||
        /^\s*\d+[.)]\s+/.test(next) ||
        nextTrimmed.startsWith('>') ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        (nextTrimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({
      type: 'paragraph',
      runs: parseInlineMarkdownRuns(paraLines.join(' ')),
    });
  }

  return blocks;
}
