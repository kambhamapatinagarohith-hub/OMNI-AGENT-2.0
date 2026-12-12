import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOfficeTextFromBuffer } from '../officeExtract.ts';
import {
  generateDocxBuffer,
  generatePptxBuffer,
  generateXlsxBuffer,
} from '../officeGenerate.ts';

test('generateDocxBuffer produces a valid .docx archive verified via round-trip extraction', () => {
  const buf = generateDocxBuffer({
    title: 'Q4 Operational Efficiency Report',
    subtitle: 'Prepared by OmniAgent Report Generation Agent',
    sections: [
      {
        heading: 'Executive Findings',
        paragraphs: ['Automation reduced manual triage latency by 42%.'],
        bullets: ['Verified 18 cloud documents', 'Zero fabricated metrics'],
      },
    ],
  });

  assert.ok(buf.length > 300);
  // PKZIP signature
  assert.equal(buf.readUInt32LE(0), 0x04034b50);

  const extracted = extractOfficeTextFromBuffer(buf, 'q4_report.docx');
  assert.match(extracted, /Q4 Operational Efficiency Report/);
  assert.match(extracted, /Executive Findings/);
  assert.match(extracted, /Automation reduced manual triage latency by 42%/);
  assert.match(extracted, /Verified 18 cloud documents/);
});

test('generateXlsxBuffer produces a valid .xlsx workbook with numeric and string cells', () => {
  const buf = generateXlsxBuffer({
    title: 'Revenue Analysis',
    sheets: [
      {
        name: 'Metrics',
        headers: ['Quarter', 'Revenue', 'MarginPct', 'Verified'],
        rows: [
          ['Q1', 125000, 24.5, true],
          ['Q2', 148000, 27.2, true],
        ],
      },
    ],
  });

  assert.ok(buf.length > 400);
  const extracted = extractOfficeTextFromBuffer(buf, 'revenue.xlsx');
  assert.match(extracted, /Quarter \| Revenue \| MarginPct \| Verified/);
  assert.match(extracted, /Q1 \| 125000 \| 24.5 \| 1/);
  assert.match(extracted, /Q2 \| 148000 \| 27.2 \| 1/);
});

test('generatePptxBuffer produces a valid multi-slide .pptx presentation', () => {
  const buf = generatePptxBuffer({
    deckTitle: 'Architecture Upgrade Brief',
    slides: [
      {
        title: 'Multi-Agent Orchestration',
        bullets: ['Task Planner decomposes goals', 'Quality Verification validates artifacts'],
      },
      {
        title: 'Security & Human Approval',
        bullets: ['Gated external emails and deletions', 'Server-side audit logging'],
      },
    ],
  });

  assert.ok(buf.length > 500);
  const extracted = extractOfficeTextFromBuffer(buf, 'brief.pptx');
  assert.match(extracted, /Multi-Agent Orchestration/);
  assert.match(extracted, /Quality Verification validates artifacts/);
  assert.match(extracted, /Security & Human Approval/);
  assert.match(extracted, /Server-side audit logging/);
});
