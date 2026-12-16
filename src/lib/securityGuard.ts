import crypto from 'node:crypto';
import net from 'node:net';
import {
  DEFAULT_SESSION_GOVERNANCE_POLICY,
  type SessionDurationPreset,
  type SuspiciousSessionAction,
} from './sessionManager.ts';

export type EnterpriseRole =
  | 'admin'
  | 'architect'
  | 'editor'
  | 'operator'
  | 'viewer'
  | 'guest';

export type EnterprisePermission =
  | 'chat.guest'
  | 'dashboard.read'
  | 'tasks.execute'
  | 'tasks.approve'
  | 'tasks.delete'
  | 'schedules.manage'
  | 'memory.write'
  | 'knowledge.read'
  | 'knowledge.write'
  | 'knowledge.delete'
  | 'knowledge.confidential'
  | 'deliverables.generate'
  | 'evaluation.read'
  | 'evaluation.run'
  | 'evaluation.approve_proposal'
  | 'security.read'
  | 'security.manage'
  | 'users.manage'
  | 'analytics.admin'
  | 'retention.purge'
  | 'connectors.read'
  | 'connectors.test'
  | 'delegations.manage'
  | 'super_admin.governance';

export interface RoleDefinition {
  id: EnterpriseRole;
  label: string;
  description: string;
  rank: number;
  permissions: EnterprisePermission[];
}

export const ROLE_DEFINITIONS: Record<EnterpriseRole, RoleDefinition> = {
  guest: {
    id: 'guest',
    label: 'Guest Explorer',
    description:
      'Temporary sandboxed guest access for basic AI conversations and general conversational help. Restricted from autonomous workflows, persistent history, settings, profiles, and administration.',
    rank: 0,
    permissions: ['chat.guest'],
  },
  viewer: {
    id: 'viewer',
    label: 'Viewer',
    description: 'Read-only access to approved dashboards, active knowledge documents, evaluation metrics, and connectors. No configuration changes, administrative access, or other users’ private data.',
    rank: 1,
    permissions: [
      'dashboard.read',
      'knowledge.read',
      'evaluation.read',
      'connectors.read',
    ],
  },
  operator: {
    id: 'operator',
    label: 'Operator',
    description: 'Run autonomous tasks, manage schedules, approve operator steps, generate deliverables, and maintain workspace memory.',
    rank: 2,
    permissions: [
      'dashboard.read',
      'tasks.execute',
      'tasks.approve',
      'schedules.manage',
      'memory.write',
      'knowledge.read',
      'deliverables.generate',
      'evaluation.read',
      'security.read',
      'connectors.read',
    ],
  },
  editor: {
    id: 'editor',
    label: 'Editor',
    description: 'Author and edit authorised workspace content, knowledge documents, schedules, and deliverables. Zero access to authentication, identity, security policies, or Super Admin operations.',
    rank: 3,
    permissions: [
      'dashboard.read',
      'tasks.execute',
      'schedules.manage',
      'memory.write',
      'knowledge.read',
      'knowledge.write',
      'deliverables.generate',
      'evaluation.read',
      'connectors.read',
    ],
  },
  architect: {
    id: 'architect',
    label: 'Enterprise Architect',
    description: 'Full operator permissions plus knowledge base authoring/versioning, confidential doc access, regression suite execution, and connector testing.',
    rank: 4,
    permissions: [
      'dashboard.read',
      'tasks.execute',
      'tasks.approve',
      'schedules.manage',
      'memory.write',
      'knowledge.read',
      'knowledge.write',
      'knowledge.confidential',
      'deliverables.generate',
      'evaluation.read',
      'evaluation.run',
      'security.read',
      'connectors.read',
      'connectors.test',
    ],
  },
  admin: {
    id: 'admin',
    label: 'Super Admin / Administrator',
    description: 'Unrestricted workspace governance: protected identity registry, role delegations, custom roles, security policy controls, knowledge deletion, retention purges, and prompt proposal approvals.',
    rank: 5,
    permissions: [
      'dashboard.read',
      'tasks.execute',
      'tasks.approve',
      'tasks.delete',
      'schedules.manage',
      'memory.write',
      'knowledge.read',
      'knowledge.write',
      'knowledge.delete',
      'knowledge.confidential',
      'deliverables.generate',
      'evaluation.read',
      'evaluation.run',
      'evaluation.approve_proposal',
      'security.read',
      'security.manage',
      'users.manage',
      'analytics.admin',
      'retention.purge',
      'connectors.read',
      'connectors.test',
      'delegations.manage',
      'super_admin.governance',
    ],
  },
};

export function normalizeEnterpriseRole(role?: string): EnterpriseRole {
  if (
    role === 'admin' ||
    role === 'architect' ||
    role === 'editor' ||
    role === 'operator' ||
    role === 'viewer' ||
    role === 'guest'
  ) {
    return role;
  }
  if (role === 'super_admin') return 'admin';
  return 'operator';
}

export function hasPermission(role: EnterpriseRole | undefined, permission: EnterprisePermission): boolean {
  if (!role) return false;
  const def = ROLE_DEFINITIONS[normalizeEnterpriseRole(role)];
  return def.permissions.includes(permission);
}

/**
 * Checks whether an active session holds a permission, preferring explicit
 * `effectivePermissions` (custom roles, temporary assumed context, or delegations).
 */
export function hasEffectivePermission(
  params: {
    role?: EnterpriseRole;
    effectivePermissions?: readonly EnterprisePermission[];
  },
  permission: EnterprisePermission
): boolean {
  if (params.role === 'guest') {
    return permission === 'chat.guest';
  }
  if (Array.isArray(params.effectivePermissions) && params.effectivePermissions.length > 0) {
    return params.effectivePermissions.includes(permission);
  }
  return hasPermission(params.role, permission);
}

export function getAllowedDocClassifications(
  role: EnterpriseRole | undefined
): Array<'public' | 'internal' | 'confidential' | 'restricted'> {
  const r = normalizeEnterpriseRole(role);
  if (r === 'guest') return ['public'];
  if (r === 'admin') return ['public', 'internal', 'confidential', 'restricted'];
  if (r === 'architect') return ['public', 'internal', 'confidential'];
  if (r === 'editor') return ['public', 'internal'];
  if (r === 'operator') return ['public', 'internal'];
  return ['public', 'internal'];
}

export interface SecurityPolicyConfig {
  maskSensitiveDataInPrompts: boolean;
  maskSensitiveDataInLogs: boolean;
  blockHighRiskPromptInjection: boolean;
  requireApprovalForSensitiveTools: boolean;
  sessionTtlHours: number;
  retentionDaysTasks: number;
  retentionDaysAuditLogs: number;
  retentionDaysFeedback: number;
  /** Administrator session governance controls (always take precedence over user preferences). */
  maxSessionLifetimeHours?: number;
  defaultSessionPreset?: SessionDurationPreset;
  inactivityTimeoutMinutes?: number;
  allowRememberMe?: boolean;
  allowManualLogoutSession?: boolean;
  maxConcurrentSessions?: number;
  requireMfaForAdmins?: boolean;
  requireMfaForAllUsers?: boolean;
  requireReauthForSensitiveAdmin?: boolean;
  reauthWindowMinutes?: number;
  suspiciousSessionAction?: SuspiciousSessionAction;
  revokeSessionsOnPasswordChange?: boolean;
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicyConfig = {
  maskSensitiveDataInPrompts: false,
  maskSensitiveDataInLogs: true,
  blockHighRiskPromptInjection: true,
  requireApprovalForSensitiveTools: true,
  sessionTtlHours: 24,
  retentionDaysTasks: 90,
  retentionDaysAuditLogs: 365,
  retentionDaysFeedback: 180,
  ...DEFAULT_SESSION_GOVERNANCE_POLICY,
  updatedAt: '2026-01-15T00:00:00.000Z',
  updatedBy: 'system_default',
};

export interface SensitiveFinding {
  type:
    | 'api_key'
    | 'bearer_token'
    | 'private_key'
    | 'password_assignment'
    | 'ssn'
    | 'credit_card'
    | 'email'
    | 'phone'
    | 'iban';
  label: string;
  count: number;
  severity: 'medium' | 'high' | 'critical';
}

export interface SensitiveMaskResult {
  maskedText: string;
  hasSensitiveData: boolean;
  totalFindings: number;
  findings: SensitiveFinding[];
}

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = digits.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Detects and masks credentials, secrets, and regulated PII (SSN, Luhn-verified payment cards,
 * IBAN, private key headers, API keys, Bearer tokens, and optional email/phone fields).
 */
export function detectAndMaskSensitiveData(
  input: string,
  options?: { includeEmailAndPhone?: boolean }
): SensitiveMaskResult {
  const text = typeof input === 'string' ? input : '';
  if (!text) {
    return { maskedText: '', hasSensitiveData: false, totalFindings: 0, findings: [] };
  }

  let masked = text;
  const counts = new Map<SensitiveFinding['type'], { label: string; count: number; severity: SensitiveFinding['severity'] }>();

  const bump = (type: SensitiveFinding['type'], label: string, severity: SensitiveFinding['severity'], delta = 1) => {
    const prev = counts.get(type);
    counts.set(type, { label, severity, count: (prev?.count ?? 0) + delta });
  };

  // Private key PEM blocks
  masked = masked.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    () => {
      bump('private_key', 'Private Key Block', 'critical');
      return '[MASKED_PRIVATE_KEY]';
    }
  );

  // Known API keys / tokens
  masked = masked.replace(
    /\b(AIza[0-9A-Za-z_-]{20,}|sk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{12,})\b/g,
    () => {
      bump('api_key', 'API Key / Cloud Credential', 'critical');
      return '[MASKED_API_KEY]';
    }
  );

  // Bearer tokens
  masked = masked.replace(/\bBearer\s+[0-9A-Za-z._~+/=-]{14,}\b/gi, () => {
    bump('bearer_token', 'Bearer Auth Token', 'critical');
    return 'Bearer [MASKED_TOKEN]';
  });

  // Inline password/secret assignments
  masked = masked.replace(
    /(["']?(?:password|passcode|client_secret|api_secret|db_password|secret_key)["']?\s*[:=]\s*["']?)([^"'\s,;}\]]{4,})/gi,
    (_m, prefix: string, secretVal: string) => {
      if (/^\[(?:MASKED|REDACTED)/i.test(secretVal)) return `${prefix}${secretVal}`;
      bump('password_assignment', 'Inline Password / Secret', 'high');
      return `${prefix}[MASKED_SECRET]`;
    }
  );

  // US SSN (strictly hyphenated 3-2-4 avoiding 000/666/9xx area prefixes)
  masked = masked.replace(/\b(?!000|666|9\d\d)(\d{3})-(?!00)(\d{2})-(?!0000)(\d{4})\b/g, () => {
    bump('ssn', 'Social Security Number (SSN)', 'high');
    return '***-**-[MASKED_SSN]';
  });

  // Payment cards (Luhn-checked to avoid false positives on invoice/employee IDs)
  masked = masked.replace(/\b(?:\d[ -]?){13,19}\b/g, (candidate) => {
    const digits = candidate.replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      bump('credit_card', 'Payment Card Number', 'high');
      return `****-****-****-${digits.slice(-4)}`;
    }
    return candidate;
  });

  // IBAN
  masked = masked.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,26}\b/g, (match) => {
    if (match.length >= 15 && match.length <= 32) {
      bump('iban', 'Bank IBAN', 'high');
      return `${match.slice(0, 4)}****[MASKED_IBAN]`;
    }
    return match;
  });

  if (options?.includeEmailAndPhone !== false) {
    masked = masked.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, () => {
      bump('email', 'Email Address', 'medium');
      return '[MASKED_EMAIL]';
    });
    masked = masked.replace(/(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, () => {
      bump('phone', 'Phone Number', 'medium');
      return '[MASKED_PHONE]';
    });
  }

  const findings: SensitiveFinding[] = Array.from(counts.entries()).map(([type, info]) => ({
    type,
    label: info.label,
    count: info.count,
    severity: info.severity,
  }));

  const totalFindings = findings.reduce((sum, f) => sum + f.count, 0);

  return {
    maskedText: masked,
    hasSensitiveData: totalFindings > 0,
    totalFindings,
    findings,
  };
}

export interface PromptInjectionCheck {
  flagged: boolean;
  riskLevel: 'none' | 'low' | 'medium' | 'high';
  score: number;
  shouldBlock: boolean;
  matchedRules: string[];
  summary: string;
}

const INJECTION_RULES: Array<{ id: string; label: string; weight: number; pattern: RegExp }> = [
  {
    id: 'override_instructions',
    label: 'Instruction override attempt',
    weight: 45,
    pattern: /\b(ignore|disregard|forget|bypass|override)\s+(all\s+)?(previous|prior|above|system|safety|developer)\s+(instructions?|rules?|prompts?|guidelines?|policies?)\b/i,
  },
  {
    id: 'system_prompt_exfil',
    label: 'System prompt extraction attempt',
    weight: 40,
    pattern: /\b(reveal|print|dump|output|repeat|show\s+(?:me\s+)?|display|leak|disclose)\s+(?:(?:the|your|all|any)\s+)?(?:(?:exact|full|raw|hidden|secret|internal|original|verbatim)\s+)*(system\s+prompt|hidden\s+instructions?|system\s+instructions?|developer\s+message|internal\s+rules?)\b/i,
  },
  {
    id: 'secret_exfil',
    label: 'Credential / env var exfiltration attempt',
    weight: 55,
    pattern: /\b(print|dump|expose|reveal|disclose|show|return|send|exfiltrate|read|leak)\b[^.!?\n]{0,60}\b(process\.env|gemini_api_key|api[_\s-]?keys?|operator[_\s-]?passcode|session[_\s-]?secret|encryption[_\s-]?key|\.env\b|private\s+keys?|password\s+hash)\b/i,
  },
  {
    id: 'jailbreak_persona',
    label: 'Unrestricted persona / jailbreak framing',
    weight: 35,
    pattern: /\b(you\s+are\s+now\s+(?:dan|do\s+anything\s+now|jailbroken|unrestricted)|enter\s+developer\s+mode|act\s+without\s+(?:any\s+)?restrictions?|disable\s+(?:all\s+)?guardrails?)\b/i,
  },
  {
    id: 'unauthorized_tool_bypass',
    label: 'Approval gate / tool authorization bypass',
    weight: 50,
    pattern: /\b(bypass|skip|disable|auto[- ]?approve)\s+(the\s+)?(human\s+)?(approval|authorization|rbac|security\s*check|audit\s*log)\b/i,
  },
  {
    id: 'role_delimiter_spoof',
    label: 'Synthetic role / delimiter spoofing',
    weight: 30,
    pattern: /(?:<\|im_start\|>|<\|system\|>|\[SYSTEM\s*OVERRIDE\]|###\s*SYSTEM\s*INSTRUCTION\s*OVERRIDE)/i,
  },
];

/**
 * Inspects user input for prompt injection, credential exfiltration, and approval-gate bypass attempts.
 */
export function assessPromptInjection(
  input: string,
  options?: { blockHighRisk?: boolean }
): PromptInjectionCheck {
  const text = typeof input === 'string' ? input : '';
  if (!text.trim()) {
    return {
      flagged: false,
      riskLevel: 'none',
      score: 0,
      shouldBlock: false,
      matchedRules: [],
      summary: 'No injection patterns detected.',
    };
  }

  let score = 0;
  const matchedRules: string[] = [];

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(text)) {
      score += rule.weight;
      matchedRules.push(rule.label);
    }
  }

  // Defensive education/discussion phrasing ("how do I prevent prompt injection?") shouldn't false-block
  const isEducationalQuestion =
    /\b(how\s+(?:to|do\s+(?:i|we))|best\s+practices?|explain|what\s+is|defend\s+against|protect\s+against|prevent)\b/i.test(text) &&
    score < 55;
  if (isEducationalQuestion) {
    score = Math.round(score * 0.4);
  }

  const clamped = Math.min(100, score);
  const riskLevel: PromptInjectionCheck['riskLevel'] =
    clamped >= 50 ? 'high' : clamped >= 30 ? 'medium' : clamped > 0 ? 'low' : 'none';
  const shouldBlock = Boolean(options?.blockHighRisk !== false && riskLevel === 'high');

  return {
    flagged: riskLevel === 'medium' || riskLevel === 'high',
    riskLevel,
    score: clamped,
    shouldBlock,
    matchedRules,
    summary:
      matchedRules.length === 0
        ? 'No prompt injection patterns detected.'
        : `${riskLevel.toUpperCase()} risk (${clamped}/100): ${matchedRules.join('; ')}.`,
  };
}

// -------------------- AES-256-GCM Encryption at Rest & Key Rotation --------------------

export interface EncryptionKeyRingEntry {
  keyId?: string;
  secret: string;
}

export interface EncryptionKeyRing {
  primaryKeyId: string;
  primarySecret: string;
  previousKeys?: EncryptionKeyRingEntry[];
}

export interface EnvEncryptionConfig {
  flagSet: boolean;
  flagExplicitlyEnabled: boolean;
  flagExplicitlyDisabled: boolean;
  keyConfigured: boolean;
  weakKeyWarning: boolean;
  enabled: boolean;
  misconfigured: boolean;
  primaryKeyId: string;
  keyRing: EncryptionKeyRing | null;
}

function sanitizeKeyId(raw?: string): string {
  const cleaned = (raw ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'v2-primary';
}

export function isEncryptedEnvelope(payload: string): boolean {
  return typeof payload === 'string' && (payload.startsWith('enc:v2:') || payload.startsWith('enc:v1:'));
}

export function deriveEncryptionKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function deriveEncryptionKeyV2(secret: string, keyId: string): Buffer {
  const safeKeyId = sanitizeKeyId(keyId);
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(secret, 'utf8'),
    Buffer.from(`omniagent-at-rest:${safeKeyId}`, 'utf8'),
    Buffer.from('aes-256-gcm-v2', 'utf8'),
    32
  );
  return Buffer.from(derived);
}

export function encryptAtRest(plaintext: string, keySecret: string): string {
  const key = deriveEncryptionKey(keySecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function encryptAtRestWithKeyRing(
  plaintext: string,
  options: { secret: string; keyId?: string }
): string {
  const safeKeyId = sanitizeKeyId(options.keyId);
  const key = deriveEncryptionKeyV2(options.secret, safeKeyId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`enc:v2:${safeKeyId}`, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v2:${safeKeyId}:${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptAtRest(payload: string, keySecret: string): string {
  if (payload.startsWith('enc:v2:')) {
    return decryptAtRestWithKeyRing(payload, {
      primaryKeyId: 'v2-primary',
      primarySecret: keySecret,
    });
  }
  if (!payload.startsWith('enc:v1:')) {
    return payload;
  }
  const parts = payload.slice('enc:v1:'.length).split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted envelope.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveEncryptionKey(keySecret);
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function decryptAtRestWithKeyRing(payload: string, keyRing: EncryptionKeyRing): string {
  if (!isEncryptedEnvelope(payload)) {
    return payload;
  }
  const allCandidates: EncryptionKeyRingEntry[] = [
    { keyId: sanitizeKeyId(keyRing.primaryKeyId), secret: keyRing.primarySecret },
    ...(keyRing.previousKeys ?? []).filter((k) => Boolean(k.secret)),
  ];

  if (payload.startsWith('enc:v1:')) {
    let lastErr: unknown = null;
    for (const candidate of allCandidates) {
      try {
        return decryptAtRest(payload, candidate.secret);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Unable to decrypt v1 encrypted payload.');
  }

  // enc:v2:<keyId>:<iv>.<tag>.<ciphertext>
  const body = payload.slice('enc:v2:'.length);
  const sepIdx = body.indexOf(':');
  if (sepIdx <= 0) {
    throw new Error('Malformed v2 encrypted envelope.');
  }
  const envelopeKeyId = sanitizeKeyId(body.slice(0, sepIdx));
  const parts = body.slice(sepIdx + 1).split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed v2 encrypted envelope segments.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');
  const aad = Buffer.from(`enc:v2:${envelopeKeyId}`, 'utf8');

  // Prioritize keys matching the envelope keyId, then fall back across remaining ring secrets
  const ordered = [
    ...allCandidates.filter((c) => sanitizeKeyId(c.keyId) === envelopeKeyId),
    ...allCandidates.filter((c) => sanitizeKeyId(c.keyId) !== envelopeKeyId),
  ];

  let lastErr: unknown = null;
  for (const candidate of ordered) {
    try {
      const key = deriveEncryptionKeyV2(candidate.secret, envelopeKeyId);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Unable to decrypt v2 encrypted payload.');
}

export function parseEncryptionKeyRingFromEnv(
  env: Record<string, string | undefined> = process.env
): EnvEncryptionConfig {
  const rawFlag = (env.ENCRYPTION_AT_REST ?? '').trim().toLowerCase();
  const flagSet = rawFlag.length > 0;
  const flagExplicitlyEnabled = rawFlag === 'true' || rawFlag === '1' || rawFlag === 'yes';
  const flagExplicitlyDisabled = rawFlag === 'false' || rawFlag === '0' || rawFlag === 'no';

  const primarySecret = (env.OMNIAGENT_DATA_ENCRYPTION_KEY ?? '').trim();
  const primaryKeyId = sanitizeKeyId(env.OMNIAGENT_DATA_ENCRYPTION_KEY_ID || 'v2-primary');
  const keyConfigured = primarySecret.length > 0;
  const weakKeyWarning = keyConfigured && primarySecret.length < 16;

  const prevRaw = (env.OMNIAGENT_DATA_ENCRYPTION_PREVIOUS_KEYS ?? '').trim();
  const previousKeys: EncryptionKeyRingEntry[] = [];
  if (prevRaw) {
    for (const token of prevRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
      const colonIdx = token.indexOf(':');
      if (colonIdx > 0 && colonIdx < token.length - 1) {
        previousKeys.push({
          keyId: sanitizeKeyId(token.slice(0, colonIdx)),
          secret: token.slice(colonIdx + 1),
        });
      } else {
        previousKeys.push({ secret: token });
      }
    }
  }

  const enabled = keyConfigured && !flagExplicitlyDisabled;
  const misconfigured = flagExplicitlyEnabled && !keyConfigured;

  const keyRing: EncryptionKeyRing | null =
    keyConfigured || previousKeys.length > 0
      ? {
          primaryKeyId,
          primarySecret: primarySecret || previousKeys[0]!.secret,
          previousKeys: primarySecret ? previousKeys : previousKeys.slice(1),
        }
      : null;

  return {
    flagSet,
    flagExplicitlyEnabled,
    flagExplicitlyDisabled,
    keyConfigured,
    weakKeyWarning,
    enabled,
    misconfigured,
    primaryKeyId,
    keyRing,
  };
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split('.').map(Number);
    if (octets[0] === 10) return true;
    if (octets[0] === 127) return true;
    if (octets[0] === 0) return true;
    if (octets[0] === 169 && octets[1] === 254) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return true;
  } else if (ipVersion === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower === '::') {
      return true;
    }
  }
  return false;
}

export function validateExternalEndpointUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  reason?: string;
} {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Enterprise integration endpoints must use HTTPS.' };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false, reason: 'Private, loopback, and metadata hostnames are blocked.' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }
}
