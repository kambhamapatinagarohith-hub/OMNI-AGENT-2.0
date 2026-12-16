import type { KnowledgePlatform } from './ragEngine.ts';
import {
  classifyExecutionLevel,
  type ExecutionLevelCategory,
  type ExecutionLevelNumber,
  type SkippedNodeNotice,
} from './orchestrationEngine.ts';

export type EnterpriseSpecialistId =
  | 'workday_hcm'
  | 'workday_recruiting'
  | 'workday_compensation'
  | 'workday_integrations'
  | 'workday_reporting'
  | 'sap_agent'
  | 'oracle_fusion_agent'
  | 'dynamics_365_agent'
  | 'salesforce_agent'
  | 'servicenow_agent'
  | 'coding_agent'
  | 'ai_ml_research_agent'
  | 'data_analytics_agent'
  | 'technical_troubleshooting_agent'
  | 'documentation_report_agent'
  | 'general_knowledge_agent';

export interface EnterpriseSpecialistSpec {
  id: EnterpriseSpecialistId;
  name: string;
  shortName: string;
  platform: KnowledgePlatform;
  domainGroup: 'Workday Suite' | 'ERP & CRM Suites' | 'Cross-Platform Intelligence';
  mission: string;
  keyModules: string[];
  isolationRule: string;
  allowedTools: string[];
  /** Keywords & weighted regex signals used by the Central Orchestrator */
  signals: Array<{ pattern: RegExp; weight: number }>;
}

export interface AgentRoutingDecision {
  primaryAgent: EnterpriseSpecialistSpec;
  collaboratingAgents: EnterpriseSpecialistSpec[];
  confidence: number;
  isCrossPlatform: boolean;
  detectedPlatforms: KnowledgePlatform[];
  rationale: string;
  orchestratorDirective: string;
  platformIsolationWarning: string | null;
  executionLevel?: ExecutionLevelNumber;
  executionCategory?: ExecutionLevelCategory;
  executionCategoryLabel?: string;
  skippedCollaborators?: SkippedNodeNotice[];
}

export interface EnterpriseWorkflowPlaybook {
  id: string;
  title: string;
  category: 'Workday RCA' | 'Business Analysis' | 'Cross-Platform' | 'Testing & UAT';
  platform: KnowledgePlatform;
  primaryAgentId: EnterpriseSpecialistId;
  requiresApprovalGate: boolean;
  estimatedSteps: number;
  summary: string;
  stepsPreview: string[];
  objectivePrompt: string;
}

export const ENTERPRISE_SPECIALIST_AGENTS: EnterpriseSpecialistSpec[] = [
  {
    id: 'workday_hcm',
    name: 'Workday HCM Agent',
    shortName: 'Workday HCM',
    platform: 'workday',
    domainGroup: 'Workday Suite',
    mission: 'Core HCM, Supervisory Organizations, Staffing Models, Business Process Framework, Security Administration, Benefits, Time Tracking, Absence, and Talent.',
    keyModules: ['Core HCM', 'Supervisory Orgs', 'Business Processes', 'Domain & BP Security', 'Benefits', 'Absence & Time Tracking'],
    isolationRule: 'Use strictly Workday object names (Supervisory Org, Worker, Position Management, Job Management, Domain Security Policy, Condition Rules). Never substitute SAP Infotypes or Oracle HDL terms.',
    allowedTools: ['knowledge_search', 'read_notes', 'get_current_datetime', 'analyze_workday_schedule'],
    signals: [
      { pattern: /\b(workday\s*hcm|core\s*hcm|supervisory\s*org|staffing\s*model|position\s*management|job\s*management|hire\s*to\s*retire)\b/i, weight: 5 },
      { pattern: /\b(business\s*process\s*(?:framework|config|step|condition)|bp\s*security|domain\s*security\s*policy|security\s*group|rbps)\b/i, weight: 4 },
      { pattern: /\b(workday).*(absence|time\s*tracking|benefits|talent|performance|onboarding|termination|contingent\s*worker|org\s*chart)\b/i, weight: 4.5 },
      { pattern: /\bworkday\b/i, weight: 2 },
    ],
  },
  {
    id: 'workday_recruiting',
    name: 'Workday Recruiting Agent',
    shortName: 'Workday Recruiting',
    platform: 'workday',
    domainGroup: 'Workday Suite',
    mission: 'Job Requisitions, Candidate Pipelines, Evergreen Reqs, Offer BP, Interview Scheduling, Career Sites, Prospect Pools, and Recruiting Agency Security.',
    keyModules: ['Job Requisitions', 'Candidate Stages', 'Offer & Ready for Hire', 'Evergreen Requisitions', 'Referral & Agency Portal'],
    isolationRule: 'Keep Workday Recruiting BP stages distinct from Oracle Recruiting Cloud (ORC) CSP phases and SuccessFactors RCM templates.',
    allowedTools: ['knowledge_search', 'read_notes', 'get_current_datetime'],
    signals: [
      { pattern: /\b(workday\s*recruiting|job\s*requisition|evergreen\s*req|ready\s*for\s*hire|candidate\s*pool|recruit\s*to\s*hire)\b/i, weight: 6 },
      { pattern: /\b(workday).*(recruiting|offer\s*letter|candidate|applicant|interview\s*stage|career\s*site|background\s*check)\b/i, weight: 5 },
    ],
  },
  {
    id: 'workday_compensation',
    name: 'Workday Compensation Agent',
    shortName: 'Workday Comp',
    platform: 'workday',
    domainGroup: 'Workday Suite',
    mission: 'Compensation Grades, Grade Profiles, Packages, Eligibility Rules, Merit/Bonus/Stock Cycles, Advanced Compensation, and Payroll Alignment.',
    keyModules: ['Comp Grades & Profiles', 'Eligibility Rules', 'Salary/Allowance/Bonus Plans', 'Merit Cycles', 'Total Rewards', 'Payroll Interface'],
    isolationRule: 'Use strictly Workday compensation objects (Grade, Grade Profile, Package, Basis, One-Time Payment, Merit Plan). Do not mix SAP PA0008 Wage Types unless explicitly comparing.',
    allowedTools: ['knowledge_search', 'calculate', 'read_notes', 'create_excel_report'],
    signals: [
      { pattern: /\b(workday\s*comp(?:ensation)?|advanced\s*compensation|comp(?:ensation)?\s*grade(?:\s*profile)?|merit\s*cycle|total\s*rewards|eligibility\s*rule)\b/i, weight: 6 },
      { pattern: /\b(workday).*(compensation|salary|bonus|stock|equity|allowance|one[- ]time\s*payment|payroll|compa[- ]?ratio)\b/i, weight: 5 },
    ],
  },
  {
    id: 'workday_integrations',
    name: 'Workday Integrations Agent',
    shortName: 'Workday Integrations',
    platform: 'workday',
    domainGroup: 'Workday Suite',
    mission: 'EIB, Core Connectors, PECI/PICOF, Document Transformation (XSLT), Workday Studio, Workday Extend, Orchestrate, RaaS, ISU/ISSG, and API failure diagnostics.',
    keyModules: ['EIB', 'Core Connectors', 'PECI / PICOF', 'Workday Studio', 'XSLT / DT', 'Workday Extend & Orchestrate', 'ISU / ISSG'],
    isolationRule: 'Strictly use Workday integration constructs (EIB, CCW, PECI, PICOF, DT, Studio, RaaS, ISU, ISSG, WWS SOAP/REST). Do not mix in OIC adapters or SAP CPI iFlows except on the target side of a cross-platform spec.',
    allowedTools: ['knowledge_search', 'read_notes', 'get_current_datetime', 'create_word_doc'],
    signals: [
      { pattern: /\b(eib|workday\s*studio|core\s*connector|peci|picof|document\s*transformation|workday\s*extend|workday\s*orchestrate|isu\b|issg\b|raas\b|wws\b)\b/i, weight: 6.5 },
      { pattern: /\b(workday).*(integration|xslt|soap|rest\s*api|webhook|sftp|xml|connector|failure|error|outbound|inbound)\b/i, weight: 5.5 },
    ],
  },
  {
    id: 'workday_reporting',
    name: 'Workday Reporting Agent',
    shortName: 'Workday Reporting',
    platform: 'workday',
    domainGroup: 'Workday Suite',
    mission: 'Custom Reports (Advanced, Matrix, Composite, nBox, Search), Calculated Fields (LRV, ESI, EMI, ARI, EEV, TF, T/F), Data Sources, Discovery Boards, and Prism Analytics.',
    keyModules: ['Report Writer', 'Calculated Fields', 'Data Sources & Filters', 'Composite Reports', 'Discovery Boards', 'Prism Analytics'],
    isolationRule: 'Use exact Workday report types and calculated field abbreviations (LRV, ESI, EMI, ARI, CF, Primary/Related BO, Data Source Filter). Keep separate from Oracle OTBI/BIP or SAP CDS views.',
    allowedTools: ['knowledge_search', 'calculate', 'create_excel_report', 'read_notes'],
    signals: [
      { pattern: /\b(calculated\s*field|prism\s*analytics|composite\s*report|matrix\s*report|discovery\s*board|report\s*writer|\blrv\b|\besi\b|\bemi\b|\bari\b)\b/i, weight: 6 },
      { pattern: /\b(workday).*(report|reporting|dashboard|data\s*source|business\s*object|analytics|rbo|pbo)\b/i, weight: 5 },
    ],
  },
  {
    id: 'sap_agent',
    name: 'SAP Agent',
    shortName: 'SAP Specialist',
    platform: 'sap',
    domainGroup: 'ERP & CRM Suites',
    mission: 'SAP S/4HANA, ECC, SuccessFactors, FICO, MM, SD, PP, Ariba, Concur, Fiori, SAP BTP (CAP/RAP), ABAP, IDocs, OData, and SAP Integration Suite.',
    keyModules: ['S/4HANA & ECC', 'SuccessFactors EC', 'FICO / MM / SD / PP', 'SAP BTP & Fiori', 'Integration Suite (CPI)', 'Ariba & Concur'],
    isolationRule: 'Use strictly SAP terminology (Company Code, Plant, T-Codes/Fiori Apps, CDS Views, OData, IDoc, BAPI, Infotypes, iFlows, Clean Core). Never mix Workday or Oracle table names into SAP config.',
    allowedTools: ['knowledge_search', 'calculate', 'read_notes', 'create_word_doc'],
    signals: [
      { pattern: /\b(sap\s*s\/4hana|s\/4hana|sap\s*ecc|successfactors|sap\s*fico|sap\s*mm|sap\s*sd|sap\s*pp|sap\s*btp|sap\s*fiori|sap\s*ariba|sap\s*concur|sap\s*cpi|sap\s*integration\s*suite)\b/i, weight: 6.5 },
      { pattern: /\b(\bsap\b|abap|idoc|bapi|iflow|t-?code|cds\s*view|employee\s*central)\b/i, weight: 4.5 },
    ],
  },
  {
    id: 'oracle_fusion_agent',
    name: 'Oracle Fusion Agent',
    shortName: 'Oracle Fusion',
    platform: 'oracle',
    domainGroup: 'ERP & CRM Suites',
    mission: 'Oracle Fusion Cloud ERP, HCM Cloud, Financials, SCM, Procurement, Recruiting Cloud (ORC), Payroll, HDL/HSDL, Fast Formulas, OTBI, BIP, and Oracle Integration Cloud (OIC).',
    keyModules: ['Fusion ERP / Financials', 'HCM Cloud', 'SCM & Procurement', 'Oracle Recruiting Cloud', 'HDL / HSDL', 'OTBI / BIP', 'OIC'],
    isolationRule: 'Use strictly Oracle Fusion Cloud terminology (Ledger, Business Unit, HDL, HSDL, Fast Formula, OTBI, BI Publisher, OIC, Security Console, Duty Roles). Keep separate from NetSuite and Workday.',
    allowedTools: ['knowledge_search', 'calculate', 'read_notes', 'create_word_doc'],
    signals: [
      { pattern: /\b(oracle\s*fusion|oracle\s*hcm|oracle\s*cloud\s*erp|oracle\s*financials|oracle\s*scm|oracle\s*recruiting|oracle\s*integration\s*cloud|\boic\b|otbi|fast\s*formula|\bhdl\b|\bhsdl\b|bip\s*report)\b/i, weight: 6.5 },
      { pattern: /\b(oracle\s*cx|oracle\s*payroll|oracle\s*analytics\s*cloud|netsuite)\b/i, weight: 4.5 },
    ],
  },
  {
    id: 'dynamics_365_agent',
    name: 'Microsoft Dynamics 365 Agent',
    shortName: 'Dynamics 365',
    platform: 'dynamics365',
    domainGroup: 'ERP & CRM Suites',
    mission: 'Dynamics 365 Finance, Supply Chain Management, Human Resources, Sales, Customer Service, Business Central, Dataverse, Power Apps, Power Automate, and Azure Integration Services.',
    keyModules: ['D365 Finance & SCM', 'D365 HR & Sales', 'Business Central', 'Dataverse', 'Power Automate / Apps', 'Azure Integration Services'],
    isolationRule: 'Use strictly Microsoft Dynamics 365 / Power Platform terminology (Legal Entity, Data Entity, X++, Dual-Write, Virtual Tables, Dataverse, Power Automate, Logic Apps, Service Bus).',
    allowedTools: ['knowledge_search', 'read_notes', 'create_word_doc'],
    signals: [
      { pattern: /\b(dynamics\s*365|\bd365\b|business\s*central|dual[- ]write|dataverse|power\s*automate|power\s*apps|azure\s*integration\s*services|azure\s*logic\s*apps)\b/i, weight: 6.5 },
      { pattern: /\b(x\+\+|d365\s*f&o|power\s*platform|sharepoint\s*connector)\b/i, weight: 4.5 },
    ],
  },
  {
    id: 'salesforce_agent',
    name: 'Salesforce Agent',
    shortName: 'Salesforce CRM',
    platform: 'salesforce',
    domainGroup: 'ERP & CRM Suites',
    mission: 'Sales Cloud, Service Cloud, Marketing Cloud, Experience Cloud, Data Cloud, Apex, SOQL/SOSL, Salesforce Flow, Lightning Web Components (LWC), and HubSpot CRM comparisons.',
    keyModules: ['Sales & Service Cloud', 'Data Cloud', 'Apex & Triggers', 'SOQL / SOSL', 'Salesforce Flow', 'LWC', 'Permission Sets'],
    isolationRule: 'Use strictly Salesforce CRM terminology (Standard/Custom Objects, Governor Limits, Flow, Apex, SOQL, LWC, Permission Sets, Sharing Rules, Bulk API 2.0, Platform Events).',
    allowedTools: ['knowledge_search', 'read_notes', 'create_word_doc'],
    signals: [
      { pattern: /\b(salesforce|sales\s*cloud|service\s*cloud|marketing\s*cloud|experience\s*cloud|data\s*cloud|lightning\s*web\s*component|\blwc\b|salesforce\s*flow|soql|sosl)\b/i, weight: 6.5 },
      { pattern: /\b(apex\s*(?:class|trigger|batch)|governor\s*limit|hubspot|crm\s*pipeline|lead\s*conversion)\b/i, weight: 4.5 },
    ],
  },
  {
    id: 'servicenow_agent',
    name: 'ServiceNow Agent',
    shortName: 'ServiceNow',
    platform: 'servicenow',
    domainGroup: 'ERP & CRM Suites',
    mission: 'ITSM, HRSD, CSM, ITOM, CMDB/CSDM, Flow Designer, IntegrationHub, Scoped Apps, ACLs, Business Rules, Script Includes, and Update Sets.',
    keyModules: ['ITSM & HRSD', 'CMDB / CSDM', 'Flow Designer', 'IntegrationHub', 'Scoped Apps', 'ACLs & Script Includes'],
    isolationRule: 'Use strictly ServiceNow terminology (Scoped App, Table/sys_id, ACL, Business Rule, Script Include, GlideRecord, Flow Designer, IntegrationHub Spoke, Import Set, Transform Map, CSDM).',
    allowedTools: ['knowledge_search', 'read_notes', 'create_word_doc'],
    signals: [
      { pattern: /\b(servicenow|integrationhub|flow\s*designer|gliderecord|glideajax|script\s*include|update\s*set|scoped\s*app|\bhrsd\b|\bcsdm\b|\bcmdb\b)\b/i, weight: 6.5 },
      { pattern: /\b(\bitsm\b|snow\s*(?:ticket|spoke|incident|hr)|transform\s*map|import\s*set|lifecycle\s*event)\b/i, weight: 4.5 },
    ],
  },
  {
    id: 'coding_agent',
    name: 'Coding & Software Engineering Agent',
    shortName: 'Coding & Eng',
    platform: 'general',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'Software engineering, TypeScript/JavaScript/Python/Java/Go/SQL implementation, unit tests, refactoring, algorithm design, API handlers, and code debugging.',
    keyModules: ['TypeScript & Node.js', 'Python & Backend APIs', 'Frontend & React', 'SQL & Schemas', 'Unit Testing & Refactoring', 'Code Debugging'],
    isolationRule: 'Produce clean, verifiable, idiomatic code matching the requested language and runtime. Explain bugs concisely without substituting unrelated enterprise ERP abstractions.',
    allowedTools: ['knowledge_search', 'calculate', 'math_solve', 'read_notes', 'get_current_datetime', 'create_markdown_summary'],
    signals: [
      { pattern: /\b(typescript|javascript|python|golang|rust\b|java\b|c\+\+|react|next\.?js|express|node\.?js|fastapi|django|flask|pytest|vitest|jest|unit\s*test|refactor|code\s*review|write\s+(?:a\s+)?(?:function|script|class|module|api|endpoint|test)|implement\s+(?:a\s+)?(?:function|algorithm|sort|parser|middleware|hook)|syntax\s*error|typeerror|referenceerror)\b/i, weight: 6 },
      { pattern: /\b(coding|programming|algorithm|data\s*structure|regex|async\/await|promise|graphql|rest\s*endpoint|dockerfile|kubernetes\s*manifest|ci\/cd|git\s*(?:merge|rebase|diff)|debug\s+(?:this|my)\s+(?:code|function|script)|software\s+engineering)\b/i, weight: 4.5 },
      { pattern: /```|\b(?:function\s+\w+|const\s+\w+\s*=|def\s+\w+\(|async\s+def\s+|import\s+.+\s+from\s+|interface\s+\w+\s*\{)/, weight: 4 },
    ],
  },
  {
    id: 'ai_ml_research_agent',
    name: 'AI/ML Research Agent',
    shortName: 'AI/ML Research',
    platform: 'ai_automation',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'RAG architectures, embeddings, multi-agent orchestration, LLM evaluation, fine-tuning vs prompting, vector indexing, AI security/governance, and ML systems research.',
    keyModules: ['RAG & Embeddings', 'Multi-Agent Systems', 'AI Evaluation', 'LLM Governance', 'Prompt Engineering', 'ML Pipelines'],
    isolationRule: 'Distinguish empirically verified benchmark capabilities from architectural recommendations and clearly note model/API constraints.',
    allowedTools: ['knowledge_search', 'calculate', 'math_solve', 'read_notes'],
    signals: [
      { pattern: /\b(\brag\b|retrieval[- ]augmented|embedding|vector\s*(?:database|search|index)|multi[- ]agent|agentic|llm\s*eval|hallucination|prompt\s*injection|fine[- ]?tun|mcp\b)\b/i, weight: 6 },
      { pattern: /\b(machine\s*learning|deep\s*learning|neural\s*network|transformer|ai\s*governance|gemini|benchmark|cosine\s*similarity)\b/i, weight: 4 },
    ],
  },
  {
    id: 'data_analytics_agent',
    name: 'Data Analytics & BI Agent',
    shortName: 'Data Analytics',
    platform: 'general',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'Data analytics, SQL aggregations & window functions, KPI metric definitions, cohort/funnel/retention modeling, statistical variance, forecasting, and BI reporting.',
    keyModules: ['SQL & Window Functions', 'KPI & Metric Design', 'Cohort & Funnel Analysis', 'Statistical Forecasting', 'Variance & Trends', 'BI Dashboards'],
    isolationRule: 'Ground every metric, formula, and trend strictly in observed figures or explicit assumptions. State exact numerator/denominator definitions and never fabricate numbers.',
    allowedTools: ['knowledge_search', 'calculate', 'math_solve', 'read_notes', 'get_current_datetime', 'create_excel_report'],
    signals: [
      { pattern: /\b(data\s*analytics|business\s*intelligence|\bbi\s*(?:dashboard|report|metric)|kpi\s*(?:metric|tree|definition)|cohort\s*analysis|funnel\s*analysis|churn\s*rate|retention\s*rate|regression\s*analysis|p[- ]?value|standard\s*deviation|percentile|moving\s*average|time[- ]series\s*forecast|variance\s*analysis)\b/i, weight: 6 },
      { pattern: /\b(sql\s*(?:query|queries|join|window\s*function|group\s*by|cte|aggregation)|pandas|numpy|dataframe|pivot\s*table|tableau|power\s*bi|looker|bigquery|snowflake|dbt\b|csv\s*(?:analysis|metrics)|dataset\s*(?:trend|summary|anomal))\b/i, weight: 5 },
    ],
  },
  {
    id: 'technical_troubleshooting_agent',
    name: 'Technical Troubleshooting Agent',
    shortName: 'Troubleshooting',
    platform: 'integration',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'Root-cause analysis (RCA), log forensics, HTTP/SOAP/OAuth/SAML/SFTP failure resolution, performance bottleneck debugging, API/infra errors, and remediation checklists.',
    keyModules: ['Log Forensics', 'Root-Cause Analysis', 'API / Auth Debugging', 'Middleware & iPaaS', 'Error Recovery', 'Reconciliation'],
    isolationRule: 'Verify logs/error codes strictly against reported evidence. Flag missing logs explicitly instead of guessing root cause.',
    allowedTools: ['knowledge_search', 'read_notes', 'get_current_datetime', 'create_word_doc'],
    signals: [
      { pattern: /\b(root[- ]cause|\brca\b|troubleshoot|stack\s*trace|error\s*log|failure\s*analysis|failed\s*job|incident|outage|postmortem)\b/i, weight: 5 },
      { pattern: /\b(503|504|502|500|429|401|403|timeout|connection\s*refused|auth(?:entication)?\s*fail|tls\s*handshake|corrupt|mismatch|broken)\b/i, weight: 3.5 },
    ],
  },
  {
    id: 'documentation_report_agent',
    name: 'Documentation & Report Generation Agent',
    shortName: 'Docs & Deliverables',
    platform: 'general',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'Functional Design Documents (FDD), Technical Design Documents (TDD), BRDs, Gap Analyses, Configuration Guides, UAT/Test Scripts, Executive Decks, and Implementation Plans.',
    keyModules: ['FDD / TDD / BRD', 'Gap & Impact Analysis', 'UAT & Test Scripts', 'Config Guides', 'Word / Excel / PPTX', 'Process Diagrams'],
    isolationRule: 'Structure every deliverable with clear document control metadata, traceability, assumptions, and explicit placeholder callouts where client data is absent.',
    allowedTools: ['create_pdf_report', 'create_word_doc', 'create_excel_report', 'create_csv_export', 'create_powerpoint_deck', 'create_markdown_summary', 'knowledge_search', 'read_notes'],
    signals: [
      { pattern: /\b(\bfdd\b|\btdd\b|\bbrd\b|functional\s*design|technical\s*design|business\s*requirement\s*doc|uat\s*(?:doc|script|plan|test)|test\s*(?:script|case|scenario)|gap\s*analysis|impact\s*assessment)\b/i, weight: 5.5 },
      { pattern: /\b(configuration\s*guide|troubleshooting\s*report|implementation\s*plan|current[- ]state|future[- ]state|powerpoint|pptx|xlsx|docx|deliverable|runbook|sop\b)\b/i, weight: 4 },
    ],
  },
  {
    id: 'general_knowledge_agent',
    name: 'General Knowledge Assistant Agent',
    shortName: 'General Assistant',
    platform: 'general',
    domainGroup: 'Cross-Platform Intelligence',
    mission: 'Everyday Q&A, concise explanations, general knowledge, brainstorming, quick calculations, date/time lookups, personal workspace notes, and clear conversational assistance.',
    keyModules: ['General Q&A', 'Everyday Explanations', 'Notes & Quick Math', 'Summarization', 'Drafting & Brainstorming'],
    isolationRule: 'Deliver clear, accurate answers suited to everyday or general queries without forcing vendor ERP terminology or unnecessary specialist escalation.',
    allowedTools: ['calculate', 'math_solve', 'get_current_datetime', 'read_notes', 'save_note', 'delete_note', 'knowledge_search'],
    signals: [
      { pattern: /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening)|howdy|thanks?(?:\s+you)?|thx|ok(?:ay)?|who\s+are\s+you|what\s+can\s+you\s+do|help\s*me?)[!.,?\s]*$/i, weight: 5 },
      { pattern: /\b(save\s+(?:a\s+)?note|review\s+my\s+saved\s+notes|read\s+(?:my\s+)?notes|delete\s+note|what\s+time\s+is\s+it|current\s+(?:date|time)|capital\s+of|brainstorm\s+ideas|rewrite\s+this\s+email)\b/i, weight: 4.5 },
    ],
  },
];

export const SPECIALIST_FALLBACK_CANDIDATES: Record<EnterpriseSpecialistId, EnterpriseSpecialistId[]> = {
  workday_hcm: ['workday_reporting', 'workday_integrations', 'general_knowledge_agent'],
  workday_recruiting: ['workday_hcm', 'general_knowledge_agent'],
  workday_compensation: ['workday_hcm', 'workday_reporting', 'data_analytics_agent'],
  workday_integrations: ['technical_troubleshooting_agent', 'workday_hcm', 'coding_agent'],
  workday_reporting: ['data_analytics_agent', 'workday_hcm', 'documentation_report_agent'],
  sap_agent: ['technical_troubleshooting_agent', 'documentation_report_agent', 'general_knowledge_agent'],
  oracle_fusion_agent: ['technical_troubleshooting_agent', 'documentation_report_agent', 'general_knowledge_agent'],
  dynamics_365_agent: ['technical_troubleshooting_agent', 'documentation_report_agent', 'general_knowledge_agent'],
  salesforce_agent: ['coding_agent', 'technical_troubleshooting_agent', 'general_knowledge_agent'],
  servicenow_agent: ['technical_troubleshooting_agent', 'documentation_report_agent', 'general_knowledge_agent'],
  coding_agent: ['technical_troubleshooting_agent', 'ai_ml_research_agent', 'general_knowledge_agent'],
  ai_ml_research_agent: ['data_analytics_agent', 'coding_agent', 'general_knowledge_agent'],
  data_analytics_agent: ['ai_ml_research_agent', 'coding_agent', 'general_knowledge_agent'],
  technical_troubleshooting_agent: ['coding_agent', 'general_knowledge_agent'],
  documentation_report_agent: ['general_knowledge_agent'],
  general_knowledge_agent: ['documentation_report_agent'],
};

export function getFallbackSpecialistCandidates(id: EnterpriseSpecialistId): EnterpriseSpecialistSpec[] {
  const candidateIds = SPECIALIST_FALLBACK_CANDIDATES[id] ?? ['general_knowledge_agent'];
  return candidateIds
    .map((cid) => getEnterpriseSpecialist(cid))
    .filter((spec): spec is EnterpriseSpecialistSpec => Boolean(spec));
}

export function buildSpecialistSystemInstruction(
  specialist: EnterpriseSpecialistSpec,
  options: {
    baseInstruction?: string;
    role?: 'primary' | 'collaborator' | 'fallback';
    focusScope?: string;
    upstreamContext?: string;
    ragContext?: string;
    crossPlatformWarning?: string | null;
    concise?: boolean;
  }
): string {
  const parts: string[] = [];
  if (options.baseInstruction) {
    parts.push(options.baseInstruction.trim());
  }
  const roleLabel =
    options.role === 'collaborator'
      ? 'COLLABORATING SPECIALIST'
      : options.role === 'fallback'
        ? 'FALLBACK SPECIALIST'
        : 'PRIMARY SPECIALIST';

  parts.push(
    [
      `### ACTIVE AGENT IDENTITY: ${specialist.name} (${roleLabel})`,
      `- Agent ID: ${specialist.id} | Domain Group: ${specialist.domainGroup} | Platform Scope: ${specialist.platform}`,
      `- Mission: ${specialist.mission}`,
      `- Authorized Modules: ${specialist.keyModules.join(', ')}`,
      `- Platform Isolation Rule: ${specialist.isolationRule}`,
      options.focusScope ? `- Assigned Execution Scope: ${options.focusScope}` : '',
      `- Allowed Tools for This Agent: ${specialist.allowedTools.join(', ') || 'none'}`,
      options.concise
        ? '- Response Discipline: Stay tightly focused on your assigned scope with concise, high-signal technical accuracy.'
        : '- Response Discipline: Deliver authoritative depth strictly within your assigned scope without repeating upstream or peer specialist sections.',
    ]
      .filter(Boolean)
      .join('\n')
  );

  if (options.crossPlatformWarning) {
    parts.push(`### CROSS-PLATFORM BOUNDARY\n${options.crossPlatformWarning}`);
  }
  if (options.upstreamContext) {
    parts.push(
      `### COMPRESSED UPSTREAM SPECIALIST HANDOFF (USE AS INPUT, DO NOT DUPLICATE)\n${options.upstreamContext}`
    );
  }
  if (options.ragContext) {
    parts.push(`### RETRIEVED WORKSPACE KNOWLEDGE CONTEXT\n${options.ragContext}`);
  }

  return parts.join('\n\n');
}

export function getEnterpriseSpecialist(id: string): EnterpriseSpecialistSpec | undefined {
  return ENTERPRISE_SPECIALIST_AGENTS.find((a) => a.id === id);
}

/**
 * Central Multi-Agent Orchestrator Router.
 * Evaluates prompt intent, identifies primary specialist + up to 2 collaborating specialists,
 * and constructs strict platform-isolation directives so cross-vendor rules never bleed together.
 */
export function routeToEnterpriseSpecialist(
  prompt: string,
  options?: { roleId?: string; preferredPlatform?: KnowledgePlatform }
): AgentRoutingDecision {
  const text = (prompt || '').trim();
  const scores = new Map<EnterpriseSpecialistId, number>();

  for (const agent of ENTERPRISE_SPECIALIST_AGENTS) {
    let score = 0;
    for (const sig of agent.signals) {
      if (sig.pattern.test(text)) {
        score += sig.weight;
      }
    }
    if (options?.preferredPlatform && agent.platform === options.preferredPlatform) {
      score += 1.5;
    }
    scores.set(agent.id, score);
  }

  // Subtle boost from user-selected role dropdown
  if (options?.roleId === 'integration_architect') {
    scores.set('technical_troubleshooting_agent', (scores.get('technical_troubleshooting_agent') ?? 0) + 0.8);
    if (/\bworkday\b/i.test(text)) {
      scores.set('workday_integrations', (scores.get('workday_integrations') ?? 0) + 1.5);
    }
  } else if (options?.roleId === 'writer' || options?.roleId === 'planner') {
    scores.set('documentation_report_agent', (scores.get('documentation_report_agent') ?? 0) + 0.8);
  } else if (options?.roleId === 'coder') {
    scores.set('coding_agent', (scores.get('coding_agent') ?? 0) + 0.8);
  }

  const ranked = [...ENTERPRISE_SPECIALIST_AGENTS]
    .map((agent) => ({ agent, score: scores.get(agent.id) ?? 0 }))
    .sort((a, b) => b.score - a.score);

  const top = ranked[0];
  let primaryAgent = top.agent;
  let confidence = 0.55;

  if (top.score === 0) {
    // Default smart fallback for general queries (never trap general questions on AI/ML)
    primaryAgent =
      options?.roleId === 'writer' || options?.roleId === 'planner'
        ? getEnterpriseSpecialist('documentation_report_agent')!
        : getEnterpriseSpecialist('general_knowledge_agent')!;
    confidence = 0.5;
  } else {
    confidence = Math.min(0.98, Math.round((0.55 + Math.min(top.score, 12) * 0.036) * 100) / 100);
  }

  // Select up to 2 candidate collaborating specialists, then prune via 3-tier execution classifier
  const rawCollaboratingAgents = ranked
    .slice(1)
    .filter((entry) => entry.score >= 3.5 && entry.agent.id !== primaryAgent.id)
    .slice(0, 2)
    .map((entry) => entry.agent);

  const vendorPlatforms = new Set<KnowledgePlatform>([
    'workday',
    'sap',
    'oracle',
    'dynamics365',
    'salesforce',
    'servicenow',
    'other_erp',
  ]);
  const detectedPlatforms = Array.from(
    new Set(
      ranked
        .filter((e) => e.score >= 2 && vendorPlatforms.has(e.agent.platform))
        .map((e) => e.agent.platform)
    )
  );
  const isCrossPlatform = detectedPlatforms.length >= 2;

  const platformIsolationWarning = isCrossPlatform
    ? `Cross-platform orchestration active (${detectedPlatforms.map((p) => p.toUpperCase()).join(' × ')}). Keep configuration objects, security models, and business rules strictly isolated per vendor.`
    : null;

  const preliminaryDecision: AgentRoutingDecision = {
    primaryAgent,
    collaboratingAgents: rawCollaboratingAgents,
    confidence,
    isCrossPlatform,
    detectedPlatforms: detectedPlatforms.length > 0 ? detectedPlatforms : [primaryAgent.platform],
    rationale: '',
    orchestratorDirective: '',
    platformIsolationWarning,
  };

  const levelClassification = classifyExecutionLevel({
    prompt: text,
    decision: preliminaryDecision,
  });
  const collaboratingAgents = levelClassification.selectedCollaborators;

  const rationale =
    top.score === 0
      ? `General request routed to ${primaryAgent.name} using default orchestrator heuristics (${levelClassification.categoryLabel}).`
      : collaboratingAgents.length > 0
        ? `Routed to ${primaryAgent.name} (primary) collaborating with ${collaboratingAgents.map((a) => a.shortName).join(' & ')} (${levelClassification.categoryLabel}).`
        : `Routed to ${primaryAgent.name} (${levelClassification.categoryLabel}).`;

  // Compact directive for Level 1 single-agent fast path; full structured rules for Level 2/3
  const directiveLines =
    levelClassification.level === 1 && !isCrossPlatform
      ? [
          `Specialist: ${primaryAgent.name} (${levelClassification.categoryLabel}).`,
          `Isolation: ${primaryAgent.isolationRule}`,
        ]
      : [
          `### MULTI-AGENT ORCHESTRATOR ROUTING (${levelClassification.categoryLabel.toUpperCase()})`,
          `- **Primary Specialist:** ${primaryAgent.name} (${primaryAgent.mission})`,
          `- **Platform Isolation Rule:** ${primaryAgent.isolationRule}`,
        ];
  if (collaboratingAgents.length > 0) {
    directiveLines.push(
      `- **Collaborating Specialists:** ${collaboratingAgents.map((c) => `${c.name} — ${c.isolationRule}`).join(' | ')}`
    );
    directiveLines.push(
      levelClassification.level === 3
        ? `- **Sequential Synthesis:** Complete upstream analysis before dependent deliverable formatting; present one unified user-facing response without internal handoff chatter.`
        : `- **Parallel Synthesis:** Address each specialist's independent scope once without repetition; merge into one unified user-facing response.`
    );
  }
  if (isCrossPlatform) {
    directiveLines.push(
      `- **Cross-Platform Boundary Enforcement:** Explicitly separate each platform's sections/columns (${detectedPlatforms.map((p) => p.toUpperCase()).join(', ')}). Never merge proprietary syntax, table names, or security concepts across vendors.`
    );
  }

  return {
    primaryAgent,
    collaboratingAgents,
    confidence,
    isCrossPlatform,
    detectedPlatforms: detectedPlatforms.length > 0 ? detectedPlatforms : [primaryAgent.platform],
    rationale,
    orchestratorDirective: directiveLines.join('\n'),
    platformIsolationWarning,
    executionLevel: levelClassification.level,
    executionCategory: levelClassification.category,
    executionCategoryLabel: levelClassification.categoryLabel,
    skippedCollaborators: levelClassification.skippedAgents,
  };
}

export const ENTERPRISE_WORKFLOW_PLAYBOOKS: EnterpriseWorkflowPlaybook[] = [
  {
    id: 'pb_workday_int_rca',
    title: 'Workday Integration Failure RCA & Remediation',
    category: 'Workday RCA',
    platform: 'workday',
    primaryAgentId: 'workday_integrations',
    requiresApprovalGate: true,
    estimatedSteps: 7,
    summary: 'Full 7-step failure analysis for EIB, Core Connector, PECI, or Workday Studio outages with generated troubleshooting report and mandatory approval before authorized changes.',
    stepsPreview: [
      '1. Understand integration failure scope & SLA tier',
      '2. Retrieve relevant logs, runbooks & attached documents',
      '3. Identify specific error signature & failed payload step',
      '4. Perform structured root-cause analysis (RCA)',
      '5. Recommend prioritized corrective & preventive actions',
      '6. Generate verified Word (.docx) Troubleshooting Report',
      '7. Pause at Approval Gate before modifying any record or relaunching',
    ],
    objectivePrompt:
      'Analyze the Workday integration failure using our knowledge base and attached documents: (1) understand the issue and SLA tier, (2) retrieve and correlate relevant runbooks/logs (explicitly flag any missing integration log files instead of inventing errors), (3) identify failure patterns, (4) analyze root causes, (5) recommend corrective actions, (6) generate a verified Word (.docx) Troubleshooting Report, and (7) queue an approval-gated step requesting explicit operator authorization before performing any record modification or external action.',
  },
  {
    id: 'pb_h2r_gap_analysis',
    title: 'Workday × ServiceNow Hire-to-Retire Gap Analysis',
    category: 'Cross-Platform',
    platform: 'workday',
    primaryAgentId: 'workday_hcm',
    requiresApprovalGate: false,
    estimatedSteps: 5,
    summary: 'Correlates current-state HCM and HRSD documentation to produce a future-state mapping, gap matrix, risk register, and Excel workbook.',
    stepsPreview: [
      '1. Retrieve Workday Core HCM & ServiceNow HRSD knowledge',
      '2. Correlate Hire-to-Retire lifecycle events & auth standards',
      '3. Identify gaps, outdated docs & policy conflicts',
      '4. Generate Excel (.xlsx) Gap & Risk Matrix',
      '5. Verify artifact integrity and summarize actions',
    ],
    objectivePrompt:
      'Perform a cross-platform Hire-to-Retire gap analysis between Workday Core HCM and ServiceNow HRSD using available workspace knowledge: compare current-state vs future-state steps, flag any outdated or conflicting authentication rules, assess security/privacy impact, keep vendor terminology strictly isolated, and generate a verified Excel (.xlsx) Gap & Risk Analysis workbook plus executive summary.',
  },
  {
    id: 'pb_sap_r2r_readiness',
    title: 'SAP S/4HANA Integration Readiness & Executive Deck',
    category: 'Business Analysis',
    platform: 'sap',
    primaryAgentId: 'sap_agent',
    requiresApprovalGate: false,
    estimatedSteps: 4,
    summary: 'Evaluates SAP Clean Core OData/BTP readiness, idempotency, and FICO reconciliation requirements, producing an executive PowerPoint deck.',
    stepsPreview: [
      '1. Search SAP S/4HANA & BTP knowledge standards',
      '2. Evaluate Clean Core API & reconciliation gaps',
      '3. Generate PowerPoint (.pptx) Executive Readiness Deck',
      '4. Run verification checks on generated slides',
    ],
    objectivePrompt:
      'Assess SAP S/4HANA & BTP Integration Suite readiness for Record-to-Report (FICO) journal postings using workspace knowledge. Document Clean Core OData standards, idempotency, authentication, risk register, and generate a verified PowerPoint (.pptx) Executive Readiness Deck.',
  },
  {
    id: 'pb_uat_regression_suite',
    title: 'Enterprise UAT & Regression Test Case Generator',
    category: 'Testing & UAT',
    platform: 'workday',
    primaryAgentId: 'documentation_report_agent',
    requiresApprovalGate: false,
    estimatedSteps: 4,
    summary: 'Builds structured UAT and regression test scripts across positive, negative, security, and reconciliation scenarios exported as Excel (.xlsx).',
    stepsPreview: [
      '1. Gather functional & BP requirements from workspace docs',
      '2. Design positive, negative & security role test cases',
      '3. Export structured Excel (.xlsx) UAT Test Script matrix',
      '4. Validate numeric counts and workbook integrity',
    ],
    objectivePrompt:
      'Generate a comprehensive Workday Hire-to-Retire & Compensation UAT and regression test script suite based on our workspace knowledge base, including test IDs, module, security role, preconditions, execution steps, expected results, pass/fail columns, and export as a verified Excel (.xlsx) workbook.',
  },
];
