import type { AiFailureReason } from './errors.ts';
import type { AiQueueSnapshot } from './aiQueue.ts';
import type { ItmsTelemetrySnapshot } from './itms/types.ts';
import type { OrchestrationTelemetrySnapshot } from './orchestrationEngine.ts';
import type { CircuitBreakerSnapshot } from './resilience.ts';
import type { StorageHealthSnapshot } from './serverStore.ts';

export type ErrorCategory =
  | 'validation'
  | 'auth'
  | 'network'
  | 'ai_model'
  | 'document'
  | 'storage'
  | 'frontend'
  | 'internal';

export type ErrorSeverity = 'low' | 'medium' | 'high' | 'critical';

/**
 * Standardized engineering incident priority taxonomy:
 * - P0: Critical system failure (storage down, unrecovered crash, core outage)
 * - P1: Major functional or security failure (auth/authz breach, failed AI/API task)
 * - P2: Moderate functional failure (document parse failure, transient retry/fallback)
 * - P3: Minor usability or presentation issue (input validation, minor UI warning)
 * - P4: Informational warning / prevented duplicate or blocked benign edge case
 */
export type ErrorPriority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4';

export type RecoveryStatus =
  | 'recovered'
  | 'retrying'
  | 'fallback_used'
  | 'prevented'
  | 'failed';

export type ComponentHealthState = 'healthy' | 'degraded' | 'attention';

export type HealthClassification = 'GREEN' | 'AMBER' | 'RED' | 'RECOVERING';

/**
 * 5-state administrator operational classification:
 * operational | degraded | failed | recovering | maintenance
 */
export type OperationalState =
  | 'operational'
  | 'degraded'
  | 'failed'
  | 'recovering'
  | 'maintenance';

export function classifyHealthState(
  state: OperationalState | ComponentHealthState
): HealthClassification {
  if (state === 'operational' || state === 'healthy') return 'GREEN';
  if (state === 'recovering') return 'RECOVERING';
  if (state === 'failed' || state === 'attention') return 'RED';
  return 'AMBER';
}

export function classifyErrorPriority(params: {
  severity: ErrorSeverity;
  category: ErrorCategory;
  recoveryStatus: RecoveryStatus;
}): ErrorPriority {
  const { severity, category, recoveryStatus } = params;
  if (severity === 'critical' && recoveryStatus === 'failed') return 'P0';
  if (severity === 'critical') return 'P1';
  if (severity === 'high' && recoveryStatus === 'failed') return 'P1';
  if (severity === 'high' && (category === 'auth' || category === 'storage')) return 'P1';
  if (severity === 'high') return 'P2';
  if (severity === 'medium' && recoveryStatus === 'failed') return 'P2';
  if (severity === 'medium' && recoveryStatus === 'prevented') return 'P4';
  if (severity === 'medium') return 'P3';
  if (recoveryStatus === 'prevented' || recoveryStatus === 'recovered') return 'P4';
  return 'P3';
}

export interface StructuredErrorRecord {
  errorId: string;
  requestId: string;
  correlationId: string;
  category: ErrorCategory;
  timestamp: string;
  component: string;
  severity: ErrorSeverity;
  priority: ErrorPriority;
  recoveryStatus: RecoveryStatus;
  summary: string;
  diagnostic: string;
  rootCause?: string;
  recoveryAttempt?: string;
  finalStatus: 'resolved' | 'mitigated' | 'in_progress' | 'open';
  executionContext?: string;
  httpStatus?: number;
  knowledgeId?: string;
  source: 'backend' | 'frontend' | 'worker';
}

export interface KnowledgeBaseEntry {
  id: string;
  title: string;
  category: ErrorCategory;
  signaturePatterns: RegExp[];
  rootCause: string;
  verifiedResolution: string;
  preventiveControl: string;
}

export interface KnowledgeBaseSummary {
  id: string;
  title: string;
  category: ErrorCategory;
  rootCause: string;
  verifiedResolution: string;
  preventiveControl: string;
  occurrences: number;
  lastSeenAt: string | null;
}

export interface LatencyPoint {
  timestamp: string;
  durationMs: number;
  ok: boolean;
  label: string;
}

export interface ProviderPoolProbeResult {
  model: string;
  ok: boolean;
  latencyMs: number;
  httpStatus?: number;
  detail: string;
}

export interface ProviderProbeSnapshot {
  status: 'unverified' | 'healthy' | 'degraded' | 'unavailable';
  classification: HealthClassification;
  checkedAt: string | null;
  latencyMs: number | null;
  model: string | null;
  poolResults?: ProviderPoolProbeResult[];
  message: string;
}

export interface ComponentStatusItem {
  id:
    | 'frontend'
    | 'backend'
    | 'aiService'
    | 'aiProvider'
    | 'orchestration'
    | 'api'
    | 'storage';
  label: string;
  status: ComponentHealthState;
  classification?: HealthClassification;
  detail: string;
}

export interface DependencyChecksState {
  aiConfigured: boolean;
  storageHealthy: boolean;
  storageMessage: string;
  workerRunning: boolean;
  lastCheckedAt: string;
}

export interface PublicHealthSummary {
  ok: boolean;
  status: ComponentHealthState;
  operationalState: OperationalState;
  healthClassification?: HealthClassification;
  maintenanceMode: boolean;
  maintenanceReason?: string;
  uptimeSec: number;
  timestamp: string;
  providerProbe?: ProviderProbeSnapshot;
  checks: {
    api: ComponentHealthState;
    storage: ComponentHealthState;
    aiConfigured: boolean;
    workerRunning: boolean;
  };
}

export type SecurityTelemetryEventKind =
  | 'injection_blocked'
  | 'injection_warned'
  | 'pii_masked'
  | 'rbac_denied'
  | 'rate_limited';

export interface ModelTokenUsageItem {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface SpecialistRouteUsageItem {
  agentId: string;
  agentName: string;
  count: number;
}

export interface SystemAlertItem {
  id: string;
  severity: 'warning' | 'critical';
  title: string;
  detail: string;
}

export interface Phase2DiagnosticsContext {
  ragCache?: {
    size: number;
    maxEntries: number;
    hits: number;
    misses: number;
    hitRatePct: number;
  };
  rateLimiter?: {
    chatBlocked: number;
    chatTrackedKeys: number;
    apiBlocked: number;
    apiTrackedKeys: number;
  };
  workflows?: {
    total: number;
    failed: number;
    awaitingApproval: number;
    running: number;
  };
  feedback?: {
    total: number;
    positive: number;
    negative: number;
    positiveRatePct: number;
  };
  knowledge?: {
    totalDocs: number;
    outdatedDocs: number;
    qualityIssues: number;
  };
  encryptionAtRestEnabled?: boolean;
  itms?: ItmsTelemetrySnapshot;
  storageHealth?: StorageHealthSnapshot;
  circuitBreakers?: CircuitBreakerSnapshot[];
  orchestration?: OrchestrationTelemetrySnapshot;
  aiQueue?: AiQueueSnapshot;
  recoverySummary?: {
    pendingCount: number;
    recoveringCount: number;
    recoveredCount: number;
    exhaustedCount: number;
    recoverySuccessRatePct: number;
  };
}

export interface Phase2TelemetrySnapshot {
  tokens: {
    totalInput: number;
    totalOutput: number;
    totalTokens: number;
    byModel: ModelTokenUsageItem[];
  };
  rag: {
    totalQueries: number;
    avgLatencyMs: number;
    avgHitsPerQuery: number;
    cacheHits: number;
    cacheHitRatePct: number;
    cacheSize: number;
    cacheMaxEntries: number;
  };
  specialistRouting: SpecialistRouteUsageItem[];
  securityEvents: Record<SecurityTelemetryEventKind, number>;
  rateLimiter: {
    chatBlocked: number;
    chatTrackedKeys: number;
    apiBlocked: number;
    apiTrackedKeys: number;
  };
  workflows: {
    total: number;
    failed: number;
    awaitingApproval: number;
    running: number;
  };
  feedback: {
    total: number;
    positive: number;
    negative: number;
    positiveRatePct: number;
  };
  knowledge: {
    totalDocs: number;
    outdatedDocs: number;
    qualityIssues: number;
  };
  encryptionAtRestEnabled: boolean;
  itms?: ItmsTelemetrySnapshot;
  storageHealth?: StorageHealthSnapshot;
  circuitBreakers?: CircuitBreakerSnapshot[];
  orchestration?: OrchestrationTelemetrySnapshot;
  aiQueue?: AiQueueSnapshot;
  recoverySummary?: {
    pendingCount: number;
    recoveringCount: number;
    recoveredCount: number;
    exhaustedCount: number;
    recoverySuccessRatePct: number;
  };
}

export interface SystemHealthSnapshot {
  generatedAt: string;
  uptimeSec: number;
  overallStatus: ComponentHealthState;
  operationalState: OperationalState;
  healthClassification?: HealthClassification;
  maintenanceMode: boolean;
  maintenanceReason?: string;
  errorsByPriority: Record<ErrorPriority, number>;
  components: ComponentStatusItem[];
  providerProbe?: ProviderProbeSnapshot;
  metrics: {
    totalApiRequests: number;
    failedApiRequests: number;
    apiAvgMs: number;
    apiP50Ms: number;
    apiP95Ms: number;
    totalAiGenerations: number;
    successfulAiGenerations: number;
    cancelledAiGenerations: number;
    aiAvgMs: number;
    aiP95Ms: number;
    aiTtftAvgMs: number;
    aiTtftP95Ms: number;
    aiRetriesCount: number;
    aiFallbacksCount: number;
    aiCompletionRatePct: number;
    aiFallbackRatePct: number;
    aiProviderAvailabilityPct: number;
    aiProviderSuccessRatePct?: number;
    aiProviderFailureRatePct?: number;
    aiProviderLatencyAvgMs?: number;
    aiProviderLatencyP95Ms?: number;
    aiProviderAttemptsTotal?: number;
    aiTimeoutCount?: number;
    aiFailureReasons: Record<AiFailureReason, number>;
    recoveryRatePct: number;
    duplicatesPrevented: number;
    fileProcessingFailures: number;
    frontendExceptions: number;
    backendExceptions: number;
    activeErrorsLast15m: number;
    memoryRssMb: number;
    memoryHeapUsedMb: number;
    upstreamHttpStatusCounts?: Record<string, number>;
    avgAgentLatencyMs?: number;
    totalTokensUsed?: number;
    timeoutFrequencyPct?: number;
    recoveryQueuePending?: number;
    promptRecoverySuccessRatePct?: number;
    recentRequestIds?: string[];
  };
  errorsByCategory: Record<ErrorCategory, number>;
  recentApiLatencies: LatencyPoint[];
  recentErrors: StructuredErrorRecord[];
  knowledgeBase: KnowledgeBaseSummary[];
  checks: DependencyChecksState;
  phase2: Phase2TelemetrySnapshot;
  alerts: SystemAlertItem[];
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]'],
  [/\bsk-[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]'],
  [/\bgh[pousr]_[0-9A-Za-z_]{10,}/g, '[REDACTED_TOKEN]'],
  [/Bearer\s+[0-9A-Za-z._~+/=-]{8,}/gi, 'Bearer [REDACTED_TOKEN]'],
  [/\bomni_rt=[^;\s,"']+/gi, 'omni_rt=[REDACTED_COOKIE]'],
  [/otpauth:\/\/[^\s"'<>]+/gi, '[REDACTED_OTPAUTH_URI]'],
  [/(["']?(?:api[_-]?key|password|passcode|secret|token|authorization|refresh[_-]?token|cookie|set-cookie|mfa[_-]?code|totp|recovery[_-]?code)["']?\s*[:=]\s*["']?)([^"'\s,;}\]]+)/gi, '$1[REDACTED]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
  [/file:\/\/\/[^\s)]+/g, '[internal-path]'],
  [/(?:\/app\/applet|\/Users\/[^/\s]+|\/home\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)\/[^\s):]+/g, '[internal-path]'],
  [/\s+at\s+[^\n]+/g, ''],
];

export function sanitizeDiagnosticText(input: unknown, maxLen = 360): string {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof Error
        ? input.message
        : input == null
          ? ''
          : String(input);

  let cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function generateTrackingId(prefix: 'req' | 'err' | 'cor'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`;
}

export const ERROR_KNOWLEDGE_BASE: KnowledgeBaseEntry[] = [
  {
    id: 'kb_high_demand_503',
    title: 'Upstream AI High Demand / Service Unavailable (503)',
    category: 'ai_model',
    signaturePatterns: [/503/i, /high demand/i, /unavailable/i, /overloaded/i, /capacity/i],
    rootCause: 'Temporary upstream inference capacity saturation on the selected AI model tier.',
    verifiedResolution: 'Step through multi-attempt resilience ladder across reasoning tiers and fallback model with jittered exponential backoff.',
    preventiveControl: 'Automatic compact-context fallback attempt, SSE keepalive heartbeats, and instant user retry button.',
  },
  {
    id: 'kb_rate_limit_429',
    title: 'API Rate Limit / Quota Throttling (429)',
    category: 'ai_model',
    signaturePatterns: [/429/i, /rate limit/i, /resource_exhausted/i, /quota/i],
    rootCause: 'Burst request or token volume exceeded upstream per-minute allocation.',
    verifiedResolution: 'Honor upstream Retry-After headers, apply jittered backoff, and route to lighter fallback tier.',
    preventiveControl: 'Duplicate request deduplication and client-side in-flight submission guard.',
  },
  {
    id: 'kb_timeout_504',
    title: 'Model or Gateway Execution Timeout (504 / 408)',
    category: 'network',
    signaturePatterns: [/504/i, /408/i, /timed?\s*out/i, /deadline_exceeded/i, /etimedout/i],
    rootCause: 'Extended reasoning time or large payload exceeded single-attempt streaming budget.',
    verifiedResolution: 'Scale per-attempt timeout dynamically by payload complexity and retry on lower latency tier.',
    preventiveControl: '12-second SSE heartbeat comments keep intermediate proxies open during deep reasoning.',
  },
  {
    id: 'kb_payload_overflow_413',
    title: 'Context Window or Payload Limit Exceeded (413)',
    category: 'validation',
    signaturePatterns: [/413/i, /payload too large/i, /token count/i, /context length/i, /too many tokens/i, /input is too long/i],
    rootCause: 'Combined conversation history, prompt text, or attached documents exceeded model or HTTP body budget.',
    verifiedResolution: 'Compact older conversation turns and oversized document excerpts preserving head and tail context.',
    preventiveControl: 'Pre-flight input validation, 8 MB inline attachment ceiling, and automatic image compression.',
  },
  {
    id: 'kb_hybrid_tool_conflict',
    title: 'Search Grounding & Function Tool Conflict',
    category: 'ai_model',
    signaturePatterns: [/tool.*conflict/i, /googleSearch.*function/i, /unsupported.*tool/i, /invalid argument.*tool/i],
    rootCause: 'Combining live web search grounding with custom function declarations on an incompatible model turn.',
    verifiedResolution: 'Gracefully downgrade the turn to compatible single-mode tool configuration and re-execute.',
    preventiveControl: 'Automatic capability guard per model tier before invoking upstream API.',
  },
  {
    id: 'kb_document_extraction',
    title: 'Document Parsing or File Upload Failure',
    category: 'document',
    signaturePatterns: [/extract/i, /pdf/i, /docx/i, /xlsx/i, /pptx/i, /zip/i, /unsupported file/i, /upload/i, /corrupt/i],
    rootCause: 'Malformed archive, password-protected document, unsupported format, or oversized file attachment.',
    verifiedResolution: 'Fallback to secondary text extractor when available, otherwise surface plain-language guidance.',
    preventiveControl: 'Strict MIME/extension inspection, size limits, and try/catch handling on drop and file picker flows.',
  },
  {
    id: 'kb_ws_disconnect',
    title: 'WebSocket Streaming Interruption',
    category: 'network',
    signaturePatterns: [/websocket/i, /socket hang up/i, /econnreset/i, /stream closed/i, /network error/i, /fetch failed/i],
    rootCause: 'Transient browser network drop, proxy reset, or idle socket closure during active generation.',
    verifiedResolution: 'Fall back automatically from WebSocket to HTTP SSE streaming with 2-attempt gateway retry.',
    preventiveControl: 'Online/offline browser monitor with automatic reconnection notice.',
  },
  {
    id: 'kb_auth_expired',
    title: 'Operator Session Expired or Unauthorized (401)',
    category: 'auth',
    signaturePatterns: [/401/i, /unauthorized/i, /session expired/i, /sign[- ]in required/i, /invalid token/i],
    rootCause: 'In-memory operator Bearer token expired, was rotated, or was missing on a protected route.',
    verifiedResolution: 'Clear stale in-memory token cleanly and prompt operator to sign back in.',
    preventiveControl: 'Short-lived in-memory tokens (never stored in localStorage) and centralized 401 handling.',
  },
  {
    id: 'kb_invalid_input',
    title: 'Invalid or Incomplete Request Input (400)',
    category: 'validation',
    signaturePatterns: [/validation/i, /missing.*message/i, /empty prompt/i, /invalid.*input/i, /must be an array/i, /too long/i],
    rootCause: 'Client submitted empty, malformed, or out-of-range parameters.',
    verifiedResolution: 'Reject cleanly before invoking downstream services with specific actionable correction hint.',
    preventiveControl: 'Shared pre-flight input validation on both frontend composer and backend API routes.',
  },
  {
    id: 'kb_storage_io',
    title: 'Workspace Storage Read/Write Issue',
    category: 'storage',
    signaturePatterns: [/enoent/i, /eacces/i, /enospc/i, /storage/i, /disk/i, /sqlite/i, /persist/i],
    rootCause: 'Filesystem permission, missing directory, or corrupted JSON state file.',
    verifiedResolution: 'Recreate missing storage directory safely and preserve last consistent state snapshot.',
    preventiveControl: 'Startup consistency verification and atomic write serialization.',
  },
  {
    id: 'kb_malformed_ai_output',
    title: 'Empty or Malformed AI Response Output',
    category: 'ai_model',
    signaturePatterns: [/empty response/i, /malformed.*response/i, /unclosed.*fence/i, /truncated.*output/i],
    rootCause: 'Upstream stream completed with zero visible text tokens or unclosed Markdown formatting.',
    verifiedResolution: 'Auto-close dangling Markdown fences and trigger resilience retry when output is empty.',
    preventiveControl: 'Post-generation output validation pipeline before committing message to chat history.',
  },
  {
    id: 'kb_frontend_render',
    title: 'Frontend Component or Runtime Exception',
    category: 'frontend',
    signaturePatterns: [/chunkloaderror/i, /typeerror/i, /referenceerror/i, /react/i, /render/i, /boundary/i, /unhandledrejection/i],
    rootCause: 'Unexpected client-side runtime error inside a UI component or async handler.',
    verifiedResolution: 'Isolate failure inside section ErrorBoundary so adjacent panels remain interactive with one-click reset.',
    preventiveControl: 'Top-level and panel-level React ErrorBoundaries plus global sanitized error reporting.',
  },
];

export function matchKnowledgeBase(
  text: string,
  category?: ErrorCategory
): KnowledgeBaseEntry | undefined {
  const haystack = text || '';
  for (const entry of ERROR_KNOWLEDGE_BASE) {
    if (entry.signaturePatterns.some((re) => re.test(haystack))) {
      return entry;
    }
  }
  if (category) {
    return ERROR_KNOWLEDGE_BASE.find((entry) => entry.category === category);
  }
  return undefined;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Math.round(sorted[idx]);
}

const MAX_ERRORS_BUFFER = 150;
const MAX_API_LATENCY_BUFFER = 200;
const MAX_AI_LATENCY_BUFFER = 100;

export interface RecordErrorInput {
  category: ErrorCategory;
  component: string;
  severity: ErrorSeverity;
  priority?: ErrorPriority;
  recoveryStatus: RecoveryStatus;
  summary: string;
  diagnostic?: unknown;
  rootCause?: string;
  recoveryAttempt?: string;
  executionContext?: string;
  requestId?: string;
  correlationId?: string;
  httpStatus?: number;
  source?: 'backend' | 'frontend' | 'worker';
}

export class SystemMonitor {
  private readonly startedAtMs: number;
  private readonly errors: StructuredErrorRecord[] = [];
  private readonly apiLatencies: LatencyPoint[] = [];
  private readonly aiLatenciesMs: number[] = [];
  private readonly aiTtftLatenciesMs: number[] = [];
  private readonly aiProviderLatenciesMs: number[] = [];
  private readonly kbCounts = new Map<string, { count: number; lastSeenAt: string }>();
  private readonly categoryCounts: Record<ErrorCategory, number> = {
    validation: 0,
    auth: 0,
    network: 0,
    ai_model: 0,
    document: 0,
    storage: 0,
    frontend: 0,
    internal: 0,
  };
  private readonly aiFailureReasonCounts: Record<AiFailureReason, number> = {
    cancelled: 0,
    auth_config: 0,
    context_overflow: 0,
    rate_limit_429: 0,
    service_unavailable_503: 0,
    timeout_504: 0,
    network_drop: 0,
    validation_400: 0,
    internal_500: 0,
  };

  private totalApiRequests = 0;
  private failedApiRequests = 0;
  private totalAiGenerations = 0;
  private successfulAiGenerations = 0;
  private cancelledAiGenerations = 0;
  private totalAiProviderAttempts = 0;
  private successfulAiProviderAttempts = 0;
  private aiRetriesCount = 0;
  private aiFallbacksCount = 0;
  private recoveredErrorsCount = 0;
  private totalErrorsCount = 0;
  private duplicatesPrevented = 0;
  private fileProcessingFailures = 0;
  private frontendExceptions = 0;
  private backendExceptions = 0;

  // Phase 2 analytics counters
  private readonly modelTokens = new Map<string, ModelTokenUsageItem>();
  private readonly specialistCounts = new Map<string, SpecialistRouteUsageItem>();
  private readonly ragLatenciesMs: number[] = [];
  private ragTotalQueries = 0;
  private ragTotalHits = 0;
  private ragCacheHits = 0;
  private readonly securityEventCounts: Record<SecurityTelemetryEventKind, number> = {
    injection_blocked: 0,
    injection_warned: 0,
    pii_masked: 0,
    rbac_denied: 0,
    rate_limited: 0,
  };

  private readonly priorityCounts: Record<ErrorPriority, number> = {
    P0: 0,
    P1: 0,
    P2: 0,
    P3: 0,
    P4: 0,
  };
  private readonly upstreamHttpStatusCounts: Record<string, number> = {};
  private readonly recentTraceableRequestIds: string[] = [];
  private consecutiveAiFailures = 0;
  private lastAiSuccessMs: number | null = null;
  private lastAiFailureMs: number | null = null;
  private lastRecoverySuccessMs: number | null = null;
  private recoveryAttemptsTotal = 0;
  private recoveryAttemptsSucceeded = 0;
  private recoveryQueuePending = 0;
  private maintenanceMode = false;
  private maintenanceReason: string | undefined;

  private providerProbe: ProviderProbeSnapshot = {
    status: 'unverified',
    classification: 'AMBER',
    checkedAt: null,
    latencyMs: null,
    model: null,
    message: 'Live upstream provider probe not yet executed.',
  };

  private checks: DependencyChecksState = {
    aiConfigured: false,
    storageHealthy: true,
    storageMessage: 'Pending startup verification',
    workerRunning: false,
    lastCheckedAt: new Date().toISOString(),
  };

  constructor(startedAtMs = Date.now()) {
    this.startedAtMs = startedAtMs;
  }

  private trackRequestId(requestId?: string): void {
    if (!requestId || typeof requestId !== 'string') return;
    const clean = sanitizeDiagnosticText(requestId, 64);
    if (!clean) return;
    const existingIdx = this.recentTraceableRequestIds.indexOf(clean);
    if (existingIdx >= 0) {
      this.recentTraceableRequestIds.splice(existingIdx, 1);
    }
    this.recentTraceableRequestIds.unshift(clean);
    if (this.recentTraceableRequestIds.length > 15) {
      this.recentTraceableRequestIds.length = 15;
    }
  }

  setRecoveryQueuePending(count: number): void {
    this.recoveryQueuePending = Math.max(0, Math.round(Number(count) || 0));
  }

  recordRecoveryOutcome(params: { succeeded: boolean; requestId?: string; nowMs?: number }): void {
    const nowMs = params.nowMs ?? Date.now();
    this.trackRequestId(params.requestId);
    this.recoveryAttemptsTotal += 1;
    if (params.succeeded) {
      this.recoveryAttemptsSucceeded += 1;
      this.consecutiveAiFailures = 0;
      this.lastAiSuccessMs = nowMs;
      this.lastRecoverySuccessMs = nowMs;
      this.markAiErrorsRecovered(params.requestId);
    }
  }

  recordProviderProbe(params: {
    status: ProviderProbeSnapshot['status'];
    latencyMs: number | null;
    model: string | null;
    poolResults?: ProviderPoolProbeResult[];
    message: string;
    nowMs?: number;
  }): ProviderProbeSnapshot {
    const nowMs = params.nowMs ?? Date.now();
    const classification: HealthClassification =
      params.status === 'healthy'
        ? 'GREEN'
        : params.status === 'unavailable'
          ? 'RED'
          : 'AMBER';
    this.providerProbe = {
      status: params.status,
      classification,
      checkedAt: new Date(nowMs).toISOString(),
      latencyMs: params.latencyMs !== null ? Math.max(0, Math.round(params.latencyMs)) : null,
      model: params.model,
      ...(params.poolResults ? { poolResults: params.poolResults } : {}),
      message: sanitizeDiagnosticText(params.message, 220),
    };
    if (typeof params.latencyMs === 'number' && Number.isFinite(params.latencyMs) && params.latencyMs >= 0) {
      this.aiProviderLatenciesMs.push(Math.round(params.latencyMs));
      if (this.aiProviderLatenciesMs.length > MAX_AI_LATENCY_BUFFER) {
        this.aiProviderLatenciesMs.splice(0, this.aiProviderLatenciesMs.length - MAX_AI_LATENCY_BUFFER);
      }
    }
    if (params.status === 'healthy') {
      this.consecutiveAiFailures = 0;
      this.lastAiSuccessMs = nowMs;
      if (this.recoveryQueuePending === 0) {
        this.lastRecoverySuccessMs = null;
      }
      this.markAiErrorsRecovered();
    }
    return this.providerProbe;
  }

  getProviderProbeSnapshot(): ProviderProbeSnapshot {
    return this.providerProbe;
  }

  private markAiErrorsRecovered(requestId?: string): void {
    for (let i = 0; i < this.errors.length; i++) {
      const e = this.errors[i];
      if (e.category !== 'ai_model') continue;
      const matchesReq = requestId ? e.requestId === requestId : e.finalStatus === 'open' || e.finalStatus === 'in_progress';
      if (matchesReq && (e.recoveryStatus === 'failed' || e.recoveryStatus === 'retrying')) {
        this.errors[i] = {
          ...e,
          recoveryStatus: 'recovered',
          finalStatus: 'resolved',
          recoveryAttempt: 'Automatically recovered after upstream provider health returned.',
        };
        this.recoveredErrorsCount += 1;
      }
    }
  }

  setMaintenanceMode(enabled: boolean, reason?: string): void {
    this.maintenanceMode = Boolean(enabled);
    this.maintenanceReason =
      this.maintenanceMode && typeof reason === 'string' && reason.trim()
        ? sanitizeDiagnosticText(reason, 180)
        : undefined;
  }

  isMaintenanceMode(): boolean {
    return this.maintenanceMode;
  }

  setDependencyChecks(partial: Partial<DependencyChecksState>): void {
    this.checks = {
      ...this.checks,
      ...partial,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  recordError(input: RecordErrorInput): StructuredErrorRecord {
    const nowIso = new Date().toISOString();
    const errorId = generateTrackingId('err');
    const requestId = input.requestId || generateTrackingId('req');
    const correlationId = input.correlationId || requestId;
    const summary = sanitizeDiagnosticText(input.summary, 200) || 'Unexpected system error';
    const diagnostic = sanitizeDiagnosticText(
      input.diagnostic !== undefined ? input.diagnostic : input.summary,
      360
    );
    const matched = matchKnowledgeBase(`${summary} ${diagnostic} ${input.httpStatus ?? ''}`, input.category);

    const priority: ErrorPriority =
      input.priority ??
      classifyErrorPriority({
        severity: input.severity,
        category: input.category,
        recoveryStatus: input.recoveryStatus,
      });
    const finalStatus: StructuredErrorRecord['finalStatus'] =
      input.recoveryStatus === 'recovered' || input.recoveryStatus === 'prevented'
        ? 'resolved'
        : input.recoveryStatus === 'fallback_used'
          ? 'mitigated'
          : input.recoveryStatus === 'retrying'
            ? 'in_progress'
            : 'open';

    const record: StructuredErrorRecord = {
      errorId,
      requestId,
      correlationId,
      category: input.category,
      timestamp: nowIso,
      component: sanitizeDiagnosticText(input.component, 80) || 'system',
      severity: input.severity,
      priority,
      recoveryStatus: input.recoveryStatus,
      summary,
      diagnostic,
      rootCause: input.rootCause
        ? sanitizeDiagnosticText(input.rootCause, 240)
        : matched?.rootCause,
      recoveryAttempt: input.recoveryAttempt
        ? sanitizeDiagnosticText(input.recoveryAttempt, 200)
        : input.recoveryStatus === 'retrying'
          ? 'Automatic exponential backoff retry queued'
          : input.recoveryStatus === 'fallback_used'
            ? 'Activated alternate fallback tier'
            : input.recoveryStatus === 'recovered'
              ? 'Transient fault recovered automatically'
              : input.recoveryStatus === 'prevented'
                ? 'Blocked by pre-flight validation or guard'
                : 'No automatic recovery possible; requires review',
      finalStatus,
      ...(input.executionContext
        ? { executionContext: sanitizeDiagnosticText(input.executionContext, 160) }
        : {}),
      httpStatus: input.httpStatus,
      knowledgeId: matched?.id,
      source: input.source ?? 'backend',
    };

    this.errors.push(record);
    if (this.errors.length > MAX_ERRORS_BUFFER) {
      this.errors.splice(0, this.errors.length - MAX_ERRORS_BUFFER);
    }

    this.totalErrorsCount += 1;
    this.categoryCounts[input.category] = (this.categoryCounts[input.category] ?? 0) + 1;
    this.priorityCounts[priority] = (this.priorityCounts[priority] ?? 0) + 1;

    if (
      input.recoveryStatus === 'recovered' ||
      input.recoveryStatus === 'fallback_used' ||
      input.recoveryStatus === 'prevented'
    ) {
      this.recoveredErrorsCount += 1;
    }

    if (input.source === 'frontend' || input.category === 'frontend') {
      this.frontendExceptions += 1;
    } else {
      this.backendExceptions += 1;
    }

    if (input.category === 'document') {
      this.fileProcessingFailures += 1;
    }

    if (matched) {
      const prev = this.kbCounts.get(matched.id);
      this.kbCounts.set(matched.id, {
        count: (prev?.count ?? 0) + 1,
        lastSeenAt: nowIso,
      });
    }

    return record;
  }

  recordApiRequest(params: { path: string; statusCode: number; durationMs: number }): void {
    const safeDuration = Math.max(0, Math.round(Number.isFinite(params.durationMs) ? params.durationMs : 0));
    const ok = params.statusCode < 500;
    this.totalApiRequests += 1;
    if (params.statusCode >= 500) {
      this.failedApiRequests += 1;
    }
    this.apiLatencies.push({
      timestamp: new Date().toISOString(),
      durationMs: safeDuration,
      ok,
      label: sanitizeDiagnosticText(params.path.split('?')[0], 48),
    });
    if (this.apiLatencies.length > MAX_API_LATENCY_BUFFER) {
      this.apiLatencies.splice(0, this.apiLatencies.length - MAX_API_LATENCY_BUFFER);
    }
  }

  recordAiAttempt(params: {
    succeeded: boolean;
    failureReason?: AiFailureReason;
    httpStatus?: number;
    durationMs?: number;
    requestId?: string;
    nowMs?: number;
  }): void {
    if (params.failureReason === 'cancelled') {
      return;
    }
    const nowMs = params.nowMs ?? Date.now();
    this.trackRequestId(params.requestId);
    if (typeof params.durationMs === 'number' && Number.isFinite(params.durationMs) && params.durationMs >= 0) {
      this.aiProviderLatenciesMs.push(Math.round(params.durationMs));
      if (this.aiProviderLatenciesMs.length > MAX_AI_LATENCY_BUFFER) {
        this.aiProviderLatenciesMs.splice(0, this.aiProviderLatenciesMs.length - MAX_AI_LATENCY_BUFFER);
      }
    }
    if (typeof params.httpStatus === 'number' && Number.isFinite(params.httpStatus)) {
      const key = String(Math.round(params.httpStatus));
      this.upstreamHttpStatusCounts[key] = (this.upstreamHttpStatusCounts[key] ?? 0) + 1;
    } else if (params.succeeded) {
      this.upstreamHttpStatusCounts['200'] = (this.upstreamHttpStatusCounts['200'] ?? 0) + 1;
    }
    this.totalAiProviderAttempts += 1;
    if (params.succeeded) {
      this.successfulAiProviderAttempts += 1;
      this.consecutiveAiFailures = 0;
      this.lastAiSuccessMs = nowMs;
      if (params.requestId) {
        this.markAiErrorsRecovered(params.requestId);
      }
    } else {
      this.consecutiveAiFailures += 1;
      this.lastAiFailureMs = nowMs;
      if (params.failureReason) {
        this.aiFailureReasonCounts[params.failureReason] =
          (this.aiFailureReasonCounts[params.failureReason] ?? 0) + 1;
      }
    }
  }

  recordAiGeneration(params: {
    durationMs: number;
    ttftMs?: number | null;
    succeeded: boolean;
    cancelled?: boolean;
    retriesUsed?: number;
    fallbackUsed?: boolean;
    failureReason?: AiFailureReason;
    requestId?: string;
    nowMs?: number;
  }): void {
    if (params.cancelled) {
      this.cancelledAiGenerations += 1;
      this.aiFailureReasonCounts.cancelled += 1;
      return;
    }
    const nowMs = params.nowMs ?? Date.now();
    this.trackRequestId(params.requestId);
    this.totalAiGenerations += 1;
    if (params.succeeded) {
      this.successfulAiGenerations += 1;
      this.consecutiveAiFailures = 0;
      this.lastAiSuccessMs = nowMs;
      // Clear active open AI outages once subsequent generation succeeds cleanly
      this.markAiErrorsRecovered();
    } else {
      this.consecutiveAiFailures += 1;
      this.lastAiFailureMs = nowMs;
      if (params.failureReason) {
        this.aiFailureReasonCounts[params.failureReason] =
          (this.aiFailureReasonCounts[params.failureReason] ?? 0) + 1;
      }
    }
    if (params.retriesUsed && params.retriesUsed > 0) {
      this.aiRetriesCount += params.retriesUsed;
    }
    if (params.fallbackUsed) {
      this.aiFallbacksCount += 1;
    }
    const safeDuration = Math.max(0, Math.round(Number.isFinite(params.durationMs) ? params.durationMs : 0));
    this.aiLatenciesMs.push(safeDuration);
    if (this.aiLatenciesMs.length > MAX_AI_LATENCY_BUFFER) {
      this.aiLatenciesMs.splice(0, this.aiLatenciesMs.length - MAX_AI_LATENCY_BUFFER);
    }
    if (typeof params.ttftMs === 'number' && Number.isFinite(params.ttftMs) && params.ttftMs >= 0) {
      this.aiTtftLatenciesMs.push(Math.round(params.ttftMs));
      if (this.aiTtftLatenciesMs.length > MAX_AI_LATENCY_BUFFER) {
        this.aiTtftLatenciesMs.splice(0, this.aiTtftLatenciesMs.length - MAX_AI_LATENCY_BUFFER);
      }
    }
  }

  recordDuplicatePrevented(): void {
    this.duplicatesPrevented += 1;
  }

  recordTokenUsage(params: {
    model: string;
    inputTokens?: number;
    outputTokens?: number;
  }): void {
    const model = sanitizeDiagnosticText(params.model, 64) || 'unknown';
    const input = Math.max(0, Math.round(Number(params.inputTokens) || 0));
    const output = Math.max(0, Math.round(Number(params.outputTokens) || 0));
    const prev = this.modelTokens.get(model) ?? {
      model,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
    prev.requests += 1;
    prev.inputTokens += input;
    prev.outputTokens += output;
    prev.totalTokens += input + output;
    this.modelTokens.set(model, prev);
  }

  recordRagQuery(params: { durationMs: number; cacheHit: boolean; hitsCount: number }): void {
    this.ragTotalQueries += 1;
    this.ragTotalHits += Math.max(0, Math.round(Number(params.hitsCount) || 0));
    if (params.cacheHit) this.ragCacheHits += 1;
    const ms = Math.max(0, Math.round(Number.isFinite(params.durationMs) ? params.durationMs : 0));
    this.ragLatenciesMs.push(ms);
    if (this.ragLatenciesMs.length > MAX_AI_LATENCY_BUFFER) {
      this.ragLatenciesMs.splice(0, this.ragLatenciesMs.length - MAX_AI_LATENCY_BUFFER);
    }
  }

  recordSpecialistRoute(agentId: string, agentName: string): void {
    const id = sanitizeDiagnosticText(agentId, 64) || 'general';
    const name = sanitizeDiagnosticText(agentName, 96) || id;
    const prev = this.specialistCounts.get(id);
    if (prev) {
      prev.count += 1;
    } else {
      this.specialistCounts.set(id, { agentId: id, agentName: name, count: 1 });
    }
  }

  recordSecurityEvent(kind: SecurityTelemetryEventKind): void {
    this.securityEventCounts[kind] = (this.securityEventCounts[kind] ?? 0) + 1;
  }

  private computeComponentStatuses(
    nowMs: number,
    context?: Pick<
      Phase2DiagnosticsContext,
      'circuitBreakers' | 'orchestration' | 'recoverySummary' | 'aiQueue'
    >
  ): ComponentStatusItem[] {
    const window15m = nowMs - 15 * 60_000;
    const recent = this.errors.filter((e) => Date.parse(e.timestamp) >= window15m);

    const recentFrontendFailed = recent.filter(
      (e) => e.source === 'frontend' && e.recoveryStatus === 'failed'
    ).length;
    const recentBackendFailed = recent.filter(
      (e) => e.source !== 'frontend' && e.category === 'internal' && e.recoveryStatus === 'failed'
    ).length;
    const lastSuccessBaseline = this.lastAiSuccessMs ?? 0;
    const activeUnrecoveredAiFailed = recent.filter(
      (e) =>
        e.category === 'ai_model' &&
        e.recoveryStatus === 'failed' &&
        e.finalStatus === 'open' &&
        Date.parse(e.timestamp) > lastSuccessBaseline
    ).length;
    const recentAiRecovered = recent.filter(
      (e) =>
        e.category === 'ai_model' &&
        (e.recoveryStatus === 'recovered' || e.recoveryStatus === 'fallback_used')
    ).length;

    const breakers = context?.circuitBreakers ?? [];
    const openBreakers = breakers.filter((cb) => cb.state === 'open');
    const halfOpenBreakers = breakers.filter((cb) => cb.state === 'half_open');
    const allBreakersOpen = breakers.length > 0 && openBreakers.length === breakers.length;
    const pendingRecoveryCount =
      (context?.recoverySummary?.pendingCount ?? 0) +
      (context?.recoverySummary?.recoveringCount ?? 0) +
      this.recoveryQueuePending;
    const recentlyRecovered =
      this.lastRecoverySuccessMs !== null && nowMs - this.lastRecoverySuccessMs <= 45_000;

    const apiRecent = this.apiLatencies.slice(-30);
    const api5xxCount = apiRecent.filter((p) => !p.ok).length;

    const frontendStatus: ComponentHealthState =
      recentFrontendFailed >= 3 ? 'attention' : recentFrontendFailed > 0 ? 'degraded' : 'healthy';

    const backendStatus: ComponentHealthState =
      recentBackendFailed >= 3 ? 'attention' : recentBackendFailed > 0 ? 'degraded' : 'healthy';

    const queueTimedOut = (context?.aiQueue?.totalTimedOut ?? 0) > 0;
    const queueActiveSaturated =
      Boolean(context?.aiQueue) &&
      context!.aiQueue!.queuedCount > Math.max(8, Math.floor(context!.aiQueue!.maxQueueSize * 0.6));

    const aiServiceStatus: ComponentHealthState = !this.checks.aiConfigured
      ? 'attention'
      : activeUnrecoveredAiFailed >= 3 || this.consecutiveAiFailures >= 3 || allBreakersOpen
        ? 'attention'
        : activeUnrecoveredAiFailed > 0 ||
            pendingRecoveryCount > 0 ||
            recentlyRecovered ||
            queueActiveSaturated
          ? 'degraded'
          : 'healthy';

    const probeUnavailable = this.providerProbe.status === 'unavailable';
    const probeDegraded = this.providerProbe.status === 'degraded';
    const aiProviderStatus: ComponentHealthState = !this.checks.aiConfigured
      ? 'attention'
      : allBreakersOpen || this.consecutiveAiFailures >= 3 || activeUnrecoveredAiFailed >= 3 || probeUnavailable
        ? 'attention'
        : openBreakers.length > 0 ||
            halfOpenBreakers.length > 0 ||
            this.consecutiveAiFailures > 0 ||
            activeUnrecoveredAiFailed > 0 ||
            probeDegraded
          ? 'degraded'
          : 'healthy';

    const orchSnap = context?.orchestration;
    const orchFailureRatePct =
      orchSnap && orchSnap.totalRuns > 0
        ? Math.round((orchSnap.failedRuns / orchSnap.totalRuns) * 1000) / 10
        : 0;
    const orchStatus: ComponentHealthState =
      orchSnap && orchSnap.totalRuns >= 3 && orchFailureRatePct >= 50
        ? 'attention'
        : orchSnap && orchSnap.failedRuns > 0 && (this.consecutiveAiFailures > 0 || openBreakers.length > 0)
          ? 'degraded'
          : 'healthy';

    const apiStatus: ComponentHealthState =
      api5xxCount >= 5 ? 'attention' : api5xxCount > 0 ? 'degraded' : 'healthy';

    const storageStatus: ComponentHealthState = this.checks.storageHealthy ? 'healthy' : 'attention';

    const aiServiceClassification: HealthClassification =
      aiServiceStatus === 'attention'
        ? 'RED'
        : pendingRecoveryCount > 0 || recentlyRecovered
          ? 'RECOVERING'
          : classifyHealthState(aiServiceStatus);
    const aiProviderClassification: HealthClassification =
      halfOpenBreakers.length > 0 && !allBreakersOpen && !probeUnavailable
        ? 'RECOVERING'
        : classifyHealthState(aiProviderStatus);

    return [
      {
        id: 'frontend',
        label: 'Frontend UI',
        status: frontendStatus,
        classification: classifyHealthState(frontendStatus),
        detail:
          recentFrontendFailed === 0
            ? 'Error boundaries active · 0 unhandled failures (15m)'
            : `${recentFrontendFailed} client exception${recentFrontendFailed === 1 ? '' : 's'} reported (15m)`,
      },
      {
        id: 'backend',
        label: 'Backend Core',
        status: backendStatus,
        classification: classifyHealthState(backendStatus),
        detail:
          recentBackendFailed === 0
            ? this.checks.workerRunning
              ? 'Express API & background worker operational'
              : 'Express API operational'
            : `${recentBackendFailed} unhandled server exception${recentBackendFailed === 1 ? '' : 's'} (15m)`,
      },
      {
        id: 'aiService',
        label: 'AI Service',
        status: aiServiceStatus,
        classification: aiServiceClassification,
        detail: !this.checks.aiConfigured
          ? 'API key environment variable not configured'
          : allBreakersOpen
            ? `All ${breakers.length} AI model pools cooling down · recovery queued (${pendingRecoveryCount})`
            : activeUnrecoveredAiFailed > 0 || this.consecutiveAiFailures > 0
              ? `${Math.max(activeUnrecoveredAiFailed, this.consecutiveAiFailures)} active pipeline failure${Math.max(activeUnrecoveredAiFailed, this.consecutiveAiFailures) === 1 ? '' : 's'} · retry & fallback active`
              : pendingRecoveryCount > 0
                ? `Recovering ${pendingRecoveryCount} preserved prompt${pendingRecoveryCount === 1 ? '' : 's'}`
                : recentlyRecovered
                  ? 'Recovery completed · confirming baseline stability'
                  : queueActiveSaturated
                    ? `Execution queue handling high demand (${context?.aiQueue?.queuedCount ?? 0} queued)`
                    : recentAiRecovered > 0
                      ? `Healthy · ${recentAiRecovered} transient spike${recentAiRecovered === 1 ? '' : 's'} auto-recovered${queueTimedOut ? '' : ''}`
                      : 'Resilience ladder, timeout guards & queue active',
      },
      {
        id: 'aiProvider',
        label: 'AI Provider',
        status: aiProviderStatus,
        classification: aiProviderClassification,
        detail: !this.checks.aiConfigured
          ? 'Missing provider credential'
          : allBreakersOpen || probeUnavailable
            ? this.providerProbe.status === 'unavailable'
              ? this.providerProbe.message
              : 'Upstream pools temporarily circuit-broken'
            : openBreakers.length > 0
              ? `${openBreakers.map((b) => b.name).join(', ')} cooling down · fallback pool serving`
              : halfOpenBreakers.length > 0
                ? 'Probing upstream provider recovery'
                : probeDegraded
                  ? this.providerProbe.message
                  : this.providerProbe.status === 'healthy' && this.providerProbe.latencyMs !== null
                    ? `Verified reachable (${this.providerProbe.latencyMs}ms · ${this.providerProbe.model ?? 'primary'})`
                    : 'Primary & fallback model pools reachable',
      },
      {
        id: 'orchestration',
        label: 'Orchestration',
        status: orchStatus,
        classification: classifyHealthState(orchStatus),
        detail: orchSnap
          ? `${orchSnap.totalRuns} run${orchSnap.totalRuns === 1 ? '' : 's'} · ${orchSnap.avgAgentsPerRequest} avg agents · ${orchFailureRatePct}% failure`
          : 'Need-based specialist routing & bounded concurrency ready',
      },
      {
        id: 'api',
        label: 'API Gateway',
        status: apiStatus,
        classification: classifyHealthState(apiStatus),
        detail:
          api5xxCount === 0
            ? `${this.totalApiRequests} request${this.totalApiRequests === 1 ? '' : 's'} tracked · 0 recent 5xx`
            : `${api5xxCount} server error${api5xxCount === 1 ? '' : 's'} in last ${apiRecent.length} calls`,
      },
      {
        id: 'storage',
        label: 'Workspace Storage',
        status: storageStatus,
        classification: classifyHealthState(storageStatus),
        detail: this.checks.storageMessage,
      },
    ];
  }

  private rollUpStatus(components: ComponentStatusItem[]): ComponentHealthState {
    if (components.some((c) => c.status === 'attention')) return 'attention';
    if (components.some((c) => c.status === 'degraded')) return 'degraded';
    return 'healthy';
  }

  private computeOperationalState(
    components: ComponentStatusItem[],
    nowMs: number,
    context?: Pick<Phase2DiagnosticsContext, 'circuitBreakers' | 'recoverySummary'>
  ): OperationalState {
    if (this.maintenanceMode) return 'maintenance';
    const hasFailed = components.some((c) => c.status === 'attention');
    if (hasFailed) return 'failed';

    const circuitBreakers = context?.circuitBreakers ?? [];
    const window5m = nowMs - 5 * 60_000;
    const recent5m = this.errors.filter((e) => Date.parse(e.timestamp) >= window5m);
    const activeRetries = recent5m.some((e) => e.recoveryStatus === 'retrying');
    const halfOpenBreaker = circuitBreakers.some((cb) => cb.state === 'half_open');
    const openBreaker = circuitBreakers.some((cb) => cb.state === 'open');
    const pendingRecoveryCount =
      (context?.recoverySummary?.pendingCount ?? 0) +
      (context?.recoverySummary?.recoveringCount ?? 0) +
      this.recoveryQueuePending;
    const recentlyRecovered =
      this.lastRecoverySuccessMs !== null && nowMs - this.lastRecoverySuccessMs <= 45_000;

    if (activeRetries || halfOpenBreaker || pendingRecoveryCount > 0 || recentlyRecovered) {
      return 'recovering';
    }
    if (openBreaker) return 'degraded';

    const hasDegraded = components.some((c) => c.status === 'degraded');
    if (hasDegraded) {
      return 'degraded';
    }
    return 'operational';
  }

  getPublicHealth(
    context?: Pick<
      Phase2DiagnosticsContext,
      'circuitBreakers' | 'orchestration' | 'recoverySummary' | 'aiQueue'
    >
  ): PublicHealthSummary {
    const nowMs = Date.now();
    const components = this.computeComponentStatuses(nowMs, context);
    const overall = this.rollUpStatus(components);
    const operationalState = this.computeOperationalState(components, nowMs, context);
    const apiComp = components.find((c) => c.id === 'api')?.status ?? 'healthy';
    const storageComp = components.find((c) => c.id === 'storage')?.status ?? 'healthy';
    return {
      ok: storageComp !== 'attention' && !this.maintenanceMode,
      status: overall,
      operationalState,
      healthClassification: classifyHealthState(operationalState),
      maintenanceMode: this.maintenanceMode,
      ...(this.maintenanceReason ? { maintenanceReason: this.maintenanceReason } : {}),
      uptimeSec: Math.max(0, Math.floor((nowMs - this.startedAtMs) / 1000)),
      timestamp: new Date(nowMs).toISOString(),
      providerProbe: this.providerProbe,
      checks: {
        api: apiComp,
        storage: storageComp,
        aiConfigured: this.checks.aiConfigured,
        workerRunning: this.checks.workerRunning,
      },
    };
  }

  getDiagnosticsSnapshot(context?: Phase2DiagnosticsContext): SystemHealthSnapshot {
    const nowMs = Date.now();
    const components = this.computeComponentStatuses(nowMs, context);
    const overallStatus = this.rollUpStatus(components);
    const operationalState = this.computeOperationalState(components, nowMs, context);

    const apiDurations = this.apiLatencies.map((p) => p.durationMs);
    const sortedApi = [...apiDurations].sort((a, b) => a - b);
    const apiAvgMs =
      apiDurations.length > 0
        ? Math.round(apiDurations.reduce((acc, v) => acc + v, 0) / apiDurations.length)
        : 0;
    const sortedAi = [...this.aiLatenciesMs].sort((a, b) => a - b);
    const aiAvgMs =
      this.aiLatenciesMs.length > 0
        ? Math.round(this.aiLatenciesMs.reduce((acc, v) => acc + v, 0) / this.aiLatenciesMs.length)
        : 0;
    const sortedProvider = [...this.aiProviderLatenciesMs].sort((a, b) => a - b);
    const aiProviderLatencyAvgMs =
      this.aiProviderLatenciesMs.length > 0
        ? Math.round(
            this.aiProviderLatenciesMs.reduce((acc, v) => acc + v, 0) /
              this.aiProviderLatenciesMs.length
          )
        : aiAvgMs;
    const aiProviderLatencyP95Ms =
      sortedProvider.length > 0 ? percentile(sortedProvider, 0.95) : percentile(sortedAi, 0.95);
    const sortedTtft = [...this.aiTtftLatenciesMs].sort((a, b) => a - b);
    const aiTtftAvgMs =
      this.aiTtftLatenciesMs.length > 0
        ? Math.round(
            this.aiTtftLatenciesMs.reduce((acc, v) => acc + v, 0) / this.aiTtftLatenciesMs.length
          )
        : 0;
    const aiCompletionRatePct =
      this.totalAiGenerations > 0
        ? Math.round((this.successfulAiGenerations / this.totalAiGenerations) * 1000) / 10
        : 100;
    const aiFallbackRatePct =
      this.totalAiGenerations > 0
        ? Math.round((this.aiFallbacksCount / this.totalAiGenerations) * 1000) / 10
        : 0;
    const aiProviderAvailabilityPct =
      this.totalAiProviderAttempts > 0
        ? Math.round((this.successfulAiProviderAttempts / this.totalAiProviderAttempts) * 1000) / 10
        : 100;
    const aiProviderFailureRatePct =
      this.totalAiProviderAttempts > 0
        ? Math.round((100 - aiProviderAvailabilityPct) * 10) / 10
        : 0;

    const window15m = nowMs - 15 * 60_000;
    const activeErrorsLast15m = this.errors.filter(
      (e) =>
        Date.parse(e.timestamp) >= window15m &&
        e.recoveryStatus === 'failed' &&
        e.finalStatus === 'open'
    ).length;

    const recoveryRatePct =
      this.totalErrorsCount > 0
        ? Math.round((this.recoveredErrorsCount / this.totalErrorsCount) * 100)
        : 100;

    let memoryRssMb = 0;
    let memoryHeapUsedMb = 0;
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      const mem = process.memoryUsage();
      memoryRssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
      memoryHeapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
    }

    const knowledgeBase: KnowledgeBaseSummary[] = ERROR_KNOWLEDGE_BASE.map((entry) => {
      const stats = this.kbCounts.get(entry.id);
      return {
        id: entry.id,
        title: entry.title,
        category: entry.category,
        rootCause: entry.rootCause,
        verifiedResolution: entry.verifiedResolution,
        preventiveControl: entry.preventiveControl,
        occurrences: stats?.count ?? 0,
        lastSeenAt: stats?.lastSeenAt ?? null,
      };
    }).sort((a, b) => b.occurrences - a.occurrences);

    const byModel = [...this.modelTokens.values()].sort((a, b) => b.totalTokens - a.totalTokens);
    const totalInput = byModel.reduce((acc, m) => acc + m.inputTokens, 0);
    const totalOutput = byModel.reduce((acc, m) => acc + m.outputTokens, 0);

    const ragAvgMs =
      this.ragLatenciesMs.length > 0
        ? Math.round(this.ragLatenciesMs.reduce((acc, v) => acc + v, 0) / this.ragLatenciesMs.length)
        : 0;
    const avgHitsPerQuery =
      this.ragTotalQueries > 0
        ? Math.round((this.ragTotalHits / this.ragTotalQueries) * 10) / 10
        : 0;
    const ragCacheHitRatePct =
      context?.ragCache
        ? context.ragCache.hitRatePct
        : this.ragTotalQueries > 0
          ? Math.round((this.ragCacheHits / this.ragTotalQueries) * 100)
          : 0;

    const workflows = context?.workflows ?? {
      total: 0,
      failed: 0,
      awaitingApproval: 0,
      running: 0,
    };
    const feedback = context?.feedback ?? {
      total: 0,
      positive: 0,
      negative: 0,
      positiveRatePct: 100,
    };
    const knowledge = context?.knowledge ?? {
      totalDocs: 0,
      outdatedDocs: 0,
      qualityIssues: 0,
    };
    const rateLimiter = context?.rateLimiter ?? {
      chatBlocked: 0,
      chatTrackedKeys: 0,
      apiBlocked: 0,
      apiTrackedKeys: 0,
    };

    const alerts: SystemAlertItem[] = [];
    if (!this.checks.aiConfigured) {
      alerts.push({
        id: 'alert_ai_key',
        severity: 'critical',
        title: 'AI Service API key missing',
        detail: 'Configure GEMINI_API_KEY in the server environment to enable live AI responses and drafting.',
      });
    }
    if (!this.checks.storageHealthy) {
      alerts.push({
        id: 'alert_storage',
        severity: 'critical',
        title: 'Workspace storage check failed',
        detail: this.checks.storageMessage,
      });
    }
    if (activeErrorsLast15m >= 3) {
      alerts.push({
        id: 'alert_errors_15m',
        severity: 'critical',
        title: `${activeErrorsLast15m} unrecovered failures in the last 15 minutes`,
        detail: 'Inspect the structured error log below and review matched Error Knowledge Base resolutions.',
      });
    }
    if (workflows.failed > 0) {
      alerts.push({
        id: 'alert_failed_workflows',
        severity: 'warning',
        title: `${workflows.failed} failed autonomous workflow${workflows.failed === 1 ? '' : 's'}`,
        detail: 'Open Tasks & Playbooks to inspect failed step logs or trigger recovery retry.',
      });
    }
    if (this.securityEventCounts.injection_blocked > 0) {
      alerts.push({
        id: 'alert_injection',
        severity: 'warning',
        title: `${this.securityEventCounts.injection_blocked} high-risk prompt injection attempt${this.securityEventCounts.injection_blocked === 1 ? '' : 's'} blocked`,
        detail: 'Review Security & RBAC audit records for actor and rule details.',
      });
    }
    if (knowledge.outdatedDocs > 0) {
      alerts.push({
        id: 'alert_outdated_kb',
        severity: 'warning',
        title: `${knowledge.outdatedDocs} outdated knowledge document${knowledge.outdatedDocs === 1 ? '' : 's'} in repository`,
        detail: 'Outdated documents are penalized during RAG retrieval. Review or archive them in Knowledge & RAG.',
      });
    }

    const timeoutFrequencyPct =
      this.totalAiProviderAttempts > 0
        ? Math.round((this.aiFailureReasonCounts.timeout_504 / this.totalAiProviderAttempts) * 1000) / 10
        : 0;
    const promptRecoverySuccessRatePct =
      context?.recoverySummary
        ? context.recoverySummary.recoverySuccessRatePct
        : this.recoveryAttemptsTotal > 0
          ? Math.round((this.recoveryAttemptsSucceeded / this.recoveryAttemptsTotal) * 1000) / 10
          : 100;
    const recoveryQueuePending =
      (context?.recoverySummary?.pendingCount ?? 0) +
      (context?.recoverySummary?.recoveringCount ?? 0) ||
      this.recoveryQueuePending;

    return {
      generatedAt: new Date(nowMs).toISOString(),
      uptimeSec: Math.max(0, Math.floor((nowMs - this.startedAtMs) / 1000)),
      overallStatus,
      operationalState,
      healthClassification: classifyHealthState(operationalState),
      maintenanceMode: this.maintenanceMode,
      ...(this.maintenanceReason ? { maintenanceReason: this.maintenanceReason } : {}),
      errorsByPriority: { ...this.priorityCounts },
      components,
      providerProbe: this.providerProbe,
      metrics: {
        totalApiRequests: this.totalApiRequests,
        failedApiRequests: this.failedApiRequests,
        apiAvgMs,
        apiP50Ms: percentile(sortedApi, 0.5),
        apiP95Ms: percentile(sortedApi, 0.95),
        totalAiGenerations: this.totalAiGenerations,
        successfulAiGenerations: this.successfulAiGenerations,
        cancelledAiGenerations: this.cancelledAiGenerations,
        aiAvgMs,
        aiP95Ms: percentile(sortedAi, 0.95),
        aiTtftAvgMs,
        aiTtftP95Ms: percentile(sortedTtft, 0.95),
        aiRetriesCount: this.aiRetriesCount,
        aiFallbacksCount: this.aiFallbacksCount,
        aiCompletionRatePct,
        aiFallbackRatePct,
        aiProviderAvailabilityPct,
        aiProviderSuccessRatePct: aiProviderAvailabilityPct,
        aiProviderFailureRatePct,
        aiProviderLatencyAvgMs,
        aiProviderLatencyP95Ms,
        aiProviderAttemptsTotal: this.totalAiProviderAttempts,
        aiTimeoutCount: this.aiFailureReasonCounts.timeout_504,
        aiFailureReasons: { ...this.aiFailureReasonCounts },
        recoveryRatePct,
        duplicatesPrevented: this.duplicatesPrevented,
        fileProcessingFailures: this.fileProcessingFailures,
        frontendExceptions: this.frontendExceptions,
        backendExceptions: this.backendExceptions,
        activeErrorsLast15m,
        memoryRssMb,
        memoryHeapUsedMb,
        upstreamHttpStatusCounts: { ...this.upstreamHttpStatusCounts },
        avgAgentLatencyMs: context?.orchestration?.latency.avgTotalMs || aiAvgMs,
        totalTokensUsed: totalInput + totalOutput,
        timeoutFrequencyPct,
        recoveryQueuePending,
        promptRecoverySuccessRatePct,
        recentRequestIds: [...this.recentTraceableRequestIds],
      },
      errorsByCategory: { ...this.categoryCounts },
      recentApiLatencies: this.apiLatencies.slice(-30),
      recentErrors: [...this.errors].reverse().slice(0, 50),
      knowledgeBase,
      checks: { ...this.checks },
      phase2: {
        tokens: {
          totalInput,
          totalOutput,
          totalTokens: totalInput + totalOutput,
          byModel,
        },
        rag: {
          totalQueries: this.ragTotalQueries,
          avgLatencyMs: ragAvgMs,
          avgHitsPerQuery,
          cacheHits: context?.ragCache?.hits ?? this.ragCacheHits,
          cacheHitRatePct: ragCacheHitRatePct,
          cacheSize: context?.ragCache?.size ?? 0,
          cacheMaxEntries: context?.ragCache?.maxEntries ?? 64,
        },
        specialistRouting: [...this.specialistCounts.values()].sort((a, b) => b.count - a.count),
        securityEvents: { ...this.securityEventCounts },
        rateLimiter,
        workflows,
        feedback,
        knowledge,
        encryptionAtRestEnabled: Boolean(context?.encryptionAtRestEnabled),
        ...(context?.itms ? { itms: context.itms } : {}),
        ...(context?.storageHealth ? { storageHealth: context.storageHealth } : {}),
        ...(context?.circuitBreakers ? { circuitBreakers: context.circuitBreakers } : {}),
        ...(context?.orchestration ? { orchestration: context.orchestration } : {}),
        ...(context?.aiQueue ? { aiQueue: context.aiQueue } : {}),
        ...(context?.recoverySummary ? { recoverySummary: context.recoverySummary } : {}),
      },
      alerts,
    };
  }
}

export const systemMonitor = new SystemMonitor();
