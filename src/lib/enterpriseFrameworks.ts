/**
 * Unified Enterprise Operational Intelligence Frameworks:
 * - ITSM (IT Service Management): Incident, Problem, Change, Service Requests, SLA, RCA
 * - IACOE (Intelligent Automation Center of Excellence): Opportunity scoring, governance, ROI
 * - PIE (Process Intelligence Engine): Discovery, bottleneck analysis, cycle-time & throughput
 * - Benchmarking Intelligence: KPI comparison with strict Verified vs. Estimated/Illustrative tags
 *
 * CRITICAL INTEGRITY RULE: Never fabricate industry benchmark figures. Every comparison
 * must explicitly state whether reference values are `verified` (user/document supplied),
 * `estimated`, or `illustrative` (directional placeholder only).
 */

export type EnterpriseFrameworkId = 'itsm' | 'iacoe' | 'pie' | 'benchmarking';

export interface EnterpriseFrameworkSpec {
  id: EnterpriseFrameworkId;
  code: string;
  name: string;
  summary: string;
  capabilities: string[];
  outputChecklist: string[];
}

export interface FrameworkDetectionResult {
  matched: boolean;
  primaryFramework: EnterpriseFrameworkSpec | null;
  activeFrameworks: EnterpriseFrameworkSpec[];
  isMultiFramework: boolean;
  confidence: number;
  matchedSignals: Record<EnterpriseFrameworkId, string[]>;
}

export const ENTERPRISE_FRAMEWORKS: Record<EnterpriseFrameworkId, EnterpriseFrameworkSpec> = {
  itsm: {
    id: 'itsm',
    code: 'ITSM',
    name: 'IT Service Management Framework',
    summary: 'Incident, problem, change, service request, SLA monitoring, and root cause analysis.',
    capabilities: [
      'Incident triage & priority matrix (Impact × Urgency)',
      'Problem management & structured Root Cause Analysis (5 Whys / Fishbone)',
      'Change management (CAB readiness, rollback plan, blast radius)',
      'Service request fulfillment & catalog design',
      'SLA/OLA target tracking & breach prevention',
      'IT operational executive reporting',
    ],
    outputChecklist: [
      'Classification (Incident / Problem / Change / Service Request) & Priority (P1–P4)',
      'Verified facts vs. hypotheses & root cause',
      'Containment, remediation, and rollback steps',
      'SLA risk, owner, and preventive action',
    ],
  },
  iacoe: {
    id: 'iacoe',
    code: 'IACOE',
    name: 'Intelligent Automation Center of Excellence',
    summary: 'Automation opportunity scoring, workflow optimization, governance, and exception handling.',
    capabilities: [
      'Automation candidate discovery & feasibility/value scoring',
      'Bot/API/RPA vs. native ERP workflow selection',
      'Reusable automation patterns & modular governance gates',
      'Exception handling, retry, human-in-the-loop (HITL) controls',
      'Audit trail, segregation of duties, and lifecycle stewardship',
    ],
    outputChecklist: [
      'Candidate fit score (volume, rule stability, data structure, exception rate)',
      'Recommended automation pattern & governance controls',
      'Exception handling & fallback escalation path',
      'Value assumptions clearly labeled as verified vs. estimated',
    ],
  },
  pie: {
    id: 'pie',
    code: 'PIE',
    name: 'Process Intelligence Engine',
    summary: 'Process discovery, step mapping, bottleneck detection, cycle-time & dependency analysis.',
    capabilities: [
      'As-Is process discovery & variant mapping',
      'Bottleneck, rework loop, and queue-time detection',
      'Cycle time, touch time, wait time, and throughput efficiency',
      'Upstream/downstream system & role dependency analysis',
      'Prioritized To-Be optimization roadmap',
    ],
    outputChecklist: [
      'End-to-end process stages & key handoffs',
      'Bottlenecks, rework drivers, and upstream/downstream dependencies',
      'Process efficiency ratio (Touch Time ÷ Total Cycle Time) when timings are supplied',
      'Prioritized improvement actions with effort vs. impact',
    ],
  },
  benchmarking: {
    id: 'benchmarking',
    code: 'BENCHMARK',
    name: 'Benchmarking Intelligence',
    summary: 'Internal, operational, and process KPI gap comparisons with strict source honesty.',
    capabilities: [
      'Internal baseline vs. target KPI gap analysis',
      'Cross-region / cross-team operational comparisons',
      'Process maturity & efficiency tiering',
      'Strict distinction between Verified Data and Estimated/Illustrative references',
    ],
    outputChecklist: [
      'Explicitly tag every metric as [Verified Data], [Estimated], or [Illustrative Reference]',
      'Never invent third-party survey numbers or cite unverified Gartner/Forrester/APQC figures',
      'Calculate variance/gap deterministically when baseline and target are provided',
    ],
  },
};

const FRAMEWORK_PATTERNS: Array<{
  id: EnterpriseFrameworkId;
  weight: number;
  label: string;
  regex: RegExp;
}> = [
  // ITSM
  { id: 'itsm', weight: 3, label: 'itsm/itil', regex: /\b(itsm|itil|cmdb|cab\b|change advisory|service desk|major incident)\b/i },
  { id: 'itsm', weight: 2.5, label: 'incident/p1-p4', regex: /\b(p[1-4]\s+incident|sev[1-4]|incident management|incident response|outage triage|mttr|mtta|mttd)\b/i },
  { id: 'itsm', weight: 2, label: 'rca/problem', regex: /\b(root cause analysis|rca\b|problem management|known error|5 whys|post[- ]?mortem|post[- ]?incident)\b/i },
  { id: 'itsm', weight: 2, label: 'sla/change', regex: /\b(sla\s+(breach|target|monitoring|compliance)|ola\b|change request|emergency change|standard change|service request|rollback plan)\b/i },
  { id: 'itsm', weight: 1.5, label: 'servicenow-itsm', regex: /\b(ticket backlog|first contact resolution|fcr\b|escalation matrix|on[- ]?call runbook)\b/i },

  // IACOE
  { id: 'iacoe', weight: 3.5, label: 'iacoe/coe', regex: /\b(iacoe|automation\s+coe|center of excellence|centre of excellence|hyperautomation)\b/i },
  { id: 'iacoe', weight: 2.5, label: 'automation-opp', regex: /\b(automation opportunity|automation candidate|automation pipeline|rpa\b|uipath|power automate|automation anywhere|bot governance)\b/i },
  { id: 'iacoe', weight: 2, label: 'workflow-gov', regex: /\b(automation governance|reusable automation|automation pattern|citizen developer|human[- ]in[- ]the[- ]loop|exception handling pattern|automation roi)\b/i },
  { id: 'iacoe', weight: 1.5, label: 'automate-process', regex: /\b(should we automate|automate this workflow|automation feasibility|straight[- ]through processing|stp rate)\b/i },

  // PIE
  { id: 'pie', weight: 3.5, label: 'process-intelligence', regex: /\b(process intelligence|process mining|task mining|process discovery|conformance checking|celonis)\b/i },
  { id: 'pie', weight: 2.5, label: 'bottleneck/cycle', regex: /\b(bottleneck|cycle time|lead time|touch time|wait time|throughput efficiency|process efficiency|value stream|rework loop)\b/i },
  { id: 'pie', weight: 2, label: 'process-mapping', regex: /\b(process map|as[- ]is.*to[- ]be|swimlane|bpmn|handoff delay|dependency analysis|end[- ]to[- ]end process)\b/i },

  // Benchmarking
  { id: 'benchmarking', weight: 3, label: 'benchmark', regex: /\b(benchmark|benchmarking|industry standard|industry average|peer comparison|best[- ]in[- ]class|top quartile|median quartile)\b/i },
  { id: 'benchmarking', weight: 2, label: 'kpi-gap', regex: /\b(kpi comparison|gap analysis|maturity assessment|maturity model|compare.*kpi|performance gap|baseline vs target|apqc)\b/i },
];

export function detectEnterpriseFrameworks(prompt: string): FrameworkDetectionResult {
  const text = String(prompt ?? '').trim();
  const scores: Record<EnterpriseFrameworkId, number> = {
    itsm: 0,
    iacoe: 0,
    pie: 0,
    benchmarking: 0,
  };
  const matchedSignals: Record<EnterpriseFrameworkId, string[]> = {
    itsm: [],
    iacoe: [],
    pie: [],
    benchmarking: [],
  };

  if (text.length >= 6) {
    for (const rule of FRAMEWORK_PATTERNS) {
      if (rule.regex.test(text)) {
        scores[rule.id] += rule.weight;
        if (!matchedSignals[rule.id].includes(rule.label)) {
          matchedSignals[rule.id].push(rule.label);
        }
      }
    }
  }

  const ranked = (Object.keys(scores) as EnterpriseFrameworkId[])
    .filter((id) => scores[id] >= 2)
    .sort((a, b) => scores[b] - scores[a]);

  const activeFrameworks = ranked.map((id) => ENTERPRISE_FRAMEWORKS[id]);
  const topScore = ranked.length > 0 ? scores[ranked[0]] : 0;
  const confidence =
    topScore === 0 ? 0 : Math.min(0.98, Math.round((0.55 + Math.min(topScore, 8) * 0.05) * 100) / 100);

  return {
    matched: activeFrameworks.length > 0,
    primaryFramework: activeFrameworks[0] ?? null,
    activeFrameworks,
    isMultiFramework: activeFrameworks.length >= 2,
    confidence,
    matchedSignals,
  };
}

/**
 * Builds a compact, deduplication-friendly system instruction directive when one or more
 * operational frameworks (ITSM, IACOE, PIE, Benchmarking) are relevant to the user's request.
 */
export function buildEnterpriseFrameworkDirective(
  detection: FrameworkDetectionResult
): string | null {
  if (!detection.matched || detection.activeFrameworks.length === 0) {
    return null;
  }

  const lines: string[] = [];
  const codes = detection.activeFrameworks.map((f) => f.code).join(' + ');
  lines.push(`OPERATIONAL FRAMEWORK MODE (${codes}):`);

  for (const fw of detection.activeFrameworks) {
    lines.push(`- ${fw.code}: ${fw.outputChecklist.join('; ')}.`);
  }

  if (detection.activeFrameworks.some((f) => f.id === 'benchmarking')) {
    lines.push(
      'BENCHMARK INTEGRITY RULE: Explicitly separate [Verified Data] (provided by the user or retrieved docs) from [Estimated] or [Illustrative Reference] comparisons. Never invent third-party benchmark numbers or unverified survey statistics.'
    );
  }

  return lines.join('\n');
}

// -------------------- Deterministic Operational Helpers --------------------

export type SlaImpact = 'high' | 'medium' | 'low';
export type SlaUrgency = 'high' | 'medium' | 'low';

export interface SlaPriorityResult {
  priority: 'P1' | 'P2' | 'P3' | 'P4';
  label: string;
  illustrativeResponseTarget: string;
  illustrativeResolutionTarget: string;
  basisNote: string;
}

/**
 * Standard ITIL Impact × Urgency matrix. Target timings are explicitly flagged as
 * illustrative defaults unless overridden by the organization's verified SLA contract.
 */
export function calculateItsmPriority(
  impact: SlaImpact,
  urgency: SlaUrgency
): SlaPriorityResult {
  const matrix: Record<SlaImpact, Record<SlaUrgency, 'P1' | 'P2' | 'P3' | 'P4'>> = {
    high: { high: 'P1', medium: 'P2', low: 'P3' },
    medium: { high: 'P2', medium: 'P3', low: 'P4' },
    low: { high: 'P3', medium: 'P4', low: 'P4' },
  };
  const priority = matrix[impact][urgency];
  const meta: Record<'P1' | 'P2' | 'P3' | 'P4', { label: string; resp: string; res: string }> = {
    P1: { label: 'Critical', resp: '15 min (illustrative)', res: '4 hours (illustrative)' },
    P2: { label: 'High', resp: '30 min (illustrative)', res: '8 hours (illustrative)' },
    P3: { label: 'Medium', resp: '4 hours (illustrative)', res: '2 business days (illustrative)' },
    P4: { label: 'Low', resp: '1 business day (illustrative)', res: '5 business days (illustrative)' },
  };
  return {
    priority,
    label: meta[priority].label,
    illustrativeResponseTarget: meta[priority].resp,
    illustrativeResolutionTarget: meta[priority].res,
    basisNote: 'Illustrative ITIL reference targets — confirm against your organization’s active SLA contract.',
  };
}

export interface AutomationOpportunityInput {
  monthlyVolume: number;
  minutesPerCase: number;
  ruleStabilityScore: number; // 1-5
  dataStructuredScore: number; // 1-5
  exceptionRatePct: number; // 0-100
}

export interface AutomationOpportunityScore {
  score: number; // 0-100
  tier: 'high_priority' | 'medium_priority' | 'low_priority' | 'defer';
  estimatedMonthlyHours: number;
  recommendedPattern: string;
  dataTag: 'estimated';
}

export function scoreAutomationOpportunity(
  input: AutomationOpportunityInput
): AutomationOpportunityScore {
  const vol = Math.max(0, input.monthlyVolume);
  const mins = Math.max(0, input.minutesPerCase);
  const rules = Math.min(5, Math.max(1, input.ruleStabilityScore));
  const structured = Math.min(5, Math.max(1, input.dataStructuredScore));
  const excPct = Math.min(100, Math.max(0, input.exceptionRatePct));

  const monthlyHours = Math.round(((vol * mins) / 60) * 10) / 10;
  const volumeScore = Math.min(30, (monthlyHours / 160) * 30);
  const feasibilityScore = ((rules / 5) * 25) + ((structured / 5) * 25);
  const exceptionScore = ((100 - excPct) / 100) * 20;
  const score = Math.round(Math.min(100, Math.max(0, volumeScore + feasibilityScore + exceptionScore)));

  const tier: AutomationOpportunityScore['tier'] =
    score >= 75
      ? 'high_priority'
      : score >= 55
        ? 'medium_priority'
        : score >= 35
          ? 'low_priority'
          : 'defer';

  const recommendedPattern =
    structured >= 4 && rules >= 4 && excPct <= 15
      ? 'Native API / ERP Integration Workflow (straight-through with automated retry)'
      : structured >= 3 && excPct <= 30
        ? 'Hybrid Orchestration + Human-in-the-Loop (HITL) Exception Queue'
        : 'Process Standardization First (PIE) before automation investment';

  return {
    score,
    tier,
    estimatedMonthlyHours: monthlyHours,
    recommendedPattern,
    dataTag: 'estimated',
  };
}

export interface ProcessStageMetric {
  name: string;
  touchMinutes: number;
  waitMinutes: number;
  reworkRatePct?: number;
}

export interface ProcessEfficiencyAnalysis {
  totalTouchMinutes: number;
  totalWaitMinutes: number;
  totalCycleMinutes: number;
  processCycleEfficiencyPct: number;
  primaryBottleneckStage: string | null;
  primaryBottleneckSharePct: number;
  highReworkStages: string[];
}

export function analyzeProcessEfficiency(
  stages: ProcessStageMetric[]
): ProcessEfficiencyAnalysis {
  if (!Array.isArray(stages) || stages.length === 0) {
    return {
      totalTouchMinutes: 0,
      totalWaitMinutes: 0,
      totalCycleMinutes: 0,
      processCycleEfficiencyPct: 0,
      primaryBottleneckStage: null,
      primaryBottleneckSharePct: 0,
      highReworkStages: [],
    };
  }

  let totalTouch = 0;
  let totalWait = 0;
  let maxStage: { name: string; total: number } | null = null;
  const highRework: string[] = [];

  for (const s of stages) {
    const touch = Math.max(0, Number(s.touchMinutes) || 0);
    const wait = Math.max(0, Number(s.waitMinutes) || 0);
    const total = touch + wait;
    totalTouch += touch;
    totalWait += wait;
    if (!maxStage || total > maxStage.total) {
      maxStage = { name: s.name, total };
    }
    if ((Number(s.reworkRatePct) || 0) >= 10) {
      highRework.push(s.name);
    }
  }

  const totalCycle = totalTouch + totalWait;
  const efficiencyPct =
    totalCycle > 0 ? Math.round((totalTouch / totalCycle) * 1000) / 10 : 0;
  const bottleneckSharePct =
    totalCycle > 0 && maxStage ? Math.round((maxStage.total / totalCycle) * 1000) / 10 : 0;

  return {
    totalTouchMinutes: Math.round(totalTouch * 10) / 10,
    totalWaitMinutes: Math.round(totalWait * 10) / 10,
    totalCycleMinutes: Math.round(totalCycle * 10) / 10,
    processCycleEfficiencyPct: efficiencyPct,
    primaryBottleneckStage: maxStage?.name ?? null,
    primaryBottleneckSharePct: bottleneckSharePct,
    highReworkStages: highRework,
  };
}

export type BenchmarkDataBasis = 'verified' | 'estimated' | 'illustrative';

export interface BenchmarkComparisonInput {
  metricName: string;
  unit: string;
  observedValue: number;
  observedBasis: BenchmarkDataBasis;
  referenceValue: number;
  referenceBasis: BenchmarkDataBasis;
  referenceLabel: string;
  lowerIsBetter?: boolean;
}

export interface BenchmarkComparisonResult {
  metricName: string;
  unit: string;
  observedValue: number;
  observedBasis: BenchmarkDataBasis;
  referenceValue: number;
  referenceBasis: BenchmarkDataBasis;
  referenceLabel: string;
  absoluteGap: number;
  relativeGapPct: number | null;
  status: 'ahead' | 'on_target' | 'gap_detected';
  disclaimer: string;
}

export function compareBenchmarkMetric(
  input: BenchmarkComparisonInput
): BenchmarkComparisonResult {
  const diff = input.observedValue - input.referenceValue;
  const absGap = Math.round(diff * 1000) / 1000;
  const relGapPct =
    input.referenceValue !== 0
      ? Math.round((diff / Math.abs(input.referenceValue)) * 1000) / 10
      : null;

  let status: BenchmarkComparisonResult['status'] = 'on_target';
  if (Math.abs(diff) > 1e-6) {
    if (input.lowerIsBetter) {
      status = input.observedValue < input.referenceValue ? 'ahead' : 'gap_detected';
    } else {
      status = input.observedValue > input.referenceValue ? 'ahead' : 'gap_detected';
    }
  }

  const disclaimer =
    input.observedBasis === 'verified' && input.referenceBasis === 'verified'
      ? 'Verified comparison based on supplied source figures.'
      : `Contains ${input.referenceBasis === 'verified' ? input.observedBasis : input.referenceBasis} reference data — treat as directional rather than audited industry fact.`;

  return {
    metricName: input.metricName,
    unit: input.unit,
    observedValue: input.observedValue,
    observedBasis: input.observedBasis,
    referenceValue: input.referenceValue,
    referenceBasis: input.referenceBasis,
    referenceLabel: input.referenceLabel,
    absoluteGap: absGap,
    relativeGapPct: relGapPct,
    status,
    disclaimer,
  };
}
