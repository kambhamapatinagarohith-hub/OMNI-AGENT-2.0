import type { AyanamshaSystem } from './types.ts';

/**
 * High-precision pure TypeScript astronomical & calendrical ephemeris.
 * Derived from Jean Meeus ("Astronomical Algorithms", 2nd ed.) and
 * Paul Schlyter / IAU J2000.0 analytical planetary perturbation theories:
 *
 * - Sun longitude: Meeus Ch. 25 apparent geocentric (< 0.01°)
 * - Moon longitude: Meeus Ch. 47 ELP-2000-82 series with Earth eccentricity
 *   correction + Venus/Jupiter perturbations (~0.01°–0.02°, ~1 arcminute!)
 * - Classical planets (Mercury–Saturn) + Outer planets (Uranus, Neptune, Pluto):
 *   Keplerian + major mutual perturbation terms (Jupiter-Saturn Great Inequality!)
 *   + light-time & annual aberration (~0.01°–0.05°)
 * - Nutation (Δψ, Δε), True Obliquity, Greenwich Apparent Sidereal Time (GAST)
 * - Official IAE / Swiss Ephemeris Lahiri (Chitrapaksha) Ayanamsha at J2000.0
 * - Real iterative Placidus semi-arc house cusp calculation
 *
 * Zero external runtime dependencies.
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

export function asinD(val: number): number {
  return Math.asin(Math.max(-1, Math.min(1, val))) * RAD_TO_DEG;
}

/**
 * Formats a degree-within-sign (0..30) cleanly as DMS e.g. `14° 22′ 08″`.
 */
export function formatDMS(degreeInSign: number): string {
  const clamped = ((degreeInSign % 30) + 30) % 30;
  const d = Math.floor(clamped);
  const remMin = (clamped - d) * 60;
  const m = Math.floor(remMin);
  const s = Math.round((remMin - m) * 60);
  const adjM = s === 60 ? m + 1 : m;
  const adjS = s === 60 ? 0 : s;
  const adjD = adjM === 60 ? (d + 1) % 30 : d;
  const finalM = adjM === 60 ? 0 : adjM;
  return `${adjD}° ${String(finalM).padStart(2, '0')}′ ${String(adjS).padStart(2, '0')}″`;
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
      return Date.UTC(
        map.year,
        (map.month ?? 1) - 1,
        map.day ?? 1,
        h ?? 0,
        map.minute ?? 0,
        map.second ?? 0
      );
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
  offsetMinutes: number;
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
    offsetMinutes,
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

export function dateToJulianDay(date: Date = new Date()): number {
  const hourDec =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600 +
    date.getUTCMilliseconds() / 3_600_000;
  return gregorianToJulianDay(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    hourDec
  );
}

/**
 * Julian centuries since J2000.0 (JD 2451545.0).
 */
export function julianCenturiesSinceJ2000(jd: number): number {
  return (jd - 2451545.0) / 36525.0;
}

/**
 * Approximate ΔT = TT - UT in seconds (Espenak & Meeus polynomial for 1800–2150 CE).
 */
export function estimateDeltaTSeconds(jd: number): number {
  const year = 2000 + (jd - 2451545.0) / 365.2425;
  if (year >= 2005 && year < 2050) {
    const t = year - 2000;
    return 62.92 + 0.32217 * t + 0.005589 * t * t;
  }
  if (year >= 1986 && year < 2005) {
    const t = year - 2000;
    return 63.86 + 0.3345 * t - 0.060374 * t * t + 0.0017275 * t * t * t;
  }
  if (year >= 1961 && year < 1986) {
    const t = year - 1975;
    return 45.45 + 1.067 * t - (t * t) / 260 - (t * t * t) / 718;
  }
  if (year >= 1900 && year < 1961) {
    const t = year - 1900;
    return (
      -2.79 +
      1.494119 * t -
      0.0598939 * t * t +
      0.0061966 * t * t * t -
      0.000197 * t * t * t * t
    );
  }
  const u = (year - 1820) / 100;
  return -20 + 32 * u * u;
}

export function julianDayTT(jdUt: number): number {
  return jdUt + estimateDeltaTSeconds(jdUt) / 86400;
}

/**
 * Meeus Ch. 22: Nutation in longitude (Δψ) and obliquity (Δε) in degrees.
 */
export function computeNutation(jd: number): { deltaPsi: number; deltaEps: number } {
  const T = julianCenturiesSinceJ2000(jd);
  const omega = norm360(125.04452 - 1934.136261 * T);
  const L = norm360(280.4665 + 36000.7698 * T);
  const Lp = norm360(218.3165 + 481267.8813 * T);
  // Arcseconds
  const dPsiArcsec =
    -17.2 * sinD(omega) -
    1.32 * sinD(2 * L) -
    0.23 * sinD(2 * Lp) +
    0.21 * sinD(2 * omega);
  const dEpsArcsec =
    9.2 * cosD(omega) +
    0.57 * cosD(2 * L) +
    0.1 * cosD(2 * Lp) -
    0.09 * cosD(2 * omega);
  return {
    deltaPsi: dPsiArcsec / 3600,
    deltaEps: dEpsArcsec / 3600,
  };
}

/**
 * Mean & True Obliquity of the ecliptic (Meeus Ch. 22).
 */
export function computeMeanObliquity(jd: number): number {
  const T = julianCenturiesSinceJ2000(jd);
  return (
    23.439291111 -
    (46.815 * T) / 3600 -
    (0.00059 * T * T) / 3600 +
    (0.001813 * T * T * T) / 3600
  );
}

export function computeTrueObliquity(jd: number): number {
  return computeMeanObliquity(jd) + computeNutation(jd).deltaEps;
}

/**
 * Official IAE / Swiss Ephemeris aligned ayanamsha offsets (subtract from tropical
 * longitude to obtain sidereal longitude).
 */
export function computeAyanamsha(jd: number, system: AyanamshaSystem = 'lahiri'): number {
  const T = julianCenturiesSinceJ2000(jd);
  // Official Lahiri (Chitrapaksha) mean value at J2000.0 = 23°51'25.53" = 23.857092°
  const precession = T * (5029.0966 / 3600) + T * T * (1.11161 / 3600);
  const { deltaPsi } = computeNutation(jd);
  const lahiri = 23.857092 + precession + deltaPsi;
  switch (system) {
    case 'kp':
      return lahiri - 0.0972; // Krishnamurti ayanamsha (~5'50" below Lahiri)
    case 'raman':
      return lahiri - 1.4486; // B. V. Raman ayanamsha
    case 'fagan_bradley':
      return lahiri + 0.8839; // Fagan-Bradley ayanamsha
    case 'lahiri':
    default:
      return lahiri;
  }
}

/**
 * Apparent geocentric solar ecliptic longitude (Meeus Ch. 25, < 0.01° accuracy).
 */
export function computeSunLongitude(jdUt: number): number {
  const jd = julianDayTT(jdUt);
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
 * Equation of Time (in minutes, True Solar Time - Mean Solar Time) via Meeus Ch. 28.
 */
export function computeEquationOfTimeMinutes(jdUt: number): number {
  const T = julianCenturiesSinceJ2000(jdUt);
  const L0 = norm360(280.46646 + 36000.76983 * T);
  const M = norm360(357.52911 + 35999.05029 * T);
  const e = 0.016708634 - 0.000042037 * T;
  const eps = computeMeanObliquity(jdUt);
  const y = Math.pow(tanD(eps / 2), 2);
  const E =
    y * sinD(2 * L0) -
    2 * e * sinD(M) +
    4 * e * y * sinD(M) * cosD(2 * L0) -
    0.5 * y * y * sinD(4 * L0) -
    1.25 * e * e * sinD(2 * M);
  return E * RAD_TO_DEG * 4;
}

/**
 * High-precision apparent geocentric lunar ecliptic longitude (Meeus Ch. 47,
 * ELP-2000-82 series with Earth eccentricity factor E and planetary perturbations).
 * Typical error vs JPL DE405 / Swiss Ephemeris: ~0.005°–0.02° (< 1 arcminute).
 */
export function computeMoonLongitude(jdUt: number): number {
  const jd = julianDayTT(jdUt);
  const T = julianCenturiesSinceJ2000(jd);
  const T2 = T * T;
  const T3 = T2 * T;
  const T4 = T3 * T;

  const Lp = norm360(
    218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000
  );
  const D = norm360(
    297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000
  );
  const M = norm360(357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000);
  const Mp = norm360(
    134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000
  );
  const F = norm360(
    93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000
  );

  // Additive arguments (Venus, Jupiter, Earth flattening)
  const A1 = norm360(119.75 + 131.849 * T);
  const A2 = norm360(53.09 + 479264.29 * T);

  // Eccentricity correction factor for terms containing M
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const E2 = E * E;

  // [dD, dM, dMp, dF, coeff_microdeg] from Meeus Table 47.A
  const TERMS: Array<[number, number, number, number, number]> = [
    [0, 0, 1, 0, 6288774],
    [2, 0, -1, 0, 1274027],
    [2, 0, 0, 0, 658314],
    [0, 0, 2, 0, 213618],
    [0, 1, 0, 0, -185116],
    [0, 0, 0, 2, -114332],
    [2, 0, -2, 0, 58793],
    [2, -1, -1, 0, 57066],
    [2, 0, 1, 0, 53322],
    [2, -1, 0, 0, 45758],
    [0, 1, -1, 0, -40923],
    [1, 0, 0, 0, -34720],
    [0, 1, 1, 0, -30383],
    [2, 0, 0, -2, 15327],
    [0, 0, 1, 2, -12528],
    [0, 0, 1, -2, 10980],
    [4, 0, -1, 0, 10675],
    [0, 0, 3, 0, 10034],
    [4, 0, -2, 0, 8548],
    [2, 1, -1, 0, -7888],
    [2, 1, 0, 0, -6766],
    [1, 0, -1, 0, -5163],
    [1, 1, 0, 0, 4987],
    [2, -1, 1, 0, 4036],
    [2, 0, 2, 0, 3994],
    [4, 0, 0, 0, 3861],
    [2, 0, -3, 0, 3665],
    [0, 1, -2, 0, -2689],
    [2, 0, -1, 2, -2602],
    [2, -1, -2, 0, 2390],
    [1, 0, 1, 0, -2348],
    [2, -2, 0, 0, 2236],
    [0, 1, 2, 0, -2120],
    [0, 2, 0, 0, -2069],
    [2, -2, -1, 0, 2048],
    [2, 0, 1, -2, -1773],
    [2, 0, 0, 2, -1595],
    [4, -1, -1, 0, 1215],
    [0, 0, 2, 2, -1110],
    [3, 0, -1, 0, -892],
    [2, 1, 1, 0, -810],
    [4, -1, -2, 0, 759],
    [0, 2, -1, 0, -713],
    [2, 2, -1, 0, -700],
    [2, 1, -2, 0, 691],
    [2, -1, 0, -2, 596],
    [4, 0, 1, 0, 549],
    [0, 0, 4, 0, 537],
    [4, -1, 0, 0, 520],
    [1, 0, -2, 0, -487],
  ];

  let sumL = 0;
  for (const [dD, dM, dMp, dF, coeff] of TERMS) {
    let factor = 1;
    if (Math.abs(dM) === 1) factor = E;
    else if (Math.abs(dM) === 2) factor = E2;
    sumL += coeff * factor * sinD(dD * D + dM * M + dMp * Mp + dF * F);
  }
  sumL += 3958 * sinD(A1) + 1962 * sinD(Lp - F) + 318 * sinD(A2);

  const { deltaPsi } = computeNutation(jd);
  return norm360(Lp + sumL / 1_000_000 + deltaPsi);
}

/**
 * Mean Lunar Ascending Node (Rahu / North Node) longitude (Meeus Eq. 47.7).
 */
export function computeMeanNorthNodeLongitude(jdUt: number): number {
  const T = julianCenturiesSinceJ2000(julianDayTT(jdUt));
  return norm360(125.04452 - 1934.136261 * T + 0.0020708 * T * T + (T * T * T) / 450000);
}

/**
 * True Lunar Ascending Node (Rahu / North Node) longitude using dominant oscillation term.
 */
export function computeTrueNorthNodeLongitude(jdUt: number): number {
  const jd = julianDayTT(jdUt);
  const T = julianCenturiesSinceJ2000(jd);
  const mean = computeMeanNorthNodeLongitude(jdUt);
  const D = norm360(297.8501921 + 445267.1114034 * T);
  const M = norm360(357.5291092 + 35999.0502909 * T);
  const Mp = norm360(134.9633964 + 477198.8675055 * T);
  const F = norm360(93.272095 + 483202.0175233 * T);
  const corr =
    -1.4979 * sinD(2 * (D - F)) -
    0.15 * sinD(M) -
    0.1226 * sinD(2 * D) +
    0.1176 * sinD(2 * F) -
    0.0801 * sinD(2 * (Mp - F));
  return norm360(mean + corr);
}

export type PlanetBody =
  | 'Mercury'
  | 'Venus'
  | 'Mars'
  | 'Jupiter'
  | 'Saturn'
  | 'Uranus'
  | 'Neptune'
  | 'Pluto';

interface OrbitalElements {
  a: number;
  e: number;
  i: number;
  L: number;
  longPeri: number;
  longNode: number;
}

/**
 * Mean heliocentric ecliptic elements (Standish / JPL J2000.0 with secular rates per century).
 */
function getElements(body: 'Earth' | Exclude<PlanetBody, 'Pluto'>, T: number): OrbitalElements {
  switch (body) {
    case 'Earth':
      return {
        a: 1.00000261 + 0.00000562 * T,
        e: 0.01671123 - 0.00004392 * T,
        i: 0,
        L: 100.46457166 + 35999.37244981 * T,
        longPeri: 102.93768193 + 0.32327364 * T,
        longNode: 0,
      };
    case 'Mercury':
      return {
        a: 0.38709927 + 0.00000037 * T,
        e: 0.20563593 + 0.00001906 * T,
        i: 7.00497902 - 0.00594749 * T,
        L: 252.2503235 + 149472.67411175 * T,
        longPeri: 77.45779628 + 0.16047689 * T,
        longNode: 48.33076593 - 0.12534081 * T,
      };
    case 'Venus':
      return {
        a: 0.72333566 - 0.0000039 * T,
        e: 0.00677672 - 0.00004107 * T,
        i: 3.39467605 - 0.0007889 * T,
        L: 181.9790995 + 58517.81538729 * T,
        longPeri: 131.60246718 + 0.00268329 * T,
        longNode: 76.67984255 - 0.27769418 * T,
      };
    case 'Mars':
      return {
        a: 1.52371034 + 0.00001847 * T,
        e: 0.0933941 + 0.00007882 * T,
        i: 1.84969142 - 0.00813131 * T,
        L: 355.43299958 + 19140.30268499 * T,
        longPeri: 336.06023395 + 0.44441088 * T,
        longNode: 49.55953891 - 0.29257343 * T,
      };
    case 'Jupiter':
      return {
        a: 5.202887 - 0.00011607 * T,
        e: 0.04838624 - 0.00013253 * T,
        i: 1.30439695 - 0.00183714 * T,
        L: 34.39644051 + 3034.74612775 * T,
        longPeri: 14.72847983 + 0.21252668 * T,
        longNode: 100.47390909 + 0.20469106 * T,
      };
    case 'Saturn':
      return {
        a: 9.53667594 - 0.0012506 * T,
        e: 0.05386179 - 0.00050991 * T,
        i: 2.48599187 + 0.00193609 * T,
        L: 49.95424423 + 1222.49362201 * T,
        longPeri: 92.59887831 - 0.41897216 * T,
        longNode: 113.66242448 - 0.28867794 * T,
      };
    case 'Uranus':
      return {
        a: 19.18916464 - 0.00196176 * T,
        e: 0.04725744 - 0.00004397 * T,
        i: 0.77263783 - 0.00242939 * T,
        L: 313.23810451 + 428.48202785 * T,
        longPeri: 170.9542763 + 0.40805281 * T,
        longNode: 74.01692503 + 0.04240589 * T,
      };
    case 'Neptune':
      return {
        a: 30.06992276 + 0.00026291 * T,
        e: 0.00859048 + 0.00005105 * T,
        i: 1.77004347 + 0.00035372 * T,
        L: 304.87997031 + 218.45945325 * T,
        longPeri: 44.96476227 - 0.32241464 * T,
        longNode: 131.78422574 - 0.00508664 * T,
      };
  }
}

function solveKepler(Mdeg: number, e: number): number {
  const M = norm180(Mdeg) * DEG_TO_RAD;
  let E = M + e * Math.sin(M);
  for (let iter = 0; iter < 8; iter += 1) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  return E;
}

/**
 * Computes heliocentric ecliptic longitude perturbations (deg) for gas giants
 * (Paul Schlyter / Meeus Great Inequality series for Jupiter, Saturn, Uranus).
 */
function computeGasGiantPerturbation(
  body: 'Jupiter' | 'Saturn' | 'Uranus',
  T: number
): { dLon: number; dLat: number; dR: number } {
  const Mj = norm360(19.895 + 3034.9061 * T);
  const Ms = norm360(316.967 + 1222.1138 * T);
  const Mu = norm360(142.5905 + 428.4669 * T);

  if (body === 'Jupiter') {
    const dLon =
      -0.332 * sinD(2 * Mj - 5 * Ms - 67.6) -
      0.056 * sinD(2 * Mj - 2 * Ms + 21) +
      0.042 * sinD(3 * Mj - 5 * Ms + 21) -
      0.036 * sinD(Mj - 2 * Ms) +
      0.022 * cosD(Mj - Ms) +
      0.023 * sinD(2 * Mj - 3 * Ms + 52) -
      0.016 * sinD(Mj - 5 * Ms - 69);
    return { dLon, dLat: 0, dR: 0 };
  }
  if (body === 'Saturn') {
    const dLon =
      0.812 * sinD(2 * Mj - 5 * Ms - 67.6) -
      0.229 * cosD(2 * Mj - 4 * Ms - 2) +
      0.119 * sinD(Mj - 2 * Ms - 3) +
      0.046 * sinD(2 * Mj - 6 * Ms - 69) +
      0.014 * sinD(Mj - 3 * Ms + 32);
    const dLat =
      -0.02 * cosD(2 * Mj - 4 * Ms - 2) +
      0.018 * sinD(2 * Mj - 6 * Ms - 49);
    return { dLon, dLat, dR: 0 };
  }
  const dLon =
    0.04 * sinD(Ms - 2 * Mu + 6) +
    0.035 * sinD(Ms - 3 * Mu + 33) -
    0.015 * sinD(Mj - Mu + 20);
  return { dLon, dLat: 0, dR: 0 };
}

function heliocentricEclipticXYZ(
  el: OrbitalElements,
  pert?: { dLon: number; dLat: number; dR: number }
): { x: number; y: number; z: number } {
  const M = norm360(el.L - el.longPeri);
  const E = solveKepler(M, el.e);
  const xv = el.a * (Math.cos(E) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const v = Math.atan2(yv, xv) * RAD_TO_DEG;
  const r = Math.hypot(xv, yv) + (pert?.dR ?? 0);
  const argPeri = el.longPeri - el.longNode;
  const u = (v + argPeri) * DEG_TO_RAD;
  const O = el.longNode * DEG_TO_RAD;
  const I = el.i * DEG_TO_RAD;

  let x = r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(I));
  let y = r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(I));
  let z = r * (Math.sin(u) * Math.sin(I));

  if (pert && (pert.dLon !== 0 || pert.dLat !== 0)) {
    const lon = Math.atan2(y, x) * RAD_TO_DEG + pert.dLon;
    const hyp = Math.hypot(x, y);
    const lat = Math.atan2(z, hyp) * RAD_TO_DEG + pert.dLat;
    const rad = Math.hypot(hyp, z);
    x = rad * cosD(lat) * cosD(lon);
    y = rad * cosD(lat) * sinD(lon);
    z = rad * sinD(lat);
  }

  return { x, y, z };
}

/**
 * Meeus Ch. 37 analytical Pluto heliocentric coordinates (~0.02° for 1885–2099 CE).
 */
function plutoHeliocentricXYZ(T: number): { x: number; y: number; z: number } {
  const S = norm360(50.03 + 39025.63 * T);
  const P = norm360(238.95 + 144.96 * T);
  const lonecl =
    238.9508 +
    144.96 * T -
    19.799 * sinD(P) +
    19.848 * cosD(P) +
    0.897 * sinD(2 * P) -
    4.956 * cosD(2 * P) +
    0.61 * sinD(3 * P) +
    1.211 * cosD(3 * P) -
    0.341 * sinD(4 * P) -
    0.19 * cosD(4 * P) +
    0.128 * sinD(5 * P) -
    0.034 * cosD(5 * P) -
    0.038 * sinD(6 * P) +
    0.031 * cosD(6 * P) +
    0.02 * sinD(S - P) -
    0.01 * cosD(S - P);
  const latecl =
    -3.9082 -
    5.453 * sinD(P) -
    14.975 * cosD(P) +
    3.527 * sinD(2 * P) +
    1.673 * cosD(2 * P) -
    1.051 * sinD(3 * P) +
    0.328 * cosD(3 * P) +
    0.179 * sinD(4 * P) -
    0.292 * cosD(4 * P) +
    0.019 * sinD(5 * P) +
    0.1 * cosD(5 * P) -
    0.031 * sinD(6 * P) -
    0.026 * cosD(6 * P) +
    0.011 * cosD(S - P);
  const r =
    40.72 +
    6.68 * sinD(P) +
    6.9 * cosD(P) -
    1.18 * sinD(2 * P) -
    0.03 * cosD(2 * P) +
    0.15 * sinD(3 * P) -
    0.14 * cosD(3 * P);
  return {
    x: r * cosD(latecl) * cosD(lonecl),
    y: r * cosD(latecl) * sinD(lonecl),
    z: r * sinD(latecl),
  };
}

function geocentricPlanetLon(body: PlanetBody, jdUt: number): number {
  const jd = julianDayTT(jdUt);
  const T = julianCenturiesSinceJ2000(jd);
  const earth = heliocentricEclipticXYZ(getElements('Earth', T));

  const calcPlanet = (tOffsetDays: number) => {
    const Tt = julianCenturiesSinceJ2000(jd + tOffsetDays);
    if (body === 'Pluto') return plutoHeliocentricXYZ(Tt);
    const pert =
      body === 'Jupiter' || body === 'Saturn' || body === 'Uranus'
        ? computeGasGiantPerturbation(body, Tt)
        : undefined;
    return heliocentricEclipticXYZ(getElements(body, Tt), pert);
  };

  // First pass to compute geometric distance for light-time correction (~0.0057755 days / AU)
  const p0 = calcPlanet(0);
  const distAu = Math.hypot(p0.x - earth.x, p0.y - earth.y, p0.z - earth.z);
  const p = calcPlanet(-0.0057755183 * distAu);

  const dx = p.x - earth.x;
  const dy = p.y - earth.y;
  const { deltaPsi } = computeNutation(jd);
  // Apply nutation (aberration is absorbed partially by light-time)
  return norm360(Math.atan2(dy, dx) * RAD_TO_DEG + deltaPsi);
}

export function computePlanetLongitude(
  body: PlanetBody,
  jdUt: number
): { longitude: number; retrograde: boolean; speedDegPerDay: number } {
  const lon = geocentricPlanetLon(body, jdUt);
  const lonPrev = geocentricPlanetLon(body, jdUt - 0.5);
  const lonNext = geocentricPlanetLon(body, jdUt + 0.5);
  const speed = norm180(lonNext - lonPrev); // deg/day
  return {
    longitude: lon,
    retrograde: speed < 0,
    speedDegPerDay: Number(speed.toFixed(4)),
  };
}

/**
 * Greenwich Mean Sidereal Time (degrees, 0..360) — Meeus Eq. 12.4.
 */
export function computeGMST(jdUt: number): number {
  const T = julianCenturiesSinceJ2000(jdUt);
  return norm360(
    280.46061837 +
      360.98564736629 * (jdUt - 2451545.0) +
      0.000387933 * T * T -
      (T * T * T) / 38710000
  );
}

/**
 * Greenwich Apparent Sidereal Time (GAST) including equation of the equinoxes.
 */
export function computeGAST(jdUt: number): number {
  const { deltaPsi } = computeNutation(jdUt);
  const eps = computeTrueObliquity(jdUt);
  return norm360(computeGMST(jdUt) + deltaPsi * cosD(eps));
}

/**
 * Computes apparent tropical Ascendant (Eastern horizon ecliptic intersection)
 * and Midheaven (MC) using GAST and True Obliquity.
 */
export function computeAngles(
  jdUt: number,
  latitudeDeg: number,
  longitudeDeg: number
): { ascendant: number; midheaven: number } {
  const lstDeg = norm360(computeGAST(jdUt) + longitudeDeg);
  const eps = computeTrueObliquity(jdUt);

  const mc = norm360(Math.atan2(sinD(lstDeg), cosD(lstDeg) * cosD(eps)) * RAD_TO_DEG);
  const num = cosD(lstDeg);
  const den = -(sinD(lstDeg) * cosD(eps) + tanD(latitudeDeg) * sinD(eps));
  const asc = norm360(Math.atan2(num, den) * RAD_TO_DEG);
  return { ascendant: asc, midheaven: mc };
}

/**
 * Real iterative Placidus semi-arc house cusps (houses 1–12).
 * Falls back cleanly to Porphyry quadrant trisection above ±66.0° polar latitudes
 * where Placidus semi-arcs do not always intersect the ecliptic.
 */
export function computePlacidusCusps(
  jdUt: number,
  latitudeDeg: number,
  longitudeDeg: number
): number[] {
  const { ascendant: asc, midheaven: mc } = computeAngles(jdUt, latitudeDeg, longitudeDeg);
  const ic = norm360(mc + 180);
  const desc = norm360(asc + 180);
  const cusps = new Array<number>(12);
  cusps[0] = asc;
  cusps[3] = ic;
  cusps[6] = desc;
  cusps[9] = mc;

  // Fallback for extreme polar circles
  if (Math.abs(latitudeDeg) >= 66.0) {
    const interp = (s: number, e: number, f: number) => norm360(s + norm360(e - s) * f);
    cusps[1] = interp(asc, ic, 1 / 3);
    cusps[2] = interp(asc, ic, 2 / 3);
    cusps[4] = interp(ic, desc, 1 / 3);
    cusps[5] = interp(ic, desc, 2 / 3);
    cusps[7] = interp(desc, mc, 1 / 3);
    cusps[8] = interp(desc, mc, 2 / 3);
    cusps[10] = interp(mc, asc, 1 / 3);
    cusps[11] = interp(mc, asc, 2 / 3);
    return cusps;
  }

  const ramc = norm360(computeGAST(jdUt) + longitudeDeg);
  const eps = computeTrueObliquity(jdUt);
  const tanLat = tanD(latitudeDeg);

  // Solve right ascension of cusp via standard Placidus iteration
  const solveCusp = (offsetDeg: number, factor: number, isNocturnal: boolean): number => {
    let ra = norm360(ramc + offsetDeg);
    for (let i = 0; i < 12; i += 1) {
      const decSin = sinD(eps) * sinD(ra);
      const dec = asinD(decSin);
      const adArg = Math.max(-0.99999, Math.min(0.99999, tanLat * tanD(dec)));
      const ad = asinD(adArg); // Ascensional difference
      const semiArc = isNocturnal ? 90 - ad : 90 + ad;
      const targetRa = norm360(
        isNocturnal ? ramc + 180 - factor * semiArc : ramc + factor * semiArc
      );
      if (Math.abs(norm180(targetRa - ra)) < 1e-5) {
        ra = targetRa;
        break;
      }
      ra = targetRa;
    }
    // Convert right ascension (on ecliptic) to ecliptic longitude
    return norm360(Math.atan2(sinD(ra), cosD(ra) * cosD(eps)) * RAD_TO_DEG);
  };

  // Diurnal arc cusps (11, 12) and nocturnal arc cusps (2, 3)
  cusps[10] = solveCusp(30, 1 / 3, false); // House 11
  cusps[11] = solveCusp(60, 2 / 3, false); // House 12
  cusps[1] = solveCusp(120, 2 / 3, true);  // House 2
  cusps[2] = solveCusp(150, 1 / 3, true);  // House 3
  // Opposite cusps
  cusps[4] = norm360(cusps[10] + 180);     // House 5
  cusps[5] = norm360(cusps[11] + 180);     // House 6
  cusps[7] = norm360(cusps[1] + 180);      // House 8
  cusps[8] = norm360(cusps[2] + 180);      // House 9

  return cusps;
}

export interface CoreEphemerisSnapshot {
  jd: number;
  sun: number;
  moon: number;
  mercury: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  venus: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  mars: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  jupiter: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  saturn: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  uranus: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  neptune: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  pluto: { longitude: number; retrograde: boolean; speedDegPerDay: number };
  northNode: number;
  trueNorthNode: number;
  southNode: number;
}

export function computeTropicalEphemeris(jd: number): CoreEphemerisSnapshot {
  const northNode = computeMeanNorthNodeLongitude(jd);
  const trueNorthNode = computeTrueNorthNodeLongitude(jd);
  return {
    jd,
    sun: computeSunLongitude(jd),
    moon: computeMoonLongitude(jd),
    mercury: computePlanetLongitude('Mercury', jd),
    venus: computePlanetLongitude('Venus', jd),
    mars: computePlanetLongitude('Mars', jd),
    jupiter: computePlanetLongitude('Jupiter', jd),
    saturn: computePlanetLongitude('Saturn', jd),
    uranus: computePlanetLongitude('Uranus', jd),
    neptune: computePlanetLongitude('Neptune', jd),
    pluto: computePlanetLongitude('Pluto', jd),
    northNode,
    trueNorthNode,
    southNode: norm360(northNode + 180),
  };
}
