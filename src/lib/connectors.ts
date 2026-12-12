import { validateExternalEndpointUrl } from './securityGuard.ts';

export type ConnectorCategory = 'ERP & HCM' | 'CRM & ITSM' | 'Productivity' | 'Storage & Data';

export interface EnterpriseConnectorDefinition {
  id: string;
  name: string;
  category: ConnectorCategory;
  protocol: string;
  authMethod: string;
  endpointEnvVar: string;
  credentialEnvVars: string[];
  isolatedScope: string;
  supportedCapabilities: string[];
  approvalRequiredForWrites: boolean;
  notes: string;
}

export interface EnterpriseConnectorStatus extends EnterpriseConnectorDefinition {
  configured: boolean;
  endpointConfigured: boolean;
  credentialsConfiguredCount: number;
  credentialsRequiredCount: number;
  status: 'configured' | 'partial' | 'not_configured';
  /** Redacted hostname only — never exposes secrets or full tokens */
  endpointHost: string | null;
}

export const ENTERPRISE_CONNECTORS: EnterpriseConnectorDefinition[] = [
  {
    id: 'workday',
    name: 'Workday REST / SOAP / RaaS',
    category: 'ERP & HCM',
    protocol: 'REST / WWS SOAP / RaaS',
    authMethod: 'OAuth 2.0 (ISU / ISSG)',
    endpointEnvVar: 'WORKDAY_API_BASE_URL',
    credentialEnvVars: ['WORKDAY_CLIENT_ID', 'WORKDAY_CLIENT_SECRET'],
    isolatedScope: 'adapter:workday (strict Workday tenant boundary)',
    supportedCapabilities: ['Worker & Org Read', 'Integration Event Logs', 'RaaS Report Fetch', 'EIB Launch (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Requires dedicated Integration System User (ISU) with least-privilege Domain Security Policy.',
  },
  {
    id: 'sap',
    name: 'SAP S/4HANA & BTP Integration Suite',
    category: 'ERP & HCM',
    protocol: 'OData v2/v4 / SOAP / iFlow',
    authMethod: 'OAuth 2.0 SAML Bearer / mTLS',
    endpointEnvVar: 'SAP_BTP_API_URL',
    credentialEnvVars: ['SAP_CLIENT_ID', 'SAP_CLIENT_SECRET'],
    isolatedScope: 'adapter:sap (Clean Core released APIs only)',
    supportedCapabilities: ['FICO Journal Read', 'IDoc Status Monitoring', 'SuccessFactors EC Queries', 'BTP iFlow Trigger (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Follows SAP Clean Core standards using Business Accelerator Hub released OData APIs.',
  },
  {
    id: 'oracle_fusion',
    name: 'Oracle Fusion Cloud & OIC',
    category: 'ERP & HCM',
    protocol: 'REST / OIC / HDL',
    authMethod: 'OAuth 2.0 / JWT Assertion',
    endpointEnvVar: 'ORACLE_FUSION_BASE_URL',
    credentialEnvVars: ['ORACLE_CLIENT_ID', 'ORACLE_CLIENT_SECRET'],
    isolatedScope: 'adapter:oracle_fusion',
    supportedCapabilities: ['HCM Worker REST Read', 'ERP Payables/GL Status', 'OIC Instance Monitoring', 'HDL Load Trigger (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Scoped to dedicated Integration Role inside Oracle Security Console.',
  },
  {
    id: 'dynamics365',
    name: 'Microsoft Dynamics 365 & Dataverse',
    category: 'ERP & HCM',
    protocol: 'OData v4 / Web API / Azure',
    authMethod: 'Microsoft Entra ID OAuth 2.0',
    endpointEnvVar: 'D365_RESOURCE_URL',
    credentialEnvVars: ['D365_TENANT_ID', 'D365_CLIENT_ID', 'D365_CLIENT_SECRET'],
    isolatedScope: 'adapter:dynamics365',
    supportedCapabilities: ['Data Entity Queries', 'Dual-Write Health Check', 'Power Automate Webhook (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Isolates Dataverse application user credentials via Entra ID service principal.',
  },
  {
    id: 'salesforce',
    name: 'Salesforce CRM & Data Cloud',
    category: 'CRM & ITSM',
    protocol: 'REST / SOQL / Bulk API 2.0',
    authMethod: 'OAuth 2.0 Client Credentials / JWT',
    endpointEnvVar: 'SALESFORCE_INSTANCE_URL',
    credentialEnvVars: ['SALESFORCE_CLIENT_ID', 'SALESFORCE_CLIENT_SECRET'],
    isolatedScope: 'adapter:salesforce',
    supportedCapabilities: ['SOQL Read Queries', 'Case & Account Sync', 'Flow Invocation (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Enforces Connected App Permission Sets and respects org API governor limits.',
  },
  {
    id: 'servicenow',
    name: 'ServiceNow ITSM / HRSD',
    category: 'CRM & ITSM',
    protocol: 'Table API / IntegrationHub REST',
    authMethod: 'OAuth 2.0',
    endpointEnvVar: 'SERVICENOW_INSTANCE_URL',
    credentialEnvVars: ['SERVICENOW_CLIENT_ID', 'SERVICENOW_CLIENT_SECRET'],
    isolatedScope: 'adapter:servicenow (scoped app ACL isolation)',
    supportedCapabilities: ['Incident & Change Read', 'CMDB Lookup', 'Import Set Staging (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'HRSD cases stay isolated from standard ITSM tables using Scoped App ACLs.',
  },
  {
    id: 'google_workspace',
    name: 'Google Workspace (Drive / Docs / Sheets)',
    category: 'Productivity',
    protocol: 'Google REST APIs',
    authMethod: 'Client-Side OAuth 2.0 (User Consent)',
    endpointEnvVar: 'GOOGLE_WORKSPACE_API_URL',
    credentialEnvVars: ['GOOGLE_OAUTH_CLIENT_ID'],
    isolatedScope: 'adapter:google_workspace',
    supportedCapabilities: ['Read Public Shared Links (Active)', 'OAuth Drive/Docs Sync (Requires OAuth setup)'],
    approvalRequiredForWrites: true,
    notes: 'Public/shared cloud link extraction is already active via /api/documents/import-cloud with SSRF protection.',
  },
  {
    id: 'microsoft_365',
    name: 'Microsoft 365 (SharePoint / OneDrive / Teams)',
    category: 'Productivity',
    protocol: 'Microsoft Graph REST API',
    authMethod: 'Entra ID OAuth 2.0',
    endpointEnvVar: 'MS_GRAPH_BASE_URL',
    credentialEnvVars: ['MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'],
    isolatedScope: 'adapter:microsoft_365',
    supportedCapabilities: ['Document Library Sync', 'Teams Alert Delivery (Approval-Gated)'],
    approvalRequiredForWrites: true,
    notes: 'Uses delegated or least-privilege Sites.Selected Graph scopes.',
  },
  {
    id: 'cloud_storage',
    name: 'Cloud Object Storage (GCS / S3)',
    category: 'Storage & Data',
    protocol: 'HTTPS Object API',
    authMethod: 'Workload Identity / IAM Role',
    endpointEnvVar: 'CLOUD_STORAGE_BUCKET_URL',
    credentialEnvVars: ['CLOUD_STORAGE_ACCESS_KEY'],
    isolatedScope: 'adapter:cloud_storage',
    supportedCapabilities: ['Knowledge Base Ingestion', 'Archived Artifact Export'],
    approvalRequiredForWrites: true,
    notes: 'Configure encrypted bucket with retention lifecycle lock for compliance artifacts.',
  },
  {
    id: 'enterprise_db',
    name: 'Enterprise Database (PostgreSQL / Warehouse)',
    category: 'Storage & Data',
    protocol: 'TLS Parameterized SQL',
    authMethod: 'Managed Identity / TLS Connection String',
    endpointEnvVar: 'DATABASE_URL',
    credentialEnvVars: ['DATABASE_URL'],
    isolatedScope: 'adapter:enterprise_db (read-only query pool)',
    supportedCapabilities: ['Parameterized Reconciliation Queries', 'Audit Log Export'],
    approvalRequiredForWrites: true,
    notes: 'Currently workspace state persists locally to .omniagent_data/workspace-state.json with atomic writes.',
  },
];

export function evaluateConnectorStatuses(
  env: Record<string, string | undefined>
): EnterpriseConnectorStatus[] {
  return ENTERPRISE_CONNECTORS.map((def) => {
    const rawEndpoint = (env[def.endpointEnvVar] ?? '').trim();
    const endpointConfigured = rawEndpoint.length > 0;
    let endpointHost: string | null = null;
    if (endpointConfigured) {
      try {
        endpointHost = new URL(rawEndpoint).host;
      } catch {
        endpointHost = 'invalid-url-format';
      }
    }

    const credConfigured = def.credentialEnvVars.filter((k) => (env[k] ?? '').trim().length > 0).length;
    const credTotal = def.credentialEnvVars.length;

    const status: EnterpriseConnectorStatus['status'] =
      endpointConfigured && credConfigured === credTotal
        ? 'configured'
        : endpointConfigured || credConfigured > 0
          ? 'partial'
          : 'not_configured';

    return {
      ...def,
      configured: status === 'configured',
      endpointConfigured,
      credentialsConfiguredCount: credConfigured,
      credentialsRequiredCount: credTotal,
      status,
      endpointHost,
    };
  });
}

export function testConnectorConfiguration(
  connectorId: string,
  env: Record<string, string | undefined>
): {
  connectorId: string;
  ok: boolean;
  status: 'ready' | 'incomplete' | 'invalid_endpoint';
  checkedAt: string;
  checks: Array<{ label: string; passed: boolean; detail: string }>;
} {
  const def = ENTERPRISE_CONNECTORS.find((c) => c.id === connectorId);
  const checkedAt = new Date().toISOString();
  if (!def) {
    return {
      connectorId,
      ok: false,
      status: 'incomplete',
      checkedAt,
      checks: [{ label: 'Connector lookup', passed: false, detail: 'Unknown connector ID.' }],
    };
  }

  const rawEndpoint = (env[def.endpointEnvVar] ?? '').trim();
  const checks: Array<{ label: string; passed: boolean; detail: string }> = [];

  if (!rawEndpoint) {
    checks.push({
      label: `Server env ${def.endpointEnvVar}`,
      passed: false,
      detail: 'Not set in server Secrets / environment variables.',
    });
  } else if (def.id === 'enterprise_db') {
    const looksPostgres = /^postgres(?:ql)?:\/\//i.test(rawEndpoint);
    checks.push({
      label: `Server env ${def.endpointEnvVar}`,
      passed: looksPostgres,
      detail: looksPostgres
        ? 'Valid connection scheme detected (host kept masked).'
        : 'Expected a postgresql:// TLS connection string.',
    });
  } else {
    const urlCheck = validateExternalEndpointUrl(rawEndpoint);
    checks.push({
      label: `Endpoint HTTPS & safety (${def.endpointEnvVar})`,
      passed: urlCheck.valid,
      detail: urlCheck.valid
        ? `Validated external HTTPS host: ${new URL(rawEndpoint).host}`
        : urlCheck.reason || 'Invalid or blocked private endpoint URL.',
    });
  }

  for (const credVar of def.credentialEnvVars) {
    if (credVar === def.endpointEnvVar) continue;
    const present = (env[credVar] ?? '').trim().length > 0;
    checks.push({
      label: `Credential ${credVar}`,
      passed: present,
      detail: present ? 'Present in server process.env (value never exposed).' : 'Not configured in server Secrets.',
    });
  }

  checks.push({
    label: 'Write approval policy',
    passed: def.approvalRequiredForWrites,
    detail: 'All mutating actions enforce explicit human approval before execution.',
  });

  const allPassed = checks.every((c) => c.passed);
  const badUrl = Boolean(rawEndpoint && !checks[0].passed);

  return {
    connectorId: def.id,
    ok: allPassed,
    status: allPassed ? 'ready' : badUrl ? 'invalid_endpoint' : 'incomplete',
    checkedAt,
    checks,
  };
}

export interface TechnicalDocsManifest {
  version: string;
  releaseDate: string;
  architectureSummary: string[];
  apiGroups: Array<{
    group: string;
    auth: string;
    endpoints: Array<{ method: string; path: string; purpose: string }>;
  }>;
  releaseNotes: Array<{
    version: string;
    date: string;
    highlights: string[];
    rollbackStrategy: string;
  }>;
  knownIssues: Array<{
    id: string;
    severity: 'low' | 'medium' | 'high';
    summary: string;
    workaround: string;
  }>;
  recoveryProcedures: Array<{
    scenario: string;
    steps: string[];
  }>;
  deploymentChecklist: string[];
}

export const TECHNICAL_DOCS_MANIFEST: TechnicalDocsManifest = {
  version: '2.3.0 (Production Readiness & QA Hardening)',
  releaseDate: '2026-12-04',
  architectureSummary: [
    'Client SPA: React 19 + TypeScript + Tailwind CSS v4 + D3.js workflow DAG visualization.',
    'Server Runtime: Single Node.js / Express + WebSocket (ws) server running on port 3000 with Vite middleware in dev and static dist serving in production.',
    'AI Proxy Layer: Server-only @google/genai SDK calls with multi-tier resilience ladder, jittered exponential backoff, compact-context retries, and SSE keepalive heartbeats.',
    'Hybrid RAG Engine: Structure-aware document chunker, BM25-style keyword scoring + cosine vector similarity (with optional gemini-embedding-2 server embeddings), metadata filters, versioning, and conflict/outdated/incomplete detection.',
    'Multi-Agent Orchestrator: 16 enterprise specialist agents with strict vendor boundary directives + 8 background execution agents + D3.js DAG task visualization.',
    'Persistence Layer: Atomic file-based JSON store (.omniagent_data/workspace-state.json) plus optional AES-256-GCM encryption-at-rest envelope and path-confined artifact storage (.omniagent_data/outputs).',
  ],
  apiGroups: [
    {
      group: 'Health & Monitoring',
      auth: 'Public (/health) · Bearer Auth (/diagnostics)',
      endpoints: [
        { method: 'GET', path: '/api/health', purpose: 'Safe aggregate health check & worker status' },
        { method: 'GET', path: '/api/system/diagnostics', purpose: 'Full latency, token usage, RAG perf, error KB & alerts' },
        { method: 'POST', path: '/api/system/client-error', purpose: 'Rate-capped sanitized frontend exception report' },
      ],
    },
    {
      group: 'Chat & Multi-Agent Intelligence',
      auth: 'Rate-limited · Optional Bearer Auth',
      endpoints: [
        { method: 'POST', path: '/api/chat', purpose: 'Single-turn/multi-turn non-streaming chat with RAG & routing' },
        { method: 'POST', path: '/api/chat/stream', purpose: 'SSE streaming chat with heartbeats, citations & evaluation' },
        { method: 'WS', path: '/ws', purpose: 'Low-latency streaming chat + live autonomous task pushes' },
        { method: 'POST', path: '/api/agents/route', purpose: 'Test Central Orchestrator routing & vendor isolation' },
        { method: 'GET', path: '/api/agents/registry', purpose: 'List persisted agent definitions & live circuit breaker health' },
        { method: 'GET', path: '/api/agents/executions', purpose: 'Query persisted specialist execution logs & orchestrator stats' },
      ],
    },
    {
      group: 'Knowledge Management & RAG',
      auth: 'Bearer Auth (RBAC enforced)',
      endpoints: [
        { method: 'GET', path: '/api/knowledge', purpose: 'List versioned documents, counts & quality/conflict issues' },
        { method: 'POST', path: '/api/knowledge', purpose: 'Ingest & chunk a new document (architect/admin)' },
        { method: 'PATCH', path: '/api/knowledge/:id', purpose: 'Update status/metadata or publish new version (architect/admin)' },
        { method: 'DELETE', path: '/api/knowledge/:id', purpose: 'Delete knowledge document (admin only)' },
        { method: 'POST', path: '/api/knowledge/search', purpose: 'Run hybrid BM25 + semantic RAG query with metadata filters' },
      ],
    },
    {
      group: 'Deliverables Studio',
      auth: 'Bearer Auth (operator+)',
      endpoints: [
        { method: 'GET', path: '/api/deliverables', purpose: 'List templates and generated validated deliverables' },
        { method: 'POST', path: '/api/deliverables/generate', purpose: 'Generate & validate FDD/TDD/BRD/RCA/UAT/XLSX/PPTX/MD' },
        { method: 'GET', path: '/api/deliverables/:id/download', purpose: 'Download verified binary artifact (path-confined)' },
      ],
    },
    {
      group: 'AI Evaluation & Feedback',
      auth: 'Rate-limited POST /feedback · Bearer Auth for reads/runs',
      endpoints: [
        { method: 'GET', path: '/api/evaluation/summary', purpose: '8-dimension rubric averages, trends, regression runs & proposals' },
        { method: 'POST', path: '/api/evaluation/feedback', purpose: 'Submit thumbs up/down + optional feedback note' },
        { method: 'POST', path: '/api/evaluation/regression', purpose: 'Run 14-case automated benchmark suite (architect/admin)' },
        { method: 'POST', path: '/api/evaluation/proposals', purpose: 'Create staged prompt/knowledge improvement proposal' },
        { method: 'PATCH', path: '/api/evaluation/proposals/:id', purpose: 'Approve or reject proposal (admin only — never auto-applied)' },
      ],
    },
    {
      group: 'Security, RBAC & Connectors',
      auth: 'Bearer Auth (admin for mutations)',
      endpoints: [
        { method: 'GET', path: '/api/security/overview', purpose: 'RBAC role matrix, users, active sessions, policy & encryption status' },
        { method: 'PATCH', path: '/api/security/policy', purpose: 'Update masking, injection blocking, TTL & retention (admin)' },
        { method: 'PATCH', path: '/api/security/users/:id/role', purpose: 'Change user RBAC role (admin)' },
        { method: 'POST', path: '/api/security/sessions/:sid/revoke', purpose: 'Revoke active operator session token (persisted across restart)' },
        { method: 'POST', path: '/api/security/retention/purge', purpose: 'Execute retention purge with audit trail (admin)' },
        { method: 'POST', path: '/api/security/scan', purpose: 'Test PII masking & prompt-injection scanner live' },
        { method: 'GET', path: '/api/connectors', purpose: 'Read isolated integration connector readiness status' },
        { method: 'POST', path: '/api/connectors/:id/test', purpose: 'Validate server env config & endpoint HTTPS/SSRF safety' },
      ],
    },
    {
      group: 'Engineering Quality & Production Readiness',
      auth: 'Bearer Auth (admin for critical defect approval)',
      endpoints: [
        { method: 'GET', path: '/api/quality/overview', purpose: 'Live defect registry, 14-area doc audit, agent checks & 12-gate verdict' },
        { method: 'POST', path: '/api/quality/run-gates', purpose: 'Execute live regression, 16-agent reliability & 12-gate readiness run' },
        { method: 'POST', path: '/api/quality/defects', purpose: 'Log a tracked defect record with root-cause analysis fields' },
        { method: 'PATCH', path: '/api/quality/defects/:id', purpose: 'Advance 14-stage safe correction workflow or approve closure' },
        { method: 'GET', path: '/api/quality/report', purpose: 'Export 14-section Final Production Acceptance Report (.md)' },
      ],
    },
  ],
  releaseNotes: [
    {
      version: 'v2.3.0 — Production Readiness & Security Hardening',
      date: '2026-12-04',
      highlights: [
        'Closed RBAC permission gaps across all 16 legacy autonomous, memory, schedule, notification, and diagnostics routes.',
        'Added dedicated auth brute-force rate limiting (15 attempts / 5 min) on login and setup.',
        'Hardened cloud document import with manual redirect SSRF re-validation (max 3 hops) and streaming 1.5 MB byte cap.',
        'Added ZIP decompression caps (8 MB/entry, 16 MB total, 1,000 entries), corrupt XML isolation, and O(n) PDF text fallback scanning.',
        'Hardened WebSocket /ws and /live with rate limiting, maxPayload caps, same-origin Origin validation, optional Bearer role context, and sanitized close reasons.',
        'Persisted revoked session tokens across restarts in workspace-state.json with automatic expiry pruning.',
        'Added pre-decode base64 size guards, PDF/RTF parity in Knowledge ingestion, baseline HTTP security headers, 30s client fetch timeouts, modal ErrorBoundary overlay, and the Engineering Quality & Readiness Dashboard (Gates A–L).',
      ],
      rollbackStrategy: 'Back up .omniagent_data/workspace-state.json, revert to v2.2.0 build tag, and restart Express server. Revoked session and quality control keys in workspace-state.json are safely ignored by v2.2.0.',
    },
    {
      version: 'v2.2.0 — Phase 2 Enterprise Readiness',
      date: '2026-12-04',
      highlights: [
        'Centralized Knowledge Management Engine with versioning, chunking, hybrid BM25 + vector RAG, and conflict/outdated/incomplete detection.',
        '16 enterprise specialist agents + Central Orchestrator routing with strict cross-vendor isolation.',
        'Enterprise Deliverables Studio generating validated .docx, .xlsx, .pptx, and .md artifacts across 11 templates.',
        '4-tier RBAC (admin, architect, operator, viewer), PII masking, prompt-injection defense, active session revocation, optional AES-256-GCM encryption-at-rest, and retention purge.',
        'Automated 8-dimension AI quality evaluation, inline chat feedback buttons, 14-case regression suite, and human-approved improvement proposals.',
        'Modular 10-platform integration connector registry, token/model usage metrics, RAG cache, sliding-window rate limiter, and built-in technical documentation.',
      ],
      rollbackStrategy: 'Revert prompt ledger target to omniagent-prompt-v2.1.0, back up .omniagent_data/workspace-state.json before downgrading, and deploy the previous v2.1.0 build tag. Unknown Phase 2 keys in workspace-state.json are safely ignored by v2.1.0.',
    },
    {
      version: 'v2.1.0 — Master Reliability Upgrade',
      date: '2026-12-01',
      highlights: [
        'Centralized backend error telemetry with unique error/request/correlation IDs and secret scrubbing.',
        'Global and panel-level React ErrorBoundaries with plain-language user retry UI.',
        'System Health tab with latency percentiles and 12-pattern Error Knowledge Base.',
        'ServiceNow intelligence and upgraded .omni-prose typography with semantic hairline callout cards.',
      ],
      rollbackStrategy: 'Restore v2.0.0 commit and restart Express server; no destructive schema migration required.',
    },
    {
      version: 'v2.0.0 — OmniAgent 2.0 Baseline',
      date: '2026-11-15',
      highlights: [
        'Multi-platform ERP/CRM/HCM assistant, persistent background worker, scheduler, D3.js workflow flow chart, and live voice mode.',
      ],
      rollbackStrategy: 'Initial baseline release.',
    },
  ],
  knownIssues: [
    {
      id: 'KI-01',
      severity: 'medium',
      summary: 'Upstream hosted AI models can still experience transient 503 UNAVAILABLE or 429 rate-limit spikes during peak external demand.',
      workaround: 'Resilience ladder automatically retries with jittered backoff and fallback tier; users can click Retry Request if all attempts exhaust.',
    },
    {
      id: 'KI-02',
      severity: 'low',
      summary: 'Process-level request latency buffers, rate-limit buckets, and RAG query cache reside in memory per Node.js instance.',
      workaround: 'For multi-replica horizontal scaling, back rate limits and cache with a shared Redis cluster.',
    },
    {
      id: 'KI-03',
      severity: 'low',
      summary: 'Enterprise connectors validate server-side credentials and endpoint safety without live bi-directional ERP syncing until tenant OAuth credentials are configured.',
      workaround: 'Add target connector env variables via Settings > Secrets and verify inside Integrations & Docs.',
    },
    {
      id: 'KI-04',
      severity: 'low',
      summary: 'In-memory Bearer session tokens clear on full browser page refresh for maximum XSS resistance.',
      workaround: 'Sign back in via the header Sign In button after refreshing; background server automations keep running uninterrupted.',
    },
  ],
  recoveryProcedures: [
    {
      scenario: 'Server restart mid-autonomous workflow',
      steps: [
        'ServerWorkspaceStore detects tasks left in running/planning state on startup.',
        'Interrupted tasks automatically revert to pending from the last completed step and log a recovery audit entry.',
        'BackgroundAutomationEngine claims leases and resumes execution automatically.',
      ],
    },
    {
      scenario: 'Corrupted workspace-state.json file',
      steps: [
        'Stop the Node.js server process.',
        'Copy the latest backup of .omniagent_data/workspace-state.json into place (atomic .tmp rename prevents partial writes during normal operation).',
        'Restart the server and check GET /api/health to confirm storage: healthy.',
      ],
    },
    {
      scenario: 'Suspected compromised operator session',
      steps: [
        'Open Automation Console -> Security & RBAC -> Active Sessions.',
        'Revoke the target session immediately (or rotate OMNIAGENT_SESSION_SECRET in Secrets and restart to invalidate all tokens).',
        'Inspect Audit Logs for actions taken by the affected actor ID.',
      ],
    },
  ],
  deploymentChecklist: [
    'Set GEMINI_API_KEY in Settings > Secrets (server-side only).',
    'Set OMNIAGENT_OPERATOR_PASSCODE or complete the first-run Admin setup form before sharing.',
    'Optional: Set OMNIAGENT_SESSION_SECRET for stable HMAC signing across restarts.',
    'Optional: Set OMNIAGENT_DATA_ENCRYPTION_KEY to enable AES-256-GCM encryption-at-rest on persisted state.',
    'Run npm run lint, npx --yes tsx --test src/lib/__tests__/*.test.ts, and npm run build before starting server.ts.',
    'Verify GET /api/health returns 200 OK with storage: healthy and aiConfigured: true.',
  ],
};
