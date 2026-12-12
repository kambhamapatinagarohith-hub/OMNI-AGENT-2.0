import test from 'node:test';
import assert from 'node:assert/strict';
import type { AttachedDocument } from '../documents.ts';
import type { NoteItem } from '../notes.ts';
import {
  formatKnowledgeCorrelationSummary,
  searchAndCorrelateKnowledge,
} from '../knowledge.ts';

function makeDoc(partial: Partial<AttachedDocument> & { id: string; name: string }): AttachedDocument {
  return {
    mimeType: 'text/plain',
    extension: 'txt',
    sizeBytes: 250,
    source: 'device',
    formatLabel: 'TXT',
    category: 'text',
    addedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

test('searchAndCorrelateKnowledge correlates topics across device docs, cloud links, notes, and memory', () => {
  const docs: AttachedDocument[] = [
    makeDoc({
      id: 'd1',
      name: 'Q3 Budget Plan.xlsx',
      formatLabel: 'XLSX',
      category: 'spreadsheet',
      textContent: 'Infrastructure budget ceiling is $48,000 for Kubernetes cluster scaling.',
    }),
  ];
  const cloudDocs: AttachedDocument[] = [
    makeDoc({
      id: 'c1',
      name: 'Cloud Architecture Spec',
      source: 'cloud',
      cloudProvider: 'google_docs',
      cloudUrl: 'https://docs.google.com/document/d/abc',
      formatLabel: 'G-Doc',
      textContent: 'Kubernetes cluster migration requires $48,000 reserve and 2 staging nodes.',
    }),
  ];
  const notes: NoteItem[] = [
    {
      id: 'n1',
      title: 'Infra Meeting Notes',
      content: 'Approved Kubernetes budget alignment before Friday review.',
      tags: ['kubernetes', 'budget'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  const memories = [
    {
      id: 'm1',
      key: 'Preferred output format',
      value: 'Deliver budget summaries in Excel with Kubernetes breakdown.',
      category: 'preference',
    },
  ];

  const result = searchAndCorrelateKnowledge({
    query: 'Compare Kubernetes budget across sources',
    documents: docs,
    cloudDocuments: cloudDocs,
    notes,
    memories,
  });

  assert.equal(result.searchedSources.documents, 1);
  assert.equal(result.searchedSources.cloudDocuments, 1);
  assert.equal(result.searchedSources.notes, 1);
  assert.equal(result.searchedSources.memories, 1);
  assert.ok(result.matches.length >= 3);

  const sharedTerms = result.sharedTopics.map((s) => s.term);
  assert.ok(sharedTerms.includes('kubernetes'));
  assert.ok(sharedTerms.includes('budget'));
  assert.equal(result.missingResourcesNotice, null);

  const summary = formatKnowledgeCorrelationSummary(result);
  assert.match(summary, /Cross-Document Correlations/);
});

test('searchAndCorrelateKnowledge explicitly flags missing resources when workspace is empty', () => {
  const result = searchAndCorrelateKnowledge({
    query: 'What is our internal VPN port?',
    documents: [],
    cloudDocuments: [],
    notes: [],
    memories: [],
  });

  assert.equal(result.matches.length, 0);
  assert.ok(result.missingResourcesNotice);
  assert.match(result.missingResourcesNotice, /No uploaded documents/i);
});
