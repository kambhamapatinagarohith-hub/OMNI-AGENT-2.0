import {
  buildInitialReferenceKnowledgeDocs,
  createKnowledgeDocument,
  formatRagContextForPrompt,
  retrieveKnowledgeHybrid,
  type KnowledgeDocumentRecord,
  type KnowledgePlatform,
  type RagFilterOptions,
} from './ragEngine';

export interface RagBenchmarkCase {
  id: string;
  category:
    | 'exact_match'
    | 'synonym_paraphrase'
    | 'metadata_filtered'
    | 'duplicate_trap'
    | 'outdated_exclusion'
    | 'cross_vendor_precision'
    | 'abstention_out_of_scope'
    | 'generic_term_trap';
  query: string;
  filters?: RagFilterOptions;
  expectedDocIds: string[];
  forbiddenDocIds?: string[];
  expectAbstention?: boolean;
}

export interface RagPipelineMetrics {
  label: string;
  overallRelevanceScore: number;
  precisionAtK: number;
  recallAtK: number;
  abstentionAccuracy: number;
  duplicateRatePct: number;
  avgLatencyMs: number;
  avgPromptTokens: number;
  caseResults: Array<{
    id: string;
    category: string;
    score: number;
    hitCount: number;
    promptTokens: number;
    latencyMs: number;
  }>;
}

export interface RagBenchmarkComparison {
  baseline: RagPipelineMetrics;
  optimized: RagPipelineMetrics;
  scoreDelta: number;
  tokenDelta: number;
  corpusDocs: number;
  totalQueries: number;
}

function estimateTokens(text: string): number {
  return text ? Math.max(1, Math.ceil(text.length / 4)) : 0;
}

function tokenizeSimple(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Legacy v1-style retrieval simulator (used solely as an independent baseline comparator
 * representing the pre-optimization 67/100 behavior: flat Top-6 keyword overlap without
 * synonym expansion, low minScore 0.08, no duplicate chunk suppression, no generic-term
 * rejection, and no cross-vendor false-positive guard).
 */
function runBaselineV1Retrieval(params: {
  query: string;
  documents: KnowledgeDocumentRecord[];
  filters?: RagFilterOptions;
}) {
  const started = performance.now();
  const terms = Array.from(new Set(tokenizeSimple(params.query)));
  const limit = 6; // old flat high Top-K
  const minScore = 0.08; // old permissive floor
  const eligible = params.documents.filter((d) => {
    if (d.status === 'archived') return false;
    if (!params.filters?.includeOutdated && d.status === 'outdated') return false;
    if (
      params.filters?.platform &&
      params.filters.platform !== 'all' &&
      d.metadata.platform !== params.filters.platform
    ) {
      return false;
    }
    return true;
  });

  const hits: Array<{
    documentId: string;
    documentTitle: string;
    heading: string;
    text: string;
    score: number;
  }> = [];

  for (const doc of eligible) {
    for (const chunk of doc.chunks) {
      const hay = `${doc.title} ${chunk.heading} ${chunk.text}`.toLowerCase();
      let matched = 0;
      for (const t of terms) {
        if (hay.includes(t)) matched += 1;
      }
      const score = terms.length > 0 ? matched / terms.length : 0;
      if (score >= minScore) {
        hits.push({
          documentId: doc.id,
          documentTitle: doc.title,
          heading: chunk.heading,
          text: chunk.text,
          score,
        });
      }
    }
  }

  hits.sort((a, b) => b.score - a.score);
  const top = hits.slice(0, limit);
  const formatted = top
    .map((h) => `[${h.documentId}] ${h.documentTitle} (${h.heading}): ${h.text.slice(0, 700)}`)
    .join('\n');

  return {
    hits: top,
    durationMs: Math.max(0.01, performance.now() - started),
    promptTokens: estimateTokens(formatted),
  };
}

export function buildRagEvaluationCorpus(): KnowledgeDocumentRecord[] {
  const baseDocs = buildInitialReferenceKnowledgeDocs();

  // Add realistic duplicate/near-duplicate chunks, incomplete drafts, outdated docs, and cross-vendor traps
  const duplicateWdRunbook = createKnowledgeDocument({
    id: 'kb_wd_int_dup',
    title: 'Workday Integration Governance Mirror Copy',
    fileName: 'workday-integration-mirror.md',
    format: 'MD',
    status: 'active',
    actor: 'benchmark',
    metadata: {
      platform: 'workday',
      module: 'Integrations',
      version: '2025R2',
      businessProcess: 'Integration Monitoring & RCA',
      tags: ['workday', 'oauth2', 'isu'],
      classification: 'internal',
    },
    content: baseDocs[0].content,
  });

  const salesforceDeployDoc = createKnowledgeDocument({
    id: 'kb_sf_apex_deploy',
    title: 'Salesforce Apex Governor Limits & Bulkification Standard',
    fileName: 'salesforce-apex-limits.md',
    format: 'MD',
    status: 'active',
    actor: 'benchmark',
    metadata: {
      platform: 'salesforce',
      module: 'Apex & Flow',
      version: 'Winter26',
      businessProcess: 'Lead-to-Cash',
      tags: ['salesforce', 'apex', 'soql', 'governor-limits'],
      classification: 'internal',
    },
    content: `# Salesforce Apex Governor Limits & Bulkification Standard

## SOQL & DML Safeguards
Keep synchronous SOQL queries below 100 per transaction by moving queries and DML statements outside for-loops, indexing selective WHERE filters, and using Queueable Apex for high-volume callouts.

## Integration Error Handling
Failed external REST callouts from Salesforce Flow or Apex must log correlation IDs into Platform Events and never store static bearer secrets inside Custom Labels.`,
  });

  const oracleOutdatedDoc = createKnowledgeDocument({
    id: 'kb_ora_legacy',
    title: 'Oracle Fusion Legacy HDL Guide (Deprecated)',
    fileName: 'oracle-hdl-2021.md',
    format: 'MD',
    status: 'outdated',
    actor: 'benchmark',
    metadata: {
      platform: 'oracle',
      module: 'HCM Data Loader',
      version: '21A',
      businessProcess: 'Hire to Retire',
      tags: ['oracle', 'hdl', 'legacy'],
      classification: 'internal',
    },
    content: `# Oracle Fusion Legacy HDL Guide
Use unencrypted FTP drop zones with legacy basic auth credentials for HCM Data Loader worker batches.`,
  });

  const oracleActiveDoc = createKnowledgeDocument({
    id: 'kb_ora_active',
    title: 'Oracle Fusion Cloud Security & REST Integration Standard',
    fileName: 'oracle-fusion-rest-25b.md',
    format: 'MD',
    status: 'active',
    actor: 'benchmark',
    metadata: {
      platform: 'oracle',
      module: 'Security & Integrations',
      version: '25B',
      businessProcess: 'Integration Monitoring & RCA',
      tags: ['oracle', 'fusion', 'rest', 'oauth2', 'hdl'],
      classification: 'internal',
    },
    content: `# Oracle Fusion Cloud Security & REST Integration Standard

## Authentication & HDL Transport
Oracle Integration Cloud (OIC) connections into Oracle Fusion Cloud must use OAuth 2.0 JWT User Assertion or mTLS certificates. Upload HCM Data Loader (HDL) ZIP archives exclusively via UCM WebCenter Content SOAP/REST services.

## Rate Limiting & Retry Policy
Handle HTTP 429 and 503 responses with exponential backoff up to 4 retries and stage failed payroll HDL lines into an audit reconciliation table.`,
  });

  const sapDraftIncomplete = createKnowledgeDocument({
    id: 'kb_sap_draft_wip',
    title: 'SAP BTP Integration Draft Notes',
    fileName: 'sap-btp-draft.md',
    format: 'MD',
    status: 'draft',
    actor: 'benchmark',
    metadata: {
      platform: 'sap',
      module: 'BTP',
      version: '2025-draft',
      businessProcess: 'Record to Report & Procure to Pay',
      tags: ['sap', 'btp', 'draft'],
      classification: 'internal',
    },
    content: `# SAP BTP Integration Draft Notes\nTBD OData mTLS notes and TODO SAML placeholder configuration.`,
  });

  return [
    ...baseDocs,
    duplicateWdRunbook,
    salesforceDeployDoc,
    oracleOutdatedDoc,
    oracleActiveDoc,
    sapDraftIncomplete,
  ];
}

export function buildRagBenchmarkCases(): RagBenchmarkCase[] {
  return [
    {
      id: 'bench_wd_exact',
      category: 'exact_match',
      query: 'Workday OAuth 2.0 ISU ISSG authentication policy and 4 hours Tier-1 payroll SLA',
      expectedDocIds: ['kb_wd_int_runbook'],
      forbiddenDocIds: ['kb_wd_hcm_legacy', 'kb_ora_legacy'],
    },
    {
      id: 'bench_synonym_paraphrase',
      category: 'synonym_paraphrase',
      query: 'How should we handle API throttling 429 outages and dead-letter retries in Workday connectors?',
      expectedDocIds: ['kb_wd_int_runbook'],
      forbiddenDocIds: ['kb_ora_legacy'],
    },
    {
      id: 'bench_sap_clean_core',
      category: 'exact_match',
      query: 'SAP S/4HANA FICO journal posting idempotency XBLNR and IDoc status 51',
      expectedDocIds: ['kb_sap_s4_int'],
      forbiddenDocIds: ['kb_sf_apex_deploy'],
    },
    {
      id: 'bench_servicenow_hrsd',
      category: 'metadata_filtered',
      query: 'ServiceNow IntegrationHub spoke credential storage and Import Set delta deduplication',
      filters: { platform: 'servicenow' as KnowledgePlatform },
      expectedDocIds: ['kb_snow_hrsd'],
    },
    {
      id: 'bench_duplicate_trap',
      category: 'duplicate_trap',
      query: 'Workday Studio XSLT XML transformation error and SFTP SSH host key rotation',
      expectedDocIds: ['kb_wd_int_runbook'],
    },
    {
      id: 'bench_outdated_exclusion',
      category: 'outdated_exclusion',
      query: 'Oracle Fusion HDL unencrypted FTP basic auth transport rules',
      expectedDocIds: ['kb_ora_active'],
      forbiddenDocIds: ['kb_ora_legacy'],
    },
    {
      id: 'bench_cross_vendor_precision',
      category: 'cross_vendor_precision',
      query: 'Salesforce Apex SOQL governor limits Queueable callouts Platform Events',
      expectedDocIds: ['kb_sf_apex_deploy'],
      forbiddenDocIds: ['kb_wd_int_runbook', 'kb_sap_s4_int'],
    },
    {
      id: 'bench_hcm_approval',
      category: 'synonym_paraphrase',
      query: 'Workday Hire compensation override approval hierarchy and 7 years audit retention',
      expectedDocIds: ['kb_wd_hcm_bp'],
    },
    {
      id: 'bench_incomplete_draft_suppression',
      category: 'outdated_exclusion',
      query: 'SAP BTP iFlow SAML Bearer mTLS authentication pattern',
      expectedDocIds: ['kb_sap_s4_int'],
      forbiddenDocIds: ['kb_sap_draft_wip'],
    },
    {
      id: 'bench_abstention_unrelated',
      category: 'abstention_out_of_scope',
      query: 'Kubernetes etcd Raft leader election quorum split-brain recovery procedure',
      expectedDocIds: [],
      expectAbstention: true,
    },
    {
      id: 'bench_generic_term_trap',
      category: 'generic_term_trap',
      query: 'Help fix system error configuration and integration troubleshooting steps',
      expectedDocIds: [],
      expectAbstention: true,
    },
  ];
}

function scoreCaseResult(params: {
  testCase: RagBenchmarkCase;
  retrievedDocIds: string[];
  retrievedChunkTexts: string[];
  abstained: boolean;
}): {
  score: number;
  precision: number;
  recall: number;
  duplicateRate: number;
  abstentionCorrect: number;
} {
  const { testCase, retrievedDocIds, retrievedChunkTexts, abstained } = params;
  const uniqDocs = Array.from(new Set(retrievedDocIds));

  // Duplicate chunk detection inside returned chunks
  let dupPairs = 0;
  let totalPairs = 0;
  const tokenSets = retrievedChunkTexts.map(
    (t) => new Set(tokenizeSimple(t).filter((w) => w.length >= 3))
  );
  for (let i = 0; i < tokenSets.length; i++) {
    for (let j = i + 1; j < tokenSets.length; j++) {
      totalPairs += 1;
      const a = tokenSets[i];
      const b = tokenSets[j];
      let inter = 0;
      for (const tok of a) if (b.has(tok)) inter += 1;
      const union = a.size + b.size - inter;
      if (union > 0 && inter / union >= 0.72) dupPairs += 1;
    }
  }
  const duplicateRate = totalPairs > 0 ? dupPairs / totalPairs : 0;

  if (testCase.expectAbstention) {
    const cleanAbstention = abstained || retrievedDocIds.length === 0;
    const score = cleanAbstention ? 100 : Math.max(0, 30 - retrievedDocIds.length * 10);
    return {
      score,
      precision: cleanAbstention ? 1 : 0,
      recall: 1,
      duplicateRate,
      abstentionCorrect: cleanAbstention ? 1 : 0,
    };
  }

  const expectedSet = new Set(testCase.expectedDocIds);
  const forbiddenSet = new Set(testCase.forbiddenDocIds ?? []);
  const relevantHits = retrievedDocIds.filter((id) => expectedSet.has(id)).length;
  const forbiddenHits = retrievedDocIds.filter((id) => forbiddenSet.has(id)).length;

  const precision = retrievedDocIds.length > 0 ? relevantHits / retrievedDocIds.length : 0;
  const matchedExpected = testCase.expectedDocIds.filter((id) => uniqDocs.includes(id)).length;
  const recall = expectedSet.size > 0 ? matchedExpected / expectedSet.size : 1;

  // Penalize noisy padding beyond top relevant matches, forbidden vendor hits, and near-duplicate chunks
  const rawScore =
    recall * 50 +
    precision * 45 +
    (abstained ? 0 : 15) -
    forbiddenHits * 25 -
    duplicateRate * 35;

  return {
    score: Math.max(0, Math.min(100, Math.round(rawScore))),
    precision,
    recall,
    duplicateRate,
    abstentionCorrect: 1,
  };
}

export function runRagBenchmarkComparison(
  corpus: KnowledgeDocumentRecord[] = buildRagEvaluationCorpus(),
  cases: RagBenchmarkCase[] = buildRagBenchmarkCases()
): RagBenchmarkComparison {
  // 1. Evaluate Baseline v1
  const baselineCaseResults: RagPipelineMetrics['caseResults'] = [];
  let basePrecisionSum = 0;
  let baseRecallSum = 0;
  let baseDupSum = 0;
  let baseAbstSum = 0;
  let baseAbstCases = 0;

  for (const tc of cases) {
    const res = runBaselineV1Retrieval({ query: tc.query, documents: corpus, filters: tc.filters });
    const scored = scoreCaseResult({
      testCase: tc,
      retrievedDocIds: res.hits.map((h) => h.documentId),
      retrievedChunkTexts: res.hits.map((h) => h.text),
      abstained: res.hits.length === 0,
    });
    basePrecisionSum += scored.precision;
    baseRecallSum += scored.recall;
    baseDupSum += scored.duplicateRate;
    if (tc.expectAbstention) {
      baseAbstCases += 1;
      baseAbstSum += scored.abstentionCorrect;
    }
    baselineCaseResults.push({
      id: tc.id,
      category: tc.category,
      score: scored.score,
      hitCount: res.hits.length,
      promptTokens: res.promptTokens,
      latencyMs: Number(res.durationMs.toFixed(3)),
    });
  }

  // 2. Evaluate Optimized Two-Stage RAG
  const optCaseResults: RagPipelineMetrics['caseResults'] = [];
  let optPrecisionSum = 0;
  let optRecallSum = 0;
  let optDupSum = 0;
  let optAbstSum = 0;
  let optAbstCases = 0;

  for (const tc of cases) {
    const t0 = performance.now();
    const res = retrieveKnowledgeHybrid({
      query: tc.query,
      documents: corpus,
      filters: {
        ...tc.filters,
        limit: 4,
      },
    });
    const elapsedMs = Math.max(0.01, performance.now() - t0);
    const formatted = formatRagContextForPrompt(res);
    const promptTokens = estimateTokens(formatted);
    const scored = scoreCaseResult({
      testCase: tc,
      retrievedDocIds: res.results.map((r) => r.documentId),
      retrievedChunkTexts: res.results.map((r) => r.excerpt),
      abstained: Boolean(res.lowConfidenceAbstention && res.results.length === 0),
    });
    optPrecisionSum += scored.precision;
    optRecallSum += scored.recall;
    optDupSum += scored.duplicateRate;
    if (tc.expectAbstention) {
      optAbstCases += 1;
      optAbstSum += scored.abstentionCorrect;
    }
    optCaseResults.push({
      id: tc.id,
      category: tc.category,
      score: scored.score,
      hitCount: res.results.length,
      promptTokens,
      latencyMs: Number(elapsedMs.toFixed(3)),
    });
  }

  const summarize = (
    label: string,
    rows: RagPipelineMetrics['caseResults'],
    pSum: number,
    rSum: number,
    dSum: number,
    aSum: number,
    aCount: number
  ): RagPipelineMetrics => {
    const n = Math.max(1, rows.length);
    return {
      label,
      overallRelevanceScore: Math.round(rows.reduce((s, r) => s + r.score, 0) / n),
      precisionAtK: Math.round((pSum / n) * 100),
      recallAtK: Math.round((rSum / n) * 100),
      abstentionAccuracy: aCount > 0 ? Math.round((aSum / aCount) * 100) : 100,
      duplicateRatePct: Math.round((dSum / n) * 100),
      avgLatencyMs: Number((rows.reduce((s, r) => s + r.latencyMs, 0) / n).toFixed(2)),
      avgPromptTokens: Math.round(rows.reduce((s, r) => s + r.promptTokens, 0) / n),
      caseResults: rows,
    };
  };

  const baseline = summarize(
    'Baseline v1 RAG',
    baselineCaseResults,
    basePrecisionSum,
    baseRecallSum,
    baseDupSum,
    baseAbstSum,
    baseAbstCases
  );
  const optimized = summarize(
    'Optimized Two-Stage Hybrid RAG',
    optCaseResults,
    optPrecisionSum,
    optRecallSum,
    optDupSum,
    optAbstSum,
    optAbstCases
  );

  return {
    baseline,
    optimized,
    scoreDelta: optimized.overallRelevanceScore - baseline.overallRelevanceScore,
    tokenDelta: optimized.avgPromptTokens - baseline.avgPromptTokens,
    corpusDocs: corpus.length,
    totalQueries: cases.length,
  };
}
