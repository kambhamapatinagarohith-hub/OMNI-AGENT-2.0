import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  buildDocumentContextPrompt,
  classifyDocumentFormat,
  formatFileSize,
  isGeminiInlineMimeType,
  isTextReadableFile,
  normalizeCloudUrl,
} from '../documents.ts';
import { extractOfficeTextFromBuffer } from '../officeExtract.ts';

function buildMinimalZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawBuf = Buffer.from(file.content, 'utf8');
    const compressedBuf = deflateRawSync(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compressedBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

test('classifyDocumentFormat detects PDF, Office, code, text, and images cleanly', () => {
  assert.deepEqual(classifyDocumentFormat('Q4_Report.pdf', 'application/pdf'), {
    extension: 'pdf',
    formatLabel: 'PDF',
    category: 'pdf',
  });
  assert.deepEqual(classifyDocumentFormat('Architecture.docx', ''), {
    extension: 'docx',
    formatLabel: 'DOCX',
    category: 'word',
  });
  assert.deepEqual(classifyDocumentFormat('metrics.csv', 'text/csv'), {
    extension: 'csv',
    formatLabel: 'CSV',
    category: 'spreadsheet',
  });
  assert.deepEqual(classifyDocumentFormat('diagram.png', 'image/png'), {
    extension: 'png',
    formatLabel: 'PNG',
    category: 'image',
  });
  assert.deepEqual(classifyDocumentFormat('schema.json', 'application/json'), {
    extension: 'json',
    formatLabel: 'JSON',
    category: 'code',
  });
});

test('isTextReadableFile and formatFileSize handle various types', () => {
  assert.equal(isTextReadableFile('notes.md', ''), true);
  assert.equal(isTextReadableFile('app.ts', ''), true);
  assert.equal(isTextReadableFile('report.pdf', 'application/pdf'), false);
  assert.equal(formatFileSize(0), 'Cloud ref');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
});

test('normalizeCloudUrl converts Google Docs, Sheets, and Dropbox links cleanly', () => {
  const doc = normalizeCloudUrl('https://docs.google.com/document/d/abc123XYZ/edit');
  assert.equal(doc.detectedProvider, 'google_docs');
  assert.equal(doc.exportUrl, 'https://docs.google.com/document/d/abc123XYZ/export?format=txt');

  const sheet = normalizeCloudUrl('https://docs.google.com/spreadsheets/d/sheet_42/edit#gid=0');
  assert.equal(sheet.detectedProvider, 'google_sheets');
  assert.equal(sheet.exportUrl, 'https://docs.google.com/spreadsheets/d/sheet_42/export?format=csv');

  const dropbox = normalizeCloudUrl('https://www.dropbox.com/s/xyz/spec.pdf?dl=0');
  assert.equal(dropbox.detectedProvider, 'dropbox');
  assert.ok(dropbox.exportUrl?.includes('dl=1'));
});

test('extractOfficeTextFromBuffer extracts text from .docx and .xlsx archives', () => {
  const docxBuf = buildMinimalZip([
    {
      name: 'word/document.xml',
      content:
        '<w:document><w:body><w:p><w:r><w:t>Project Brief</w:t></w:r></w:p><w:p><w:r><w:t>Launch in Q2 &amp; verify.</w:t></w:r></w:p></w:body></w:document>',
    },
  ]);
  const docxText = extractOfficeTextFromBuffer(docxBuf, 'brief.docx');
  assert.equal(docxText, 'Project Brief\nLaunch in Q2 & verify.');

  const xlsxBuf = buildMinimalZip([
    {
      name: 'xl/sharedStrings.xml',
      content: '<sst><si><t>Quarter</t></si><si><t>Revenue</t></si></sst>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c><v>125000</v></c></row></sheetData></worksheet>',
    },
  ]);
  const xlsxText = extractOfficeTextFromBuffer(xlsxBuf, 'financials.xlsx');
  assert.ok(xlsxText.includes('Quarter | Revenue'));
  assert.ok(xlsxText.includes('125000'));
});

test('buildDocumentContextPrompt formats device and cloud documents for Gemini context', () => {
  const prompt = buildDocumentContextPrompt([
    {
      name: 'spec.md',
      formatLabel: 'MD',
      mimeType: 'text/markdown',
      source: 'device',
      sizeBytes: 120,
      textContent: '# API Spec\nEndpoints: /ws and /api/chat/stream',
    },
    {
      name: 'Roadmap Sheet',
      formatLabel: 'Google Sheets',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      source: 'cloud',
      cloudProvider: 'google_sheets',
      cloudUrl: 'https://docs.google.com/spreadsheets/d/123',
      sizeBytes: 0,
      textContent: 'Task,Owner\nLaunch,Team',
    },
  ]);

  assert.ok(prompt.includes('spec.md'));
  assert.ok(prompt.includes('Roadmap Sheet'));
  assert.ok(prompt.includes('/api/chat/stream'));
  assert.ok(prompt.includes('Google Sheets'));
});

test('extractOfficeTextFromBuffer inspects ZIP archives and isGeminiInlineMimeType supports multimodal formats', () => {
  const zipBuf = buildMinimalZip([
    { name: 'README.md', content: '# Deployment Guide\nRun npm run build.' },
    { name: 'config.json', content: '{"env":"production"}' },
  ]);
  const zipText = extractOfficeTextFromBuffer(zipBuf, 'bundle.zip');
  assert.ok(zipText.includes('README.md'));
  assert.ok(zipText.includes('Deployment Guide'));
  assert.ok(zipText.includes('config.json'));

  assert.equal(isGeminiInlineMimeType('application/pdf'), true);
  assert.equal(isGeminiInlineMimeType('image/heic'), true);
  assert.equal(isGeminiInlineMimeType('audio/mpeg'), true);
  assert.equal(isGeminiInlineMimeType('video/mp4'), true);
  assert.equal(isGeminiInlineMimeType('application/zip'), false);
});
