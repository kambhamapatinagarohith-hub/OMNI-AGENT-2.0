import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOfficeTextFromBuffer } from '../officeExtract.ts';
import {
  buildCleanExportFilename,
  buildCsvBufferFromSheet,
  buildStructuredPdfBuffer,
  parseMarkdownToBlocks,
} from '../documentExport.ts';
import { generateRichDocxBuffer } from '../officeGenerate.ts';

const SAMPLE_MARKDOWN = `# Quarterly Architecture Review

Summary of **key findings** with \`inlineCode()\` and [Documentation](https://example.com/docs).

| Component | Status | Latency |
| --- | --- | --- |
| Gateway | Healthy | 18ms |
| RAG Index | Verified | 42ms |

\`\`\`typescript
const score: number = 94;
export function check(ok: boolean) {
  return ok ? score : 0;
}
\`\`\`

- Zero data leaks across tenants
- Multi-page PDF generation verified

1. First verification item
2. Second verification item

> Audit note: all controls passed validation.
`;

test('parseMarkdownToBlocks parses headings, tables, fenced code, lists, blockquotes, and inline runs', () => {
  const blocks = parseMarkdownToBlocks(SAMPLE_MARKDOWN);
  assert.ok(blocks.some((b) => b.type === 'heading' && b.level === 1 && b.text === 'Quarterly Architecture Review'));
  assert.ok(blocks.some((b) => b.type === 'table' && b.headers.length === 3 && b.rows.length === 2));
  assert.ok(blocks.some((b) => b.type === 'code' && b.language === 'typescript' && b.code.includes('const score')));
  assert.ok(blocks.some((b) => b.type === 'bullet'));
  assert.ok(blocks.some((b) => b.type === 'ordered' && b.index === 1));
  assert.ok(blocks.some((b) => b.type === 'blockquote' && b.text.includes('Audit note')));
});

test('buildCleanExportFilename sanitizes punctuation and avoids duplicate dates', () => {
  assert.equal(
    buildCleanExportFilename({
      title: 'Q4 Security & RAG Review!!!',
      scope: 'conversation',
      format: 'pdf',
      exportedAt: '2026-12-14T12:00:00.000Z',
    }),
    'q4-security-rag-review-2026-12-14.pdf'
  );
  assert.equal(
    buildCleanExportFilename({
      title: 'Ignored',
      scope: 'selected',
      format: 'md',
      exportedAt: '2026-12-14T12:00:00.000Z',
      customFileName: 'Custom Report 2026-12-14',
    }),
    'custom-report-2026-12-14.md'
  );
});

test('generateRichDocxBuffer generates a real PKZIP DOCX package readable via extractOfficeTextFromBuffer', () => {
  const blocks = parseMarkdownToBlocks(SAMPLE_MARKDOWN);
  const buf = generateRichDocxBuffer({
    title: 'Q4 Security & RAG Review!',
    subtitle: 'Executive Verification Package',
    blocks,
  });
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const extracted = extractOfficeTextFromBuffer(buf, 'review.docx');
  assert.match(extracted, /Q4 Security & RAG Review!/);
  assert.match(extracted, /Quarterly Architecture Review/);
  assert.match(extracted, /Zero data leaks across tenants/);
  assert.match(extracted, /Audit note: all controls passed validation/);
});

test('buildStructuredPdfBuffer emits valid multi-page PDF 1.4 with escaped literals and footer page counts', () => {
  const blocks = parseMarkdownToBlocks(SAMPLE_MARKDOWN);
  const singlePagePdf = buildStructuredPdfBuffer({
    title: 'Q4 Security & RAG Review (with code & table)',
    subtitle: 'OMNI AGENT 2.0 Verification',
    blocks,
  });
  const singleText = singlePagePdf.toString('latin1');
  assert.ok(singleText.startsWith('%PDF-1.4\n'));
  assert.match(singleText, /xref\n/);
  assert.match(singleText, /%%EOF\n$/);
  assert.match(singleText, /Page 1 of 1/);
  assert.match(singleText, /\\\(with code & table\\\)/);

  const manyBlocks = Array.from({ length: 18 }, () => blocks).flat();
  const multiPagePdf = buildStructuredPdfBuffer({
    title: 'Extended Security Audit',
    blocks: manyBlocks,
  });
  const multiText = multiPagePdf.toString('latin1');
  assert.match(multiText, /Page 1 of [2-9]/);
  assert.match(multiText, /Page 2 of [2-9]/);
});

test('buildCsvBufferFromSheet neutralizes formula injection strings while preserving numeric values', () => {
  const csvBuf = buildCsvBufferFromSheet({
    name: 'Ledger',
    headers: ['Item', 'FormulaText', 'Amount'],
    rows: [
      ['Gateway', '=cmd|calc', 420],
      ['Discount', '-150', -150],
      ['Note, Quoted', '+SUM(A1:A2)', 12.5],
    ],
  });
  const text = csvBuf.toString('utf8');
  assert.match(text, /'=cmd\|calc/);
  assert.match(text, /Gateway,'=cmd\|calc,420/);
  assert.match(text, /Discount,-150,-150/);
  assert.match(text, /"Note, Quoted",'\+SUM\(A1:A2\),12\.5/);
});
