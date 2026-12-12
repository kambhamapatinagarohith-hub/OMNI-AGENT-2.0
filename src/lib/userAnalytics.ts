import type { EnterpriseRole } from './securityGuard.ts';

export type UserAccountStatus = 'active' | 'pending_verification' | 'suspended';

export type UserActivityEventType =
  | 'registration'
  | 'login'
  | 'session'
  | 'conversation'
  | 'query'
  | 'automation';

export interface UserActivityEvent {
  id: string;
  userId: string;
  type: UserActivityEventType;
  timestamp: string;
  detail?: string;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  displayName: string;
  role: EnterpriseRole;
  tenantId?: string;
  profileRevision?: number;
  status: UserAccountStatus;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  mfaEnabled?: boolean;
  organization?: string;
  jobTitle?: string;
  department?: string;
  phone?: string;
  privacyConsentAt?: string;
  createdAt: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  totalSessions: number;
  totalConversations: number;
  totalQueries: number;
  automationExecutions: number;
}

export interface AnalyticsKpis {
  totalRegisteredUsers: number;
  verifiedUsers: number;
  pendingVerificationUsers: number;
  suspendedUsers: number;
  newRegistrationsToday: number;
  newRegistrationsThisWeek: number;
  newRegistrationsThisMonth: number;
  dailyActiveUsers: number;
  weeklyActiveUsers: number;
  monthlyActiveUsers: number;
  returningUsers: number;
  inactiveAccounts: number;
  totalQueries: number;
  totalConversations: number;
  totalSessions: number;
  totalAutomationExecutions: number;
}

export interface TimeSeriesPoint {
  key: string;
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface RetentionCohortPoint {
  key: string;
  label: string;
  registeredCount: number;
  retainedCount: number;
  retentionRatePct: number;
}

export interface AdminAnalyticsSummary {
  generatedAt: string;
  rangeDays: number;
  kpis: AnalyticsKpis;
  charts: {
    dailyRegistrations: TimeSeriesPoint[];
    weeklyUserGrowth: TimeSeriesPoint[];
    monthlyUserGrowth: TimeSeriesPoint[];
    dailyQueryVolume: TimeSeriesPoint[];
    userEngagementTrends: TimeSeriesPoint[];
    userRetention: RetentionCohortPoint[];
  };
}

export interface AdminUserFilterOptions {
  search?: string;
  status?: 'all' | UserAccountStatus;
  fromDate?: string;
  toDate?: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toUtcDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDayLabel(dayKey: string): string {
  const parsed = Date.parse(`${dayKey}T00:00:00.000Z`);
  if (!Number.isFinite(parsed)) return dayKey;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(parsed));
}

function startOfUtcDayMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function startOfUtcWeekMs(nowMs: number): number {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (day + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon);
}

function startOfUtcMonthMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

function safeParseMs(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Computes all administrator registration, engagement, growth, query, and retention metrics
 * strictly from persistent backend user and activity event records.
 * Repeated logins are NEVER counted as new registrations.
 */
export function computeAdminAnalyticsSummary(
  users: AdminUserRecord[],
  events: UserActivityEvent[],
  options?: { nowMs?: number; rangeDays?: number }
): AdminAnalyticsSummary {
  const nowMs = options?.nowMs ?? Date.now();
  const rangeDays = Math.max(7, Math.min(90, Math.round(options?.rangeDays ?? 14)));

  const todayStart = startOfUtcDayMs(nowMs);
  const weekStart = startOfUtcWeekMs(nowMs);
  const monthStart = startOfUtcMonthMs(nowMs);
  const last24hMs = nowMs - MS_PER_DAY;
  const last7dMs = nowMs - 7 * MS_PER_DAY;
  const last30dMs = nowMs - 30 * MS_PER_DAY;

  let verifiedUsers = 0;
  let pendingVerificationUsers = 0;
  let suspendedUsers = 0;
  let newRegistrationsToday = 0;
  let newRegistrationsThisWeek = 0;
  let newRegistrationsThisMonth = 0;
  let dailyActiveUsers = 0;
  let weeklyActiveUsers = 0;
  let monthlyActiveUsers = 0;
  let returningUsers = 0;
  let inactiveAccounts = 0;
  let totalQueries = 0;
  let totalConversations = 0;
  let totalSessions = 0;
  let totalAutomationExecutions = 0;

  const uniqueActiveUserIdsByDay = new Map<string, Set<string>>();
  const queriesByDay = new Map<string, number>();
  const registrationsByDay = new Map<string, number>();

  for (const user of users) {
    if (user.emailVerified) verifiedUsers += 1;
    if (user.status === 'pending_verification') pendingVerificationUsers += 1;
    if (user.status === 'suspended') suspendedUsers += 1;

    totalQueries += Math.max(0, Number(user.totalQueries) || 0);
    totalConversations += Math.max(0, Number(user.totalConversations) || 0);
    totalSessions += Math.max(0, Number(user.totalSessions) || 0);
    totalAutomationExecutions += Math.max(0, Number(user.automationExecutions) || 0);

    const regMs = safeParseMs(user.createdAt);
    if (regMs !== null) {
      if (regMs >= todayStart) newRegistrationsToday += 1;
      if (regMs >= weekStart) newRegistrationsThisWeek += 1;
      if (regMs >= monthStart) newRegistrationsThisMonth += 1;
      const dayKey = toUtcDayKey(regMs);
      registrationsByDay.set(dayKey, (registrationsByDay.get(dayKey) ?? 0) + 1);
    }

    const lastActiveMs = safeParseMs(user.lastActiveAt) ?? safeParseMs(user.lastLoginAt);
    if (lastActiveMs !== null) {
      if (lastActiveMs >= last24hMs) dailyActiveUsers += 1;
      if (lastActiveMs >= last7dMs) weeklyActiveUsers += 1;
      if (lastActiveMs >= last30dMs) monthlyActiveUsers += 1;
      const activeDayKey = toUtcDayKey(lastActiveMs);
      const set = uniqueActiveUserIdsByDay.get(activeDayKey) ?? new Set<string>();
      set.add(user.id);
      uniqueActiveUserIdsByDay.set(activeDayKey, set);
    }

    // Returning user = signed in for more than 1 distinct session OR active on a different day after registration
    const isMultiSession = (Number(user.totalSessions) || 0) >= 2;
    const isLaterDayReturn =
      regMs !== null &&
      lastActiveMs !== null &&
      toUtcDayKey(lastActiveMs) !== toUtcDayKey(regMs) &&
      lastActiveMs > regMs;
    if (isMultiSession || isLaterDayReturn) {
      returningUsers += 1;
    }

    // Inactive = suspended OR no activity in the last 30 days (including never logged in after creation > 7d ago)
    const isStaleUnverified =
      user.status === 'pending_verification' && regMs !== null && regMs < last7dMs;
    const isDormant = lastActiveMs === null ? (regMs !== null && regMs < last7dMs) : lastActiveMs < last30dMs;
    if (user.status === 'suspended' || isStaleUnverified || isDormant) {
      inactiveAccounts += 1;
    }
  }

  for (const ev of events) {
    const evMs = safeParseMs(ev.timestamp);
    if (evMs === null) continue;
    const dayKey = toUtcDayKey(evMs);
    if (ev.type === 'query') {
      queriesByDay.set(dayKey, (queriesByDay.get(dayKey) ?? 0) + 1);
    }
    if (
      ev.type === 'login' ||
      ev.type === 'session' ||
      ev.type === 'query' ||
      ev.type === 'conversation' ||
      ev.type === 'automation'
    ) {
      const set = uniqueActiveUserIdsByDay.get(dayKey) ?? new Set<string>();
      set.add(ev.userId);
      uniqueActiveUserIdsByDay.set(dayKey, set);
    }
  }

  // 1. Daily Registration Trends (last `rangeDays` days)
  const dailyRegistrations: TimeSeriesPoint[] = [];
  const dailyQueryVolume: TimeSeriesPoint[] = [];
  const userEngagementTrends: TimeSeriesPoint[] = [];
  for (let i = rangeDays - 1; i >= 0; i -= 1) {
    const dayMs = todayStart - i * MS_PER_DAY;
    const key = toUtcDayKey(dayMs);
    const label = formatShortDayLabel(key);
    const regCount = registrationsByDay.get(key) ?? 0;
    const qCount = queriesByDay.get(key) ?? 0;
    const activeCount = uniqueActiveUserIdsByDay.get(key)?.size ?? 0;
    dailyRegistrations.push({ key, label, value: regCount });
    dailyQueryVolume.push({ key, label, value: qCount });
    userEngagementTrends.push({
      key,
      label,
      value: activeCount,
      secondaryValue: qCount,
    });
  }

  // 2. Weekly User Growth (last 8 UTC weeks, value = new registrations, secondaryValue = cumulative total)
  const weeklyUserGrowth: TimeSeriesPoint[] = [];
  for (let w = 7; w >= 0; w -= 1) {
    const start = weekStart - w * 7 * MS_PER_DAY;
    const end = start + 7 * MS_PER_DAY;
    let newInWeek = 0;
    let cumulative = 0;
    for (const user of users) {
      const regMs = safeParseMs(user.createdAt);
      if (regMs === null) continue;
      if (regMs < end) cumulative += 1;
      if (regMs >= start && regMs < end) newInWeek += 1;
    }
    const key = toUtcDayKey(start);
    weeklyUserGrowth.push({
      key,
      label: formatShortDayLabel(key),
      value: newInWeek,
      secondaryValue: cumulative,
    });
  }

  // 3. Monthly User Growth (last 6 UTC months, value = new registrations, secondaryValue = cumulative total)
  const monthlyUserGrowth: TimeSeriesPoint[] = [];
  const nowDate = new Date(nowMs);
  for (let m = 5; m >= 0; m -= 1) {
    const start = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - m, 1);
    const end = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - m + 1, 1);
    let newInMonth = 0;
    let cumulative = 0;
    for (const user of users) {
      const regMs = safeParseMs(user.createdAt);
      if (regMs === null) continue;
      if (regMs < end) cumulative += 1;
      if (regMs >= start && regMs < end) newInMonth += 1;
    }
    const label = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(start));
    const d = new Date(start);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    monthlyUserGrowth.push({
      key,
      label,
      value: newInMonth,
      secondaryValue: cumulative,
    });
  }

  // 4. User Retention by Registration Cohort (last 6 weekly cohorts)
  const userRetention: RetentionCohortPoint[] = [];
  for (let w = 5; w >= 0; w -= 1) {
    const start = weekStart - w * 7 * MS_PER_DAY;
    const end = start + 7 * MS_PER_DAY;
    const cohortUsers = users.filter((u) => {
      const regMs = safeParseMs(u.createdAt);
      return regMs !== null && regMs >= start && regMs < end;
    });
    const retained = cohortUsers.filter((u) => {
      if ((Number(u.totalSessions) || 0) >= 2) return true;
      const regMs = safeParseMs(u.createdAt);
      const actMs = safeParseMs(u.lastActiveAt) ?? safeParseMs(u.lastLoginAt);
      if (regMs === null || actMs === null) return false;
      return actMs - regMs >= MS_PER_DAY || (u.totalQueries ?? 0) > 0;
    });
    const regCount = cohortUsers.length;
    const retainedCount = retained.length;
    const pct = regCount > 0 ? Math.round((retainedCount / regCount) * 100) : 0;
    const key = toUtcDayKey(start);
    userRetention.push({
      key,
      label: formatShortDayLabel(key),
      registeredCount: regCount,
      retainedCount,
      retentionRatePct: pct,
    });
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    rangeDays,
    kpis: {
      totalRegisteredUsers: users.length,
      verifiedUsers,
      pendingVerificationUsers,
      suspendedUsers,
      newRegistrationsToday,
      newRegistrationsThisWeek,
      newRegistrationsThisMonth,
      dailyActiveUsers,
      weeklyActiveUsers,
      monthlyActiveUsers,
      returningUsers,
      inactiveAccounts,
      totalQueries,
      totalConversations,
      totalSessions,
      totalAutomationExecutions,
    },
    charts: {
      dailyRegistrations,
      weeklyUserGrowth,
      monthlyUserGrowth,
      dailyQueryVolume,
      userEngagementTrends,
      userRetention,
    },
  };
}

/**
 * Filters administrator user records by search term, account status, and UTC registration date bounds.
 */
export function filterAdminUsers(
  users: AdminUserRecord[],
  options: AdminUserFilterOptions
): AdminUserRecord[] {
  const query = (options.search ?? '').trim().toLowerCase();
  const status = options.status ?? 'all';
  const fromMs =
    options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate.trim())
      ? Date.parse(`${options.fromDate.trim()}T00:00:00.000Z`)
      : null;
  const toMs =
    options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate.trim())
      ? Date.parse(`${options.toDate.trim()}T23:59:59.999Z`)
      : null;

  return users.filter((u) => {
    if (status !== 'all' && u.status !== status) return false;
    if (query) {
      const hay = `${u.id} ${u.displayName} ${u.email} ${u.role} ${u.status}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    const createdMs = safeParseMs(u.createdAt);
    if (fromMs !== null && Number.isFinite(fromMs) && (createdMs === null || createdMs < fromMs)) {
      return false;
    }
    if (toMs !== null && Number.isFinite(toMs) && (createdMs === null || createdMs > toMs)) {
      return false;
    }
    return true;
  });
}

/**
 * Escapes a single CSV cell per RFC 4180 and neutralises spreadsheet formula injection
 * (=, +, -, @, tab, CR) by prefixing an apostrophe before quoting.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Builds an authorised CSV export containing user registration/activity records
 * (strictly excluding passwords, hashes, salts, or tokens).
 */
export function buildAdminUsersCsv(
  summary: AdminAnalyticsSummary,
  users: AdminUserRecord[]
): string {
  const lines: string[] = [];
  lines.push(
    [
      'User ID',
      'Full Name',
      'Email Address',
      'Role',
      'Account Status',
      'Email Verified',
      'Registration Date (UTC)',
      'Last Login Date (UTC)',
      'Last Active (UTC)',
      'Total Sessions',
      'Total Conversations',
      'Total Queries',
      'Automation Executions',
      'Privacy Consent (UTC)',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const u of users) {
    lines.push(
      [
        u.id,
        u.displayName,
        u.email,
        u.role,
        u.status,
        u.emailVerified ? 'Yes' : 'No',
        u.createdAt,
        u.lastLoginAt ?? '',
        u.lastActiveAt ?? '',
        u.totalSessions,
        u.totalConversations,
        u.totalQueries,
        u.automationExecutions,
        u.privacyConsentAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['Summary Metric', 'Value', `Exported At (UTC): ${summary.generatedAt}`].map(escapeCsvCell).join(','));
  const metricRows: Array<[string, number]> = [
    ['Total Registered Users', summary.kpis.totalRegisteredUsers],
    ['New Registrations Today', summary.kpis.newRegistrationsToday],
    ['New Registrations This Week', summary.kpis.newRegistrationsThisWeek],
    ['New Registrations This Month', summary.kpis.newRegistrationsThisMonth],
    ['Daily Active Users (24h)', summary.kpis.dailyActiveUsers],
    ['Weekly Active Users (7d)', summary.kpis.weeklyActiveUsers],
    ['Monthly Active Users (30d)', summary.kpis.monthlyActiveUsers],
    ['Returning Users', summary.kpis.returningUsers],
    ['Inactive Accounts', summary.kpis.inactiveAccounts],
    ['Total Sessions', summary.kpis.totalSessions],
    ['Total Conversations', summary.kpis.totalConversations],
    ['Total Queries', summary.kpis.totalQueries],
    ['Total Automation Executions', summary.kpis.totalAutomationExecutions],
  ];
  for (const [label, val] of metricRows) {
    lines.push([label, val].map(escapeCsvCell).join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}
