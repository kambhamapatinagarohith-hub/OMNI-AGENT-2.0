/**
 * Pure, zero-dependency NOAA solar sunrise/sunset calculator and theme resolution
 * engine for OMNI AGENT 2.0 (User Settings — Personalized Theme Experience).
 *
 * Uses official solar zenith (90.833°, accounting for atmospheric refraction and
 * solar disc radius) and computes sunrise/sunset strictly for the user's local
 * calendar day in their IANA timezone — never hardcoded timings.
 */

export type ThemePreferenceMode = 'system' | 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';
export type SolarLocationSource = 'geolocation' | 'city' | 'timezone';
export type GeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface ManualThemeOverride {
  theme: ResolvedTheme;
  /** ISO UTC timestamp when the override expires (next solar transition). */
  expiresAt: string;
}

export interface UserThemePreference {
  mode: ThemePreferenceMode;
  latitude?: number;
  longitude?: number;
  cityId?: string;
  locationLabel?: string;
  timeZone?: string;
  locationPermissionState?: GeoPermissionState;
  manualOverride?: ManualThemeOverride | null;
  updatedAt: string;
}

export interface SolarCityPreset {
  id: string;
  label: string;
  country: string;
  timeZone: string;
  latitude: number;
  longitude: number;
}

export interface ResolvedSolarLocation {
  latitude: number;
  longitude: number;
  timeZone: string;
  label: string;
  source: SolarLocationSource;
  cityId?: string;
}

export interface SolarDaySchedule {
  /** Local YYYY-MM-DD date string in the user's timezone. */
  localDateKey: string;
  sunriseUtcMs: number | null;
  sunsetUtcMs: number | null;
  solarNoonUtcMs: number;
  polarState: 'normal' | 'midnight_sun' | 'polar_night';
}

export interface ThemeEvaluationResult {
  resolvedTheme: ResolvedTheme;
  solarTheme: ResolvedTheme | null;
  source: 'system' | 'manual_dark' | 'manual_light' | 'auto_solar' | 'auto_override';
  isOverrideActive: boolean;
  overrideExpiresAtMs: number | null;
  location: ResolvedSolarLocation | null;
  schedule: SolarDaySchedule | null;
  nextTransitionUtcMs: number | null;
  nextTransitionTheme: ResolvedTheme | null;
  statusLabel: string;
}

export const SOLAR_CITY_PRESETS: readonly SolarCityPreset[] = [
  { id: 'hyderabad', label: 'Hyderabad', country: 'India', timeZone: 'Asia/Kolkata', latitude: 17.385, longitude: 78.4867 },
  { id: 'bengaluru', label: 'Bengaluru', country: 'India', timeZone: 'Asia/Kolkata', latitude: 12.9716, longitude: 77.5946 },
  { id: 'mumbai', label: 'Mumbai', country: 'India', timeZone: 'Asia/Kolkata', latitude: 19.076, longitude: 72.8777 },
  { id: 'new_delhi', label: 'New Delhi', country: 'India', timeZone: 'Asia/Kolkata', latitude: 28.6139, longitude: 77.209 },
  { id: 'chennai', label: 'Chennai', country: 'India', timeZone: 'Asia/Kolkata', latitude: 13.0827, longitude: 80.2707 },
  { id: 'kolkata', label: 'Kolkata', country: 'India', timeZone: 'Asia/Kolkata', latitude: 22.5726, longitude: 88.3639 },
  { id: 'pune', label: 'Pune', country: 'India', timeZone: 'Asia/Kolkata', latitude: 18.5204, longitude: 73.8567 },
  { id: 'visakhapatnam', label: 'Visakhapatnam', country: 'India', timeZone: 'Asia/Kolkata', latitude: 17.6868, longitude: 83.2185 },
  { id: 'dubai', label: 'Dubai', country: 'UAE', timeZone: 'Asia/Dubai', latitude: 25.2048, longitude: 55.2708 },
  { id: 'riyadh', label: 'Riyadh', country: 'Saudi Arabia', timeZone: 'Asia/Riyadh', latitude: 24.7136, longitude: 46.6753 },
  { id: 'singapore', label: 'Singapore', country: 'Singapore', timeZone: 'Asia/Singapore', latitude: 1.3521, longitude: 103.8198 },
  { id: 'bangkok', label: 'Bangkok', country: 'Thailand', timeZone: 'Asia/Bangkok', latitude: 13.7563, longitude: 100.5018 },
  { id: 'jakarta', label: 'Jakarta', country: 'Indonesia', timeZone: 'Asia/Jakarta', latitude: -6.2088, longitude: 106.8456 },
  { id: 'hong_kong', label: 'Hong Kong', country: 'China', timeZone: 'Asia/Hong_Kong', latitude: 22.3193, longitude: 114.1694 },
  { id: 'manila', label: 'Manila', country: 'Philippines', timeZone: 'Asia/Manila', latitude: 14.5995, longitude: 120.9842 },
  { id: 'seoul', label: 'Seoul', country: 'South Korea', timeZone: 'Asia/Seoul', latitude: 37.5665, longitude: 126.978 },
  { id: 'tokyo', label: 'Tokyo', country: 'Japan', timeZone: 'Asia/Tokyo', latitude: 35.6762, longitude: 139.6503 },
  { id: 'sydney', label: 'Sydney', country: 'Australia', timeZone: 'Australia/Sydney', latitude: -33.8688, longitude: 151.2093 },
  { id: 'melbourne', label: 'Melbourne', country: 'Australia', timeZone: 'Australia/Melbourne', latitude: -37.8136, longitude: 144.9631 },
  { id: 'auckland', label: 'Auckland', country: 'New Zealand', timeZone: 'Pacific/Auckland', latitude: -36.8485, longitude: 174.7633 },
  { id: 'london', label: 'London', country: 'United Kingdom', timeZone: 'Europe/London', latitude: 51.5072, longitude: -0.1276 },
  { id: 'paris', label: 'Paris', country: 'France', timeZone: 'Europe/Paris', latitude: 48.8566, longitude: 2.3522 },
  { id: 'berlin', label: 'Berlin', country: 'Germany', timeZone: 'Europe/Berlin', latitude: 52.52, longitude: 13.405 },
  { id: 'amsterdam', label: 'Amsterdam', country: 'Netherlands', timeZone: 'Europe/Amsterdam', latitude: 52.3676, longitude: 4.9041 },
  { id: 'zurich', label: 'Zurich', country: 'Switzerland', timeZone: 'Europe/Zurich', latitude: 47.3769, longitude: 8.5417 },
  { id: 'madrid', label: 'Madrid', country: 'Spain', timeZone: 'Europe/Madrid', latitude: 40.4168, longitude: -3.7038 },
  { id: 'cairo', label: 'Cairo', country: 'Egypt', timeZone: 'Africa/Cairo', latitude: 30.0444, longitude: 31.2357 },
  { id: 'johannesburg', label: 'Johannesburg', country: 'South Africa', timeZone: 'Africa/Johannesburg', latitude: -26.2041, longitude: 28.0473 },
  { id: 'new_york', label: 'New York', country: 'USA', timeZone: 'America/New_York', latitude: 40.7128, longitude: -74.006 },
  { id: 'toronto', label: 'Toronto', country: 'Canada', timeZone: 'America/Toronto', latitude: 43.6532, longitude: -79.3832 },
  { id: 'chicago', label: 'Chicago', country: 'USA', timeZone: 'America/Chicago', latitude: 41.8781, longitude: -87.6298 },
  { id: 'mexico_city', label: 'Mexico City', country: 'Mexico', timeZone: 'America/Mexico_City', latitude: 19.4326, longitude: -99.1332 },
  { id: 'denver', label: 'Denver', country: 'USA', timeZone: 'America/Denver', latitude: 39.7392, longitude: -104.9903 },
  { id: 'los_angeles', label: 'Los Angeles', country: 'USA', timeZone: 'America/Los_Angeles', latitude: 34.0522, longitude: -118.2437 },
  { id: 'san_francisco', label: 'San Francisco', country: 'USA', timeZone: 'America/Los_Angeles', latitude: 37.7749, longitude: -122.4194 },
  { id: 'seattle', label: 'Seattle', country: 'USA', timeZone: 'America/Los_Angeles', latitude: 47.6062, longitude: -122.3321 },
  { id: 'vancouver', label: 'Vancouver', country: 'Canada', timeZone: 'America/Vancouver', latitude: 49.2827, longitude: -123.1207 },
  { id: 'sao_paulo', label: 'São Paulo', country: 'Brazil', timeZone: 'America/Sao_Paulo', latitude: -23.5505, longitude: -46.6333 },
  { id: 'honolulu', label: 'Honolulu', country: 'USA', timeZone: 'Pacific/Honolulu', latitude: 21.3069, longitude: -157.8583 },
  { id: 'anchorage', label: 'Anchorage', country: 'USA', timeZone: 'America/Anchorage', latitude: 61.2181, longitude: -149.9003 },
  { id: 'reykjavik', label: 'Reykjavik', country: 'Iceland', timeZone: 'Atlantic/Reykjavik', latitude: 64.1466, longitude: -21.9426 },
  { id: 'utc', label: 'Greenwich (UTC)', country: 'UTC', timeZone: 'UTC', latitude: 51.4769, longitude: 0 },
];

const TIMEZONE_ALIASES: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'US/Eastern': 'America/New_York',
  'US/Central': 'America/Chicago',
  'US/Mountain': 'America/Denver',
  'US/Pacific': 'America/Los_Angeles',
  'Etc/UTC': 'UTC',
  'Etc/GMT': 'UTC',
  GMT: 'UTC',
};

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
/** Official sunrise/sunset solar zenith angle (90° + 50' refraction/disc radius). */
const OFFICIAL_ZENITH_DEG = 90.833;
const MS_PER_DAY = 86_400_000;

export function createDefaultThemePreference(timeZone?: string): UserThemePreference {
  const safeTz = normalizeTimeZone(timeZone);
  return {
    mode: 'system',
    timeZone: safeTz,
    locationPermissionState: 'prompt',
    manualOverride: null,
    updatedAt: new Date(0).toISOString(),
  };
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz?: string): string {
  if (typeof tz === 'string') {
    const trimmed = tz.trim();
    const mapped = TIMEZONE_ALIASES[trimmed] ?? trimmed;
    if (isValidTimeZone(mapped)) return mapped;
  }
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected && isValidTimeZone(detected)) {
      return TIMEZONE_ALIASES[detected] ?? detected;
    }
  } catch {
    // ignore in restricted environments
  }
  return 'UTC';
}

/**
 * Validates and sanitizes an untrusted theme preference payload (safe for both
 * Express request bodies and browser localStorage hydration).
 */
export function sanitizeThemePreference(
  raw: unknown,
  fallbackTimeZone?: string
): UserThemePreference | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const modeRaw = obj.mode;
  const mode: ThemePreferenceMode =
    modeRaw === 'light' || modeRaw === 'dark' || modeRaw === 'auto' || modeRaw === 'system'
      ? modeRaw
      : 'system';

  let latitude: number | undefined;
  let longitude: number | undefined;
  if (
    typeof obj.latitude === 'number' &&
    typeof obj.longitude === 'number' &&
    Number.isFinite(obj.latitude) &&
    Number.isFinite(obj.longitude) &&
    obj.latitude >= -90 &&
    obj.latitude <= 90 &&
    obj.longitude >= -180 &&
    obj.longitude <= 180
  ) {
    latitude = Math.round(obj.latitude * 10000) / 10000;
    longitude = Math.round(obj.longitude * 10000) / 10000;
  }

  let cityId: string | undefined;
  if (typeof obj.cityId === 'string') {
    const cleanCity = obj.cityId.trim().toLowerCase();
    if (SOLAR_CITY_PRESETS.some((c) => c.id === cleanCity)) {
      cityId = cleanCity;
    }
  }

  let locationLabel: string | undefined;
  if (typeof obj.locationLabel === 'string') {
    const cleanLabel = obj.locationLabel.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (cleanLabel) locationLabel = cleanLabel;
  }

  const timeZone = normalizeTimeZone(
    typeof obj.timeZone === 'string' ? obj.timeZone : fallbackTimeZone
  );

  const permRaw = obj.locationPermissionState;
  const locationPermissionState: GeoPermissionState =
    permRaw === 'granted' ||
    permRaw === 'denied' ||
    permRaw === 'unsupported' ||
    permRaw === 'prompt'
      ? permRaw
      : 'prompt';

  let manualOverride: ManualThemeOverride | null = null;
  if (obj.manualOverride && typeof obj.manualOverride === 'object' && !Array.isArray(obj.manualOverride)) {
    const ov = obj.manualOverride as Record<string, unknown>;
    if (
      (ov.theme === 'light' || ov.theme === 'dark') &&
      typeof ov.expiresAt === 'string' &&
      Number.isFinite(Date.parse(ov.expiresAt))
    ) {
      manualOverride = {
        theme: ov.theme,
        expiresAt: new Date(Date.parse(ov.expiresAt)).toISOString(),
      };
    }
  }

  const updatedAt =
    typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
      ? new Date(Date.parse(obj.updatedAt)).toISOString()
      : new Date().toISOString();

  return {
    mode,
    ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
    ...(cityId ? { cityId } : {}),
    ...(locationLabel ? { locationLabel } : {}),
    timeZone,
    locationPermissionState,
    manualOverride,
    updatedAt,
  };
}

/**
 * Extracts local calendar year/month/day for a UTC timestamp in an IANA timezone.
 */
export function getLocalCalendarDate(
  utcMs: number,
  timeZone: string
): { year: number; month: number; day: number; key: string } {
  const safeTz = normalizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(utcMs));

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '2026');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, key };
}

/**
 * Computes timezone offset in minutes (east of UTC is positive, e.g. IST = +330, PST = -480)
 * for a given UTC instant.
 */
export function getTimeZoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const safeTz = normalizeTimeZone(timeZone);
  const d = new Date(utcMs);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '0');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');

  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60_000);
}

/**
 * Resolves the best available coordinates for solar calculation:
 *   1. User-selected city preset (explicit fallback override) when no geolocation or city chosen
 *   2. Granted device geolocation coordinates
 *   3. Exact IANA timezone city preset match
 *   4. Longitude derived from the live timezone UTC offset (zero hardcoded clock times!)
 */
export function resolveSolarLocation(
  pref: UserThemePreference,
  detectedTimeZone?: string,
  nowMs = Date.now()
): ResolvedSolarLocation {
  const effectiveTz = normalizeTimeZone(pref.timeZone || detectedTimeZone);

  if (
    pref.locationPermissionState === 'granted' &&
    typeof pref.latitude === 'number' &&
    typeof pref.longitude === 'number' &&
    Number.isFinite(pref.latitude) &&
    Number.isFinite(pref.longitude) &&
    !pref.cityId
  ) {
    return {
      latitude: pref.latitude,
      longitude: pref.longitude,
      timeZone: effectiveTz,
      label: pref.locationLabel || 'Device location',
      source: 'geolocation',
    };
  }

  if (pref.cityId) {
    const preset = SOLAR_CITY_PRESETS.find((c) => c.id === pref.cityId);
    if (preset) {
      return {
        latitude: preset.latitude,
        longitude: preset.longitude,
        timeZone: pref.timeZone && isValidTimeZone(pref.timeZone) ? effectiveTz : preset.timeZone,
        label: `${preset.label}, ${preset.country}`,
        source: 'city',
        cityId: preset.id,
      };
    }
  }

  if (
    typeof pref.latitude === 'number' &&
    typeof pref.longitude === 'number' &&
    Number.isFinite(pref.latitude) &&
    Number.isFinite(pref.longitude)
  ) {
    return {
      latitude: pref.latitude,
      longitude: pref.longitude,
      timeZone: effectiveTz,
      label: pref.locationLabel || 'Device location',
      source: 'geolocation',
    };
  }

  const tzPreset = SOLAR_CITY_PRESETS.find((c) => c.timeZone === effectiveTz);
  if (tzPreset) {
    return {
      latitude: tzPreset.latitude,
      longitude: tzPreset.longitude,
      timeZone: effectiveTz,
      label: `${tzPreset.label} (${effectiveTz})`,
      source: 'timezone',
      cityId: tzPreset.id,
    };
  }

  // Astronomical longitude estimate from IANA timezone's real UTC offset (15° per hour)
  const offsetMin = getTimeZoneOffsetMinutes(nowMs, effectiveTz);
  const estLongitude = Math.max(-180, Math.min(180, (offsetMin / 60) * 15));
  const estLatitude = effectiveTz.startsWith('Australia/') || effectiveTz.startsWith('Antarctica/')
    ? -30
    : effectiveTz.startsWith('Pacific/')
      ? 15
      : 30;

  return {
    latitude: estLatitude,
    longitude: estLongitude,
    timeZone: effectiveTz,
    label: `Timezone (${effectiveTz})`,
    source: 'timezone',
  };
}

/**
 * Converts a Gregorian calendar date (year, month 1..12, day 1..31) at 00:00 UTC to Julian Day.
 */
function toJulianDayUtc(year: number, month: number, day: number): number {
  const utcMidnightMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  return utcMidnightMs / MS_PER_DAY + 2440587.5;
}

/**
 * NOAA General Solar Position Equations for sunrise, solar noon, and sunset
 * on a specific local calendar date (year, month 1..12, day 1..31).
 *
 * Returns exact UTC epoch milliseconds for sunrise and sunset on that local date,
 * accurate to within ~1–2 minutes between latitudes -65° and +65° and correctly
 * classifying polar day (midnight sun) and polar night.
 */
export function computeSolarScheduleForLocalDate(
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number
): SolarDaySchedule {
  const clampedLat = Math.max(-89.9, Math.min(89.9, latitude));
  const clampedLon = Math.max(-180, Math.min(180, longitude));
  const localDateKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // Evaluate near local solar noon (UTC noon shifted by -longitude/15 hours)
  const jdNoon = toJulianDayUtc(year, month, day) + 0.5 - clampedLon / 360;
  const jc = (jdNoon - 2451545.0) / 36525.0;

  // Geometric mean longitude & anomaly of the Sun (degrees)
  const geomMeanLongSun = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const geomMeanAnomSun = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);

  // Eccentricity of Earth's orbit
  const eccentEarthOrbit = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);

  // Sun equation of center (degrees)
  const anomRad = geomMeanAnomSun * DEG_TO_RAD;
  const sunEqOfCtr =
    Math.sin(anomRad) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * anomRad) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * anomRad) * 0.000289;

  // Sun true & apparent longitude (degrees)
  const sunTrueLong = geomMeanLongSun + sunEqOfCtr;
  const omega = 125.04 - 1934.136 * jc;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG_TO_RAD);

  // Mean & corrected obliquity of the ecliptic (degrees)
  const meanObliqEcliptic =
    23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliqEcliptic + 0.00256 * Math.cos(omega * DEG_TO_RAD);

  // Solar declination (radians)
  const sinDecl = Math.sin(obliqCorr * DEG_TO_RAD) * Math.sin(sunAppLong * DEG_TO_RAD);
  const declRad = Math.asin(Math.max(-1, Math.min(1, sinDecl)));

  // Equation of time (minutes)
  const varY = Math.pow(Math.tan((obliqCorr * 0.5) * DEG_TO_RAD), 2);
  const longRad = geomMeanLongSun * DEG_TO_RAD;
  const eqOfTimeMin =
    4 *
    RAD_TO_DEG *
    (varY * Math.sin(2 * longRad) -
      2 * eccentEarthOrbit * Math.sin(anomRad) +
      4 * eccentEarthOrbit * varY * Math.sin(anomRad) * Math.cos(2 * longRad) -
      0.5 * varY * varY * Math.sin(4 * longRad) -
      1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * anomRad));

  // Solar noon in UTC minutes from 00:00 UTC of (year, month, day)
  const utcDayStartMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const solarNoonMinUtc = 720 - 4 * clampedLon - eqOfTimeMin;
  const solarNoonUtcMs = Math.round(utcDayStartMs + solarNoonMinUtc * 60_000);

  // Hour angle for official sunrise/sunset
  const latRad = clampedLat * DEG_TO_RAD;
  const cosHourAngle =
    (Math.cos(OFFICIAL_ZENITH_DEG * DEG_TO_RAD) - Math.sin(latRad) * Math.sin(declRad)) /
    (Math.cos(latRad) * Math.cos(declRad));

  if (cosHourAngle <= -1) {
    return {
      localDateKey,
      sunriseUtcMs: null,
      sunsetUtcMs: null,
      solarNoonUtcMs,
      polarState: 'midnight_sun',
    };
  }
  if (cosHourAngle >= 1) {
    return {
      localDateKey,
      sunriseUtcMs: null,
      sunsetUtcMs: null,
      solarNoonUtcMs,
      polarState: 'polar_night',
    };
  }

  const hourAngleDeg = Math.acos(cosHourAngle) * RAD_TO_DEG;
  const halfDayMin = hourAngleDeg * 4;
  const sunriseUtcMs = Math.round(utcDayStartMs + (solarNoonMinUtc - halfDayMin) * 60_000);
  const sunsetUtcMs = Math.round(utcDayStartMs + (solarNoonMinUtc + halfDayMin) * 60_000);

  return {
    localDateKey,
    sunriseUtcMs,
    sunsetUtcMs,
    solarNoonUtcMs,
    polarState: 'normal',
  };
}

/**
 * Adds whole calendar days to a (year, month, day) triple safely via UTC date arithmetic.
 */
function shiftCalendarDate(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Computes today's solar schedule for `nowMs` in the specified IANA timezone.
 */
export function computeSolarSchedule(
  nowMs: number,
  latitude: number,
  longitude: number,
  timeZone: string
): SolarDaySchedule {
  const local = getLocalCalendarDate(nowMs, timeZone);
  return computeSolarScheduleForLocalDate(local.year, local.month, local.day, latitude, longitude);
}

/**
 * Formats a UTC millisecond timestamp into a concise local clock string (e.g. "6:34 AM").
 */
export function formatSolarTime(utcMs: number | null, timeZone: string): string {
  if (utcMs === null || !Number.isFinite(utcMs)) return '—';
  const safeTz = normalizeTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(utcMs));
}

/**
 * Formats a positive duration until the next solar switch (e.g. "in 3h 18m" or "in 14m").
 */
export function formatTimeUntil(targetUtcMs: number | null, nowMs: number): string {
  if (targetUtcMs === null || !Number.isFinite(targetUtcMs)) return '';
  const diffMin = Math.max(1, Math.round((targetUtcMs - nowMs) / 60_000));
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours <= 0) return `in ${mins}m`;
  if (mins === 0) return `in ${hours}h`;
  return `in ${hours}h ${mins}m`;
}

/**
 * Master theme evaluation function.
 * Resolves the exact active theme, solar schedule, next daily transition timestamp,
 * and honors active manual overrides inside Automatic mode until the next solar event.
 */
export function evaluateThemePreference(params: {
  preference: UserThemePreference;
  systemPrefersDark: boolean;
  nowMs?: number;
  detectedTimeZone?: string;
}): ThemeEvaluationResult {
  const nowMs = params.nowMs ?? Date.now();
  const { preference, systemPrefersDark, detectedTimeZone } = params;

  if (preference.mode === 'dark') {
    return {
      resolvedTheme: 'dark',
      solarTheme: null,
      source: 'manual_dark',
      isOverrideActive: false,
      overrideExpiresAtMs: null,
      location: null,
      schedule: null,
      nextTransitionUtcMs: null,
      nextTransitionTheme: null,
      statusLabel: 'Dark Mode (manual selection)',
    };
  }

  if (preference.mode === 'light') {
    return {
      resolvedTheme: 'light',
      solarTheme: null,
      source: 'manual_light',
      isOverrideActive: false,
      overrideExpiresAtMs: null,
      location: null,
      schedule: null,
      nextTransitionUtcMs: null,
      nextTransitionTheme: null,
      statusLabel: 'Light Mode (manual selection)',
    };
  }

  if (preference.mode === 'system') {
    const resolved: ResolvedTheme = systemPrefersDark ? 'dark' : 'light';
    return {
      resolvedTheme: resolved,
      solarTheme: null,
      source: 'system',
      isOverrideActive: false,
      overrideExpiresAtMs: null,
      location: null,
      schedule: null,
      nextTransitionUtcMs: null,
      nextTransitionTheme: null,
      statusLabel: `${resolved === 'dark' ? 'Dark' : 'Light'} Mode (system default)`,
    };
  }

  // Automatic (Sunrise & Sunset) mode
  const location = resolveSolarLocation(preference, detectedTimeZone, nowMs);
  const local = getLocalCalendarDate(nowMs, location.timeZone);
  const todaySchedule = computeSolarScheduleForLocalDate(
    local.year,
    local.month,
    local.day,
    location.latitude,
    location.longitude
  );

  let solarTheme: ResolvedTheme = 'dark';
  let nextTransitionUtcMs: number | null = null;
  let nextTransitionTheme: ResolvedTheme | null = null;

  if (todaySchedule.polarState === 'midnight_sun') {
    solarTheme = 'light';
    // Re-check next local day
    const tomorrow = shiftCalendarDate(local.year, local.month, local.day, 1);
    nextTransitionUtcMs = Date.UTC(tomorrow.year, tomorrow.month - 1, tomorrow.day, 12, 0, 0);
    nextTransitionTheme = null;
  } else if (todaySchedule.polarState === 'polar_night') {
    solarTheme = 'dark';
    const tomorrow = shiftCalendarDate(local.year, local.month, local.day, 1);
    nextTransitionUtcMs = Date.UTC(tomorrow.year, tomorrow.month - 1, tomorrow.day, 12, 0, 0);
    nextTransitionTheme = null;
  } else if (todaySchedule.sunriseUtcMs !== null && todaySchedule.sunsetUtcMs !== null) {
    if (nowMs < todaySchedule.sunriseUtcMs) {
      solarTheme = 'dark';
      nextTransitionUtcMs = todaySchedule.sunriseUtcMs;
      nextTransitionTheme = 'light';
    } else if (nowMs < todaySchedule.sunsetUtcMs) {
      solarTheme = 'light';
      nextTransitionUtcMs = todaySchedule.sunsetUtcMs;
      nextTransitionTheme = 'dark';
    } else {
      solarTheme = 'dark';
      const tomorrow = shiftCalendarDate(local.year, local.month, local.day, 1);
      const tomorrowSchedule = computeSolarScheduleForLocalDate(
        tomorrow.year,
        tomorrow.month,
        tomorrow.day,
        location.latitude,
        location.longitude
      );
      nextTransitionUtcMs =
        tomorrowSchedule.sunriseUtcMs ?? todaySchedule.sunriseUtcMs + MS_PER_DAY;
      nextTransitionTheme = tomorrowSchedule.sunriseUtcMs ? 'light' : null;
    }
  }

  // Check active temporary manual override (automatically expires at next sunrise/sunset)
  const rawOverride = preference.manualOverride;
  const overrideExpMs = rawOverride ? Date.parse(rawOverride.expiresAt) : NaN;
  const isOverrideActive =
    Boolean(rawOverride) &&
    Number.isFinite(overrideExpMs) &&
    overrideExpMs > nowMs &&
    rawOverride!.theme !== solarTheme;

  if (isOverrideActive && rawOverride) {
    const labelTheme = rawOverride.theme === 'dark' ? 'Dark' : 'Light';
    const untilText = formatSolarTime(overrideExpMs, location.timeZone);
    return {
      resolvedTheme: rawOverride.theme,
      solarTheme,
      source: 'auto_override',
      isOverrideActive: true,
      overrideExpiresAtMs: overrideExpMs,
      location,
      schedule: todaySchedule,
      nextTransitionUtcMs,
      nextTransitionTheme,
      statusLabel: `${labelTheme} Mode (manual override until ${untilText})`,
    };
  }

  const labelTheme = solarTheme === 'dark' ? 'Dark' : 'Light';
  const detail =
    todaySchedule.polarState === 'midnight_sun'
      ? 'Automatic · Polar daylight'
      : todaySchedule.polarState === 'polar_night'
        ? 'Automatic · Polar night'
        : solarTheme === 'light'
          ? `Automatic · Daytime until ${formatSolarTime(todaySchedule.sunsetUtcMs, location.timeZone)}`
          : `Automatic · Nighttime until ${formatSolarTime(nextTransitionUtcMs, location.timeZone)}`;

  return {
    resolvedTheme: solarTheme,
    solarTheme,
    source: 'auto_solar',
    isOverrideActive: false,
    overrideExpiresAtMs: null,
    location,
    schedule: todaySchedule,
    nextTransitionUtcMs,
    nextTransitionTheme,
    statusLabel: `${labelTheme} Mode (${detail})`,
  };
}
