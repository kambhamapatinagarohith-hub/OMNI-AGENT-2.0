import {
  generateDocxBuffer,
  generatePptxBuffer,
  generateXlsxBuffer,
} from './officeGenerate.ts';
import type { KnowledgePlatform, RagRetrievedChunk } from './ragEngine.ts';

export type DeliverableTypeId =
  | 'fdd'
  | 'tdd'
  | 'brd'
  | 'config_guide'
  | 'troubleshooting_report'
  | 'test_scripts'
  | 'uat_doc'
  | 'excel_analysis'
  | 'powerpoint_deck'
  | 'process_diagram'
  | 'implementation_plan';

export type DeliverableOutputFormat = 'docx' | 'xlsx' | 'pptx' | 'md';

export interface DeliverableTemplateSpec {
  id: DeliverableTypeId;
  label: string;
  shortLabel: string;
  category: 'Design & Requirements' | 'Operations & Config' | 'Testing & QA' | 'Executive & Planning';
  defaultFormat: DeliverableOutputFormat;
  supportedFormats: DeliverableOutputFormat[];
  requiredSections: string[];
  description: string;
}

export const DELIVERABLE_TEMPLATES: DeliverableTemplateSpec[] = [
  {
    id: 'fdd',
    label: 'Functional Design Document (FDD)',
    shortLabel: 'FDD',
    category: 'Design & Requirements',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'md'],
    requiredSections: ['Executive Summary', 'Business Objectives', 'Current vs. Future State', 'Functional Requirements & Rules', 'Security & Approvals', 'Assumptions & Open Questions'],
    description: 'Detailed functional specification including business process steps, entry conditions, security groups, and acceptance criteria.',
  },
  {
    id: 'tdd',
    label: 'Technical Design Document (TDD)',
    shortLabel: 'TDD',
    category: 'Design & Requirements',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'md'],
    requiredSections: ['Architecture Overview', 'Source & Target Interfaces', 'Data Mapping & Transformations', 'Authentication & Encryption', 'Error Handling & Retry Strategy', 'Monitoring & Reconciliation'],
    description: '10-point technical integration and extension specification covering schemas, auth, error handling, and reconciliation.',
  },
  {
    id: 'brd',
    label: 'Business Requirement Document (BRD)',
    shortLabel: 'BRD',
    category: 'Design & Requirements',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'md'],
    requiredSections: ['Project Scope & Stakeholders', 'Current-State Pain Points', 'Business Requirements Matrix', 'Gap Analysis & Impact Assessment', 'Risk Register', 'Sign-Off & Governance'],
    description: 'Traceable business requirements, stakeholder scope, gap analysis, and impact assessment for enterprise initiatives.',
  },
  {
    id: 'config_guide',
    label: 'Configuration Guide / Workbook',
    shortLabel: 'Config Guide',
    category: 'Operations & Config',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'xlsx', 'md'],
    requiredSections: ['Prerequisites & Release Target', 'Security Permissions Required', 'Step-by-Step Configuration', 'Validation Checks', 'Migration & Rollback Notes'],
    description: 'Repeatable tenant configuration steps, prerequisites, security groups, and migration checklists.',
  },
  {
    id: 'troubleshooting_report',
    label: 'Troubleshooting & RCA Report',
    shortLabel: 'RCA Report',
    category: 'Operations & Config',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'md'],
    requiredSections: ['Incident Summary & SLA Impact', 'Evidence & Logs Reviewed', 'Failure Identification', 'Root-Cause Analysis', 'Corrective & Preventive Actions', 'Approval Gate for Remediation'],
    description: 'Structured incident postmortem and root-cause report separating verified log findings from hypotheses and approval-gated fixes.',
  },
  {
    id: 'test_scripts',
    label: 'Functional & Integration Test Scripts',
    shortLabel: 'Test Scripts',
    category: 'Testing & QA',
    defaultFormat: 'xlsx',
    supportedFormats: ['xlsx', 'docx', 'md'],
    requiredSections: ['Test Scope', 'Positive Scenarios', 'Negative & Boundary Cases', 'Security Role Checks', 'Sign-Off Columns'],
    description: 'Structured QA & regression test case matrix with test IDs, preconditions, inputs, expected outcomes, and execution status.',
  },
  {
    id: 'uat_doc',
    label: 'UAT Plan & Acceptance Document',
    shortLabel: 'UAT Doc',
    category: 'Testing & QA',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'xlsx', 'md'],
    requiredSections: ['UAT Entry & Exit Criteria', 'Participant Roles', 'End-to-End Business Scenarios', 'Defect Triage SLA', 'Business Sign-Off Table'],
    description: 'End-to-end User Acceptance Testing handbook covering entry/exit criteria, defect severity SLAs, and sign-off matrix.',
  },
  {
    id: 'excel_analysis',
    label: 'Excel Gap, Risk & Impact Workbook',
    shortLabel: 'Excel Analysis',
    category: 'Executive & Planning',
    defaultFormat: 'xlsx',
    supportedFormats: ['xlsx'],
    requiredSections: ['Executive Summary', 'Gap Matrix', 'Risk Register', 'Source Inventory'],
    description: 'Multi-sheet OpenXML Excel workbook (.xlsx) with structured Gap Matrix, Risk & Impact Register, and RAG source references.',
  },
  {
    id: 'powerpoint_deck',
    label: 'Executive PowerPoint Presentation',
    shortLabel: 'PowerPoint Deck',
    category: 'Executive & Planning',
    defaultFormat: 'pptx',
    supportedFormats: ['pptx'],
    requiredSections: ['Title & Context', 'Current vs Future State', 'Key Findings & Gaps', 'Architecture & Security', 'Roadmap & Decisions'],
    description: 'Clean executive-ready OpenXML PowerPoint deck (.pptx) for steering committees and phase-gate reviews.',
  },
  {
    id: 'process_diagram',
    label: 'Process Flow Diagram & Spec',
    shortLabel: 'Process Diagram',
    category: 'Design & Requirements',
    defaultFormat: 'md',
    supportedFormats: ['md', 'docx'],
    requiredSections: ['Process Overview', 'Mermaid Flowchart', 'Swimlane Responsibilities', 'Decision Gate & Approval Rules'],
    description: 'Visual process flow specification with Mermaid diagram syntax, interactive step nodes, and decision/approval gates.',
  },
  {
    id: 'implementation_plan',
    label: 'Implementation & Cutover Plan',
    shortLabel: 'Impl. Plan',
    category: 'Executive & Planning',
    defaultFormat: 'docx',
    supportedFormats: ['docx', 'xlsx', 'pptx', 'md'],
    requiredSections: ['Phased Milestones', 'Workstream Ownership', 'Cutover & Go-Live Checklist', 'Hypercare & Monitoring', 'Rollback Strategy'],
    description: 'Sequenced enterprise delivery plan covering Plan, Architect, Configure, Test, Deploy, Hypercare, and Rollback.',
  },
];

export interface DeliverableValidationReport {
  passed: boolean;
  checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  completenessPct: number;
  warnings: string[];
}

export interface GeneratedDeliverableRecord {
  id: string;
  typeId: DeliverableTypeId;
  typeLabel: string;
  title: string;
  platform: KnowledgePlatform;
  module: string;
  businessProcess: string;
  format: DeliverableOutputFormat;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  createdBy: string;
  generatedWithAi: boolean;
  sourceReferences: string[];
  validation: DeliverableValidationReport;
  markdownPreview: string;
  diagramSteps?: Array<{ id: string; label: string; owner: string; gate?: boolean }>;
  downloadUrl: string;
}

export function getDeliverableTemplate(typeId: string): DeliverableTemplateSpec | undefined {
  return DELIVERABLE_TEMPLATES.find((t) => t.id === typeId);
}

function sanitizeFileSlug(input: string): string {
  return (input || 'deliverable')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'deliverable';
}

export function getMimeTypeForFormat(format: DeliverableOutputFormat): string {
  switch (format) {
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return 'text/markdown; charset=utf-8';
  }
}

export function validateDeliverableContent(params: {
  template: DeliverableTemplateSpec;
  markdown: string;
  format: DeliverableOutputFormat;
  buffer: Buffer;
  sourceCount: number;
}): DeliverableValidationReport {
  const checks: DeliverableValidationReport['checks'] = [];
  const warnings: string[] = [];
  const lower = params.markdown.toLowerCase();

  // 1. Binary format integrity (PKZIP signature for OpenXML files)
  const needsZip = params.format === 'docx' || params.format === 'xlsx' || params.format === 'pptx';
  const hasZipMagic =
    params.buffer.length > 64 &&
    params.buffer[0] === 0x50 &&
    params.buffer[1] === 0x4b &&
    params.buffer[2] === 0x03 &&
    params.buffer[3] === 0x04;
  checks.push({
    id: 'binary_integrity',
    label: 'File format & package integrity',
    passed: needsZip ? hasZipMagic : params.buffer.length > 120,
    detail: needsZip
      ? hasZipMagic
        ? `Valid OpenXML .${params.format} archive (${params.buffer.length.toLocaleString()} bytes).`
        : `Invalid ZIP/OpenXML header for .${params.format}.`
      : `Valid UTF-8 Markdown document (${params.buffer.length.toLocaleString()} bytes).`,
  });

  // 2. Section coverage
  const matchedSections = params.template.requiredSections.filter((sec) => {
    const keyWord = sec.toLowerCase().split(/[\s&/]+/).find((w) => w.length >= 4) ?? sec.toLowerCase();
    return lower.includes(keyWord);
  });
  const sectionRatio =
    params.template.requiredSections.length > 0
      ? matchedSections.length / params.template.requiredSections.length
      : 1;
  checks.push({
    id: 'section_coverage',
    label: 'Required section completeness',
    passed: sectionRatio >= 0.75,
    detail: `${matchedSections.length}/${params.template.requiredSections.length} template sections present.`,
  });

  // 3. Evidence & assumptions distinction
  const hasEvidenceMarker = /\b(verified|documented|assumption|recommendation|missing information|requires? validation)\b/i.test(
    params.markdown
  );
  checks.push({
    id: 'evidence_labeling',
    label: 'Fact vs. assumption distinction',
    passed: hasEvidenceMarker,
    detail: hasEvidenceMarker
      ? 'Document separates documented facts, assumptions, and recommendations.'
      : 'Missing explicit evidence/assumption distinction labels.',
  });

  // 4. Balanced code fences
  const fenceCount = (params.markdown.match(/```/g) ?? []).length;
  checks.push({
    id: 'markdown_syntax',
    label: 'Formatting & fence balance',
    passed: fenceCount % 2 === 0,
    detail: fenceCount % 2 === 0 ? 'All code/diagram fences balanced.' : 'Unbalanced code fence detected.',
  });

  if (params.sourceCount === 0) {
    warnings.push('No workspace knowledge documents matched this topic; verify tenant-specific details before sign-off.');
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const completenessPct = Math.round((sectionRatio * 0.6 + (passedCount / checks.length) * 0.4) * 100);

  return {
    passed: checks.every((c) => c.passed),
    checks,
    completenessPct,
    warnings,
  };
}

function parseMarkdownIntoSections(markdown: string): Array<{
  heading: string;
  paragraphs: string[];
  bullets: string[];
}> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: Array<{ heading: string; paragraphs: string[]; bullets: string[] }> = [];
  let current = { heading: 'Overview', paragraphs: [] as string[], bullets: [] as string[] };

  for (const line of lines) {
    const h = line.match(/^#{1,3}\s+(.+)$/);
    if (h) {
      if (current.paragraphs.length > 0 || current.bullets.length > 0) {
        sections.push(current);
      }
      current = { heading: h[1].trim(), paragraphs: [], bullets: [] };
      continue;
    }
    const bullet = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
    if (bullet) {
      current.bullets.push(bullet[1].replace(/\*\*/g, '').trim());
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('```') || /^\|[\s:-]+\|$/.test(trimmed)) continue;
    current.paragraphs.push(trimmed.replace(/\*\*/g, ''));
  }
  if (current.paragraphs.length > 0 || current.bullets.length > 0) {
    sections.push(current);
  }
  return sections.length > 0
    ? sections
    : [{ heading: 'Summary', paragraphs: [markdown.slice(0, 2000)], bullets: [] }];
}

export function buildStructuredDeliverable(params: {
  id: string;
  typeId: DeliverableTypeId;
  title: string;
  platform: KnowledgePlatform;
  module: string;
  businessProcess: string;
  scenarioContext: string;
  format?: DeliverableOutputFormat;
  ragChunks?: RagRetrievedChunk[];
  aiMarkdownOverride?: string;
  actor: string;
  nowIso?: string;
}): {
  record: GeneratedDeliverableRecord;
  buffer: Buffer;
} {
  const template = getDeliverableTemplate(params.typeId) ?? DELIVERABLE_TEMPLATES[0];
  const format: DeliverableOutputFormat =
    params.format && template.supportedFormats.includes(params.format)
      ? params.format
      : template.defaultFormat;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const dateLabel = nowIso.slice(0, 10);
  const platformLabel = params.platform.toUpperCase();
  const title = params.title.trim().slice(0, 140) || `${platformLabel} ${template.shortLabel}`;
  const mod = params.module.trim() || 'Core';
  const bp = params.businessProcess.trim() || 'End-to-End Business Process';
  const ctx = params.scenarioContext.trim() || `Enterprise ${platformLabel} (${mod}) deliverable covering ${bp}.`;
  const chunks = params.ragChunks ?? [];
  const sourceRefs = chunks.map((c) => `[${c.referenceCode}] ${c.documentTitle} (${c.versionLabel})`);

  const diagramSteps: Array<{ id: string; label: string; owner: string; gate?: boolean }> = [
    { id: 'S1', label: 'Intake & Objective Validation', owner: 'Central Orchestrator' },
    { id: 'S2', label: `Retrieve ${platformLabel} Knowledge & Logs`, owner: 'RAG Engine' },
    { id: 'S3', label: `${mod} Analysis & Gap Check`, owner: 'Domain Specialist' },
    { id: 'S4', label: 'Draft & Validate Configuration / Fix', owner: 'Technical Lead' },
    { id: 'S5', label: 'Human Approval & Security Gate', owner: 'Change Advisory / Admin', gate: true },
    { id: 'S6', label: 'Execute, Reconcile & Audit', owner: 'Workflow Operator' },
  ];

  let markdown = (params.aiMarkdownOverride || '').trim();
  const generatedWithAi = Boolean(markdown);

  if (!markdown) {
    const documentedFactsBlock =
      chunks.length > 0
        ? chunks
            .map(
              (c) =>
                `- **[${c.referenceCode}] ${c.documentTitle}** (${c.versionLabel}${c.status === 'outdated' ? ' · OUTDATED' : ''}): ${c.excerpt.slice(0, 220)}`
            )
            .join('\n')
        : '- *No matching internal knowledge base documents were retrieved.* All items below should be treated as **General Recommendations** and **Assumptions** until tenant-specific documentation is uploaded.';

    const sectionBlocks = template.requiredSections.map((sec, idx) => {
      if (sec.toLowerCase().includes('mermaid') || sec.toLowerCase().includes('flowchart')) {
        return `## ${idx + 1}. ${sec}\n\n\`\`\`mermaid\nflowchart LR\n  S1[Intake & Scope] --> S2[Retrieve Knowledge]\n  S2 --> S3[${mod} Analysis]\n  S3 --> S4[Draft & Validate]\n  S4 --> S5{Approval Gate}\n  S5 -->|Approved| S6[Execute & Audit]\n  S5 -->|Rejected| S4\n\`\`\``;
      }
      if (sec.toLowerCase().includes('evidence') || sec.toLowerCase().includes('source')) {
        return `## ${idx + 1}. ${sec}\n\n**Documented Facts (Verified Workspace Sources):**\n${documentedFactsBlock}`;
      }
      if (sec.toLowerCase().includes('approval') || sec.toLowerCase().includes('sign-off') || sec.toLowerCase().includes('governance')) {
        return `## ${idx + 1}. ${sec}\n\n| Role | Responsibility | Status | Sign-Off Date |\n| --- | --- | --- | --- |\n| Business Process Owner | Scope & acceptance sign-off | Pending Review | TBD |\n| ${platformLabel} Architect | Platform boundary & design approval | Pending Review | TBD |\n| Security Administrator | RBAC, OAuth 2.0 & PII control check | Pending Review | TBD |\n\n> **Important:** Do not execute production configuration changes, relaunches, or irreversible record updates without explicit logged authorization.`;
      }
      if (sec.toLowerCase().includes('assumption') || sec.toLowerCase().includes('risk')) {
        return `## ${idx + 1}. ${sec}\n\n- **Assumption:** Target ${platformLabel} (${mod}) sandbox and security policies mirror documented standards.\n- **General Recommendation:** Execute full regression and reconciliation checks in non-production prior to cutover.\n- **Missing Information / Validation Required:** Confirm live tenant IDs, record volumes, SLA owner contacts, and exception notification mailboxes.`;
      }
      if (sec.toLowerCase().includes('scenario') || sec.toLowerCase().includes('case') || sec.toLowerCase().includes('positive') || sec.toLowerCase().includes('negative')) {
        return `## ${idx + 1}. ${sec}\n\n| Test ID | Scenario | Security Role | Expected Result | Status |\n| --- | --- | --- | --- | --- |\n| TC-${idx + 1}01 | Standard ${bp} happy path in ${mod} | Functional Operator | Completes without errors; audit trail recorded | Not Run |\n| TC-${idx + 1}02 | Missing mandatory field / invalid effective date | Functional Operator | Validation blocks commit with clear message | Not Run |\n| TC-${idx + 1}03 | Unauthorized role attempts restricted action | Read-Only Viewer | Access denied (RBAC enforced) | Not Run |`;
      }
      return `## ${idx + 1}. ${sec}\n\n- **Scope Focus:** ${bp} on **${platformLabel} · ${mod}**.\n- **Context:** ${ctx}\n- **General Recommendation:** Maintain strict ${platformLabel} platform terminology and isolated credentials; verify all field mappings against authoritative tenant metadata.\n- **Verification Point:** Confirm unit/regression evidence and peer review before promoting to the next stage.`;
    });

    markdown = [
      `# ${title}`,
      '',
      `| Attribute | Value |`,
      `| --- | --- |`,
      `| Deliverable Type | ${template.label} |`,
      `| Platform / Module | ${platformLabel} · ${mod} |`,
      `| Business Process | ${bp} |`,
      `| Document Version | v1.0 (Draft — Requires Validation) |`,
      `| Prepared By | ${params.actor} via OMNI AGENT 2.0 |`,
      `| Generated Date | ${dateLabel} |`,
      `| Grounded Sources | ${chunks.length} knowledge base reference(s) |`,
      '',
      '## Scenario Brief',
      ctx,
      '',
      '## Verified Knowledge Sources Referenced',
      documentedFactsBlock,
      '',
      ...sectionBlocks.flatMap((b) => [b, '']),
    ].join('\n');
  }

  let buffer: Buffer;
  if (format === 'docx') {
    buffer = generateDocxBuffer({
      title,
      subtitle: `${template.label} · ${platformLabel} (${mod}) · ${bp} · ${dateLabel}`,
      sections: parseMarkdownIntoSections(markdown),
    });
  } else if (format === 'xlsx') {
    const isTestWorkbook = params.typeId === 'test_scripts' || params.typeId === 'uat_doc';
    buffer = generateXlsxBuffer({
      title,
      sheets: isTestWorkbook
        ? [
            {
              name: 'Summary',
              headers: ['Attribute', 'Value'],
              rows: [
                ['Deliverable', template.label],
                ['Title', title],
                ['Platform', platformLabel],
                ['Module', mod],
                ['Business Process', bp],
                ['Generated Date', dateLabel],
                ['Prepared By', params.actor],
                ['Knowledge Sources Cited', chunks.length],
              ],
            },
            {
              name: 'Test Cases',
              headers: ['Test ID', 'Type', 'Module', 'Security Role', 'Scenario / Steps', 'Expected Result', 'Evidence Label', 'Status'],
              rows: [
                ['TC-001', 'Positive', mod, 'Operator', `Execute standard ${bp} transaction`, 'Transaction completes and writes audit log', 'General Recommendation', 'Not Run'],
                ['TC-002', 'Positive', mod, 'Approver', `Approve gated ${bp} checkpoint`, 'Workflow advances and records actor timestamp', 'General Recommendation', 'Not Run'],
                ['TC-003', 'Negative', mod, 'Operator', 'Submit payload missing required key/date', 'Validation rejects cleanly with actionable error', 'General Recommendation', 'Not Run'],
                ['TC-004', 'Security', mod, 'Viewer', 'Attempt restricted update or deletion', 'Blocked with HTTP 403 / RBAC denial', 'Verified Control', 'Not Run'],
                ['TC-005', 'Reconciliation', mod, 'Architect', 'Compare source vs target control totals', 'Zero unexplained variance across records', 'General Recommendation', 'Not Run'],
              ],
            },
            {
              name: 'Source Inventory',
              headers: ['Reference Code', 'Document Title', 'Version', 'Status', 'Relevance'],
              rows:
                chunks.length > 0
                  ? chunks.map((c) => [c.referenceCode, c.documentTitle, c.versionLabel, c.status, `${Math.round(c.combinedScore * 100)}%`])
                  : [['N/A', 'No internal sources matched — general template used', '—', 'assumption', '0%']],
            },
          ]
        : [
            {
              name: 'Executive Summary',
              headers: ['Attribute', 'Value'],
              rows: [
                ['Deliverable', template.label],
                ['Title', title],
                ['Platform', platformLabel],
                ['Module', mod],
                ['Business Process', bp],
                ['Scenario Context', ctx.slice(0, 300)],
                ['Generated Date', dateLabel],
                ['Knowledge Sources Cited', chunks.length],
              ],
            },
            {
              name: 'Gap Matrix',
              headers: ['Gap ID', 'Area', 'Current State', 'Future State', 'Gap Classification', 'Priority', 'Evidence Type'],
              rows: [
                ['GAP-01', `${mod} Process`, 'Manual tracking / inconsistent validation', `Standardized ${bp} workflow`, 'Process', 'High', 'Assumption — validate'],
                ['GAP-02', 'Authentication', 'Review legacy credentials if any', 'OAuth 2.0 / least-privilege role accounts', 'Security', 'High', chunks.length > 0 ? 'Documented Standard' : 'Recommendation'],
                ['GAP-03', 'Error Handling', 'Reactive failure checks', 'Automated retries, alerts & reconciliation', 'Integration', 'Medium', 'Recommendation'],
                ['GAP-04', 'Governance', 'Ad-hoc approvals', 'Logged human approval checkpoints', 'Compliance', 'High', 'Recommendation'],
              ],
            },
            {
              name: 'Risk Register',
              headers: ['Risk ID', 'Description', 'Likelihood', 'Impact', 'Mitigation', 'Owner'],
              rows: [
                ['RSK-01', 'Incomplete tenant-specific rules or outdated runbooks', 'Medium', 'High', 'Upload verified current-release docs and deprecate legacy guides', 'Module Owner'],
                ['RSK-02', 'Cross-platform terminology or mapping mismatch', 'Medium', 'Medium', 'Maintain isolated field mapping sheet per vendor', 'Integration Architect'],
                ['RSK-03', 'Unauthorized production execution', 'Low', 'Critical', 'Enforce RBAC + approval gate before production writes', 'Security Admin'],
              ],
            },
            {
              name: 'Source Inventory',
              headers: ['Reference Code', 'Document Title', 'Platform', 'Module', 'Version', 'Status'],
              rows:
                chunks.length > 0
                  ? chunks.map((c) => [c.referenceCode, c.documentTitle, c.platform.toUpperCase(), c.module, c.versionLabel, c.status])
                  : [['N/A', 'No matching knowledge documents — verify manually', platformLabel, mod, '—', 'assumption']],
            },
          ],
    });
  } else if (format === 'pptx') {
    const sections = parseMarkdownIntoSections(markdown).slice(0, 8);
    buffer = generatePptxBuffer({
      deckTitle: title,
      slides: [
        {
          title,
          bullets: [
            `${template.label}`,
            `Platform: ${platformLabel} · Module: ${mod}`,
            `Business Process: ${bp}`,
            `Prepared by ${params.actor} · ${dateLabel}`,
            `Grounded in ${chunks.length} verified knowledge source(s)`,
          ],
        },
        ...sections.map((s) => ({
          title: s.heading.slice(0, 72),
          bullets: [
            ...s.bullets,
            ...s.paragraphs.map((p) => p.slice(0, 140)),
          ].slice(0, 6),
        })),
      ],
    });
  } else {
    buffer = Buffer.from(markdown, 'utf8');
  }

  const validation = validateDeliverableContent({
    template,
    markdown,
    format,
    buffer,
    sourceCount: chunks.length,
  });

  const fileName = `${sanitizeFileSlug(title)}-${template.id}.${format}`;

  const record: GeneratedDeliverableRecord = {
    id: params.id,
    typeId: template.id,
    typeLabel: template.label,
    title,
    platform: params.platform,
    module: mod,
    businessProcess: bp,
    format,
    fileName,
    mimeType: getMimeTypeForFormat(format),
    sizeBytes: buffer.length,
    createdAt: nowIso,
    createdBy: params.actor,
    generatedWithAi,
    sourceReferences: sourceRefs,
    validation,
    markdownPreview: markdown,
    diagramSteps: params.typeId === 'process_diagram' ? diagramSteps : undefined,
    downloadUrl: `/api/deliverables/${params.id}/download`,
  };

  return { record, buffer };
}
