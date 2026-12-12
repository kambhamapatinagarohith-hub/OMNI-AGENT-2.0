export type KnowledgePlatform =
  | 'workday'
  | 'sap'
  | 'oracle'
  | 'dynamics365'
  | 'salesforce'
  | 'servicenow'
  | 'other_erp'
  | 'integration'
  | 'ai_automation'
  | 'general';

export type KnowledgeDocStatus = 'active' | 'outdated' | 'draft' | 'archived';

export interface KnowledgeMetadata {
  platform: KnowledgePlatform;
  module: string;
  version: string;
  businessProcess: string;
  owner?: string;
  tags?: string[];
  effectiveDate?: string;
  reviewByDate?: string;
  classification?: 'public' | 'internal' | 'confidential' | 'restricted';
}

export interface KnowledgeDocumentVersion {
  versionNumber: number;
  versionLabel: string;
  updatedAt: string;
  updatedBy: string;
  changeNote: string;
  charCount: number;
  chunkCount: number;
  contentHash: string;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  chunkIndex: number;
  heading: string;
  text: string;
  charCount: number;
  tokenEstimate: number;
  metadata: KnowledgeMetadata;
  /** Compact hashed trigram/token normalized vector for fast deterministic cosine similarity */
  lexicalVector: number[];
  /** Optional server-computed neural embedding vector (e.g. gemini-embedding-2) */
  embedding?: number[];
}

export interface KnowledgeDocumentRecord {
  id: string;
  title: string;
  fileName: string;
  format: string;
  sourceType: 'upload' | 'manual' | 'cloud' | 'reference';
  status: KnowledgeDocStatus;
  currentVersion: number;
  content: string;
  metadata: KnowledgeMetadata;
  chunks: KnowledgeChunk[];
  versions: KnowledgeDocumentVersion[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  isIncomplete?: boolean;
  incompleteReason?: string;
}

export interface RagFilterOptions {
  platform?: KnowledgePlatform | 'all';
  module?: string;
  version?: string;
  businessProcess?: string;
  includeOutdated?: boolean;
  allowedClassifications?: Array<'public' | 'internal' | 'confidential' | 'restricted'>;
  limit?: number;
  minScore?: number;
}

export interface RagRetrievedChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  fileName: string;
  format: string;
  versionNumber: number;
  versionLabel: string;
  status: KnowledgeDocStatus;
  platform: KnowledgePlatform;
  module: string;
  businessProcess: string;
  heading: string;
  excerpt: string;
  matchedTerms: string[];
  keywordScore: number;
  semanticScore: number;
  combinedScore: number;
  retrievalMode: 'hybrid_embedding' | 'hybrid_lexical';
  referenceCode: string;
}

export interface RagQueryResult {
  query: string;
  filters: RagFilterOptions;
  totalDocumentsScanned: number;
  totalChunksScanned: number;
  durationMs: number;
  cacheHit: boolean;
  usedNeuralEmbeddings: boolean;
  results: RagRetrievedChunk[];
  outdatedWarnings: string[];
  missingCoverageNotice: string | null;
}

export type KnowledgeQualityIssueType = 'outdated' | 'conflict' | 'incomplete' | 'duplicate';

export interface KnowledgeQualityIssue {
  id: string;
  type: KnowledgeQualityIssueType;
  severity: 'low' | 'medium' | 'high';
  title: string;
  detail: string;
  documentIds: string[];
  documentTitles: string[];
  recommendedAction: string;
}

export interface ChatSourceCitation {
  documentId: string;
  documentTitle: string;
  referenceCode: string;
  platform: string;
  module: string;
  versionLabel: string;
  status: KnowledgeDocStatus;
  score: number;
  excerpt: string;
}

export const KNOWLEDGE_PLATFORMS: Array<{ id: KnowledgePlatform; label: string }> = [
  { id: 'workday', label: 'Workday' },
  { id: 'sap', label: 'SAP' },
  { id: 'oracle', label: 'Oracle Fusion Cloud' },
  { id: 'dynamics365', label: 'Microsoft Dynamics 365' },
  { id: 'salesforce', label: 'Salesforce' },
  { id: 'servicenow', label: 'ServiceNow' },
  { id: 'other_erp', label: 'Other ERP' },
  { id: 'integration', label: 'Enterprise Integration' },
  { id: 'ai_automation', label: 'AI & Automation' },
  { id: 'general', label: 'General Enterprise' },
];

const VECTOR_DIMS = 96;

const RAG_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have', 'about',
  'what', 'when', 'where', 'which', 'will', 'would', 'could', 'should', 'can', 'does',
  'are', 'was', 'were', 'been', 'being', 'has', 'had', 'not', 'but', 'all', 'any', 'how',
  'why', 'who', 'our', 'their', 'they', 'them', 'then', 'than', 'also', 'only', 'just',
  'more', 'most', 'very', 'some', 'such', 'use', 'used', 'using', 'please', 'help', 'explain',
]);

export function tokenizeRagText(input: string): string[] {
  return (input || '')
    .toLowerCase()
    .replace(/[^a-z0-9_./+-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[./+-]+|[./+-]+$/g, ''))
    .filter((t) => t.length >= 2 && !RAG_STOP_WORDS.has(t));
}

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function computeContentHash(content: string): string {
  const h1 = fnv1aHash(content).toString(16).padStart(8, '0');
  const h2 = fnv1aHash(content.split('').reverse().join('')).toString(16).padStart(8, '0');
  return `${h1}${h2}`;
}

/**
 * Deterministic hashed feature vector (word stems + character 3-grams) normalized to unit length.
 * Gives fast, zero-dependency semantic/fuzzy overlap similarity without external network failures.
 */
export function buildLexicalVector(text: string): number[] {
  const vec = new Array<number>(VECTOR_DIMS).fill(0);
  const tokens = tokenizeRagText(text);
  if (tokens.length === 0) return vec;

  for (const tok of tokens) {
    const stem = tok.length > 5 ? tok.slice(0, tok.length - 1) : tok;
    const hTok = fnv1aHash(`w:${tok}`);
    const signTok = (hTok & 1) === 0 ? 1 : -1;
    vec[hTok % VECTOR_DIMS] += signTok * 1.6;

    if (stem !== tok) {
      const hStem = fnv1aHash(`s:${stem}`);
      vec[hStem % VECTOR_DIMS] += ((hStem & 1) === 0 ? 1 : -1) * 1.1;
    }

    if (tok.length >= 4 && tok.length <= 24) {
      const padded = `^${tok}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        const tri = padded.slice(i, i + 3);
        const hTri = fnv1aHash(`g:${tri}`);
        vec[hTri % VECTOR_DIMS] += ((hTri & 1) === 0 ? 1 : -1) * 0.35;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < VECTOR_DIMS; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < VECTOR_DIMS; i++) {
      vec[i] = Math.round((vec[i] / norm) * 10000) / 10000;
    }
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export interface ChunkingOptions {
  targetChunkChars?: number;
  overlapChars?: number;
  maxChunks?: number;
}

/**
 * Intelligent structure-aware document chunker.
 * Preserves Markdown/section headings, splits large sections at paragraph or sentence
 * boundaries with overlapping context windows so retrieval never severs key facts.
 */
export function chunkDocumentText(params: {
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  content: string;
  metadata: KnowledgeMetadata;
  options?: ChunkingOptions;
}): KnowledgeChunk[] {
  const targetChars = Math.max(240, Math.min(params.options?.targetChunkChars ?? 950, 2400));
  const overlapChars = Math.max(0, Math.min(params.options?.overlapChars ?? 140, Math.floor(targetChars / 3)));
  const maxChunks = Math.max(1, Math.min(params.options?.maxChunks ?? 120, 250));

  const normalized = (params.content || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .trim();

  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections: Array<{ heading: string; body: string }> = [];
  let currentHeading = 'Overview';
  let currentLines: string[] = [];

  const flushSection = () => {
    const body = currentLines.join('\n').trim();
    if (body) {
      sections.push({ heading: currentHeading, body });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const mdHeading = line.match(/^#{1,4}\s+(.{2,100})$/);
    const numberedHeading = line.match(/^(?:\d+\.)+\s+([A-Z][^\n]{2,80})$/);
    const sheetHeading = line.match(/^---\s*(?:Sheet|Slide|Page)\s*[:#]?\s*(.+?)\s*---$/i);
    if (mdHeading || sheetHeading) {
      flushSection();
      currentHeading = (mdHeading?.[1] || sheetHeading?.[1] || 'Section').trim().slice(0, 90);
    } else if (numberedHeading && currentLines.length > 0) {
      flushSection();
      currentHeading = numberedHeading[1].trim().slice(0, 90);
    } else {
      currentLines.push(line);
    }
  }
  flushSection();

  if (sections.length === 0) {
    sections.push({ heading: 'Overview', body: normalized });
  }

  const rawChunks: Array<{ heading: string; text: string }> = [];

  for (const section of sections) {
    if (rawChunks.length >= maxChunks) break;
    if (section.body.length <= targetChars) {
      rawChunks.push({ heading: section.heading, text: section.body });
      continue;
    }

    const paragraphs = section.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    let buffer = '';

    for (const para of paragraphs) {
      if (rawChunks.length >= maxChunks) break;
      if (buffer && buffer.length + para.length + 2 <= targetChars) {
        buffer = `${buffer}\n\n${para}`;
      } else if (!buffer && para.length <= targetChars) {
        buffer = para;
      } else {
        if (buffer) {
          rawChunks.push({ heading: section.heading, text: buffer });
          const tail = overlapChars > 0 ? buffer.slice(-overlapChars).trim() : '';
          buffer = tail && tail.length + para.length + 1 <= targetChars ? `${tail}\n${para}` : '';
          if (buffer) continue;
        }
        // Oversized single paragraph: slice cleanly near sentence/word boundary
        let cursor = 0;
        while (cursor < para.length && rawChunks.length < maxChunks) {
          let end = Math.min(para.length, cursor + targetChars);
          if (end < para.length) {
            const sentenceBreak = para.lastIndexOf('. ', end);
            const spaceBreak = para.lastIndexOf(' ', end);
            if (sentenceBreak > cursor + targetChars * 0.55) {
              end = sentenceBreak + 1;
            } else if (spaceBreak > cursor + targetChars * 0.5) {
              end = spaceBreak;
            }
          }
          const slice = para.slice(cursor, end).trim();
          if (slice) {
            rawChunks.push({ heading: section.heading, text: slice });
          }
          if (end >= para.length) break;
          cursor = Math.max(cursor + 1, end - overlapChars);
        }
      }
    }
    if (buffer && rawChunks.length < maxChunks) {
      rawChunks.push({ heading: section.heading, text: buffer });
    }
  }

  return rawChunks.slice(0, maxChunks).map((chunk, idx) => {
    const searchable = `${params.documentTitle} ${chunk.heading} ${params.metadata.platform} ${params.metadata.module} ${params.metadata.businessProcess} ${chunk.text}`;
    return {
      id: `${params.documentId}_v${params.documentVersion}_c${idx + 1}`,
      documentId: params.documentId,
      documentTitle: params.documentTitle,
      documentVersion: params.documentVersion,
      chunkIndex: idx + 1,
      heading: chunk.heading,
      text: chunk.text,
      charCount: chunk.text.length,
      tokenEstimate: Math.max(1, Math.ceil(chunk.text.length / 4)),
      metadata: { ...params.metadata },
      lexicalVector: buildLexicalVector(searchable),
    };
  });
}

export function detectIncompleteDocument(content: string): {
  isIncomplete: boolean;
  reason?: string;
} {
  const trimmed = (content || '').trim();
  if (trimmed.length < 80) {
    return {
      isIncomplete: true,
      reason: 'Document contains very little extractable text (< 80 characters).',
    };
  }
  const placeholderMatches = trimmed.match(/\b(TBD|TODO|TBA|PENDING REVIEW|INSERT HERE|\[placeholder\]|XXX)\b/gi);
  if (placeholderMatches && placeholderMatches.length >= 2) {
    return {
      isIncomplete: true,
      reason: `Contains ${placeholderMatches.length} unresolved draft markers (${Array.from(new Set(placeholderMatches.map((m) => m.toUpperCase()))).slice(0, 3).join(', ')}).`,
    };
  }
  return { isIncomplete: false };
}

export function createKnowledgeDocument(params: {
  id: string;
  title: string;
  fileName: string;
  format: string;
  content: string;
  metadata: KnowledgeMetadata;
  actor: string;
  sourceType?: KnowledgeDocumentRecord['sourceType'];
  status?: KnowledgeDocStatus;
  changeNote?: string;
  nowIso?: string;
}): KnowledgeDocumentRecord {
  const now = params.nowIso ?? new Date().toISOString();
  const title = params.title.trim().slice(0, 160) || 'Untitled Knowledge Document';
  const cleanContent = params.content.replace(/\r\n/g, '\n').trim();
  const completeness = detectIncompleteDocument(cleanContent);
  const chunks = chunkDocumentText({
    documentId: params.id,
    documentTitle: title,
    documentVersion: 1,
    content: cleanContent,
    metadata: params.metadata,
  });

  const versionEntry: KnowledgeDocumentVersion = {
    versionNumber: 1,
    versionLabel: params.metadata.version?.trim() || 'v1.0',
    updatedAt: now,
    updatedBy: params.actor,
    changeNote: params.changeNote?.trim() || 'Initial knowledge ingestion',
    charCount: cleanContent.length,
    chunkCount: chunks.length,
    contentHash: computeContentHash(cleanContent),
  };

  return {
    id: params.id,
    title,
    fileName: params.fileName.trim().slice(0, 180) || `${title}.txt`,
    format: params.format.trim().toUpperCase().slice(0, 16) || 'TXT',
    sourceType: params.sourceType ?? 'manual',
    status: params.status ?? 'active',
    currentVersion: 1,
    content: cleanContent,
    metadata: {
      platform: params.metadata.platform || 'general',
      module: params.metadata.module?.trim() || 'General',
      version: params.metadata.version?.trim() || 'v1.0',
      businessProcess: params.metadata.businessProcess?.trim() || 'General Operations',
      owner: params.metadata.owner?.trim() || params.actor,
      tags: Array.isArray(params.metadata.tags)
        ? params.metadata.tags.map((t) => t.trim()).filter(Boolean).slice(0, 12)
        : [],
      effectiveDate: params.metadata.effectiveDate,
      reviewByDate: params.metadata.reviewByDate,
      classification: params.metadata.classification ?? 'internal',
    },
    chunks,
    versions: [versionEntry],
    createdAt: now,
    createdBy: params.actor,
    updatedAt: now,
    updatedBy: params.actor,
    isIncomplete: completeness.isIncomplete,
    incompleteReason: completeness.reason,
  };
}

export function createNewDocumentVersion(
  existing: KnowledgeDocumentRecord,
  updates: {
    title?: string;
    content?: string;
    status?: KnowledgeDocStatus;
    metadata?: Partial<KnowledgeMetadata>;
    changeNote?: string;
    actor: string;
    nowIso?: string;
  }
): KnowledgeDocumentRecord {
  const now = updates.nowIso ?? new Date().toISOString();
  const nextTitle = updates.title?.trim().slice(0, 160) || existing.title;
  const nextContent =
    typeof updates.content === 'string'
      ? updates.content.replace(/\r\n/g, '\n').trim()
      : existing.content;
  const nextMetadata: KnowledgeMetadata = {
    ...existing.metadata,
    ...(updates.metadata ?? {}),
  };
  const contentChanged = nextContent !== existing.content || nextMetadata.version !== existing.metadata.version;
  const nextVersionNumber = contentChanged ? existing.currentVersion + 1 : existing.currentVersion;
  const completeness = detectIncompleteDocument(nextContent);

  const chunks = chunkDocumentText({
    documentId: existing.id,
    documentTitle: nextTitle,
    documentVersion: nextVersionNumber,
    content: nextContent,
    metadata: nextMetadata,
  });

  const nextVersions = contentChanged
    ? [
        {
          versionNumber: nextVersionNumber,
          versionLabel: nextMetadata.version?.trim() || `v${nextVersionNumber}.0`,
          updatedAt: now,
          updatedBy: updates.actor,
          changeNote: updates.changeNote?.trim() || `Updated to revision ${nextVersionNumber}`,
          charCount: nextContent.length,
          chunkCount: chunks.length,
          contentHash: computeContentHash(nextContent),
        },
        ...existing.versions,
      ].slice(0, 25)
    : existing.versions;

  return {
    ...existing,
    title: nextTitle,
    status: updates.status ?? existing.status,
    currentVersion: nextVersionNumber,
    content: nextContent,
    metadata: nextMetadata,
    chunks,
    versions: nextVersions,
    updatedAt: now,
    updatedBy: updates.actor,
    isIncomplete: completeness.isIncomplete,
    incompleteReason: completeness.reason,
  };
}

function buildSmartExcerpt(text: string, terms: string[], maxLen = 360): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen || terms.length === 0) {
    return clean.slice(0, maxLen) + (clean.length > maxLen ? '…' : '');
  }
  const lower = clean.toLowerCase();
  let bestIndex = 0;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx >= 0) {
      bestIndex = Math.max(0, idx - 80);
      break;
    }
  }
  const slice = clean.slice(bestIndex, bestIndex + maxLen).trim();
  return `${bestIndex > 0 ? '…' : ''}${slice}${bestIndex + maxLen < clean.length ? '…' : ''}`;
}

/**
 * Hybrid BM25-style keyword + vector cosine similarity retrieval with strict metadata filtering.
 */
export function retrieveKnowledgeHybrid(params: {
  query: string;
  documents: KnowledgeDocumentRecord[];
  filters?: RagFilterOptions;
  queryEmbedding?: number[];
}): RagQueryResult {
  const started = Date.now();
  const query = (params.query || '').trim();
  const filters: RagFilterOptions = params.filters ?? {};
  const limit = Math.max(1, Math.min(filters.limit ?? 6, 20));
  const minScore = typeof filters.minScore === 'number' ? filters.minScore : 0.14;
  const includeOutdated = filters.includeOutdated === true;

  const eligibleDocs = params.documents.filter((doc) => {
    if (doc.status === 'archived') return false;
    if (!includeOutdated && doc.status === 'outdated') return false;
    if (filters.platform && filters.platform !== 'all' && doc.metadata.platform !== filters.platform) {
      return false;
    }
    if (
      filters.module &&
      filters.module.trim() &&
      !doc.metadata.module.toLowerCase().includes(filters.module.trim().toLowerCase())
    ) {
      return false;
    }
    if (
      filters.version &&
      filters.version.trim() &&
      !doc.metadata.version.toLowerCase().includes(filters.version.trim().toLowerCase())
    ) {
      return false;
    }
    if (
      filters.businessProcess &&
      filters.businessProcess.trim() &&
      !doc.metadata.businessProcess.toLowerCase().includes(filters.businessProcess.trim().toLowerCase())
    ) {
      return false;
    }
    if (
      filters.allowedClassifications &&
      filters.allowedClassifications.length > 0 &&
      doc.metadata.classification &&
      !filters.allowedClassifications.includes(doc.metadata.classification)
    ) {
      return false;
    }
    return true;
  });

  const allChunks: Array<{ doc: KnowledgeDocumentRecord; chunk: KnowledgeChunk }> = [];
  for (const doc of eligibleDocs) {
    for (const chunk of doc.chunks) {
      allChunks.push({ doc, chunk });
    }
  }

  const queryTerms = Array.from(new Set(tokenizeRagText(query)));
  const queryVec = buildLexicalVector(query);
  const hasQueryEmbedding = Boolean(params.queryEmbedding && params.queryEmbedding.length > 0);
  let usedNeuralEmbeddings = false;

  // Document frequency across eligible chunks for IDF weighting
  const df = new Map<string, number>();
  const totalChunks = Math.max(1, allChunks.length);
  let avgChunkLen = 0;
  for (const { chunk } of allChunks) {
    avgChunkLen += chunk.text.length;
    const lower = `${chunk.documentTitle} ${chunk.heading} ${chunk.text}`.toLowerCase();
    for (const term of queryTerms) {
      if (lower.includes(term)) {
        df.set(term, (df.get(term) ?? 0) + 1);
      }
    }
  }
  avgChunkLen = Math.max(120, avgChunkLen / totalChunks);

  const scored: RagRetrievedChunk[] = [];
  const k1 = 1.4;
  const b = 0.65;

  for (const { doc, chunk } of allChunks) {
    const titleLower = `${doc.title} ${chunk.heading} ${doc.metadata.platform} ${doc.metadata.module} ${doc.metadata.businessProcess}`.toLowerCase();
    const bodyLower = chunk.text.toLowerCase();

    // 1. BM25-inspired keyword score normalized to [0, 1]
    let bm25Raw = 0;
    let maxPossible = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      const termDf = df.get(term) ?? 0;
      const idf = Math.log(1 + (totalChunks - termDf + 0.5) / (termDf + 0.5));
      maxPossible += idf * 2.4;

      let tf = 0;
      let pos = 0;
      while ((pos = bodyLower.indexOf(term, pos)) !== -1) {
        tf++;
        pos += term.length;
        if (tf >= 8) break;
      }
      const inTitle = titleLower.includes(term);
      if (inTitle) tf += 2.2;

      if (tf > 0) {
        matchedTerms.push(term);
        const normLen = 1 - b + b * (chunk.text.length / avgChunkLen);
        bm25Raw += idf * ((tf * (k1 + 1)) / (tf + k1 * normLen));
      }
    }

    const keywordScore =
      queryTerms.length === 0
        ? 0.35
        : maxPossible > 0
          ? Math.min(1, bm25Raw / Math.max(1e-6, maxPossible * 0.65))
          : 0;

    // 2. Semantic cosine similarity (neural embedding if available on both, else deterministic lexical vector)
    let semanticScore = 0;
    let retrievalMode: 'hybrid_embedding' | 'hybrid_lexical' = 'hybrid_lexical';
    if (hasQueryEmbedding && chunk.embedding && chunk.embedding.length === params.queryEmbedding!.length) {
      semanticScore = cosineSimilarity(params.queryEmbedding!, chunk.embedding);
      retrievalMode = 'hybrid_embedding';
      usedNeuralEmbeddings = true;
    } else if (queryTerms.length > 0) {
      semanticScore = cosineSimilarity(queryVec, chunk.lexicalVector);
    }

    // 3. Weighted hybrid blend + gentle recency/status adjustment
    let combined =
      retrievalMode === 'hybrid_embedding'
        ? semanticScore * 0.62 + keywordScore * 0.38
        : keywordScore * 0.62 + semanticScore * 0.38;

    // Exact phrase boost
    if (query.length >= 6 && bodyLower.includes(query.toLowerCase())) {
      combined = Math.min(1, combined + 0.16);
    }
    // Slight penalty for outdated or draft docs so current verified docs rank first
    if (doc.status === 'outdated') combined *= 0.72;
    else if (doc.status === 'draft') combined *= 0.88;

    // Guard against compact hashed-trigram hash collisions admitting completely unrelated chunks
    if (
      retrievalMode === 'hybrid_lexical' &&
      queryTerms.length > 0 &&
      matchedTerms.length === 0 &&
      semanticScore < 0.62
    ) {
      continue;
    }

    if (queryTerms.length === 0 || combined >= minScore) {
      scored.push({
        chunkId: chunk.id,
        documentId: doc.id,
        documentTitle: doc.title,
        fileName: doc.fileName,
        format: doc.format,
        versionNumber: doc.currentVersion,
        versionLabel: doc.metadata.version || `v${doc.currentVersion}.0`,
        status: doc.status,
        platform: doc.metadata.platform,
        module: doc.metadata.module,
        businessProcess: doc.metadata.businessProcess,
        heading: chunk.heading,
        excerpt: buildSmartExcerpt(chunk.text, matchedTerms.length > 0 ? matchedTerms : queryTerms),
        matchedTerms,
        keywordScore: Math.round(keywordScore * 1000) / 1000,
        semanticScore: Math.round(semanticScore * 1000) / 1000,
        combinedScore: Math.round(combined * 1000) / 1000,
        retrievalMode,
        referenceCode: `${doc.id.slice(0, 12)}#c${chunk.chunkIndex}`,
      });
    }
  }

  scored.sort((a, b) => b.combinedScore - a.combinedScore);
  const topResults = scored.slice(0, limit);

  const outdatedWarnings = Array.from(
    new Set(
      topResults
        .filter((r) => r.status === 'outdated')
        .map((r) => `"${r.documentTitle}" (${r.versionLabel}) is marked outdated — verify against current release.`)
    )
  );

  let missingCoverageNotice: string | null = null;
  if (eligibleDocs.length === 0) {
    missingCoverageNotice =
      'No knowledge base documents matched the active metadata filters. Responses rely on general platform knowledge and attached chat files.';
  } else if (topResults.length === 0 && queryTerms.length > 0) {
    missingCoverageNotice = `Searched ${eligibleDocs.length} knowledge document(s) (${allChunks.length} chunks), but none met the relevance threshold for this query. Avoid inventing undocumented tenant specifics.`;
  }

  return {
    query,
    filters,
    totalDocumentsScanned: eligibleDocs.length,
    totalChunksScanned: allChunks.length,
    durationMs: Math.max(0, Date.now() - started),
    cacheHit: false,
    usedNeuralEmbeddings,
    results: topResults,
    outdatedWarnings,
    missingCoverageNotice,
  };
}

/**
 * Scan the knowledge repository for outdated documents, conflicting numeric/policy rules,
 * incomplete drafts, and duplicate content.
 */
export function analyzeKnowledgeQuality(
  documents: KnowledgeDocumentRecord[],
  nowMs = Date.now()
): KnowledgeQualityIssue[] {
  const issues: KnowledgeQualityIssue[] = [];
  const activeOrDraft = documents.filter((d) => d.status !== 'archived');

  // 1. Outdated & review-date overdue checks
  for (const doc of activeOrDraft) {
    if (doc.status === 'outdated') {
      issues.push({
        id: `issue_outdated_${doc.id}`,
        type: 'outdated',
        severity: 'high',
        title: `Outdated document: ${doc.title}`,
        detail: `Marked outdated (${doc.metadata.platform.toUpperCase()} · ${doc.metadata.module} · ${doc.metadata.version}). Still retained for audit traceability.`,
        documentIds: [doc.id],
        documentTitles: [doc.title],
        recommendedAction: 'Upload a refreshed version or archive this document to prevent accidental reference.',
      });
      continue;
    }

    if (doc.metadata.reviewByDate) {
      const reviewMs = Date.parse(doc.metadata.reviewByDate);
      if (Number.isFinite(reviewMs) && reviewMs < nowMs) {
        issues.push({
          id: `issue_review_${doc.id}`,
          type: 'outdated',
          severity: 'medium',
          title: `Review date passed: ${doc.title}`,
          detail: `Scheduled review date (${doc.metadata.reviewByDate}) has elapsed for ${doc.metadata.version}.`,
          documentIds: [doc.id],
          documentTitles: [doc.title],
          recommendedAction: 'Review with module owner and bump version or update review date.',
        });
      }
    }

    if (doc.isIncomplete) {
      issues.push({
        id: `issue_incomplete_${doc.id}`,
        type: 'incomplete',
        severity: 'medium',
        title: `Incomplete content: ${doc.title}`,
        detail: doc.incompleteReason || 'Document appears incomplete or contains draft placeholders.',
        documentIds: [doc.id],
        documentTitles: [doc.title],
        recommendedAction: 'Fill missing sections/TBD placeholders and publish a new verified version.',
      });
    }
  }

  // 2. Duplicate hash detection
  const byHash = new Map<string, KnowledgeDocumentRecord[]>();
  for (const doc of activeOrDraft) {
    const hash = doc.versions[0]?.contentHash || computeContentHash(doc.content);
    const list = byHash.get(hash) ?? [];
    list.push(doc);
    byHash.set(hash, list);
  }
  for (const [hash, group] of byHash.entries()) {
    if (group.length >= 2) {
      issues.push({
        id: `issue_dup_${hash}`,
        type: 'duplicate',
        severity: 'low',
        title: `Duplicate knowledge content (${group.length} documents)`,
        detail: `Identical content detected across: ${group.map((d) => d.title).join(', ')}.`,
        documentIds: group.map((d) => d.id),
        documentTitles: group.map((d) => d.title),
        recommendedAction: 'Consolidate into one canonical versioned document and archive duplicates.',
      });
    }
  }

  // 3. Cross-document conflict detection (same platform + module with multiple active versions or contradictory thresholds)
  const byScope = new Map<string, KnowledgeDocumentRecord[]>();
  for (const doc of activeOrDraft) {
    if (doc.status === 'outdated') continue;
    const key = `${doc.metadata.platform}::${doc.metadata.module.toLowerCase()}::${doc.metadata.businessProcess.toLowerCase()}`;
    const list = byScope.get(key) ?? [];
    list.push(doc);
    byScope.set(key, list);
  }

  const extractPolicyPairs = (text: string): Map<string, Set<string>> => {
    const pairs = new Map<string, Set<string>>();
    const patterns: Array<{ key: string; re: RegExp }> = [
      { key: 'retention_days', re: /\bretention(?:\s+period)?[^.\n]{0,30}?(\d+\s*(?:days?|months?|years?))/gi },
      { key: 'sla_hours', re: /\bsla[^.\n]{0,30}?(\d+\s*(?:minutes?|hours?|days?))/gi },
      { key: 'retry_count', re: /\b(?:max\s+)?retr(?:y|ies)[^.\n]{0,25}?(\d+\s*(?:times?|attempts?)?)/gi },
      { key: 'auth_method', re: /\b(oauth\s*2\.0|basic\s*auth|x\.509|saml\s*2\.0|ws-security|api\s*key)\b/gi },
      { key: 'approval_levels', re: /(\d+\s*(?:approval|level|tier)s?\s*required)/gi },
    ];
    for (const { key, re } of patterns) {
      let match: RegExpExecArray | null;
      while ((match = re.exec(text)) !== null) {
        const val = match[1].trim().toLowerCase().replace(/\s+/g, ' ');
        if (!pairs.has(key)) pairs.set(key, new Set());
        pairs.get(key)!.add(val);
      }
    }
    return pairs;
  };

  for (const [scopeKey, docs] of byScope.entries()) {
    if (docs.length < 2) continue;

    // Distinct active versions on the same exact platform/module/process
    const distinctVersions = Array.from(new Set(docs.map((d) => d.metadata.version.toLowerCase())));
    if (distinctVersions.length >= 2) {
      issues.push({
        id: `issue_conflict_ver_${fnv1aHash(scopeKey).toString(16)}`,
        type: 'conflict',
        severity: 'medium',
        title: `Multiple active versions in ${docs[0].metadata.platform.toUpperCase()} · ${docs[0].metadata.module}`,
        detail: `${docs.map((d) => `"${d.title}" (${d.metadata.version})`).join(' vs ')} are both marked active for "${docs[0].metadata.businessProcess}".`,
        documentIds: docs.map((d) => d.id),
        documentTitles: docs.map((d) => d.title),
        recommendedAction: 'Mark the older release document as outdated so RAG prioritizes the current standard.',
      });
    }

    // Check contradictory auth/SLA/retention values across sibling docs
    const metricDocs = new Map<string, Array<{ doc: KnowledgeDocumentRecord; val: string }>>();
    for (const doc of docs) {
      const pairs = extractPolicyPairs(doc.content);
      for (const [metric, values] of pairs.entries()) {
        for (const val of values) {
          const arr = metricDocs.get(metric) ?? [];
          arr.push({ doc, val });
          metricDocs.set(metric, arr);
        }
      }
    }

    for (const [metric, entries] of metricDocs.entries()) {
      const uniqueVals = Array.from(new Set(entries.map((e) => e.val)));
      const uniqueDocIds = Array.from(new Set(entries.map((e) => e.doc.id)));
      if (uniqueVals.length >= 2 && uniqueDocIds.length >= 2) {
        // Basic auth vs OAuth or distinct numeric SLA/retention thresholds
        const label = metric.replace(/_/g, ' ');
        issues.push({
          id: `issue_conflict_${metric}_${fnv1aHash(scopeKey).toString(16)}`,
          type: 'conflict',
          severity: metric === 'auth_method' ? 'high' : 'medium',
          title: `Potential ${label} conflict in ${docs[0].metadata.platform.toUpperCase()} · ${docs[0].metadata.module}`,
          detail: `Conflicting values found across active documents: ${uniqueVals.slice(0, 4).join(' vs ')}.`,
          documentIds: uniqueDocIds,
          documentTitles: Array.from(new Set(entries.map((e) => e.doc.title))),
          recommendedAction: `Reconcile the authoritative ${label} standard and update or deprecate the superseded guide.`,
        });
      }
    }
  }

  const severityOrder = { high: 0, medium: 1, low: 2 };
  return issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}

export function formatRagContextForPrompt(result: RagQueryResult): string {
  if (result.results.length === 0) return '';
  const lines: string[] = [
    '### RETRIEVED ENTERPRISE KNOWLEDGE BASE CONTEXT (HYBRID RAG)',
    'Use these verified retrieved snippets to ground your answer. Cite exact reference codes (e.g. `[ref]`) for documented facts. Clearly separate **Documented Facts** from **Context-Based Interpretations**, **Assumptions**, and **General Recommendations**. Do NOT invent tenant-specific values missing from these snippets.',
  ];

  for (const r of result.results) {
    lines.push(
      `\n- **[${r.referenceCode}] ${r.documentTitle}** (${r.platform.toUpperCase()} · ${r.module} · ${r.versionLabel} · ${r.status.toUpperCase()} · section: "${r.heading}" · relevance ${Math.round(r.combinedScore * 100)}%)\n  ${r.excerpt}`
    );
  }

  if (result.outdatedWarnings.length > 0) {
    lines.push(`\n**Outdated Source Notice:** ${result.outdatedWarnings.join(' ')}`);
  }

  return lines.join('\n');
}

export function toChatSourceCitations(result: RagQueryResult): ChatSourceCitation[] {
  return result.results.map((r) => ({
    documentId: r.documentId,
    documentTitle: r.documentTitle,
    referenceCode: r.referenceCode,
    platform: r.platform.toUpperCase(),
    module: r.module,
    versionLabel: r.versionLabel,
    status: r.status,
    score: r.combinedScore,
    excerpt: r.excerpt.slice(0, 180),
  }));
}

/**
 * Deterministic initial enterprise reference library so RAG, metadata filtering,
 * versioning, and conflict detection work out of the box (all editable/removable by admins).
 */
export function buildInitialReferenceKnowledgeDocs(nowIso = '2026-01-15T00:00:00.000Z'): KnowledgeDocumentRecord[] {
  return [
    createKnowledgeDocument({
      id: 'kb_wd_int_runbook',
      title: 'Workday Integration Governance & Failure Runbook',
      fileName: 'workday-integration-runbook-2025R2.md',
      format: 'MD',
      sourceType: 'reference',
      status: 'active',
      actor: 'system_seed',
      nowIso,
      changeNote: 'Baseline Workday 2025R2 integration runbook',
      metadata: {
        platform: 'workday',
        module: 'Integrations',
        version: '2025R2',
        businessProcess: 'Integration Monitoring & RCA',
        owner: 'Enterprise Integrations Team',
        tags: ['workday', 'studio', 'eib', 'core-connector', 'oauth2', 'rca'],
        effectiveDate: '2025-09-01',
        reviewByDate: '2026-09-01',
        classification: 'internal',
      },
      content: `# Workday Integration Governance & Failure Runbook

## Authentication & Security Standard
All Workday inbound and outbound integrations must authenticate using OAuth 2.0 (Registered API Client for Integrations) or X.509 certificate-based WS-Security attached to a dedicated Integration System User (ISU) inside an Integration System Security Group (ISSG). Assign least-privilege Domain Security Policy permissions and exclude the ISU from interactive password expiry rules only via Workday Authentication Policies.

## Failure Triage & SLA
Integration SLA for Tier-1 payroll (PECI/PICOF) and Hire-to-Retire Core Connectors is 4 hours resolution. Standard max retries for transient HTTP 503/429 endpoint errors is 3 attempts with exponential backoff before routing to dead-letter review.

## Root-Cause Categories
1. **Authentication / Token Expiry**: Check ISU account lock status, ISSG domain permissions, and refresh token expiry on the API client.
2. **XSLT / Transformation Error**: Inspect the Integration Event log messages and attached intermediate XML payload in Workday Studio or Document Transformation.
3. **Validation / Business Object Fault**: Missing Effective Date, invalid Organization Reference ID, or terminated Supervisory Organization.
4. **SFTP / Transport Failure**: Verify SSH host key rotation, IP allowlist, and target folder write permissions.

## Change & Approval Controls
Never relaunch payroll or financial EIBs directly in Production without Change Advisory Board approval, full sequence-generator review, and reconciliation totals signed off by the functional owner.`,
    }),
    createKnowledgeDocument({
      id: 'kb_wd_hcm_legacy',
      title: 'Workday Legacy Integration Authentication Guide',
      fileName: 'workday-legacy-auth-2024R1.md',
      format: 'MD',
      sourceType: 'reference',
      status: 'active',
      actor: 'system_seed',
      nowIso: '2024-06-01T00:00:00.000Z',
      changeNote: 'Legacy 2024R1 guide kept active to demonstrate conflict/review detection until deprecated by admin',
      metadata: {
        platform: 'workday',
        module: 'Integrations',
        version: '2024R1',
        businessProcess: 'Integration Monitoring & RCA',
        owner: 'Enterprise Integrations Team',
        tags: ['workday', 'legacy', 'auth'],
        effectiveDate: '2024-03-01',
        reviewByDate: '2025-03-01',
        classification: 'internal',
      },
      content: `# Workday Legacy Integration Authentication Guide (2024R1)

## Legacy Authentication Pattern
Earlier sandbox connectors used Basic Auth credentials with ISU username and password. SLA for non-critical connector failures was 24 hours with max retries of 2 attempts.

## Pending Migration Notes
Migration steps for remaining legacy EIB endpoints are TBD and target cutover date is TODO.`,
    }),
    createKnowledgeDocument({
      id: 'kb_wd_hcm_bp',
      title: 'Workday Core HCM & Hire-to-Retire BP Standards',
      fileName: 'workday-hcm-bp-standards.md',
      format: 'MD',
      sourceType: 'reference',
      status: 'active',
      actor: 'system_seed',
      nowIso,
      metadata: {
        platform: 'workday',
        module: 'Core HCM',
        version: '2025R2',
        businessProcess: 'Hire to Retire',
        owner: 'HRIS Architecture',
        tags: ['workday', 'hcm', 'business-process', 'supervisory-org', 'compensation'],
        effectiveDate: '2025-10-01',
        reviewByDate: '2026-10-01',
        classification: 'internal',
      },
      content: `# Workday Core HCM & Hire-to-Retire BP Standards

## Supervisory Organization Design
Structure Supervisory Organizations around managerial accountability and cost-center reporting lines using Position Management for salaried headcount control and Job Management for high-volume hourly pools. Avoid circular delegation rules and ensure every active organization inherits staffing model security cleanly.

## Hire Business Process Best Practices
1. Entry Condition Rules must separate contingent worker contracts from regular FTE hires.
2. Require 2 approval levels required for Compensation Grade overrides exceeding midpoint + 15%.
3. Include automated To-Do notifications only where no native Workday action step exists.
4. Downstream Onboarding, Benefits Enrollment, and ServiceNow HRSD provisioning trigger only after the Completion step commits.

## Audit & Retention
Business Process event history and calculated field definitions follow a retention period of 7 years for compliance auditing.`,
    }),
    createKnowledgeDocument({
      id: 'kb_snow_hrsd',
      title: 'ServiceNow HRSD & ITSM IntegrationHub Architecture',
      fileName: 'servicenow-integrationhub-guide.md',
      format: 'MD',
      sourceType: 'reference',
      status: 'active',
      actor: 'system_seed',
      nowIso,
      metadata: {
        platform: 'servicenow',
        module: 'HRSD / IntegrationHub',
        version: 'Xanadu',
        businessProcess: 'Hire to Retire',
        owner: 'Platform Engineering',
        tags: ['servicenow', 'hrsd', 'itsm', 'integrationhub', 'flow-designer', 'cmdb'],
        effectiveDate: '2025-11-01',
        reviewByDate: '2026-11-01',
        classification: 'internal',
      },
      content: `# ServiceNow HRSD & ITSM IntegrationHub Architecture

## Spoke Isolation & Scoped Apps
All external ERP/HCM integrations must reside inside dedicated Scoped Applications using IntegrationHub Spokes and Connection & Credential Aliases. Store OAuth 2.0 client credentials inside encrypted credential records—never inside Script Includes or Business Rules.

## Lifecycle Events Mapping
When consuming worker delta feeds from Workday, SAP SuccessFactors, or Oracle HCM Cloud, stage records in an Import Set table first, validate via Transform Map scripts, and deduplicate by correlation ID before triggering HR Lifecycle Events (Onboarding, Transfer, Offboarding).

## CMDB & CSDM Governance
Provisioned laptops, software entitlements, and access groups map through CSDM Technical Services and Business Applications with ACL checks restricting HR case data from standard ITSM fulfillers.`,
    }),
    createKnowledgeDocument({
      id: 'kb_sap_s4_int',
      title: 'SAP S/4HANA & BTP Integration Suite Patterns',
      fileName: 'sap-s4hana-btp-patterns.md',
      format: 'MD',
      sourceType: 'reference',
      status: 'active',
      actor: 'system_seed',
      nowIso,
      metadata: {
        platform: 'sap',
        module: 'S/4HANA & BTP',
        version: '2023 FPS02',
        businessProcess: 'Record to Report & Procure to Pay',
        owner: 'SAP Center of Excellence',
        tags: ['sap', 's4hana', 'btp', 'odata', 'idoc', 'fico', 'clean-core'],
        effectiveDate: '2025-08-01',
        reviewByDate: '2026-08-01',
        classification: 'internal',
      },
      content: `# SAP S/4HANA & BTP Integration Suite Patterns

## Clean Core Principles
Prefer released SAP Business Accelerator Hub OData v2/v4 and SOAP APIs over classic RFC/BAPI modifications. Build side-by-side extensions on SAP BTP (CAP/RAP) and orchestrate iFlows in SAP Integration Suite (Cloud Integration).

## Financial Journal & Vendor Sync
For Record to Report (FICO) journal postings, enforce idempotency keys using Document Header Reference (XBLNR), verify company code and G/L account balancing prior to posting, and reconcile control totals daily. For Procure to Pay (MM / Ariba), handle IDoc error statuses (51/56) with automated alerting and replay queues.

## Security & Authentication
Authenticate BTP iFlows with OAuth 2.0 SAML Bearer or mTLS client certificates rather than static technical user passwords.`,
    }),
  ];
}
