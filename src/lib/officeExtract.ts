import { inflateRawSync } from 'node:zlib';
import { extractFileExtension, isTextReadableFile } from './documents.ts';

const MAX_ZIP_ENTRIES = 1_000;
const MAX_ENTRY_UNCOMPRESSED_BYTES = 8 * 1024 * 1024; // 8 MB per entry
const MAX_TOTAL_UNCOMPRESSED_BYTES = 16 * 1024 * 1024; // 16 MB total archive budget

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readZipCentralDirectory(buffer: Buffer): ZipEntry[] {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const totalEntries = Math.min(buffer.readUInt16LE(eocdOffset + 10), MAX_ZIP_ENTRIES);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (centralDirOffset >= buffer.length) return [];
  const entries: ZipEntry[] = [];

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= buffer.length; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    if (cursor + 46 + fileNameLen > buffer.length) break;
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntryBuffer(
  buffer: Buffer,
  entry: ZipEntry,
  budget: { remainingBytes: number }
): Buffer | null {
  if (budget.remainingBytes <= 0) return null;
  if (entry.uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES) {
    throw new Error('Archive entry exceeds safe decompression size limit.');
  }
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    return null;
  }
  const fileNameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + fileNameLen + extraLen;
  if (dataStart < 0 || dataStart > buffer.length) return null;
  const safeCompressedEnd = Math.min(buffer.length, dataStart + entry.compressedSize);
  const compressedSlice = buffer.subarray(dataStart, safeCompressedEnd);
  const maxAllowed = Math.min(MAX_ENTRY_UNCOMPRESSED_BYTES, budget.remainingBytes);

  if (entry.compressionMethod === 0) {
    if (compressedSlice.length > maxAllowed) {
      throw new Error('Stored archive entry exceeds safe size limit.');
    }
    budget.remainingBytes -= compressedSlice.length;
    return compressedSlice;
  }
  if (entry.compressionMethod === 8) {
    const inflated = inflateRawSync(compressedSlice, { maxOutputLength: maxAllowed });
    budget.remainingBytes -= inflated.length;
    return inflated;
  }
  return null;
}

function tryReadZipEntryText(
  buffer: Buffer,
  entry: ZipEntry,
  budget: { remainingBytes: number }
): string | null {
  try {
    const raw = readZipEntryBuffer(buffer, entry, budget);
    return raw ? raw.toString('utf8') : null;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    const msg = err instanceof Error ? err.message : '';
    if (code === 'ERR_BUFFER_TOO_LARGE' || msg.includes('decompression size limit') || msg.includes('safe size limit') || msg.includes('Cannot create a Buffer larger than')) {
      throw new Error('Archive rejected because decompressed content exceeds safe processing limits.');
    }
    // Gracefully skip individual corrupt/encrypted entries without aborting extraction
    return null;
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripXmlToLines(xml: string): string {
  const withBreaks = xml
    .replace(/<\/(w:p|w:tr|p|row|text:p|text:h|a:p)>/gi, '\n')
    .replace(/<(w:tab|tab)\b[^>]*\/?>/gi, '\t')
    .replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function extractPdfTextFallbackFromBuffer(
  buffer: Buffer,
  maxChars = 30_000
): string {
  const raw = buffer.toString('latin1');
  const pieces: string[] = [];
  let totalChars = 0;
  const textOperatorMatches = raw.matchAll(/\(([^()\r\n]{2,220})\)\s*(?:Tj|'|")/g);
  for (const match of textOperatorMatches) {
    const cleaned = match[1]
      .replace(/\\([()\\])/g, '$1')
      .replace(/\\r|\\n/g, ' ')
      .replace(/[^\x20-\x7E]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2) {
      pieces.push(cleaned);
      totalChars += cleaned.length + 1;
    }
    if (totalChars >= maxChars) break;
  }
  return pieces.join(' ').slice(0, maxChars).trim();
}

export function extractOfficeTextFromBuffer(
  buffer: Buffer,
  fileName: string,
  maxChars = 60_000
): string {
  const ext = extractFileExtension(fileName);

  if (ext === 'pdf') {
    return extractPdfTextFallbackFromBuffer(buffer, maxChars);
  }

  if (ext === 'rtf') {
    const raw = buffer.toString('utf8');
    const stripped = raw
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\'[0-9a-fA-F]{2}/g, ' ')
      .replace(/\\[a-z]+-?\d*\s?/g, '')
      .replace(/[{}]/g, '')
      .trim();
    return stripped.slice(0, maxChars);
  }

  // OpenXML (.docx, .xlsx, .pptx), OpenDocument (.odt, .ods, .odp), and general ZIP archives
  const entries = readZipCentralDirectory(buffer);
  if (entries.length === 0) {
    return '';
  }

  const budget = { remainingBytes: MAX_TOTAL_UNCOMPRESSED_BYTES };
  const chunks: string[] = [];

  if (ext === 'zip') {
    const fileList = entries
      .filter((e) => !e.name.endsWith('/'))
      .slice(0, 100)
      .map((e) => `- ${e.name}`);
    if (fileList.length > 0) {
      chunks.push(`ZIP Archive Contents (${entries.length} entries):\n${fileList.join('\n')}`);
    }
    let remaining = Math.max(0, maxChars - (chunks[0]?.length ?? 0));
    for (const entry of entries) {
      if (remaining < 400 || budget.remainingBytes <= 0) break;
      if (entry.name.endsWith('/') || !isTextReadableFile(entry.name)) continue;
      const rawText = tryReadZipEntryText(buffer, entry, budget);
      if (!rawText) continue;
      const text = rawText.trim();
      if (!text) continue;
      const slice = text.slice(0, Math.min(8_000, remaining));
      chunks.push(`=== ${entry.name} ===\n${slice}`);
      remaining -= slice.length;
    }
    return chunks.filter(Boolean).join('\n\n').slice(0, maxChars).trim();
  }

  if (ext === 'docx') {
    const targetNames = ['word/document.xml', 'word/header1.xml', 'word/footer1.xml'];
    for (const entry of entries) {
      if (targetNames.includes(entry.name)) {
        const xml = tryReadZipEntryText(buffer, entry, budget);
        if (xml) chunks.push(stripXmlToLines(xml));
      }
    }
  } else if (ext === 'pptx') {
    const slideEntries = entries
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of slideEntries) {
      if (budget.remainingBytes <= 0) break;
      const xml = tryReadZipEntryText(buffer, entry, budget);
      if (xml) {
        const text = stripXmlToLines(xml);
        if (text) chunks.push(text);
      }
    }
  } else if (ext === 'xlsx') {
    const sharedEntry = entries.find((e) => e.name === 'xl/sharedStrings.xml');
    const sharedStrings: string[] = [];
    if (sharedEntry) {
      const xml = tryReadZipEntryText(buffer, sharedEntry, budget);
      if (xml) {
        const matches = xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi);
        for (const m of matches) {
          sharedStrings.push(stripXmlToLines(m[1]).replace(/\n+/g, ' '));
        }
      }
    }
    const sheetEntries = entries
      .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    for (const entry of sheetEntries) {
      if (budget.remainingBytes <= 0) break;
      const xml = tryReadZipEntryText(buffer, entry, budget);
      if (!xml) continue;
      const rows = xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi);
      const rowLines: string[] = [];
      for (const row of rows) {
        const cellMatches = row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi);
        const cells: string[] = [];
        for (const cell of cellMatches) {
          const attrs = cell[1];
          const inner = cell[2];
          const isShared = /\bt=["']s["']/.test(attrs);
          const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
          const inlineMatch = inner.match(/<is\b[^>]*>([\s\S]*?)<\/is>/i);
          if (inlineMatch) {
            cells.push(stripXmlToLines(inlineMatch[1]).replace(/\n+/g, ' '));
          } else if (vMatch) {
            const val = vMatch[1].trim();
            if (isShared) {
              const idx = Number(val);
              cells.push(Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : val);
            } else {
              cells.push(val);
            }
          }
        }
        if (cells.some(Boolean)) {
          rowLines.push(cells.join(' | '));
        }
      }
      if (rowLines.length > 0) {
        chunks.push(rowLines.join('\n'));
      }
    }
    if (chunks.length === 0 && sharedStrings.length > 0) {
      chunks.push(sharedStrings.join('\n'));
    }
  } else if (ext === 'odt' || ext === 'ods' || ext === 'odp') {
    const contentEntry = entries.find((e) => e.name === 'content.xml');
    if (contentEntry) {
      const xml = tryReadZipEntryText(buffer, contentEntry, budget);
      if (xml) chunks.push(stripXmlToLines(xml));
    }
  }

  return chunks.filter(Boolean).join('\n\n').slice(0, maxChars).trim();
}
