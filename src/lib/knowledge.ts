import type { AttachedDocument } from './documents.ts';
import type { NoteItem } from './notes.ts';

export interface KnowledgeMemoryInput {
  id: string;
  key: string;
  value: string;
  category: string;
  updatedAt?: string;
}

export interface KnowledgeMatch {
  sourceType: 'document' | 'cloud' | 'note' | 'memory';
  sourceId: string;
  sourceName: string;
  formatLabel?: string;
  cloudProvider?: string;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

export interface DocumentCorrelationResult {
  query: string;
  searchedSources: {
    documents: number;
    cloudDocuments: number;
    notes: number;
    memories: number;
  };
  matches: KnowledgeMatch[];
  sharedTopics: Array<{ term: string; sources: string[] }>;
  unreadableSources: string[];
  missingResourcesNotice: string | null;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'your',
  'have',
  'about',
  'what',
  'when',
  'where',
  'which',
  'will',
  'would',
  'could',
  'should',
  'create',
  'generate',
  'make',
  'using',
  'based',
  'please',
  'report',
  'document',
  'summary',
  'analyze',
  'analysis',
]);

export function tokenizeKnowledgeQuery(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

function extractBestExcerpt(text: string, terms: string[], maxLen = 420): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (terms.length === 0 || clean.length <= maxLen) {
    return clean.slice(0, maxLen);
  }
  const lower = clean.toLowerCase();
  let bestPos = 0;
  for (const term of terms) {
    const pos = lower.indexOf(term);
    if (pos >= 0) {
      bestPos = Math.max(0, pos - 90);
      break;
    }
  }
  const slice = clean.slice(bestPos, bestPos + maxLen);
  return `${bestPos > 0 ? '...' : ''}${slice}${bestPos + maxLen < clean.length ? '...' : ''}`;
}

function scoreTextAgainstTerms(
  title: string,
  body: string,
  terms: string[]
): { score: number; matchedTerms: string[] } {
  if (terms.length === 0) {
    return { score: body.trim() ? 1 : 0.25, matchedTerms: [] };
  }
  const lowerTitle = title.toLowerCase();
  const lowerBody = body.toLowerCase();
  const matchedTerms: string[] = [];
  let score = 0;

  for (const term of terms) {
    let hit = false;
    if (lowerTitle.includes(term)) {
      score += 3;
      hit = true;
    }
    if (lowerBody.includes(term)) {
      score += 1.5;
      hit = true;
    }
    if (hit) matchedTerms.push(term);
  }

  return { score, matchedTerms };
}

/**
 * Multi-source Knowledge Retrieval & Cross-Document Correlation Engine.
 * Searches attached device documents, cloud library documents, browser notes,
 * and persistent memory without fabricating facts when resources are absent.
 */
export function searchAndCorrelateKnowledge(params: {
  query: string;
  documents?: AttachedDocument[];
  cloudDocuments?: AttachedDocument[];
  notes?: NoteItem[];
  memories?: KnowledgeMemoryInput[];
  limit?: number;
}): DocumentCorrelationResult {
  const query = (params.query || '').trim();
  const terms = tokenizeKnowledgeQuery(query);
  const limit = Math.max(1, Math.min(params.limit ?? 12, 30));

  // Deduplicate attached + cloud docs by id (prefer attached doc copy if both present)
  const docMap = new Map<string, AttachedDocument>();
  for (const doc of params.cloudDocuments ?? []) {
    if (doc?.id) docMap.set(doc.id, doc);
  }
  for (const doc of params.documents ?? []) {
    if (doc?.id) docMap.set(doc.id, doc);
  }

  const allDocs = Array.from(docMap.values());
  const notes = params.notes ?? [];
  const memories = params.memories ?? [];

  const matches: KnowledgeMatch[] = [];
  const unreadableSources: string[] = [];

  let docCount = 0;
  let cloudCount = 0;

  for (const doc of allDocs) {
    const isCloud = doc.source === 'cloud';
    if (isCloud) cloudCount++;
    else docCount++;

    const text = doc.textContent?.trim() ?? '';
    if (!text && !doc.base64Data) {
      unreadableSources.push(`${doc.name} (${doc.formatLabel}${isCloud ? ` · ${doc.cloudProvider ?? 'cloud'}` : ''})`);
    }

    const { score, matchedTerms } = scoreTextAgainstTerms(
      `${doc.name} ${doc.formatLabel} ${doc.cloudProvider ?? ''}`,
      text,
      terms
    );

    if (score > 0 || (terms.length === 0 && (text.length > 0 || Boolean(doc.cloudUrl)))) {
      matches.push({
        sourceType: isCloud ? 'cloud' : 'document',
        sourceId: doc.id,
        sourceName: doc.name,
        formatLabel: doc.formatLabel,
        cloudProvider: doc.cloudProvider,
        score: Number((score + (text ? 0.5 : 0)).toFixed(2)),
        matchedTerms,
        excerpt: text
          ? extractBestExcerpt(text, matchedTerms.length > 0 ? matchedTerms : terms)
          : `Linked ${doc.formatLabel} resource (${doc.cloudUrl ?? 'metadata only; full text unavailable'}).`,
      });
    }
  }

  for (const note of notes) {
    const searchable = `${note.content}\nTags: ${note.tags.join(', ')}`;
    const { score, matchedTerms } = scoreTextAgainstTerms(note.title, searchable, terms);
    if (score > 0 || terms.length === 0) {
      matches.push({
        sourceType: 'note',
        sourceId: note.id,
        sourceName: note.title,
        formatLabel: 'NOTE',
        score: Number(score.toFixed(2)),
        matchedTerms,
        excerpt: extractBestExcerpt(note.content, matchedTerms.length > 0 ? matchedTerms : terms),
      });
    }
  }

  for (const mem of memories) {
    const { score, matchedTerms } = scoreTextAgainstTerms(
      `${mem.key} ${mem.category}`,
      mem.value,
      terms
    );
    if (score > 0) {
      matches.push({
        sourceType: 'memory',
        sourceId: mem.id,
        sourceName: `${mem.category}: ${mem.key}`,
        formatLabel: 'MEMORY',
        score: Number(score.toFixed(2)),
        matchedTerms,
        excerpt: extractBestExcerpt(mem.value, matchedTerms, 280),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const topMatches = matches.slice(0, limit);

  // Correlate terms found across 2+ distinct sources
  const termSources = new Map<string, Set<string>>();
  for (const m of topMatches) {
    for (const term of m.matchedTerms) {
      if (!termSources.has(term)) termSources.set(term, new Set());
      termSources.get(term)!.add(m.sourceName);
    }
  }

  const sharedTopics = Array.from(termSources.entries())
    .filter(([, sources]) => sources.size >= 2)
    .map(([term, sources]) => ({ term, sources: Array.from(sources) }))
    .slice(0, 12);

  let missingResourcesNotice: string | null = null;
  const totalSources = allDocs.length + notes.length + memories.length;
  if (totalSources === 0) {
    missingResourcesNotice =
      'No uploaded documents, cloud resources, or saved notes are currently attached in this workspace. Any non-document answers must be labeled as general recommendations rather than verified facts.';
  } else if (topMatches.length === 0 && terms.length > 0) {
    missingResourcesNotice = `Checked ${totalSources} workspace source(s), but none matched the query terms (${terms.slice(0, 6).join(', ')}). Do not fabricate missing document specifics.`;
  } else if (unreadableSources.length > 0) {
    missingResourcesNotice = `Full text could not be extracted from ${unreadableSources.length} source(s): ${unreadableSources.slice(0, 4).join(', ')}.`;
  }

  return {
    query,
    searchedSources: {
      documents: docCount,
      cloudDocuments: cloudCount,
      notes: notes.length,
      memories: memories.length,
    },
    matches: topMatches,
    sharedTopics,
    unreadableSources,
    missingResourcesNotice,
  };
}

export function formatKnowledgeCorrelationSummary(result: DocumentCorrelationResult): string {
  const lines: string[] = [
    `Knowledge Sources Checked: ${result.searchedSources.documents} document(s), ${result.searchedSources.cloudDocuments} cloud link(s), ${result.searchedSources.notes} saved note(s), ${result.searchedSources.memories} memory item(s).`,
  ];

  if (result.matches.length > 0) {
    lines.push('\nMatched Verified Sources:');
    for (const m of result.matches) {
      lines.push(
        `- [${m.sourceType.toUpperCase()}${m.formatLabel ? ` · ${m.formatLabel}` : ''}] ${m.sourceName} (score ${m.score}): ${m.excerpt}`
      );
    }
  }

  if (result.sharedTopics.length > 0) {
    lines.push('\nCross-Document Correlations:');
    for (const corr of result.sharedTopics) {
      lines.push(`- "${corr.term}" appears across: ${corr.sources.join(', ')}`);
    }
  }

  if (result.missingResourcesNotice) {
    lines.push(`\nKnowledge Gap Notice: ${result.missingResourcesNotice}`);
  }

  return lines.join('\n');
}
