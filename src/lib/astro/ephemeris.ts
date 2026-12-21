import type { AyanamshaSystem } from './types.ts';

/**
 * Pure TypeScript astronomical & calendrical calculation layer.
 * Derived from Jean Meeus ("Astronomical Algorithms", 2nd ed.) low-error
 * analytical planetary series and IAU J2000.0 precession formulas.
 *
 * Accuracy envelope (1900–2100 CE):
 * - Sun longitude: ~0.01°
 * - Moon longitude: ~0.2°–0.35°
 * - Classical planets (Mercury–Saturn): ~0.3°–1.0°
 * - Mean Lunar Node (Rahu/Ketu): ~0.05°
 * - Julian Day / GMST / LST / Lahiri Ayanamsha: high analytical precision
 *
 * Zero external runtime dependencies. Clearly documented so callers never
 * overclaim Swiss Ephemeris sub-arcsecond precision.
 */

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function norm360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

export function norm180(deg: number): number {
  const r = norm360(deg);
  return r > 180 ? r - 360 : r;
}

export function sinD(deg: number): number {
  return Math.sin(deg * DEG_TO_RAD);
}

export function cosD(deg: number): number {
  return Math.cos(deg * DEG_TO_RAD);
}

export function tanD(deg: number): number {
  return Math.tan(deg * DEG_TO_RAD);
}

/**
 * Resolves the UTC offset (in minutes, where UTC+5:30 = +330) for an IANA timezone
 * at a specific historical local date/time using the runtime Intl API.
 */
export function resolveTimezoneOffsetMinutes(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone?: string
): { offsetMinutes: number; resolvedTimezone: string } {
  const cleanTz = timezone?.trim();
  if (!cleanTz || cleanTz.toUpperCase() === 'UTC' || cleanTz.toUpperCase() === 'GMT') {
    return { offsetMinutes: 0, resolvedTimezone: 'UTC' };
  }
  try {
    // Use an initial UTC guess equal to the wall clock time, then refine once for DST edges
    const approxUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: cleanTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const toLocalMs = (ms: number): number => {
      const parts = formatter.formatToParts(new Date(ms));
      const map: Record<string, number> = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = Number(p.value);
      }
      const h = map.hour === 24 ? 0 : map.hour;
      return Date.UTC(map.year, (map.month ?? 1) - 1, map.day ?? 1, h ?? 0, map.minute ?? 0, map.second ?? 0);
    };
    const diff1 = Math.round((toLocalMs(approxUtcMs) - approxUtcMs) / 60_000);
    const refinedUtcMs = approxUtcMs - diff1 * 60_000;
    const diff2 = Math.round((toLocalMs(refinedUtcMs) - refinedUtcMs) / 60_000);
    return { offsetMinutes: diff2, resolvedTimezone: cleanTz };
  } catch {
    return { offsetMinutes: 0, resolvedTimezone: 'UTC' };
  }
}

export interface ParsedBirthDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  hasExplicitTime: boolean;
  utcDate: Date;
  julianDay: number;
  timezoneUsed: string;
}

export function parseBirthDateTimeToJD(
  birthDate: string,
  birthTime?: string,
  timezone?: string
): ParsedBirthDateTime | null {
  const cleanDate = birthDate.trim();
  const dateMatch = /^(-?\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(cleanDate);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  let hour = 12;
  let minute = 0;
  let hasExplicitTime = false;
  if (birthTime && birthTime.trim()) {
    const timeMatch = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(birthTime.trim());
    if (timeMatch) {
      const h = Number(timeMatch[1]);
      const m = Number(timeMatch[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        hour = h;
        minute = m;
        hasExplicitTime = true;
      }
    }
  }

  const { offsetMinutes, resolvedTimezone } = resolveTimezoneOffsetMinutes(
    year,
    month,
    day,
    hour,
    minute,
    timezone
  );

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0) - offsetMinutes * 60_000;
  const utcDate = new Date(utcMs);
  const utcHour =
    utcDate.getUTCHours() + utcDate.getUTCMinutes() / 60 + utcDate.getUTCSeconds() / 3600;
  const jd = gregorianToJulianDay(
    utcDate.getUTCFullYear(),
    utcDate.getUTCMonth() + 1,
    utcDate.getUTCDate(),
    utcHour
  );

  return {
    year,
    month,
    day,
    hour,
    minute,
    hasExplicitTime,
    utcDate,
    julianDay: jd,
    timezoneUsed: resolvedTimezone,
  };
}

/**
 * Meeus Astronomical Algorithms, Chapter 7: Gregorian date to Julian Day (UT).
 */
export function gregorianToJulianDay(
  year: number,
  month: number,
  day: number,
  hourDecimal = 0
): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    hourDecimal / 24 +
    B -
    1524.5
  );
}

/**
 * Julian centuries since J2000.0 (JD 2451545.0).
 */
export function julianCenturiesSinceJ2000(jd: number): number {
  return (jd - 2451545.0) / 36525.0;
}

/**
 * Returns the ayanamsha offset (in degrees) to subtract from tropical longitude
 * to obtain sidereal longitude.
 */
export function computeAyanamsha(jd: number, system: AyanamshaSystem = 'lahiri'): number {
  const T = julianCenturiesSinceJ2000(jd);
  // Lahiri (Chitrapaksha) value at J2000.0 = 23°51'11" ≈ 23.853056°, rate ≈ 50.290966"/yr
  const lahiri = 23.853056 + T * (5029.0966 / 3600) + T * T * 0.000308;
  switch (system) {
    case 'kp':
      return lahiri - 0.097; // Krishnamurti ayanamsha (~5'50" less than Lahiri at J2000)
    case 'raman':
      return lahiri - 1.448; // B. V. Raman ayanamsha (~22°24'18" at J2000)
    case 'fagan_bradley':
      return lahiri + 0.884; // Fagan-Bradley (~24°44'12" at J2000)
    case 'lahiri':
    default:
      return lahiri;
  }
}

/**
 * Obliquity of the ecliptic (Meeus Ch. 22).
 */
export function computeMeanObliquity(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  return 23.439291111 - (46.815 * T) / 3600 - (0.00059 * T * T) / 3600 + (0.001813 * T * T * T) / 3600;
}

/**
 * Apparent geocentric solar ecliptic longitude (Meeus Ch. 25, ~0.01° accuracy).
 */
export function computeSunLongitude(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  const L0 = norm360(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
  const M = norm360(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * sinD(M) +
    (0.019993 - 0.000101 * T) * sinD(2 * M) +
    0.000289 * sinD(3 * M);
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  return norm360(trueLong - 0.00569 - 0.00478 * sinD(omega));
}

/**
 * Geocentric lunar ecliptic longitude (Meeus Ch. 47 principal periodic terms, ~0.15–0.3° accuracy).
 */
export function computeMoonLongitude(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  const Lp = norm360(218.3164477 + 481267.88123421 * T - 0.0015786 * T * T);
  const D = norm360(297.8501921 + 445267.1114034 * T - 0.0018819 * T * T);
  const M = norm360(357.5291092 + 35999.0502909 * T - 0.0001536 * T * T);
  const Mp = norm360(134.9633964 + 477198.8675055 * T + 0.0087414 * T * T);
  const F = norm360(93.272095 + 483202.0175233 * T - 0.0036539 * T * T);

  const deltaL =
    6.288774 * sinD(Mp) +
    1.274027 * sinD(2 * D - Mp) +
    0.658314 * sinD(2 * D) +
    0.213618 * sinD(2 * Mp) -
    0.185116 * sinD(M) -
    0.114332 * sinD(2 * F) +
    0.058793 * sinD(2 * D - 2 * Mp) +
    0.057066 * sinD(2 * D - M - Mp) +
    0.053322 * sinD(2 * D + Mp) +
    0.045758 * sinD(2 * D - M) -
    0.040923 * sinD(M - Mp) -
    0.03472 * sinD(D) -
    0.030383 * sinD(M + Mp) +
    0.015327 * sinD(2 * D - 2 * F) -
    0.012528 * sinD(Mp + 2 * F) +
    0.01098 * sinD(Mp - 2 * F);

  return norm360(Lp + deltaL);
}

/**
 * Mean Lunar Ascending Node (Rahu / North Node) longitude.
 */
export function computeMeanNorthNodeLongitude(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  return norm360(125.04452 - 1934.136261 * T + 0.0020708 * T * T);
}

interface OrbitalElements {
  a: number; // semi-major axis (AU)
  e: number; // eccentricity
  i: number; // inclination (deg)
  L: number; // mean longitude (deg)
  longPeri: number; // longitude of perihelion (deg)
  longNode: number; // longitude of ascending node (deg)
}

function getClassicalElements(
  body: 'Earth' | 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn',
  T: number
): OrbitalElements {
  switch (body) {
    case 'Earth':
      return {
        a: 1.00000261,
        e: 0.01671123 - 0.00004392 * T,
        i: 0,
        L: 100.46457166 + 35999.37244981 * T,
        longPeri: 102.93768193 + 0.32327364 * T,
        longNode: 0,
      };
    case 'Mercury':
      return {
        a: 0.38709927,
        e: 0.20563593 + 0.00001906 * T,
        i: 7.00497902 - 0.00594749 * T,
        L: 252.2503235 + 149472.67411175 * T,
        longPeri: 77.45779628 + 0.16047689 * T,
        longNode: 48.33076593 - 0.12534081 * T,
      };
    case 'Venus':
      return {
        a: 0.72333566,
        e: 0.00677672 - 0.00004107 * T,
        i: 3.39467605 - 0.0007889 * T,
        L: 181.9790995 + 58517.81538729 * T,
        longPeri: 131.60246718 + 0.00268329 * T,
        longNode: 76.67984255 - 0.27769418 * T,
      };
    case 'Mars':
      return {
        a: 1.52371034,
        e: 0.0933941 + 0.00007882 * T,
        i: 1.84969142 - 0.00813131 * T,
        L: 355.43299958 + 19140.30268499 * T,
        longPeri: 336.06023395 + 0.44441088 * T,
        longNode: 49.55953891 - 0.29257343 * T,
      };
    case 'Jupiter':
      return {
        a: 5.202887,
        e: 0.04838624 - 0.00013253 * T,
        i: 1.30439695 - 0.00183714 * T,
        L: 34.39644051 + 3034.74612775 * T,
        longPeri: 14.72847983 + 0.21252668 * T,
        longNode: 100.47390909 + 0.20469106 * T,
      };
    case 'Saturn':
      return {
        a: 9.53667594,
        e: 0.05386179 - 0.00050991 * T,
        i: 2.48599187 + 0.00193609 * T,
        L: 49.95424423 + 1222.49362201 * T,
        longPeri: 92.59887831 - 0.41897216 * T,
        longNode: 113.66242448 - 0.28867794 * T,
      };
  }
}

function solveKepler(Mdeg: number, e: number): number {
  let M = norm180(Mdeg) * DEG_TO_RAD;
  let E = M + e * Math.sin(M);
  for (let iter = 0; iter < 6; iter += 1) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-8) break;
  }
  return E;
}

function heliocentricEclipticXYZ(el: OrbitalElements): { x: number; y: number; z: number } {
  const M = norm360(el.L - el.longPeri);
  const E = solveKepler(M, el.e);
  const xv = el.a * (Math.cos(E) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const v = Math.atan2(yv, xv) * RAD_TO_DEG;
  const r = Math.hypot(xv, yv);
  const argPeri = el.longPeri - el.longNode;
  const u = (v + argPeri) * DEG_TO_RAD;
  const O = el.longNode * DEG_TO_RAD;
  const I = el.i * DEG_TO_RAD;

  return {
    x: r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(I)),
    y: r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(I)),
    z: r * (Math.sin(u) * Math.sin(I)),
  };
}

export function computePlanetLongitude(
  body: 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn',
  jd: number
): { longitude: number; retrograde: boolean } {
  const calcLong = (atJd: number): number => {
    const T = julianCenturiesSinceJ2000(atJd);
    const earth = heliocentricEclipticXYZ(getClassicalElements('Earth', T));
    const planet = heliocentricEclipticXYZ(getClassicalElements(body, T));
    const dx = planet.x - earth.x;
    const dy = planet.y - earth.y;
    return norm360(Math.atan2(dy, dx) * RAD_TO_DEG);
  };
  const lon = calcLong(jd);
  const lonNext = calcLong(jd + 0.5);
  return {
    longitude: lon,
    retrograde: norm180(lonNext - lon) < 0,
  };
}

/**
 * Greenwich Mean Sidereal Time (degrees, 0..360) — Meeus Eq. 12.4.
 */
export function computeGMST(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  return norm360(
    280.46061837 +
      360.98564736629 * (jd - 2451545.0) +
      0.000387933 * T * T -
      (T * T * T) / 38710000
  );
}

/**
 * Computes tropical Ascendant (Eastern horizon ecliptic intersection) and Midheaven (MC).
 */
export function computeAngles(
  jd: number,
  latitudeDeg: number,
  longitudeDeg: number
): { ascendant: number; midheaven: number } {
  const lstDeg = norm360(computeGMST(jd) + longitudeDeg);
  const eps = computeMeanObliquity(jd);

  // Midheaven (MC)
  const mc = norm360(Math.atan2(sinD(lstDeg), cosD(lstDeg) * cosD(eps)) * RAD_TO_DEG);

  // Ascendant: standard astronomical quadrant formula
  const num = cosD(lstDeg);
  const den = -(sinD(lstDeg) * cosD(eps) + tanD(latitudeDeg) * sinD(eps));
  const asc = norm360(Math.atan2(num, den) * RAD_TO_DEG);
  return { ascendant: asc, midheaven: mc };
}

export interface CoreEphemerisSnapshot {
  jd: number;
  sun: number;
  moon: number;
  mercury: { longitude: number; retrograde: boolean };
  venus: { longitude: number; retrograde: boolean };
  mars: { longitude: number; retrograde: boolean };
  jupiter: { longitude: number; retrograde: boolean };
  saturn: { longitude: number; retrograde: boolean };
  northNode: number;
  southNode: number;
}

export function computeTropicalEphemeris(jd: number): CoreEphemerisSnapshot {
  const northNode = computeMeanNorthNodeLongitude(jd);
  return {
    jd,
    sun: computeSunLongitude(jd),
    moon: computeMoonLongitude(jd),
    mercury: computePlanetLongitude('Mercury', jd),
    venus: computePlanetLongitude('Venus', jd),
    mars: computePlanetLongitude('Mars', jd),
    jupiter: computePlanetLongitude('Jupiter', jd),
    saturn: computePlanetLongitude('Saturn', jd),
    northNode,
    southNode: norm360(northNode + 180),
  };
}
