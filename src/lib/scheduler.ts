import type { AttachedDocument } from './documents.ts';
import type { NoteItem } from './notes.ts';

export type ScheduleFrequency = 'one_time' | 'daily' | 'weekly' | 'monthly' | 'custom';

export interface ScheduledAutomation {
  id: string;
  name: string;
  objective: string;
  frequency: ScheduleFrequency;
  runAtIso?: string;
  timeOfDay: string; // "HH:MM"
  daysOfWeek?: number[]; // 0 (Sun) - 6 (Sat)
  dayOfMonth?: number; // 1 - 31
  customIntervalMinutes?: number;
  cronExpression?: string;
  timeZone: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  nextRunAt?: string;
  lastRunAt?: string;
  lastTaskId?: string;
  lastStatus?: 'completed' | 'failed' | 'running' | 'awaiting_approval' | 'pending';
  activeRunTaskId?: string;
  runCount: number;
  createdBy: string;
  tenantId?: string;
  modelId: string;
  roleId: string;
  documentsSnapshot: AttachedDocument[];
  cloudLibrarySnapshot: AttachedDocument[];
  notesSnapshot: NoteItem[];
}

export interface DueScheduleClaim {
  schedule: ScheduledAutomation;
  scheduledForIso: string;
  idempotencyKey: string;
}

interface ZonedParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: number; // 0..6 (Sun=0)
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function sanitizeTimeZone(tz?: string): string {
  if (!tz || typeof tz !== 'string' || !tz.trim()) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(new Date());
    return tz.trim();
  } catch {
    return 'UTC';
  }
}

export function parseTimeOfDay(timeOfDay?: string): { hour: number; minute: number } {
  if (typeof timeOfDay !== 'string') return { hour: 9, minute: 0 };
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeOfDay.trim());
  if (!match) return { hour: 9, minute: 0 };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { hour: 9, minute: 0 };
  }
  return { hour, minute };
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const safeTz = sanitizeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const hourRaw = Number(map.hour ?? 0);
  return {
    year: Number(map.year ?? date.getUTCFullYear()),
    month: Number(map.month ?? date.getUTCMonth() + 1),
    day: Number(map.day ?? date.getUTCDate()),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(map.minute ?? 0),
    second: Number(map.second ?? 0),
    weekday: WEEKDAY_MAP[map.weekday ?? 'Sun'] ?? date.getUTCDay(),
  };
}

/**
 * Convert wall-clock time (year, month, day, hour, minute) in a target IANA timezone
 * into exact UTC epoch milliseconds using an iterative timezone offset correction.
 */
export function zonedWallTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const safeTz = sanitizeTimeZone(timeZone);
  const targetWallUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetWallUtc;
  for (let i = 0; i < 3; i++) {
    const actual = getZonedParts(new Date(guess), safeTz);
    const actualWallUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0
    );
    const diff = targetWallUtc - actualWallUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const clean = field.trim();
  if (!clean) return null;
  const result = new Set<number>();

  for (const part of clean.split(',')) {
    const token = part.trim();
    if (!token) return null;
    const stepSplit = token.split('/');
    if (stepSplit.length > 2) return null;
    const rangePart = stepSplit[0];
    const step = stepSplit.length === 2 ? Number(stepSplit[1]) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    if (rangePart === '*') {
      for (let v = min; v <= max; v += step) result.add(v);
    } else if (rangePart.includes('-')) {
      const bounds = rangePart.split('-');
      if (bounds.length !== 2) return null;
      const start = Number(bounds[0]);
      const end = Number(bounds[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return null;
      for (let v = Math.max(min, start); v <= Math.min(max, end); v += step) {
        result.add(v);
      }
    } else {
      const val = Number(rangePart);
      if (!Number.isInteger(val) || val < min || val > max) return null;
      if (stepSplit.length === 2) {
        for (let v = val; v <= max; v += step) result.add(v);
      } else {
        result.add(val);
      }
    }
  }

  return result.size > 0 ? result : null;
}

export function parseCronExpression(expr: string): {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
} | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minutes = parseCronField(parts[0], 0, 59);
  const hours = parseCronField(parts[1], 0, 23);
  const daysOfMonth = parseCronField(parts[2], 1, 31);
  const months = parseCronField(parts[3], 1, 12);
  const daysOfWeek = parseCronField(parts[4], 0, 6);
  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeek) return null;
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function computeNextRunAt(
  schedule: Pick<
    ScheduledAutomation,
    | 'frequency'
    | 'runAtIso'
    | 'timeOfDay'
    | 'daysOfWeek'
    | 'dayOfMonth'
    | 'customIntervalMinutes'
    | 'cronExpression'
    | 'timeZone'
    | 'lastRunAt'
  >,
  fromDate = new Date()
): string | null {
  const tz = sanitizeTimeZone(schedule.timeZone);
  const fromMs = fromDate.getTime();

  if (schedule.frequency === 'one_time') {
    if (schedule.lastRunAt) return null;
    if (!schedule.runAtIso) return null;
    const parsed = Date.parse(schedule.runAtIso);
    if (!Number.isFinite(parsed)) return null;
    return new Date(parsed).toISOString();
  }

  if (schedule.frequency === 'custom') {
    if (schedule.cronExpression && schedule.cronExpression.trim()) {
      const cron = parseCronExpression(schedule.cronExpression);
      if (!cron) return null;
      // Search minute-by-minute starting next whole minute up to 35 days ahead
      const startMinMs = Math.floor(fromMs / 60_000) * 60_000 + 60_000;
      const maxSteps = 35 * 24 * 60;
      for (let i = 0; i < maxSteps; i++) {
        const candidateMs = startMinMs + i * 60_000;
        const p = getZonedParts(new Date(candidateMs), tz);
        if (
          cron.minutes.has(p.minute) &&
          cron.hours.has(p.hour) &&
          cron.months.has(p.month) &&
          cron.daysOfMonth.has(p.day) &&
          cron.daysOfWeek.has(p.weekday)
        ) {
          return new Date(candidateMs).toISOString();
        }
      }
      return null;
    }

    const intervalMin = Math.max(
      1,
      Math.min(60 * 24 * 30, Number(schedule.customIntervalMinutes) || 60)
    );
    return new Date(fromMs + intervalMin * 60_000).toISOString();
  }

  const { hour, minute } = parseTimeOfDay(schedule.timeOfDay);
  const nowParts = getZonedParts(fromDate, tz);

  if (schedule.frequency === 'daily') {
    for (let offset = 0; offset <= 3; offset++) {
      const base = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + offset));
      const candidateMs = zonedWallTimeToUtcMs(
        base.getUTCFullYear(),
        base.getUTCMonth() + 1,
        base.getUTCDate(),
        hour,
        minute,
        tz
      );
      if (candidateMs > fromMs) {
        return new Date(candidateMs).toISOString();
      }
    }
    return null;
  }

  if (schedule.frequency === 'weekly') {
    const allowedDays =
      Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length > 0
        ? new Set(schedule.daysOfWeek.map((d) => ((Number(d) % 7) + 7) % 7))
        : new Set([nowParts.weekday]);

    for (let offset = 0; offset <= 14; offset++) {
      const base = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + offset));
      const weekday = base.getUTCDay();
      if (!allowedDays.has(weekday)) continue;
      const candidateMs = zonedWallTimeToUtcMs(
        base.getUTCFullYear(),
        base.getUTCMonth() + 1,
        base.getUTCDate(),
        hour,
        minute,
        tz
      );
      if (candidateMs > fromMs) {
        return new Date(candidateMs).toISOString();
      }
    }
    return null;
  }

  if (schedule.frequency === 'monthly') {
    const targetDom = Math.max(1, Math.min(31, Math.floor(Number(schedule.dayOfMonth) || 1)));
    for (let mOffset = 0; mOffset <= 12; mOffset++) {
      const monthDate = new Date(Date.UTC(nowParts.year, nowParts.month - 1 + mOffset, 1));
      const y = monthDate.getUTCFullYear();
      const m = monthDate.getUTCMonth() + 1;
      const clampedDay = Math.min(targetDom, daysInMonth(y, m));
      const candidateMs = zonedWallTimeToUtcMs(y, m, clampedDay, hour, minute, tz);
      if (candidateMs > fromMs) {
        return new Date(candidateMs).toISOString();
      }
    }
    return null;
  }

  return null;
}

export function validateScheduleInput(input: {
  name?: string;
  objective?: string;
  frequency?: ScheduleFrequency;
  runAtIso?: string;
  timeOfDay?: string;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  customIntervalMinutes?: number;
  cronExpression?: string;
  timeZone?: string;
}): { valid: boolean; error?: string } {
  if (!input.name || !input.name.trim()) {
    return { valid: false, error: 'Automation name is required.' };
  }
  if (!input.objective || !input.objective.trim()) {
    return { valid: false, error: 'Automation objective prompt is required.' };
  }
  const freq = input.frequency;
  if (!freq || !['one_time', 'daily', 'weekly', 'monthly', 'custom'].includes(freq)) {
    return { valid: false, error: 'Valid schedule frequency is required.' };
  }

  if (freq === 'one_time') {
    if (!input.runAtIso || !Number.isFinite(Date.parse(input.runAtIso))) {
      return { valid: false, error: 'A valid execution date/time is required for one-time tasks.' };
    }
  } else if (freq === 'weekly') {
    if (input.daysOfWeek && !Array.isArray(input.daysOfWeek)) {
      return { valid: false, error: 'Weekly schedule requires valid days of week.' };
    }
  } else if (freq === 'monthly') {
    const dom = Number(input.dayOfMonth ?? 1);
    if (!Number.isFinite(dom) || dom < 1 || dom > 31) {
      return { valid: false, error: 'Monthly day must be between 1 and 31.' };
    }
  } else if (freq === 'custom') {
    if (input.cronExpression && input.cronExpression.trim()) {
      if (!parseCronExpression(input.cronExpression)) {
        return {
          valid: false,
          error: 'Invalid 5-field cron expression (expected: min hour day month weekday).',
        };
      }
    } else {
      const mins = Number(input.customIntervalMinutes ?? 0);
      if (!Number.isFinite(mins) || mins < 1) {
        return {
          valid: false,
          error: 'Custom schedule requires an interval of at least 1 minute or a valid cron expression.',
        };
      }
    }
  }

  return { valid: true };
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function describeScheduleRecurrence(
  s: Pick<
    ScheduledAutomation,
    | 'frequency'
    | 'runAtIso'
    | 'timeOfDay'
    | 'daysOfWeek'
    | 'dayOfMonth'
    | 'customIntervalMinutes'
    | 'cronExpression'
    | 'timeZone'
  >
): string {
  const tz = sanitizeTimeZone(s.timeZone);
  switch (s.frequency) {
    case 'one_time':
      return s.runAtIso
        ? `One-time (${new Date(s.runAtIso).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            second: '2-digit',
          })})`
        : 'One-time';
    case 'daily':
      return `Daily at ${s.timeOfDay || '09:00'} (${tz})`;
    case 'weekly': {
      const days =
        Array.isArray(s.daysOfWeek) && s.daysOfWeek.length > 0
          ? s.daysOfWeek.map((d) => SHORT_DAYS[d] ?? 'Day').join(', ')
          : 'Weekly';
      return `Weekly (${days}) at ${s.timeOfDay || '09:00'} (${tz})`;
    }
    case 'monthly':
      return `Monthly on day ${s.dayOfMonth ?? 1} at ${s.timeOfDay || '09:00'} (${tz})`;
    case 'custom':
      if (s.cronExpression && s.cronExpression.trim()) {
        return `Custom cron (${s.cronExpression.trim()}) (${tz})`;
      }
      return `Every ${s.customIntervalMinutes ?? 60} min`;
  }
}

/**
 * Pure atomic claim function for background scheduler tick.
 * Guarantees a schedule cannot be double-claimed during concurrent ticks or while its prior run is still active.
 */
export function claimDueSchedules(
  schedules: ScheduledAutomation[],
  nowIso: string,
  activeTaskIds: Set<string> = new Set()
): {
  updatedSchedules: ScheduledAutomation[];
  claims: DueScheduleClaim[];
} {
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) {
    return { updatedSchedules: schedules, claims: [] };
  }

  const claims: DueScheduleClaim[] = [];
  const updatedSchedules = schedules.map((sched) => {
    if (!sched.enabled || !sched.nextRunAt) return sched;
    const dueMs = Date.parse(sched.nextRunAt);
    if (!Number.isFinite(dueMs) || dueMs > nowMs) return sched;

    // Duplicate execution protection: do not re-trigger while previous scheduled run is still executing
    if (sched.activeRunTaskId && activeTaskIds.has(sched.activeRunTaskId)) {
      return sched;
    }

    const scheduledForIso = sched.nextRunAt;
    const idempotencyKey = `sched:${sched.id}:${scheduledForIso}`;

    let nextRunAt: string | undefined;
    let enabled: boolean = sched.enabled;
    if (sched.frequency === 'one_time') {
      nextRunAt = undefined;
      enabled = false;
    } else {
      nextRunAt =
        computeNextRunAt(
          {
            ...sched,
            lastRunAt: nowIso,
          },
          new Date(nowMs)
        ) ?? undefined;
    }

    const updated: ScheduledAutomation = {
      ...sched,
      enabled,
      nextRunAt,
      lastRunAt: nowIso,
      updatedAt: nowIso,
      runCount: sched.runCount + 1,
    };

    claims.push({
      schedule: updated,
      scheduledForIso,
      idempotencyKey,
    });

    return updated;
  });

  return { updatedSchedules, claims };
}
