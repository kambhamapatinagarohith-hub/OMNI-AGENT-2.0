/**
 * OMNI 2.0 — Universal Systems Reasoning, Dependency, Root-Cause & Tenant-Gap Engine
 *
 * Pure, zero-dependency, sub-millisecond analytical engine that augments every
 * non-trivial request across ERP/CRM/HCM, Software/Distributed Systems, Cloud/SRE,
 * Security/IAM, Data/AI, Finance, Medicine, Law, and Exact Sciences with:
 *   1. Canonical object-relationship & cardinality graphs (strictly vendor-isolated)
 *   2. Dependency & blast-radius reasoning (upstream/downstream + cycle detection)
 *   3. Evidence-first root-cause elimination (separating symptoms from causal chains)
 *   4. Explicit architectural & operational constraint verification
 *   5. Dependency-ordered phased implementation sequences with verification & rollback gates
 *   6. Missing tenant-specific / environment-specific information detection
 */

export type ReasoningDimensionId =
  | 'object_relationships'
  | 'dependency_reasoning'
  | 'root_cause_analysis'
  | 'architectural_constraints'
  | 'implementation_sequence'
  | 'tenant_gap_detection';

export interface ObjectRelationshipEdge {
  from: string;
  to: string;
  cardinality: '1:1' | '1:N' | 'N:1' | 'N:M';
  relation: string;
}

export interface DomainObjectGraphSpec {
  domainKey: string;
  label: string;
  pattern: RegExp;
  edges: ObjectRelationshipEdge[];
  keyConstraints: string[];
}

export interface TenantGapSpec {
  id: string;
  label: string;
  pattern: RegExp;
  missingDetails: string[];
}

export interface SystemsReasoningAnalysis {
  activeDimensions: ReasoningDimensionId[];
  matchedSignals: Record<ReasoningDimensionId, string[]>;
  matchedGraphs: DomainObjectGraphSpec[];
  tenantGaps: Array<{ id: string; label: string; missingDetails: string[] }>;
  isReasoningHeavy: boolean;
  confidence: number;
  directive: string | null;
}

export interface SequenceTaskInput {
  id: string;
  label: string;
  dependsOn?: string[];
}

export interface TopologicalSequenceResult {
  ordered: Array<{ phase: number; id: string; label: string; dependsOn: string[] }>;
  cycles: string[][];
  missingDependencies: Array<{ taskId: string; missingId: string }>;
  isValid: boolean;
}

export interface DependencyGraphEdge {
  from: string;
  to: string;
  reason?: string;
}

export interface BlastRadiusResult {
  origin: string;
  impacted: Array<{ depth: number; nodeId: string; via: string; reason: string }>;
  totalImpacted: number;
  maxDepth: number;
  criticalHubs: string[];
}

const DIMENSION_RULES: Array<{
  id: ReasoningDimensionId;
  patterns: Array<{ label: string; regex: RegExp }>;
}> = [
  {
    id: 'object_relationships',
    patterns: [
      { label: 'entity-relation', regex: /\b(relationship|relationships|cardinality|one[- ]to[- ]many|many[- ]to[- ]many|foreign\s+key|primary\s+key|erd\b|data\s+model|object\s+model|schema\s+design|junction\s+object|master[- ]detail|lookup\s+field|business\s+object)\b/i },
      { label: 'erp-crm-objects', regex: /\b(supervisory\s+org|position\b|worker\b|cost\s+center|company\s+code|plant\b|legal\s+entity|ledger\b|account\b.*\bopportunity\b|lead\b.*\bopportunity\b|quote\b.*\border\b|cmdb|ci\b.*\bservice\b|purchase\s+order.*\binvoice\b|goods\s+receipt)\b/i },
      { label: 'cross-system-link', regex: /\b(map(?:ping)?\s+between|link(?:ed|ing)?\s+to|correspond(?:s|ing)?\s+to|sync(?:ed|ing)?\s+between|how\s+does\s+.*\s+connect\s+to|how\s+are\s+.*\s+related)\b/i },
    ],
  },
  {
    id: 'dependency_reasoning',
    patterns: [
      { label: 'upstream-downstream', regex: /\b(depend(?:s|ency|encies|ent)|upstream|downstream|blast\s+radius|impact\s+analysis|ripple\s+effect|cascad(?:e|ing)|blocked\s+by|prerequisite|pre[- ]requisite|critical\s+path|topolog(?:y|ical)|circular\s+dependenc|deadlock|coupling)\b/i },
      { label: 'change-impact', regex: /\b(what\s+(?:else\s+)?(?:breaks|changes|gets\s+impacted)|if\s+i\s+(?:change|delete|rename|deactivate|modify|disable)|before\s+(?:changing|deleting|migrating|upgrading)|side[- ]effect|regression\s+risk|order\s+of\s+execution)\b/i },
    ],
  },
  {
    id: 'root_cause_analysis',
    patterns: [
      { label: 'rca-signal', regex: /\b(root[- ]cause|rca\b|why\s+(?:is|did|does|are|was|were)\b.*\b(fail|failing|failed|error|broken|slow|timeout|missing|null|wrong|duplicate|stuck|drop|crash|mismatch|discrepancy|not\s+work|not\s+sync|not\s+trigger|not\s+fire)\b|debug|diagnos(?:e|tic)|troubleshoot|5\s*whys|fishbone|post[- ]?mortem|intermittent|race\s+condition|memory\s+leak)\b/i },
      { label: 'symptom-pattern', regex: /\b(http\s*[45]\d\d|error\s*(?:code)?[:\s]+[a-z0-9_-]+|exception|stack\s*trace|502|503|504|429|401|403|oom\b|deadlock|stuck\s+in\s+(?:pending|progress|queue)|data\s+mismatch|reconciliation\s+diff)\b/i },
    ],
  },
  {
    id: 'architectural_constraints',
    patterns: [
      { label: 'nfr-constraints', regex: /\b(constraint|constraints|governor\s+limit|rate\s+limit|throttl(?:e|ing)|latency|throughput|qps|rps|sla\b|rto\b|rpo\b|high\s+availability|scalability|idempoten(?:t|cy)|consistency|acid\b|eventual\s+consistency|zero[- ]downtime|backward(?:s)?\s+compatib|clean\s+core|multi[- ]tenant|data\s+residency|air[- ]gapped|on[- ]prem)\b/i },
      { label: 'compliance-security', regex: /\b(sox\b|gdpr\b|hipaa\b|pci[- ]?dss|soc\s*2|iso\s*27001|rbac\b|abac\b|segregation\s+of\s+duties|sod\b|least\s+privilege|pii\b|encryption|oauth\s*2|mtls\b|saml\b|audit\s+trail|retention\s+policy|licensing\s+limit)\b/i },
    ],
  },
  {
    id: 'implementation_sequence',
    patterns: [
      { label: 'sequence-plan', regex: /\b(implementation\s+(?:plan|sequence|steps|roadmap|guide)|step[- ]by[- ]step|rollout\s+plan|cutover\s+plan|migration\s+plan|phase[ds]?\s+\d|execution\s+order|build\s+order|deployment\s+sequence|rollback\s+plan|runbook|play[- ]?book|action\s+plan|sequence\s+of\s+steps|how\s+to\s+implement|checklist)\b/i },
      { label: 'end-to-end-build', regex: /\b(end[- ]to[- ]end|from\s+scratch|go[- ]live|production\s+readiness|uat\s+plan|test\s+strategy|design\s+and\s+implement)\b/i },
    ],
  },
  {
    id: 'tenant_gap_detection',
    patterns: [
      { label: 'env-specific', regex: /\b(our\s+(?:tenant|org|instance|system|environment|cluster|production|prod|sandbox|erp|crm|hcm|database|db|app|pipeline|setup)|my\s+(?:tenant|org|instance|company|client|workday|sap|oracle|salesforce|dynamics|servicenow|cluster|repo)|in\s+our\s+config|why\s+did\s+our|specific\s+to\s+our|existing\s+config|custom\s+(?:bp|field|rule|trigger|badi|flow|object|formula|script|acl))\b/i },
      { label: 'version-release-gap', regex: /\b(upgrade|compatibility|deprecat(?:ed|ion)|feature\s+flag|available\s+in|supported\s+in|release\s+note|version|edition|licensing|tier\b|pricing|sku\b|exact\s+(?:error|config|limit|permission|quota))\b/i },
    ],
  },
];

/**
 * Canonical, strictly vendor-isolated object relationship graphs.
 * Only injected when the user's prompt genuinely references that platform/domain.
 */
export const DOMAIN_OBJECT_GRAPHS: DomainObjectGraphSpec[] = [
  {
    domainKey: 'workday',
    label: 'Workday Object Graph',
    pattern: /\b(workday|supervisory\s+org|staffing\s+model|eib\b|peci\b|picof\b|issg\b|isu\b|calculated\s+field|workday\s+studio|core\s+connector)\b/i,
    edges: [
      { from: 'Supervisory Org', to: 'Position / Job', cardinality: '1:N', relation: 'hosts staffing model slots' },
      { from: 'Position / Job', to: 'Worker (Employee / CW)', cardinality: '1:1', relation: 'filled by active staffing assignment' },
      { from: 'Worker', to: 'Organization Assignments', cardinality: '1:N', relation: 'maps to Cost Center, Company, Location, Region' },
      { from: 'Comp Grade / Profile', to: 'Compensation Package & Plans', cardinality: '1:N', relation: 'gates eligibility via Eligibility Rules' },
      { from: 'Job Requisition', to: 'Candidate / Offer BP', cardinality: '1:N', relation: 'transitions via Hire BP into Worker' },
      { from: 'Domain / BP Security Policy', to: 'Security Group (ISSG / Role-Based / User-Based)', cardinality: 'N:M', relation: 'governs Get/Put/Initiate/Approve permissions' },
    ],
    keyConstraints: [
      'Staffing Model (Position Management vs Job Management) fundamentally changes Hire, Reorg, and Reporting logic.',
      'ISU/ISSG integration permissions must mirror exact WWS/RaaS Domain Security Policies; unactivated pending security policy changes silently fail.',
      'Calculated Field performance depends on Business Object traversal (PBO → RBO) and Data Source Filter indexing.',
    ],
  },
  {
    domainKey: 'sap',
    label: 'SAP S/4HANA / ECC Object Graph',
    pattern: /\b(sap\b|s\/4hana|successfactors|sap\s+fico|sap\s+mm|sap\s+sd|sap\s+btp|abap|idoc|bapi|sap\s+cpi)\b/i,
    edges: [
      { from: 'Controlling Area', to: 'Company Code', cardinality: '1:N', relation: 'aggregates management accounting' },
      { from: 'Company Code', to: 'Plant / Sales Org', cardinality: '1:N', relation: 'owns financial valuation & legal posting' },
      { from: 'Purchase Requisition', to: 'Purchase Order (PO)', cardinality: 'N:M', relation: 'converts via source determination / release strategy' },
      { from: 'Purchase Order', to: 'Goods Receipt (MIGO) & Invoice Receipt (MIRO)', cardinality: '1:N', relation: 'drives 3-way match & FI posting (ACDOCA)' },
      { from: 'Sales Order', to: 'Outbound Delivery → Billing Doc', cardinality: '1:N', relation: 'links SD flow to FI Universal Journal' },
      { from: 'Business Partner (BP)', to: 'Customer / Vendor Roles', cardinality: '1:N', relation: 'replaces legacy ECC XD01/XK01 masters in S/4HANA' },
    ],
    keyConstraints: [
      'S/4HANA requires CVI (Business Partner) and Universal Journal (ACDOCA); never prescribe ECC-only tables (e.g., BSEG-only assumptions) without checking release.',
      'Keep extensions Clean Core compliant (released APIs, CDS Views, RAP/BTP) instead of direct core modifications.',
    ],
  },
  {
    domainKey: 'oracle',
    label: 'Oracle Fusion Cloud Object Graph',
    pattern: /\b(oracle\s+fusion|oracle\s+hcm|oracle\s+cloud\s+erp|oic\b|otbi|bip\s+report|\bhdl\b|\bhsdl\b|fast\s+formula)\b/i,
    edges: [
      { from: 'Enterprise', to: 'Legal Entity / Ledger', cardinality: '1:N', relation: 'anchors statutory reporting & accounting' },
      { from: 'Legal Entity', to: 'Business Unit (BU)', cardinality: '1:N', relation: 'scopes payables, procurement, and billing' },
      { from: 'Person (Worker)', to: 'Work Relationship → Assignment', cardinality: '1:N', relation: '3-tier HCM model (Person/WorkRel/Assignment)' },
      { from: 'Job Role', to: 'Duty Role → Security Privilege', cardinality: 'N:M', relation: 'RBAC via Security Console + Data Security Policies' },
      { from: 'HDL / HSDL Batch', to: 'Fusion Business Objects', cardinality: '1:N', relation: 'requires exact SourceSystemOwner + SourceSystemId keys' },
    ],
    keyConstraints: [
      'Date-effective history rules (EffectiveStartDate/EffectiveEndDate) govern updates in HCM HDL loads.',
      'Quarterly updates (A/B/C/D) can deprecate REST endpoints or alter Redwood UI behavior; confirm exact release.',
    ],
  },
  {
    domainKey: 'salesforce',
    label: 'Salesforce / CRM Object Graph',
    pattern: /\b(salesforce|sales\s+cloud|service\s+cloud|apex\b|soql|sosl|\blwc\b|salesforce\s+flow|governor\s+limit|hubspot)\b/i,
    edges: [
      { from: 'Account', to: 'Contact / Opportunity / Case', cardinality: '1:N', relation: 'core B2B customer hierarchy (Lookup/Account-level sharing)' },
      { from: 'Lead', to: 'Account + Contact + Opportunity', cardinality: '1:1', relation: 'atomic conversion creates linked CRM records' },
      { from: 'Opportunity', to: 'Quote → Order → Asset / Contract', cardinality: '1:N', relation: 'uses OpportunityLineItem + PricebookEntry' },
      { from: 'User Profile', to: 'Permission Sets / Groups + Sharing Rules', cardinality: 'N:M', relation: 'additive access on top of OWD baseline' },
    ],
    keyConstraints: [
      'Governor Limits per transaction (100 SOQL queries, 150 DML statements, 10s sync CPU, heap caps) require bulkified code and trigger handlers.',
      'Order of Execution (Validation → Before Triggers → After Triggers → Flows → Roll-ups → Commit) causes recursive/stale-value bugs when unguarded.',
    ],
  },
  {
    domainKey: 'dynamics365',
    label: 'Microsoft Dynamics 365 Object Graph',
    pattern: /\b(dynamics\s+365|\bd365\b|business\s+central|dataverse|dual[- ]write|power\s+automate|power\s+apps|x\+\+)\b/i,
    edges: [
      { from: 'Legal Entity (Company)', to: 'Chart of Accounts & Financial Dimensions', cardinality: '1:N', relation: 'scopes F&O posting and consolidation' },
      { from: 'Dataverse Table', to: 'F&O Data Entity (Dual-Write)', cardinality: '1:1', relation: 'near-real-time bi-directional sync map' },
      { from: 'Account / Contact', to: 'Sales Order / Project / Case', cardinality: '1:N', relation: 'CE customer graph linked to F&O fulfillment' },
    ],
    keyConstraints: [
      'Dual-Write table maps have strict dependency ordering during initial sync and throttling limits on Dataverse/OData.',
      'Keep F&O (X++ / Data Entities) and Business Central (AL / APIs) patterns strictly separate.',
    ],
  },
  {
    domainKey: 'servicenow',
    label: 'ServiceNow / CMDB CSDM Object Graph',
    pattern: /\b(servicenow|cmdb|csdm|hrsd|gliderecord|glideajax|script\s+include|integrationhub|update\s+set|scoped\s+app)\b/i,
    edges: [
      { from: 'Business Service / Offering', to: 'Application Service', cardinality: '1:N', relation: 'CSDM Sell/Consume ↔ Manage Technical Services' },
      { from: 'Application Service', to: 'Infrastructure CIs (Server/DB/Container)', cardinality: 'N:M', relation: 'cmdb_rel_ci drives impact & blast radius' },
      { from: 'Incident / Problem / Change', to: 'Affected CI & Service Offering', cardinality: 'N:M', relation: 'determines SLA, CAB routing, and root-cause link' },
      { from: 'User / Group', to: 'Role → ACL Rule', cardinality: 'N:M', relation: 'Table + Field ACLs evaluated top-down' },
    ],
    keyConstraints: [
      'Never run synchronous GlideRecord queries inside client scripts or unindexed loops in Business Rules.',
      'Respect Scoped App cross-scope privileges and CSDM reference domains to keep upgrades safe.',
    ],
  },
  {
    domainKey: 'software_distributed',
    label: 'Software & Distributed Systems Graph',
    pattern: /\b(microservice|distributed|database|postgres|mysql|mongodb|firestore|redis|kafka|rabbitmq|queue|api\s+gateway|load\s+balancer|kubernetes|docker|graphql|rest\s+api|websocket|cache|schema|index|deadlock|migration|transaction|acid)\b/i,
    edges: [
      { from: 'Client / Edge', to: 'API Gateway / Auth Middleware', cardinality: 'N:1', relation: 'TLS, rate limiting, token validation' },
      { from: 'Stateless Service', to: 'Primary DB / Cache / Queue', cardinality: 'N:M', relation: 'pool limits, read-after-write consistency, TTL' },
      { from: 'Producer Service', to: 'Message Broker → Consumer Workers', cardinality: '1:N', relation: 'at-least-once delivery demands idempotency & DLQ' },
      { from: 'Parent Table (PK)', to: 'Child Table (FK + Index)', cardinality: '1:N', relation: 'unindexed FKs trigger full scans & lock contention' },
    ],
    keyConstraints: [
      'Check connection pool saturation, N+1 queries, unindexed foreign keys, clock skew, retry storms (missing jitter/backoff), and non-idempotent side effects.',
      'Zero-downtime schema changes require expand-and-contract migrations (add nullable → dual-write → backfill → switch read → drop old).',
    ],
  },
];

export const TENANT_GAP_SPECS: TenantGapSpec[] = [
  {
    id: 'workday_tenant',
    label: 'Workday Tenant Details',
    pattern: /\b(workday|eib\b|peci\b|picof\b|workday\s+studio|core\s+connector|supervisory\s+org|calculated\s+field)\b/i,
    missingDetails: [
      'Staffing Model (Position Management vs. Job Management vs. mixed by Sup Org)',
      'Exact Workday Release (e.g., 2025R2 / 2026R1) & opt-in feature toggles',
      'Active custom Business Process Condition Rules, Approval steps, and pending Domain Security Policy activations',
      'Country/regulatory localization and ISU/ISSG authentication method (OAuth 2.0 / X.509 / Basic)',
    ],
  },
  {
    id: 'sap_tenant',
    label: 'SAP Landscape Details',
    pattern: /\b(sap\b|s\/4hana|successfactors|abap|idoc|bapi|sap\s+cpi|sap\s+btp)\b/i,
    missingDetails: [
      'Exact product & release (ECC 6.0 EHP vs. S/4HANA Public Cloud / Private Cloud / On-Prem + FPS)',
      'Active custom Z-code, BAdIs, user exits, and Clean Core governance tier',
      'Org structure (Company Code, Controlling Area, Plant, Chart of Accounts) & CVI/BP status',
      'Middleware layer (SAP Integration Suite/CPI vs. PI/PO vs. third-party iPaaS)',
    ],
  },
  {
    id: 'oracle_tenant',
    label: 'Oracle Fusion Tenant Details',
    pattern: /\b(oracle\s+fusion|oracle\s+hcm|oracle\s+cloud\s+erp|oic\b|hdl\b|hsdl\b|otbi|fast\s+formula)\b/i,
    missingDetails: [
      'Quarterly release (e.g., 25C/25D/26A+) & Redwood UI opt-in status',
      'Legal Entity, Primary Ledger, and Business Unit hierarchy',
      'Custom Fast Formulas, Duty Roles, and HDL SourceSystemOwner/SourceSystemId conventions',
    ],
  },
  {
    id: 'salesforce_tenant',
    label: 'Salesforce Org Details',
    pattern: /\b(salesforce|sales\s+cloud|service\s+cloud|apex\b|soql|salesforce\s+flow|lwc\b)\b/i,
    missingDetails: [
      'Org Edition, API Version, and Sandbox vs. Production data volume/skew',
      'Organization-Wide Defaults (OWD), Sharing Rules, and active Managed Packages',
      'Existing Triggers, Record-Triggered Flows, and Validation Rules on the target object',
    ],
  },
  {
    id: 'dynamics_tenant',
    label: 'Dynamics 365 Environment Details',
    pattern: /\b(dynamics\s+365|\bd365\b|business\s+central|dataverse|dual[- ]write|power\s+automate)\b/i,
    missingDetails: [
      'Exact product (D365 F&O vs. Business Central vs. CE/Sales) & version',
      'Dual-Write / Data Integrator mapping state and Legal Entity count',
      'Custom X++/AL extensions, plug-ins, and API throttling tier',
    ],
  },
  {
    id: 'servicenow_tenant',
    label: 'ServiceNow Instance Details',
    pattern: /\b(servicenow|cmdb|csdm|hrsd|gliderecord|integrationhub|scoped\s+app)\b/i,
    missingDetails: [
      'Instance release family & Global vs. Scoped Application boundaries',
      'CMDB / CSDM maturity level and active discovery/service-mapping sources',
      'Custom Business Rules, ACLs, Flow Designer flows, and MID Server topology',
    ],
  },
  {
    id: 'software_cloud_env',
    label: 'Runtime & Production Environment',
    pattern: /\b(production|prod\b|outage|latency|slow|timeout|crash|scale|migration|deployment|kubernetes|postgres|mysql|firestore|aws|gcp|azure|redis|kafka|microservice)\b/i,
    missingDetails: [
      'Exact runtime/database/library versions, hosting topology, and region',
      'Peak traffic (RPS/QPS), payload/table row counts, and current SLA/RTO/RPO targets',
      'Relevant error logs, query plans (EXPLAIN ANALYZE), metrics, or minimal repro snippet',
    ],
  },
  {
    id: 'finance_jurisdiction',
    label: 'Financial & Regulatory Context',
    pattern: /\b(tax|gaap|ifrs|audit|revenue\s+recognition|asc\s*606|sox\b|payroll\s+tax|depreciation|valuation|compliance)\b/i,
    missingDetails: [
      'Jurisdiction/country, entity type, and accounting standard (US GAAP vs. IFRS)',
      'Fiscal calendar, reporting currency, and materiality threshold',
    ],
  },
  {
    id: 'clinical_patient',
    label: 'Patient-Specific Clinical Context',
    pattern: /\b(dosage|dose\b|prescription|medication|drug\s+interaction|symptom|diagnosis|treatment\s+plan|side\s+effect|contraindication)\b/i,
    missingDetails: [
      'Patient age/weight, renal/hepatic function, allergies, current medications, and confirmed diagnosis',
    ],
  },
];

/**
 * Deterministic Kahn's algorithm topological sort for implementation sequences.
 * Safely detects missing dependency references and circular dependency cycles.
 */
export function topologicalSequence(tasks: SequenceTaskInput[]): TopologicalSequenceResult {
  const byId = new Map<string, SequenceTaskInput>();
  for (const t of tasks) {
    if (!t.id || byId.has(t.id)) continue;
    byId.set(t.id, t);
  }

  const missingDependencies: Array<{ taskId: string; missingId: string }> = [];
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const cleanDeps = new Map<string, string[]>();

  for (const [id] of byId) {
    inDegree.set(id, 0);
    dependents.set(id, []);
  }

  for (const [id, task] of byId) {
    const uniqueDeps = Array.from(new Set(task.dependsOn ?? [])).filter((d) => d !== id);
    const validDeps: string[] = [];
    for (const dep of uniqueDeps) {
      if (!byId.has(dep)) {
        missingDependencies.push({ taskId: id, missingId: dep });
      } else {
        validDeps.push(dep);
        dependents.get(dep)!.push(id);
        inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
      }
    }
    cleanDeps.set(id, validDeps);
  }

  let currentWave = Array.from(byId.keys())
    .filter((id) => (inDegree.get(id) ?? 0) === 0)
    .sort();

  const ordered: TopologicalSequenceResult['ordered'] = [];
  let phase = 1;

  while (currentWave.length > 0) {
    const nextWave: string[] = [];
    for (const id of currentWave) {
      const task = byId.get(id)!;
      ordered.push({
        phase,
        id,
        label: task.label,
        dependsOn: cleanDeps.get(id) ?? [],
      });
      for (const nxt of dependents.get(id) ?? []) {
        const deg = (inDegree.get(nxt) ?? 1) - 1;
        inDegree.set(nxt, deg);
        if (deg === 0) nextWave.push(nxt);
      }
    }
    currentWave = nextWave.sort();
    phase += 1;
  }

  // Extract remaining cycle participants cleanly if graph is not a DAG
  const remaining = new Set<string>(
    Array.from(byId.keys()).filter((id) => !ordered.some((o) => o.id === id))
  );
  const cycles: string[][] = [];
  const visited = new Set<string>();

  for (const startId of remaining) {
    if (visited.has(startId)) continue;
    const path: string[] = [];
    const onStack = new Map<string, number>();

    const dfs = (node: string): void => {
      visited.add(node);
      onStack.set(node, path.length);
      path.push(node);

      for (const dep of cleanDeps.get(node) ?? []) {
        if (!remaining.has(dep)) continue;
        if (onStack.has(dep)) {
          cycles.push([...path.slice(onStack.get(dep)!), dep]);
        } else if (!visited.has(dep)) {
          dfs(dep);
        }
      }

      path.pop();
      onStack.delete(node);
    };

    dfs(startId);
  }

  return {
    ordered,
    cycles,
    missingDependencies,
    isValid: cycles.length === 0 && missingDependencies.length === 0,
  };
}

/**
 * Deterministic BFS blast-radius analyzer over any directed dependency graph.
 * Edges mean: `from` feeds/impacts `to` (changing `from` ripples into `to`).
 */
export function analyzeBlastRadius(
  edges: DependencyGraphEdge[],
  origin: string,
  maxAllowedDepth = 6
): BlastRadiusResult {
  const adjacency = new Map<string, Array<{ to: string; reason: string }>>();
  const outCounts = new Map<string, number>();

  for (const edge of edges) {
    if (!edge.from || !edge.to) continue;
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    adjacency.get(edge.from)!.push({
      to: edge.to,
      reason: edge.reason ?? 'direct dependency',
    });
    outCounts.set(edge.from, (outCounts.get(edge.from) ?? 0) + 1);
  }

  const visited = new Set<string>([origin]);
  const queue: Array<{ nodeId: string; depth: number }> = [{ nodeId: origin, depth: 0 }];
  const impacted: BlastRadiusResult['impacted'] = [];
  let maxDepth = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxAllowedDepth) continue;
    for (const next of adjacency.get(current.nodeId) ?? []) {
      if (visited.has(next.to)) continue;
      visited.add(next.to);
      const nextDepth = current.depth + 1;
      maxDepth = Math.max(maxDepth, nextDepth);
      impacted.push({
        depth: nextDepth,
        nodeId: next.to,
        via: current.nodeId,
        reason: next.reason,
      });
      queue.push({ nodeId: next.to, depth: nextDepth });
    }
  }

  const impactedSet = new Set<string>([origin, ...impacted.map((i) => i.nodeId)]);
  const criticalHubs = Array.from(outCounts.entries())
    .filter(([nodeId, count]) => impactedSet.has(nodeId) && count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([nodeId]) => nodeId);

  return {
    origin,
    impacted,
    totalImpacted: impacted.length,
    maxDepth,
    criticalHubs,
  };
}

/**
 * Analyzes a prompt across all 6 core systems-reasoning dimensions and returns
 * crisp, strictly vendor-isolated object-graph anchors, tenant-gap checklists,
 * and a deduplication-friendly system instruction directive.
 */
export function analyzeSystemsReasoning(
  prompt: string,
  options?: {
    hasDocuments?: boolean;
    roleId?: string;
    skipFastGreeting?: boolean;
  }
): SystemsReasoningAnalysis {
  const trimmed = String(prompt ?? '').trim();
  const matchedSignals: Record<ReasoningDimensionId, string[]> = {
    object_relationships: [],
    dependency_reasoning: [],
    root_cause_analysis: [],
    architectural_constraints: [],
    implementation_sequence: [],
    tenant_gap_detection: [],
  };

  if (!trimmed || (options?.skipFastGreeting && trimmed.length < 24)) {
    return {
      activeDimensions: [],
      matchedSignals,
      matchedGraphs: [],
      tenantGaps: [],
      isReasoningHeavy: false,
      confidence: 0,
      directive: null,
    };
  }

  const activeDimensions: ReasoningDimensionId[] = [];
  let totalHits = 0;

  for (const rule of DIMENSION_RULES) {
    const hits: string[] = [];
    for (const p of rule.patterns) {
      if (p.regex.test(trimmed)) {
        hits.push(p.label);
      }
    }
    if (hits.length > 0) {
      matchedSignals[rule.id] = hits;
      activeDimensions.push(rule.id);
      totalHits += hits.length;
    }
  }

  const matchedGraphs = DOMAIN_OBJECT_GRAPHS.filter((g) => g.pattern.test(trimmed)).slice(0, 3);
  const tenantGaps = TENANT_GAP_SPECS.filter((t) => t.pattern.test(trimmed))
    .slice(0, 2)
    .map((t) => ({ id: t.id, label: t.label, missingDetails: t.missingDetails }));

  // Surface tenant gaps automatically when user asks a troubleshooting/config/design/clinical/financial question
  if (
    tenantGaps.length > 0 &&
    !activeDimensions.includes('tenant_gap_detection') &&
    (activeDimensions.includes('root_cause_analysis') ||
      activeDimensions.includes('implementation_sequence') ||
      activeDimensions.includes('dependency_reasoning') ||
      activeDimensions.includes('architectural_constraints') ||
      tenantGaps.some((g) => g.id === 'clinical_patient' || g.id === 'finance_jurisdiction'))
  ) {
    activeDimensions.push('tenant_gap_detection');
  }

  const isReasoningHeavy =
    activeDimensions.length >= 2 ||
    activeDimensions.includes('root_cause_analysis') ||
    activeDimensions.includes('dependency_reasoning') ||
    activeDimensions.includes('architectural_constraints') ||
    (Boolean(options?.hasDocuments) && activeDimensions.length >= 1) ||
    (matchedGraphs.length >= 2 && activeDimensions.length >= 1);

  const confidence =
    totalHits === 0 && matchedGraphs.length === 0 && tenantGaps.length === 0
      ? 0
      : Math.min(0.99, Math.round((0.5 + totalHits * 0.08 + matchedGraphs.length * 0.06 + tenantGaps.length * 0.04) * 100) / 100);

  if (activeDimensions.length === 0 && matchedGraphs.length === 0 && tenantGaps.length === 0) {
    return {
      activeDimensions: [],
      matchedSignals,
      matchedGraphs: [],
      tenantGaps: [],
      isReasoningHeavy: false,
      confidence: 0,
      directive: null,
    };
  }

  const lines: string[] = ['### SYSTEMS REASONING PROTOCOL'];

  if (activeDimensions.includes('object_relationships')) {
    lines.push(
      '- **Object Relationships**: Explicitly map source/target objects, keys, ownership, and cardinality (1:1 / 1:N / N:M). Keep vendor object names strictly isolated.'
    );
  }
  if (activeDimensions.includes('dependency_reasoning')) {
    lines.push(
      '- **Dependency & Blast Radius**: Trace upstream prerequisites → target change → downstream consumers/reports/integrations/jobs; flag coupling, ordering rules, and circular dependencies.'
    );
  }
  if (activeDimensions.includes('root_cause_analysis')) {
    lines.push(
      '- **Root-Cause Elimination (No Guessing)**: Separate observed symptom from causal mechanism. Rank falsifiable hypotheses, state the discriminating diagnostic check for each, and avoid shotgun fixes until evidence confirms the cause.'
    );
  }
  if (activeDimensions.includes('architectural_constraints')) {
    lines.push(
      '- **Architectural Constraints**: Verify hard limits before proposing a design — governor/rate limits, RBAC/SoD, consistency, latency/throughput, idempotency, Clean Core/upgrade safety, compliance (SOX/GDPR/HIPAA/SOC2), and rollback feasibility.'
    );
  }
  if (activeDimensions.includes('implementation_sequence')) {
    lines.push(
      '- **Actionable Implementation Sequence**: Produce dependency-ordered phases (`Phase 1 → Phase N`) with prerequisite gate, exact action, validation check, and rollback trigger for each step.'
    );
  }
  if (activeDimensions.includes('tenant_gap_detection') && tenantGaps.length > 0) {
    const gapItems = tenantGaps.flatMap((g) => g.missingDetails.slice(0, 3));
    lines.push(
      `- **Missing Tenant/Environment Info**: Never fabricate org-specific config. Explicitly list unknowns that affect the exact answer: ${gapItems.join('; ')}.`
    );
  }

  if (matchedGraphs.length > 0) {
    lines.push('- **Verified Reference Object Chains**:');
    for (const graph of matchedGraphs) {
      const chain = graph.edges
        .slice(0, 4)
        .map((e) => `${e.from} (${e.cardinality})→ ${e.to}`)
        .join(' | ');
      lines.push(`  - *${graph.label}*: ${chain}`);
      if (
        activeDimensions.includes('object_relationships') ||
        activeDimensions.includes('architectural_constraints') ||
        activeDimensions.includes('root_cause_analysis')
      ) {
        lines.push(`    - Constraint: ${graph.keyConstraints[0]}`);
      }
    }
  }

  return {
    activeDimensions,
    matchedSignals,
    matchedGraphs,
    tenantGaps,
    isReasoningHeavy,
    confidence,
    directive: lines.join('\n'),
  };
}

/**
 * Bounded O(1) LRU cache for repeated/retried systems-reasoning analyses.
 */
export class ReasoningAnalysisCache {
  private readonly maxEntries: number;
  private readonly store = new Map<string, SystemsReasoningAnalysis>();
  public hits = 0;
  public misses = 0;

  constructor(maxEntries = 256) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  private buildKey(prompt: string, hasDocuments?: boolean, roleId?: string): string {
    return `${roleId ?? 'general'}|${hasDocuments ? '1' : '0'}|${prompt.trim().toLowerCase().slice(0, 512)}`;
  }

  analyze(
    prompt: string,
    options?: {
      hasDocuments?: boolean;
      roleId?: string;
      skipFastGreeting?: boolean;
    }
  ): SystemsReasoningAnalysis {
    const key = this.buildKey(prompt, options?.hasDocuments, options?.roleId);
    const existing = this.store.get(key);
    if (existing) {
      // Refresh recency
      this.store.delete(key);
      this.store.set(key, existing);
      this.hits += 1;
      return existing;
    }
    this.misses += 1;
    const computed = analyzeSystemsReasoning(prompt, options);
    this.store.set(key, computed);
    if (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    return computed;
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  get size(): number {
    return this.store.size;
  }
}

export const sharedSystemsReasoningCache = new ReasoningAnalysisCache(256);
