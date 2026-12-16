import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDocumentFileName,
  detectDocumentGenerationIntent,
  extractRequestedDocumentFormats,
  normalizeUniversalFormat,
  UNIVERSAL_DOCUMENT_FORMATS,
} from '../documentEngineShared.ts';
import {
  ConfinedDocumentStore,
  normalizeStructuredDocumentSpec,
  renderStructuredDocumentToBuffer,
  validateGeneratedDocumentBuffer,
} from '../universalDocumentEngine.ts';
import { extractOfficeTextFromBuffer } from '../officeExtract.ts';

test('detectDocumentGenerationIntent distinguishes document creation prompts from regular chat and code', () => {
  const multi = detectDocumentGenerationIntent(
    'Create a Q4 cloud migration proposal in PDF, DOCX, and XLSX'
  );
  assert.equal(multi.isDocumentRequest, true);
  assert.equal(multi.category, 'proposal');
  assert.deepEqual(multi.formats, ['pdf', 'docx', 'xlsx']);

  const resume = detectDocumentGenerationIntent(
    'Draft an executive resume for a Senior Staff Engineer role'
  );
  assert.equal(resume.isDocumentRequest, true);
  assert.equal(resume.category, 'resume');
  assert.deepEqual(resume.formats, ['pdf']);

  const odp = detectDocumentGenerationIntent(
    'Generate an investor pitch presentation as ODP and PPTX'
  );
  assert.equal(odp.isDocumentRequest, true);
  assert.deepEqual(odp.formats, ['odp', 'pptx']);

  const question = detectDocumentGenerationIntent('What is a PDF file and why does formatting vary?');
  assert.equal(question.isDocumentRequest, false);

  const codeOnly = detectDocumentGenerationIntent('Write a TypeScript function to sort invoices by date');
  assert.equal(codeOnly.isDocumentRequest, false);

  const imageOnly = detectDocumentGenerationIntent('Generate an image of a futuristic electric train');
  assert.equal(imageOnly.isDocumentRequest, false);
});

test('normalizeUniversalFormat and extractRequestedDocumentFormats support all 13 formats', () => {
  assert.equal(normalizeUniversalFormat('word'), 'docx');
  assert.equal(normalizeUniversalFormat('excel'), 'xlsx');
  assert.equal(normalizeUniversalFormat('powerpoint'), 'pptx');
  assert.equal(normalizeUniversalFormat('calc'), 'ods');
  assert.equal(normalizeUniversalFormat('impress'), 'odp');
  assert.equal(normalizeUniversalFormat('htm'), 'html');
  assert.equal(normalizeUniversalFormat('rich text'), 'rtf');

  const extracted = extractRequestedDocumentFormats(
    'Prepare report in HTML, JSON, XML, RTF, ODS, and ODP'
  );
  assert.deepEqual(extracted, ['html', 'json', 'xml', 'rtf', 'ods', 'odp']);
});

test('renderStructuredDocumentToBuffer and validateGeneratedDocumentBuffer verify all 13 supported formats', () => {
  const spec = normalizeStructuredDocumentSpec(
    {
      title: 'Enterprise AI Readiness Audit <2026>',
      subtitle: 'Security, RAG & Automation Architecture',
      summary: 'Comprehensive readiness assessment with measurable benchmarks across 4 pillars.',
      markdownContent: `## Executive Summary

OMNI AGENT 2.0 achieved verified operational readiness across all production controls.

| Pillar | Score | Owner |
| --- | --- | --- |
| RAG Relevance | 91 | Platform Team |
| Encryption at Rest | 100 | Security Team |

### Strategic Actions

- Deploy automated verification workflows across departments.
- Standardize document generation in PDF, Word, Excel, and OpenDocument formats.
`,
      sheets: [
        {
          name: 'Readiness Metrics',
          headers: ['Pillar', 'Score', 'Owner'],
          rows: [
            ['RAG Relevance', 91, 'Platform Team'],
            ['Encryption at Rest', 100, 'Security Team'],
          ],
        },
      ],
      slides: [
        {
          title: 'Executive Readiness Overview',
          subtitle: 'Q4 Audit Results',
          bullets: ['91/100 RAG benchmark', '100% encryption coverage'],
          speakerNotes: 'Focus on measurable milestones.',
        },
        {
          title: 'Next Quarter Roadmap',
          bullets: ['Expand autonomous connectors', 'Enable department templates'],
        },
      ],
      chart: {
        title: 'Readiness Scores by Pillar',
        chartType: 'bar',
        labels: ['RAG Relevance', 'Encryption'],
        values: [91, 100],
        unit: 'pts',
      },
    },
    'Enterprise AI Readiness Audit',
    'report'
  );

  for (const format of UNIVERSAL_DOCUMENT_FORMATS) {
    const fileName = buildDocumentFileName(spec.title, format);
    const buffer = renderStructuredDocumentToBuffer(spec, format);
    const qa = validateGeneratedDocumentBuffer(format, buffer, fileName);
    assert.equal(qa.verified, true, `Expected format .${format} to verify cleanly (${qa.summary})`);
    assert.ok(qa.extractedText.length > 0, `Expected non-empty extracted text for .${format}`);

    if (format === 'html') {
      const htmlStr = buffer.toString('utf8');
      assert.ok(htmlStr.includes('&lt;2026&gt;'), 'HTML output must escape angle brackets');
    }
    if (format === 'ods' || format === 'odp' || format === 'docx' || format === 'xlsx' || format === 'pptx' || format === 'rtf') {
      const roundTrip = extractOfficeTextFromBuffer(buffer, fileName);
      assert.ok(roundTrip.length > 10, `Expected extractOfficeTextFromBuffer to extract .${format}`);
    }
  }
});

test('ConfinedDocumentStore isolates tenant/guest documents and cleanly transfers or purges on guest conversion', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-doc-store-'));
  try {
    const store = new ConfinedDocumentStore(tmpDir);
    const spec = normalizeStructuredDocumentSpec(
      {
        title: 'Guest Onboarding Brief',
        summary: 'Short executive summary.',
        markdownContent: '## Overview\n\n- Verified item one\n- Verified item two',
      },
      'Guest Onboarding Brief',
      'brief' as never
    );

    const buf = renderStructuredDocumentToBuffer(spec, 'pdf');
    const saved = store.saveDocument({
      spec,
      format: 'pdf',
      buffer: buf,
      verified: true,
      verificationSummary: 'Verified',
      owner: {
        ownerId: 'guest_1',
        ownerEmail: 'guest@guest.local',
        ownerClass: 'guest',
        tenantId: 'guest_1',
      },
      sourcePrompt: 'Create onboarding brief in PDF',
    });

    const ownerRead = store.getOwnedDocument({
      docId: saved.id,
      requesterId: 'guest_1',
      requesterEmail: 'guest@guest.local',
      isGuest: true,
    });
    assert.equal(ownerRead.ok, true);

    const otherGuestRead = store.getOwnedDocument({
      docId: saved.id,
      requesterId: 'guest_2',
      requesterEmail: 'guest@guest.local',
      isGuest: true,
    });
    assert.equal(otherGuestRead.ok, false);
    if (!otherGuestRead.ok) {
      assert.equal(otherGuestRead.status, 403);
    }

    assert.equal(
      store.listOwnerDocuments({ requesterId: 'guest_1', requesterEmail: '', isGuest: true }).length,
      1
    );

    const transferred = store.transferGuestDocumentsOwnership({
      guestId: 'guest_1',
      targetUserId: 'usr_99',
      targetEmail: 'alice@example.com',
      targetTenantId: 'default',
      allowedDocIds: new Set([saved.id]),
    });
    assert.equal(transferred, 1);

    const aliceRead = store.getOwnedDocument({
      docId: saved.id,
      requesterId: 'usr_99',
      requesterEmail: 'alice@example.com',
      isGuest: false,
    });
    assert.equal(aliceRead.ok, true);

    // Save another guest doc and test purgeGuestDocuments
    const tempGuestDoc = store.saveDocument({
      spec,
      format: 'txt',
      buffer: renderStructuredDocumentToBuffer(spec, 'txt'),
      verified: true,
      verificationSummary: 'Verified',
      owner: {
        ownerId: 'guest_temp',
        ownerEmail: 'guest@guest.local',
        ownerClass: 'guest',
        tenantId: 'guest_temp',
      },
    });
    assert.equal(store.purgeGuestDocuments('guest_temp'), 1);
    const afterPurge = store.getOwnedDocument({
      docId: tempGuestDoc.id,
      requesterId: 'guest_temp',
      requesterEmail: 'guest@guest.local',
      isGuest: true,
    });
    assert.equal(afterPurge.ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
