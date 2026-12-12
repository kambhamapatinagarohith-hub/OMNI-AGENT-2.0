/**
 * OMNI AGENT 2.0 — Intelligent Adaptive Session Management & Policy Module
 *
 * Pure, browser- and Node-safe domain types, duration presets, admin policy
 * precedence resolution, activity classification, refresh scheduling, and
 * privacy-preserving device metadata helpers.
 */

export type SessionDurationPreset =
  | '30m'
  | '1h'
  | '4h'
  | '8h'
  | '24h'
  | '7d'
  | 'manual';

export type SessionActivityState =
  | 'active'
  | 'temporarily_inactive'
  | 'long_inactive'
  | 'suspicious'
  | 'abandoned';

export type SuspiciousSessionAction =
  | 'flag_only'
  | 'revoke_session'
  | 'revoke_all_user_sessions';

export interface SessionDurationOption {
  id: SessionDurationPreset;
  label: string;
  shortLabel: string;
  description: string;
  /** Nominal duration in milliseconds (`null` for `manual`, bounded by admin max lifetime). */
  durationMs: number | null;
  requiresRememberMe?: boolean;
  requiresManualLogoutAllowed?: boolean;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_ACCESS_TOKEN_TTL_MS = 20 * MINUTE_MS;
export const MIN_ACCESS_TOKEN_TTL_MS = 5 * MINUTE_MS;
export const REFRESH_TOKEN_RACE_GRACE_MS = 12 * 1000;
export const HEARTBEAT_PERSIST_THROTTLE_MS = 3 * MINUTE_MS;
export const MAX_MANUAL_SESSION_FALLBACK_HOURS = 720; // 30 days default ceiling

export const SESSION_DURATION_OPTIONS: readonly SessionDurationOption[] = [
  {
    id: '30m',
    label: '30 minutes',
    shortLabel: '30m',
    description: 'Short high-security session for shared or temporary devices.',
    durationMs: 30 * MINUTE_MS,
  },
  {
    id: '1h',
    label: '1 hour',
    shortLabel: '1h',
    description: 'Focused working session with automatic expiration.',
    durationMs: 1 * HOUR_MS,
  },
  {
    id: '4h',
    label: '4 hours',
    shortLabel: '4h',
    description: 'Half-day session for uninterrupted tasks and analysis.',
    durationMs: 4 * HOUR_MS,
  },
  {
    id: '8h',
    label: '8 hours',
    shortLabel: '8h',
    description: 'Full workday persistence across refreshes and breaks.',
    durationMs: 8 * HOUR_MS,
  },
  {
    id: '24h',
    label: '24 hours',
    shortLabel: '24h',
    description: 'Balanced daily persistence for primary workstations.',
    durationMs: 24 * HOUR_MS,
  },
  {
    id: '7d',
    label: '7 days (Remember Me)',
    shortLabel: '7d',
    description: 'Extended trusted-device persistence with automatic token rotation.',
    durationMs: 7 * DAY_MS,
    requiresRememberMe: true,
  },
  {
    id: 'manual',
    label: 'Until manually logged out',
    shortLabel: 'Persistent',
    description: 'Stays signed in until sign-out, bounded by administrator maximum lifetime.',
    durationMs: null,
    requiresRememberMe: true,
    requiresManualLogoutAllowed: true,
  },
] as const;

const VALID_PRESETS = new Set<SessionDurationPreset>(
  SESSION_DURATION_OPTIONS.map((o) => o.id)
);

export interface UserSessionPreference {
  durationPreset: SessionDurationPreset;
  updatedAt?: string;
}

export const DEFAULT_USER_SESSION_PREFERENCE: UserSessionPreference = {
  durationPreset: '24h',
};

export interface SessionGovernancePolicy {
  maxSessionLifetimeHours: number;
  defaultSessionPreset: SessionDurationPreset;
  /** Rolling inactivity timeout in minutes (`0` disables idle cutoff; absolute lifetime still applies). */
  inactivityTimeoutMinutes: number;
  allowRememberMe: boolean;
  allowManualLogoutSession: boolean;
  maxConcurrentSessions: number;
  requireMfaForAdmins: boolean;
  requireMfaForAllUsers: boolean;
  requireReauthForSensitiveAdmin: boolean;
  reauthWindowMinutes: number;
  suspiciousSessionAction: SuspiciousSessionAction;
  revokeSessionsOnPasswordChange: boolean;
}

export const DEFAULT_SESSION_GOVERNANCE_POLICY: SessionGovernancePolicy = {
  maxSessionLifetimeHours: 720, // 30 days ceiling
  defaultSessionPreset: '24h',
  inactivityTimeoutMinutes: 480, // 8 hours — reading reports / open tabs never drop prematurely
  allowRememberMe: true,
  allowManualLogoutSession: true,
  maxConcurrentSessions: 5,
  requireMfaForAdmins: false,
  requireMfaForAllUsers: false,
  requireReauthForSensitiveAdmin: true,
  reauthWindowMinutes: 30,
  suspiciousSessionAction: 'flag_only',
  revokeSessionsOnPasswordChange: true,
};

export interface SessionDeviceInfo {
  label: string;
  browser: string;
  os: string;
  deviceType: 'desktop' | 'mobile' | 'tablet' | 'cli' | 'unknown';
  ipPrefix: string;
}

export interface EffectiveSessionBounds {
  requestedPreset: SessionDurationPreset;
  effectivePreset: SessionDurationPreset;
  clampedByPolicy: boolean;
  clampReason: string | null;
  absoluteLifetimeMs: number;
  inactivityTimeoutMs: number;
  accessTokenTtlMs: number;
}

export interface SessionPolicySummary {
  maxSessionLifetimeHours: number;
  defaultSessionPreset: SessionDurationPreset;
  inactivityTimeoutMinutes: number;
  allowRememberMe: boolean;
  allowManualLogoutSession: boolean;
  maxConcurrentSessions: number;
  requireMfaForAdmins: boolean;
  requireMfaForAllUsers: boolean;
  requireReauthForSensitiveAdmin: boolean;
  reauthWindowMinutes: number;
  suspiciousSessionAction: SuspiciousSessionAction;
  revokeSessionsOnPasswordChange: boolean;
}

export function isValidSessionDurationPreset(value: unknown): value is SessionDurationPreset {
  return typeof value === 'string' && VALID_PRESETS.has(value as SessionDurationPreset);
}

export function getSessionDurationOption(preset: SessionDurationPreset): SessionDurationOption {
  return (
    SESSION_DURATION_OPTIONS.find((o) => o.id === preset) ??
    SESSION_DURATION_OPTIONS[4] // 24h fallback
  );
}

export function sanitizeUserSessionPreference(
  raw: unknown,
  fallbackPreset: SessionDurationPreset = DEFAULT_USER_SESSION_PREFERENCE.durationPreset
): UserSessionPreference {
  if (!raw || typeof raw !== 'object') {
    return { durationPreset: fallbackPreset };
  }
  const obj = raw as Record<string, unknown>;
  const preset = isValidSessionDurationPreset(obj.durationPreset)
    ? obj.durationPreset
    : fallbackPreset;
  const updatedAt =
    typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
      ? obj.updatedAt
      : undefined;
  return updatedAt ? { durationPreset: preset, updatedAt } : { durationPreset: preset };
}

export function normalizeSessionGovernancePolicy(
  raw: Partial<SessionGovernancePolicy> & { sessionTtlHours?: number }
): SessionGovernancePolicy {
  const clampInt = (v: unknown, min: number, max: number, fb: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fb;
    return Math.min(max, Math.max(min, Math.round(v)));
  };

  const maxSessionLifetimeHours = clampInt(
    raw.maxSessionLifetimeHours,
    1,
    2160, // up to 90 days
    DEFAULT_SESSION_GOVERNANCE_POLICY.maxSessionLifetimeHours
  );

  const defaultSessionPreset = isValidSessionDurationPreset(raw.defaultSessionPreset)
    ? raw.defaultSessionPreset
    : DEFAULT_SESSION_GOVERNANCE_POLICY.defaultSessionPreset;

  const inactivityTimeoutMinutes =
    raw.inactivityTimeoutMinutes === 0
      ? 0
      : clampInt(
          raw.inactivityTimeoutMinutes,
          15,
          10_080, // up to 7 days
          DEFAULT_SESSION_GOVERNANCE_POLICY.inactivityTimeoutMinutes
        );

  const allowRememberMe =
    typeof raw.allowRememberMe === 'boolean'
      ? raw.allowRememberMe
      : DEFAULT_SESSION_GOVERNANCE_POLICY.allowRememberMe;

  const allowManualLogoutSession =
    typeof raw.allowManualLogoutSession === 'boolean'
      ? raw.allowManualLogoutSession && allowRememberMe
      : DEFAULT_SESSION_GOVERNANCE_POLICY.allowManualLogoutSession && allowRememberMe;

  const maxConcurrentSessions = clampInt(
    raw.maxConcurrentSessions,
    1,
    25,
    DEFAULT_SESSION_GOVERNANCE_POLICY.maxConcurrentSessions
  );

  const suspiciousSessionAction: SuspiciousSessionAction =
    raw.suspiciousSessionAction === 'flag_only' ||
    raw.suspiciousSessionAction === 'revoke_session' ||
    raw.suspiciousSessionAction === 'revoke_all_user_sessions'
      ? raw.suspiciousSessionAction
      : DEFAULT_SESSION_GOVERNANCE_POLICY.suspiciousSessionAction;

  return {
    maxSessionLifetimeHours,
    defaultSessionPreset,
    inactivityTimeoutMinutes,
    allowRememberMe,
    allowManualLogoutSession,
    maxConcurrentSessions,
    requireMfaForAdmins: Boolean(raw.requireMfaForAdmins),
    requireMfaForAllUsers: Boolean(raw.requireMfaForAllUsers),
    requireReauthForSensitiveAdmin:
      typeof raw.requireReauthForSensitiveAdmin === 'boolean'
        ? raw.requireReauthForSensitiveAdmin
        : DEFAULT_SESSION_GOVERNANCE_POLICY.requireReauthForSensitiveAdmin,
    reauthWindowMinutes: clampInt(
      raw.reauthWindowMinutes,
      5,
      240,
      DEFAULT_SESSION_GOVERNANCE_POLICY.reauthWindowMinutes
    ),
    suspiciousSessionAction,
    revokeSessionsOnPasswordChange:
      typeof raw.revokeSessionsOnPasswordChange === 'boolean'
        ? raw.revokeSessionsOnPasswordChange
        : DEFAULT_SESSION_GOVERNANCE_POLICY.revokeSessionsOnPasswordChange,
  };
}

function findLargestAllowedPreset(maxMs: number, allowRememberMe: boolean): SessionDurationPreset {
  const ordered: SessionDurationPreset[] = ['7d', '24h', '8h', '4h', '1h', '30m'];
  for (const id of ordered) {
    const opt = getSessionDurationOption(id);
    if (opt.requiresRememberMe && !allowRememberMe) continue;
    if (opt.durationMs !== null && opt.durationMs <= maxMs) {
      return id;
    }
  }
  return '30m';
}

/**
 * Resolves the effective session lifetime strictly enforcing administrator policy precedence.
 */
export function resolveEffectiveSessionBounds(params: {
  requestedPreset?: SessionDurationPreset | null;
  userPreset?: SessionDurationPreset | null;
  policy: Partial<SessionGovernancePolicy>;
}): EffectiveSessionBounds {
  const policy = normalizeSessionGovernancePolicy(params.policy);
  const requestedPreset: SessionDurationPreset = isValidSessionDurationPreset(
    params.requestedPreset
  )
    ? params.requestedPreset
    : isValidSessionDurationPreset(params.userPreset)
      ? params.userPreset
      : policy.defaultSessionPreset;

  const maxAllowedMs = Math.max(
    30 * MINUTE_MS,
    policy.maxSessionLifetimeHours * HOUR_MS
  );

  let effectivePreset: SessionDurationPreset = requestedPreset;
  let clampedByPolicy = false;
  let clampReason: string | null = null;
  let absoluteLifetimeMs: number;

  if (requestedPreset === 'manual') {
    if (!policy.allowRememberMe) {
      clampedByPolicy = true;
      clampReason = 'Administrator policy disables extended Remember Me sessions.';
      effectivePreset = findLargestAllowedPreset(Math.min(maxAllowedMs, 24 * HOUR_MS), false);
      absoluteLifetimeMs = Math.min(
        maxAllowedMs,
        getSessionDurationOption(effectivePreset).durationMs ?? 24 * HOUR_MS
      );
    } else if (!policy.allowManualLogoutSession) {
      clampedByPolicy = true;
      clampReason = 'Administrator policy disables "until manually logged out" sessions.';
      effectivePreset = findLargestAllowedPreset(maxAllowedMs, true);
      absoluteLifetimeMs = Math.min(
        maxAllowedMs,
        getSessionDurationOption(effectivePreset).durationMs ?? 7 * DAY_MS
      );
    } else {
      absoluteLifetimeMs = maxAllowedMs;
    }
  } else if (requestedPreset === '7d' && !policy.allowRememberMe) {
    clampedByPolicy = true;
    clampReason = 'Administrator policy disables 7-day Remember Me sessions.';
    effectivePreset = findLargestAllowedPreset(Math.min(maxAllowedMs, 24 * HOUR_MS), false);
    absoluteLifetimeMs = Math.min(
      maxAllowedMs,
      getSessionDurationOption(effectivePreset).durationMs ?? 24 * HOUR_MS
    );
  } else {
    const nominal = getSessionDurationOption(requestedPreset).durationMs ?? 24 * HOUR_MS;
    if (nominal > maxAllowedMs) {
      clampedByPolicy = true;
      clampReason = `Capped by administrator maximum session lifetime (${formatHoursLabel(
        policy.maxSessionLifetimeHours
      )}).`;
      effectivePreset = findLargestAllowedPreset(maxAllowedMs, policy.allowRememberMe);
      absoluteLifetimeMs = maxAllowedMs;
    } else {
      absoluteLifetimeMs = nominal;
    }
  }

  // Rolling inactivity cutoff: never longer than absolute lifetime unless disabled (0)
  const rawIdleMs =
    policy.inactivityTimeoutMinutes > 0 ? policy.inactivityTimeoutMinutes * MINUTE_MS : 0;
  // For extended sessions ("7d" / "manual"), keep the policy inactivity timeout intact;
  // for very short explicit presets (e.g. 30m), cap idle check to absolute lifetime.
  const inactivityTimeoutMs =
    rawIdleMs > 0 ? Math.min(rawIdleMs, absoluteLifetimeMs) : 0;

  // Short-lived access token rotates silently well before session expiration.
  const accessTokenTtlMs = Math.max(
    MIN_ACCESS_TOKEN_TTL_MS,
    Math.min(DEFAULT_ACCESS_TOKEN_TTL_MS, Math.round(absoluteLifetimeMs * 0.5))
  );

  return {
    requestedPreset,
    effectivePreset,
    clampedByPolicy,
    clampReason,
    absoluteLifetimeMs,
    inactivityTimeoutMs,
    accessTokenTtlMs,
  };
}

export function formatHoursLabel(hours: number): string {
  if (hours < 24) return `${hours}h`;
  if (hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? '1 day' : `${days} days`;
  }
  return `${hours}h`;
}

/**
 * Classifies session activity into the 5 adaptive lifecycle states.
 * Legitimate reading / open-tab pauses remain `active` or `temporarily_inactive`
 * and are never terminated prematurely.
 */
export function classifySessionActivity(params: {
  lastActivityAtMs: number;
  nowMs?: number;
  inactivityTimeoutMs: number;
  expiresAtMs: number;
  suspiciousReasons?: string[];
}): SessionActivityState {
  const nowMs = params.nowMs ?? Date.now();
  if (params.suspiciousReasons && params.suspiciousReasons.length > 0) {
    return 'suspicious';
  }
  if (nowMs >= params.expiresAtMs) {
    return 'abandoned';
  }
  const idleMs = Math.max(0, nowMs - params.lastActivityAtMs);
  if (params.inactivityTimeoutMs > 0 && idleMs >= params.inactivityTimeoutMs) {
    return 'abandoned';
  }
  if (idleMs <= 15 * MINUTE_MS) {
    return 'active';
  }
  if (params.inactivityTimeoutMs > 0) {
    const ratio = idleMs / params.inactivityTimeoutMs;
    if (ratio >= 0.65) {
      return 'long_inactive';
    }
    return 'temporarily_inactive';
  }
  // When idle timeout is disabled, mark > 24h quiet as long_inactive (never abandoned until absolute exp)
  return idleMs >= 24 * HOUR_MS ? 'long_inactive' : 'temporarily_inactive';
}

/**
 * Masks an IP address to a privacy-preserving prefix for device session display
 * and rough network-jump anomaly detection without storing full client IPs.
 */
export function maskIpPrefix(rawIp: string | undefined | null): string {
  if (!rawIp || typeof rawIp !== 'string') return 'unknown';
  const clean = rawIp.split(',')[0].trim().replace(/^::ffff:/, '');
  if (!clean) return 'unknown';
  if (clean === '127.0.0.1' || clean === '::1' || clean === 'localhost') {
    return 'localhost';
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (clean.includes(':')) {
    const segs = clean.split(':').filter(Boolean);
    return segs.length >= 3 ? `${segs.slice(0, 3).join(':')}::` : 'ipv6';
  }
  return 'unknown';
}

export function parseDeviceInfoFromHeaders(params: {
  userAgent?: string | null;
  ipAddress?: string | null;
  customLabel?: string | null;
}): SessionDeviceInfo {
  const ua = typeof params.userAgent === 'string' ? params.userAgent.slice(0, 400) : '';
  const lower = ua.toLowerCase();

  let browser = 'Browser';
  if (!ua) {
    browser = 'API Client';
  } else if (lower.includes('curl/')) {
    browser = 'cURL';
  } else if (lower.includes('node') || lower.includes('undici')) {
    browser = 'Node Client';
  } else if (lower.includes('edg/')) {
    browser = 'Edge';
  } else if (lower.includes('opr/') || lower.includes('opera')) {
    browser = 'Opera';
  } else if (lower.includes('firefox/')) {
    browser = 'Firefox';
  } else if (lower.includes('chrome/') || lower.includes('chromium/')) {
    browser = 'Chrome';
  } else if (lower.includes('safari/')) {
    browser = 'Safari';
  }

  let os = 'Unknown OS';
  let deviceType: SessionDeviceInfo['deviceType'] = 'unknown';

  if (lower.includes('iphone')) {
    os = 'iOS';
    deviceType = 'mobile';
  } else if (lower.includes('ipad')) {
    os = 'iPadOS';
    deviceType = 'tablet';
  } else if (lower.includes('android')) {
    os = 'Android';
    deviceType = lower.includes('mobile') ? 'mobile' : 'tablet';
  } else if (lower.includes('mac os x') || lower.includes('macintosh')) {
    os = 'macOS';
    deviceType = 'desktop';
  } else if (lower.includes('windows')) {
    os = 'Windows';
    deviceType = 'desktop';
  } else if (lower.includes('cros')) {
    os = 'ChromeOS';
    deviceType = 'desktop';
  } else if (lower.includes('linux')) {
    os = 'Linux';
    deviceType = 'desktop';
  } else if (browser === 'cURL' || browser === 'Node Client' || browser === 'API Client') {
    os = 'CLI';
    deviceType = 'cli';
  }

  const sanitizedCustom =
    typeof params.customLabel === 'string'
      ? params.customLabel.replace(/[^\w\s().-]/g, '').trim().slice(0, 48)
      : '';

  const label = sanitizedCustom || (os === 'Unknown OS' ? browser : `${browser} on ${os}`);

  return {
    label,
    browser,
    os,
    deviceType,
    ipPrefix: maskIpPrefix(params.ipAddress),
  };
}

/**
 * Computes when to schedule the next silent access-token refresh.
 * Always refreshes proactively before expiry and applies bounded exponential backoff
 * on transient failures to prevent infinite tight loops.
 */
export function computeNextRefreshDelayMs(params: {
  accessExpiresAtMs: number;
  nowMs?: number;
  consecutiveFailures?: number;
  leadTimeMs?: number;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  const failures = Math.max(0, Math.floor(params.consecutiveFailures ?? 0));

  if (failures > 0) {
    // Bounded exponential backoff: 5s, 15s, 45s (max 120s)
    return Math.min(120_000, 5_000 * Math.pow(3, Math.min(failures - 1, 3)));
  }

  const remainingMs = params.accessExpiresAtMs - nowMs;
  if (remainingMs <= 0) {
    return 1_000;
  }

  const lead = params.leadTimeMs ?? Math.min(2.5 * MINUTE_MS, Math.round(remainingMs * 0.25));
  return Math.max(5_000, remainingMs - lead);
}

export function formatSessionTimeRemaining(
  expiresAtIso: string | undefined,
  nowMs = Date.now()
): string {
  if (!expiresAtIso) return '—';
  const target = Date.parse(expiresAtIso);
  if (!Number.isFinite(target)) return '—';
  const diff = target - nowMs;
  if (diff <= 0) return 'Expired';
  const mins = Math.floor(diff / MINUTE_MS);
  if (mins < 1) return '< 1m left';
  if (mins < 60) return `${mins}m left`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}h ${remMins}m left` : `${hours}h left`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}

export function formatActivityStateLabel(state?: SessionActivityState): string {
  switch (state) {
    case 'active':
      return 'Active';
    case 'temporarily_inactive':
      return 'Idle';
    case 'long_inactive':
      return 'Inactive';
    case 'suspicious':
      return 'Review needed';
    case 'abandoned':
      return 'Expired';
    default:
      return 'Active';
  }
}

/**
 * Lightweight zero-dependency Cookie header parser.
 */
export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  const pairs = cookieHeader.split(';');
  for (const rawPair of pairs) {
    const eqIdx = rawPair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = rawPair.slice(0, eqIdx).trim();
    if (!key) continue;
    let val = rawPair.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}
