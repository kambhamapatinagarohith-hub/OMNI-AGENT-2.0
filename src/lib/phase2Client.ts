import {
  authenticatedFetch,
  getOptionalAuthHeaders,
  ReauthRequiredError,
} from './autonomousClient';
import type { SessionPolicySummary } from './sessionManager';
import type {
  AgentReliabilityRun,
  DefectCategory,
  DefectRecord,
  DefectSeverity,
  DefectStatus,
  DocumentationCompletenessReport,
  ProductionReadinessRun,
  QualityMetricsSummary,
  RootCauseType,
  WorkflowStageDefinition,
  WorkflowStageId,
} from './qualityControl';
import type {
  KnowledgeDocStatus,
  KnowledgeDocumentRecord,
  KnowledgeMetadata,
  KnowledgePlatform,
  KnowledgeQualityIssue,
  RagFilterOptions,
  RagQueryResult,
} from './ragEngine';
import type { AgentRoutingDecision, EnterpriseWorkflowPlaybook } from './multiAgentRouter';
import type {
  EnterpriseRole,
  RoleDefinition,
  SecurityPolicyConfig,
  SensitiveMaskResult,
} from './securityGuard';
import type {
  ImprovementProposal,
  PromptVersionRecord,
  RegressionRunSummary,
  ResponseQualityEvaluation,
  UserFeedbackEntry,
} from './aiEvaluation';
import type {
  DeliverableOutputFormat,
  DeliverableTemplateSpec,
  DeliverableTypeId,
  GeneratedDeliverableRecord,
} from './deliverables';
import type { AuditLogEntry } from './autonomous';
import type { EnterpriseConnectorStatus, TechnicalDocsManifest } from './connectors';
import type {
  ActiveSessionRecord,
  RecoverySnapshotMetadata,
  SanitizedUserRecord,
  StorageHealthSnapshot,
} from './serverStore';
import type { QualityCertificationReport } from './qualityCertification';

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: string;
      code?: string;
      reauthWindowMinutes?: number;
    };
    if (res.status === 403 && data?.code === 'REAUTH_REQUIRED') {
      throw new ReauthRequiredError(
        data.error || 'Please confirm your identity to perform this action.',
        data.reauthWindowMinutes ?? 15
      );
    }
    if (data?.error) return data.error;
  } catch (err) {
    if (err instanceof ReauthRequiredError) throw err;
    // ignore JSON parse failure
  }
  return fallback;
}

// -------------------- Knowledge Management & RAG --------------------

export interface KnowledgeChunkSummary {
  id: string;
  index: number;
  heading: string;
  text: string;
  charCount: number;
  wordCount: number;
  referenceCode: string;
}

export interface KnowledgeDocListItem extends Omit<KnowledgeDocumentRecord, 'chunks'> {
  chunks: KnowledgeChunkSummary[];
}

export interface KnowledgeInventoryResponse {
  documents: KnowledgeDocListItem[];
  qualityIssues: KnowledgeQualityIssue[];
  stats: {
    totalDocs: number;
    activeDocs: number;
    outdatedDocs: number;
    draftDocs: number;
    totalChunks: number;
    issueCount: number;
  };
}

export async function fetchKnowledgeInventory(): Promise<KnowledgeInventoryResponse> {
  const res = await authenticatedFetch('/api/knowledge');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load knowledge repository.'));
  return (await res.json()) as KnowledgeInventoryResponse;
}

export async function createKnowledgeDocApi(payload: {
  title: string;
  fileName?: string;
  format?: string;
  content?: string;
  base64Data?: string;
  mimeType?: string;
  status?: KnowledgeDocStatus;
  changeNote?: string;
  metadata: Partial<KnowledgeMetadata>;
}): Promise<KnowledgeDocListItem> {
  const res = await authenticatedFetch('/api/knowledge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to save knowledge document.'));
  const data = (await res.json()) as { document: KnowledgeDocListItem };
  return data.document;
}

export async function updateKnowledgeDocApi(
  id: string,
  payload: {
    title?: string;
    content?: string;
    status?: KnowledgeDocStatus;
    changeNote?: string;
    metadata?: Partial<KnowledgeMetadata>;
  }
): Promise<KnowledgeDocListItem> {
  const res = await authenticatedFetch(`/api/knowledge/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to update knowledge document.'));
  const data = (await res.json()) as { document: KnowledgeDocListItem };
  return data.document;
}

export async function deleteKnowledgeDocApi(id: string): Promise<void> {
  const res = await authenticatedFetch(`/api/knowledge/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to delete knowledge document.'));
}

export async function searchKnowledgeRagApi(payload: {
  query: string;
  filters?: RagFilterOptions;
}): Promise<RagQueryResult> {
  const res = await authenticatedFetch('/api/knowledge/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'RAG search failed.'));
  return (await res.json()) as RagQueryResult;
}

// -------------------- Multi-Agent Orchestrator Router --------------------

export async function testAgentRoutingApi(payload: {
  prompt: string;
  roleId?: string;
  preferredPlatform?: KnowledgePlatform;
}): Promise<{
  decision: AgentRoutingDecision;
  specialistsCount: number;
  playbooks: EnterpriseWorkflowPlaybook[];
}> {
  const res = await authenticatedFetch('/api/agents/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Routing test failed.'));
  return (await res.json()) as {
    decision: AgentRoutingDecision;
    specialistsCount: number;
    playbooks: EnterpriseWorkflowPlaybook[];
  };
}

// -------------------- Deliverables Studio --------------------

export async function fetchDeliverablesApi(): Promise<{
  templates: DeliverableTemplateSpec[];
  deliverables: GeneratedDeliverableRecord[];
}> {
  const res = await authenticatedFetch('/api/deliverables');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load deliverables.'));
  return (await res.json()) as {
    templates: DeliverableTemplateSpec[];
    deliverables: GeneratedDeliverableRecord[];
  };
}

export async function generateDeliverableApi(payload: {
  typeId: DeliverableTypeId;
  title: string;
  platform: KnowledgePlatform;
  module: string;
  businessProcess: string;
  scenarioContext: string;
  format?: DeliverableOutputFormat;
  useAi?: boolean;
}): Promise<GeneratedDeliverableRecord> {
  const res = await authenticatedFetch('/api/deliverables/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to generate deliverable.'));
  const data = (await res.json()) as { deliverable: GeneratedDeliverableRecord };
  return data.deliverable;
}

export async function downloadDeliverableFileApi(record: GeneratedDeliverableRecord): Promise<void> {
  const res = await authenticatedFetch(`/api/deliverables/${encodeURIComponent(record.id)}/download`);
  if (!res.ok) throw new Error(await readError(res, 'Could not download deliverable file.'));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = record.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function deleteDeliverableApi(id: string): Promise<void> {
  const res = await authenticatedFetch(`/api/deliverables/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not delete deliverable.'));
}

// -------------------- AI Evaluation & User Feedback --------------------

export interface EvaluationSummaryResponse {
  activePromptVersion: string;
  promptLedger: PromptVersionRecord[];
  averages: {
    count: number;
    overall: number;
    accuracyProxy: number;
    contextRelevance: number;
    completeness: number;
    sourceReliability: number;
    hallucinationSafety: number;
    instructionCompliance: number;
    responseConsistency: number;
    latencyScore: number;
    avgLatencyMs: number;
  };
  evaluations: ResponseQualityEvaluation[];
  feedbackSummary: {
    total: number;
    positive: number;
    negative: number;
    positiveRatePct: number;
  };
  feedback: UserFeedbackEntry[];
  regressionRuns: RegressionRunSummary[];
  proposals: ImprovementProposal[];
}

export async function fetchEvaluationSummaryApi(): Promise<EvaluationSummaryResponse> {
  const res = await authenticatedFetch('/api/evaluation/summary');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load AI evaluation summary.'));
  return (await res.json()) as EvaluationSummaryResponse;
}

export async function submitChatFeedbackApi(payload: {
  messageId: string;
  sessionId?: string;
  rating: 'positive' | 'negative';
  category?: 'accuracy' | 'relevance' | 'completeness' | 'formatting' | 'citation' | 'other';
  comment?: string;
  modelId?: string;
  promptVersion?: string;
  specialistName?: string;
  promptSnippet?: string;
  responseSnippet?: string;
}): Promise<{ recorded: boolean; id: string }> {
  const res = await fetch('/api/evaluation/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getOptionalAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not record feedback.'));
  return (await res.json()) as { recorded: boolean; id: string };
}

export async function runRegressionSuiteApi(): Promise<RegressionRunSummary> {
  const res = await authenticatedFetch('/api/evaluation/regression', { method: 'POST' });
  if (!res.ok) throw new Error(await readError(res, 'Failed to execute regression suite.'));
  const data = (await res.json()) as { run: RegressionRunSummary };
  return data.run;
}

export async function createProposalApi(payload: {
  targetArea: 'prompt' | 'knowledge' | 'routing' | 'security';
  title: string;
  rationale: string;
  proposedChange: string;
  sourceFeedbackId?: string;
}): Promise<ImprovementProposal> {
  const res = await authenticatedFetch('/api/evaluation/proposals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not stage proposal.'));
  const data = (await res.json()) as { proposal: ImprovementProposal };
  return data.proposal;
}

export async function reviewProposalApi(
  id: string,
  payload: { status: 'approved' | 'rejected'; reviewNote?: string }
): Promise<ImprovementProposal> {
  const res = await authenticatedFetch(`/api/evaluation/proposals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not review proposal.'));
  const data = (await res.json()) as { proposal: ImprovementProposal };
  return data.proposal;
}

// -------------------- Enterprise Security & RBAC --------------------

export interface SecurityOverviewResponse {
  currentUser: {
    email: string;
    displayName: string;
    role: EnterpriseRole;
    actor?: string;
    sessionId?: string;
  };
  roleDefinitions: RoleDefinition[];
  users: SanitizedUserRecord[];
  sessions: ActiveSessionRecord[];
  policy: SecurityPolicyConfig;
  sessionPolicy?: SessionPolicySummary;
  reauthStatus?: { required: boolean; satisfied: boolean; windowMinutes: number };
  encryptionAtRestEnabled: boolean;
  envPasscodeConfigured: boolean;
  securityAuditLogs: AuditLogEntry[];
}

export async function fetchSecurityOverviewApi(): Promise<SecurityOverviewResponse> {
  const res = await authenticatedFetch('/api/security/overview');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load security overview.'));
  return (await res.json()) as SecurityOverviewResponse;
}

export async function updateSecurityPolicyApi(
  partial: Partial<Omit<SecurityPolicyConfig, 'updatedAt' | 'updatedBy'>>
): Promise<SecurityPolicyConfig> {
  const res = await authenticatedFetch('/api/security/policy', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to update security policy.'));
  const data = (await res.json()) as { policy: SecurityPolicyConfig };
  return data.policy;
}

export async function updateUserRoleApi(
  userId: string,
  role: EnterpriseRole
): Promise<SanitizedUserRecord> {
  const res = await authenticatedFetch(`/api/security/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not update user role.'));
  const data = (await res.json()) as { user: SanitizedUserRecord };
  return data.user;
}

export async function revokeSessionApi(sessionId: string): Promise<void> {
  const res = await authenticatedFetch(
    `/api/security/sessions/${encodeURIComponent(sessionId)}/revoke`,
    { method: 'POST' }
  );
  if (!res.ok) throw new Error(await readError(res, 'Could not revoke session.'));
}

export async function revokeAllUserSessionsAdminApi(
  userId: string
): Promise<{ ok: true; email: string; revokedCount: number }> {
  const res = await authenticatedFetch(
    `/api/security/users/${encodeURIComponent(userId)}/revoke-sessions`,
    { method: 'POST' }
  );
  if (!res.ok) throw new Error(await readError(res, 'Could not revoke user sessions.'));
  return (await res.json()) as { ok: true; email: string; revokedCount: number };
}

export async function purgeExpiredDataApi(): Promise<{
  tasksPurged: number;
  auditLogsPurged: number;
  feedbackPurged: number;
}> {
  const res = await authenticatedFetch('/api/security/retention/purge', { method: 'POST' });
  if (!res.ok) throw new Error(await readError(res, 'Retention purge failed.'));
  return (await res.json()) as {
    tasksPurged: number;
    auditLogsPurged: number;
    feedbackPurged: number;
  };
}

export async function runSecurityScanApi(payload: {
  text: string;
  includeEmailAndPhone?: boolean;
}): Promise<{
  masking: SensitiveMaskResult;
  injection: {
    riskLevel: 'low' | 'medium' | 'high';
    score: number;
    shouldBlock: boolean;
    matchedRules: string[];
    summary: string;
  };
}> {
  const res = await authenticatedFetch('/api/security/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Security scan failed.'));
  return (await res.json()) as {
    masking: SensitiveMaskResult;
    injection: {
      riskLevel: 'low' | 'medium' | 'high';
      score: number;
      shouldBlock: boolean;
      matchedRules: string[];
      summary: string;
    };
  };
}

// -------------------- Enterprise Connectors & Technical Docs --------------------

export type EvaluatedConnector = EnterpriseConnectorStatus;

export interface ConnectorTestResult {
  connectorId: string;
  ok: boolean;
  status: 'ready' | 'incomplete' | 'invalid_endpoint';
  checkedAt: string;
  checks: Array<{ label: string; passed: boolean; detail: string }>;
}

export async function fetchConnectorsApi(): Promise<EvaluatedConnector[]> {
  const res = await authenticatedFetch('/api/connectors');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load integration connectors.'));
  const data = (await res.json()) as { connectors: EvaluatedConnector[] };
  return data.connectors;
}

export async function testConnectorApi(id: string): Promise<ConnectorTestResult> {
  const res = await authenticatedFetch(`/api/connectors/${encodeURIComponent(id)}/test`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(await readError(res, 'Connector config test failed.'));
  return (await res.json()) as ConnectorTestResult;
}

export interface DocsManifestResponse {
  manifest: TechnicalDocsManifest;
  promptVersion: string;
  specialistsCount: number;
  executionAgentsCount: number;
  deliverableTemplatesCount: number;
  knowledgeDocsCount: number;
  encryptionAtRestEnabled: boolean;
}

export async function fetchDocsManifestApi(): Promise<DocsManifestResponse> {
  const res = await authenticatedFetch('/api/docs/manifest');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load technical documentation.'));
  return (await res.json()) as DocsManifestResponse;
}

// -------------------- Engineering Quality & Production Readiness --------------------

export interface QualityOverviewResponse {
  metrics: QualityMetricsSummary;
  defects: DefectRecord[];
  readiness: ProductionReadinessRun;
  readinessHistory: ProductionReadinessRun[];
  agentReliability: AgentReliabilityRun;
  regressionRun: RegressionRunSummary | null;
  documentation: DocumentationCompletenessReport;
  workflowStages: WorkflowStageDefinition[];
}

export async function fetchQualityOverviewApi(): Promise<QualityOverviewResponse> {
  const res = await authenticatedFetch('/api/quality/overview');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load quality & readiness status.'));
  return (await res.json()) as QualityOverviewResponse;
}

export async function runQualityGatesApi(): Promise<QualityOverviewResponse> {
  const res = await authenticatedFetch('/api/quality/run-gates', {
    method: 'POST',
    timeoutMs: 45_000,
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to run production readiness gates.'));
  return (await res.json()) as QualityOverviewResponse;
}

export async function createDefectApi(payload: {
  title: string;
  category: DefectCategory;
  severity: DefectSeverity;
  rootCauseType: RootCauseType;
  affectedComponents: string[];
  executionPath?: string;
  rootCause?: string;
  correctionStrategy?: string;
  systemWideImpact?: string;
  regressionTestRef?: string;
}): Promise<DefectRecord> {
  const res = await authenticatedFetch('/api/quality/defects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not log defect record.'));
  const data = (await res.json()) as { defect: DefectRecord };
  return data.defect;
}

export async function updateDefectApi(
  id: string,
  payload: {
    workflowStage?: WorkflowStageId;
    status?: DefectStatus;
    approve?: boolean;
    rootCause?: string;
    correctionStrategy?: string;
    regressionTestRef?: string;
    verificationEvidence?: string;
  }
): Promise<DefectRecord> {
  const res = await authenticatedFetch(`/api/quality/defects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Could not update defect record.'));
  const data = (await res.json()) as { defect: DefectRecord };
  return data.defect;
}

export async function fetchQualityReportApi(): Promise<{
  verdict: string;
  generatedAt: string;
  markdown: string;
}> {
  const res = await authenticatedFetch('/api/quality/report');
  if (!res.ok) throw new Error(await readError(res, 'Failed to generate acceptance report.'));
  return (await res.json()) as { verdict: string; generatedAt: string; markdown: string };
}

export async function downloadQualityReportApi(format?: 'phase15'): Promise<void> {
  const qs = format === 'phase15' ? '?format=phase15&download=1' : '?download=1';
  const res = await authenticatedFetch(`/api/quality/report${qs}`);
  if (!res.ok) throw new Error(await readError(res, 'Failed to download acceptance report.'));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    format === 'phase15'
      ? 'omniagent-phase15-engineering-quality-report.md'
      : 'omniagent-production-acceptance-report.md';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchQualityCertificationApi(): Promise<QualityCertificationReport> {
  const res = await authenticatedFetch('/api/quality/certification');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load 15-gate quality certification.'));
  const data = (await res.json()) as { certification: QualityCertificationReport };
  return data.certification;
}

export async function runQualityCertificationApi(): Promise<QualityCertificationReport> {
  const res = await authenticatedFetch('/api/quality/certification/run', {
    method: 'POST',
    timeoutMs: 45_000,
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to run 15-gate quality certification.'));
  const data = (await res.json()) as { certification: QualityCertificationReport };
  return data.certification;
}

export async function fetchSnapshotsApi(): Promise<{
  snapshots: RecoverySnapshotMetadata[];
  storageHealth: StorageHealthSnapshot;
}> {
  const res = await authenticatedFetch('/api/system/snapshots');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load recovery snapshots.'));
  return (await res.json()) as {
    snapshots: RecoverySnapshotMetadata[];
    storageHealth: StorageHealthSnapshot;
  };
}

export async function createSnapshotApi(label?: string): Promise<{
  snapshot: RecoverySnapshotMetadata;
  snapshots: RecoverySnapshotMetadata[];
}> {
  const res = await authenticatedFetch('/api/system/snapshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to create recovery snapshot.'));
  return (await res.json()) as {
    snapshot: RecoverySnapshotMetadata;
    snapshots: RecoverySnapshotMetadata[];
  };
}

export async function restoreSnapshotApi(snapshotId: string): Promise<{
  ok: boolean;
  restored: RecoverySnapshotMetadata;
  preRollbackSnapshot: RecoverySnapshotMetadata;
  snapshots: RecoverySnapshotMetadata[];
  storageHealth: StorageHealthSnapshot;
}> {
  const res = await authenticatedFetch(
    `/api/system/snapshots/${encodeURIComponent(snapshotId)}/restore`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Confirm-Destructive': 'true',
      },
      body: JSON.stringify({ confirmed: true }),
    }
  );
  if (!res.ok) throw new Error(await readError(res, 'Failed to restore recovery snapshot.'));
  return (await res.json()) as {
    ok: boolean;
    restored: RecoverySnapshotMetadata;
    preRollbackSnapshot: RecoverySnapshotMetadata;
    snapshots: RecoverySnapshotMetadata[];
    storageHealth: StorageHealthSnapshot;
  };
}

export async function setMaintenanceModeApi(
  enabled: boolean,
  reason?: string
): Promise<{ maintenanceMode: boolean }> {
  const res = await authenticatedFetch('/api/system/maintenance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled, reason }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Failed to toggle maintenance mode.'));
  return (await res.json()) as { maintenanceMode: boolean };
}

