export interface DateTimeSnapshot {
  iso: string;
  timeZone: string;
  dateFormatted: string;
  timeFormatted: string;
  weekday: string;
  unixSeconds: number;
  dayOfYear: number;
  daysRemainingInYear: number;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getCurrentDateTime(requestedTimeZone?: string, now: Date = new Date()): DateTimeSnapshot {
  const resolvedDefaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const timeZone =
    requestedTimeZone && requestedTimeZone.trim() && isValidTimeZone(requestedTimeZone.trim())
      ? requestedTimeZone.trim()
      : resolvedDefaultTz;

  const dateFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);

  const timeFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(now);

  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
  }).format(now);

  // Extract year/month/day in the target time zone to compute day-of-year accurately
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? now.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? now.getUTCDate());

  const startOfYearUtc = Date.UTC(year, 0, 1);
  const currentDayUtc = Date.UTC(year, month - 1, day);
  const dayOfYear = Math.floor((currentDayUtc - startOfYearUtc) / 86_400_000) + 1;
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const totalDaysInYear = isLeapYear ? 366 : 365;
  const daysRemainingInYear = totalDaysInYear - dayOfYear;

  return {
    iso: now.toISOString(),
    timeZone,
    dateFormatted,
    timeFormatted,
    weekday,
    unixSeconds: Math.floor(now.getTime() / 1000),
    dayOfYear,
    daysRemainingInYear,
  };
}
