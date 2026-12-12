import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOLAR_CITY_PRESETS,
  computeSolarScheduleForLocalDate,
  createDefaultThemePreference,
  evaluateThemePreference,
  formatSolarTime,
  formatTimeUntil,
  getLocalCalendarDate,
  resolveSolarLocation,
  sanitizeThemePreference,
} from '../themeEngine';

test('NOAA solar calculation produces accurate sunrise & sunset for Hyderabad (IST UTC+5:30) and varies seasonally', () => {
  // Summer solstice ~June 21, 2026 in Hyderabad (17.385°N, 78.4867°E)
  const summer = computeSolarScheduleForLocalDate(2026, 6, 21, 17.385, 78.4867);
  assert.equal(summer.polarState, 'normal');
  assert.ok(summer.sunriseUtcMs !== null && summer.sunsetUtcMs !== null);
  const summerDayLenHrs = (summer.sunsetUtcMs - summer.sunriseUtcMs) / 3_600_000;
  // Hyderabad summer day length is ~13.15 hours
  assert.ok(summerDayLenHrs > 12.9 && summerDayLenHrs < 13.4, `unexpected summer day length: ${summerDayLenHrs}`);

  // Winter solstice ~Dec 21, 2026 in Hyderabad
  const winter = computeSolarScheduleForLocalDate(2026, 12, 21, 17.385, 78.4867);
  assert.equal(winter.polarState, 'normal');
  assert.ok(winter.sunriseUtcMs !== null && winter.sunsetUtcMs !== null);
  const winterDayLenHrs = (winter.sunsetUtcMs - winter.sunriseUtcMs) / 3_600_000;
  // Hyderabad winter day length is ~11.05 hours
  assert.ok(winterDayLenHrs > 10.8 && winterDayLenHrs < 11.3, `unexpected winter day length: ${winterDayLenHrs}`);
  assert.ok(summerDayLenHrs > winterDayLenHrs + 1.8, 'sunrise/sunset must dynamically change across seasons');

  // Verify local IST formatted clock times fall inside expected astronomical windows
  const winterRiseText = formatSolarTime(winter.sunriseUtcMs, 'Asia/Kolkata');
  const winterSetText = formatSolarTime(winter.sunsetUtcMs, 'Asia/Kolkata');
  assert.match(winterRiseText, /^6:[345]\d AM$/);
  assert.match(winterSetText, /^5:[345]\d PM$/);
});

test('NOAA solar calculation handles southern hemisphere inversion and polar extremes', () => {
  // Sydney (-33.87°S): December is summer (long day > 14h), June is winter (< 10.2h)
  const dec = computeSolarScheduleForLocalDate(2026, 12, 21, -33.8688, 151.2093);
  const jun = computeSolarScheduleForLocalDate(2026, 6, 21, -33.8688, 151.2093);
  assert.ok(dec.sunriseUtcMs && dec.sunsetUtcMs && jun.sunriseUtcMs && jun.sunsetUtcMs);
  assert.ok(dec.sunsetUtcMs - dec.sunriseUtcMs > 14 * 3_600_000);
  assert.ok(jun.sunsetUtcMs - jun.sunriseUtcMs < 10.3 * 3_600_000);

  // Tromsø / Svalbard (78°N): June is midnight sun, December is polar night
  const arcticSummer = computeSolarScheduleForLocalDate(2026, 6, 21, 78.2232, 15.6267);
  assert.equal(arcticSummer.polarState, 'midnight_sun');
  assert.equal(arcticSummer.sunriseUtcMs, null);

  const arcticWinter = computeSolarScheduleForLocalDate(2026, 12, 21, 78.2232, 15.6267);
  assert.equal(arcticWinter.polarState, 'polar_night');
  assert.equal(arcticWinter.sunsetUtcMs, null);
});

test('evaluateThemePreference supports system default, manual dark/light, and automatic sunrise/sunset transitions', () => {
  const sysDefault = createDefaultThemePreference('America/Los_Angeles');
  assert.equal(
    evaluateThemePreference({ preference: sysDefault, systemPrefersDark: true }).resolvedTheme,
    'dark'
  );
  assert.equal(
    evaluateThemePreference({ preference: sysDefault, systemPrefersDark: false }).resolvedTheme,
    'light'
  );

  // Manual dark/light override system preference
  assert.equal(
    evaluateThemePreference({
      preference: { ...sysDefault, mode: 'dark' },
      systemPrefersDark: false,
    }).resolvedTheme,
    'dark'
  );
  assert.equal(
    evaluateThemePreference({
      preference: { ...sysDefault, mode: 'light' },
      systemPrefersDark: true,
    }).resolvedTheme,
    'light'
  );

  // Automatic mode in Los Angeles on Dec 5, 2026 (PST = UTC-8)
  const autoPref = {
    ...sysDefault,
    mode: 'auto' as const,
    cityId: 'los_angeles',
    timeZone: 'America/Los_Angeles',
  };
  const schedule = computeSolarScheduleForLocalDate(2026, 12, 5, 34.0522, -118.2437);
  assert.ok(schedule.sunriseUtcMs && schedule.sunsetUtcMs);

  // 1 hour before sunrise -> Dark Mode, next transition is today's sunrise -> Light
  const preDawn = evaluateThemePreference({
    preference: autoPref,
    systemPrefersDark: false,
    nowMs: schedule.sunriseUtcMs - 3_600_000,
  });
  assert.equal(preDawn.resolvedTheme, 'dark');
  assert.equal(preDawn.nextTransitionTheme, 'light');
  assert.equal(preDawn.nextTransitionUtcMs, schedule.sunriseUtcMs);

  // Midday -> Light Mode, next transition is today's sunset -> Dark
  const midday = evaluateThemePreference({
    preference: autoPref,
    systemPrefersDark: true,
    nowMs: schedule.solarNoonUtcMs,
  });
  assert.equal(midday.resolvedTheme, 'light');
  assert.equal(midday.nextTransitionTheme, 'dark');
  assert.equal(midday.nextTransitionUtcMs, schedule.sunsetUtcMs);

  // 2 hours after sunset -> Dark Mode, next transition rolls over to TOMORROW's sunrise
  const evening = evaluateThemePreference({
    preference: autoPref,
    systemPrefersDark: false,
    nowMs: schedule.sunsetUtcMs + 2 * 3_600_000,
  });
  assert.equal(evening.resolvedTheme, 'dark');
  assert.equal(evening.nextTransitionTheme, 'light');
  assert.ok(
    evening.nextTransitionUtcMs !== null &&
      evening.nextTransitionUtcMs > schedule.sunsetUtcMs + 6 * 3_600_000
  );
});

test('local timezone calendar day rolls over independently of UTC date', () => {
  // 2026-12-05T07:30:00Z is still 2026-12-04 23:30 in Los Angeles (UTC-8),
  // and already 2026-12-05 13:00 in Kolkata (UTC+5:30).
  const utcMs = Date.UTC(2026, 11, 5, 7, 30, 0);
  assert.equal(getLocalCalendarDate(utcMs, 'America/Los_Angeles').key, '2026-12-04');
  assert.equal(getLocalCalendarDate(utcMs, 'Asia/Kolkata').key, '2026-12-05');
});

test('manual override in Automatic mode applies until next solar transition and auto-expires', () => {
  const schedule = computeSolarScheduleForLocalDate(2026, 6, 15, 40.7128, -74.006);
  assert.ok(schedule.sunsetUtcMs !== null);
  const middayMs = schedule.solarNoonUtcMs;

  const prefWithOverride = {
    mode: 'auto' as const,
    cityId: 'new_york',
    timeZone: 'America/New_York',
    manualOverride: {
      theme: 'dark' as const,
      expiresAt: new Date(schedule.sunsetUtcMs).toISOString(),
    },
    updatedAt: new Date(middayMs).toISOString(),
  };

  // Active during midday (overrides solar 'light' -> 'dark')
  const during = evaluateThemePreference({
    preference: prefWithOverride,
    systemPrefersDark: false,
    nowMs: middayMs,
  });
  assert.equal(during.resolvedTheme, 'dark');
  assert.equal(during.solarTheme, 'light');
  assert.equal(during.isOverrideActive, true);
  assert.equal(during.source, 'auto_override');

  // Expired after sunset -> reverts cleanly to auto_solar
  const after = evaluateThemePreference({
    preference: prefWithOverride,
    systemPrefersDark: false,
    nowMs: schedule.sunsetUtcMs + 60_000,
  });
  assert.equal(after.resolvedTheme, 'dark');
  assert.equal(after.isOverrideActive, false);
  assert.equal(after.source, 'auto_solar');
});

test('resolveSolarLocation prioritizes geolocation, falls back to city preset, then timezone', () => {
  const geo = resolveSolarLocation({
    mode: 'auto',
    latitude: 17.44,
    longitude: 78.38,
    locationPermissionState: 'granted',
    locationLabel: 'Device location (17.44°, 78.38°)',
    timeZone: 'Asia/Kolkata',
    updatedAt: new Date().toISOString(),
  });
  assert.equal(geo.source, 'geolocation');
  assert.equal(geo.latitude, 17.44);

  const city = resolveSolarLocation({
    mode: 'auto',
    cityId: 'tokyo',
    locationPermissionState: 'denied',
    timeZone: 'Asia/Tokyo',
    updatedAt: new Date().toISOString(),
  });
  assert.equal(city.source, 'city');
  assert.equal(city.cityId, 'tokyo');

  const tzAlias = resolveSolarLocation(
    { mode: 'auto', timeZone: 'Asia/Calcutta', updatedAt: new Date().toISOString() },
    'Asia/Calcutta'
  );
  assert.equal(tzAlias.source, 'timezone');
  assert.equal(tzAlias.timeZone, 'Asia/Kolkata');

  assert.ok(SOLAR_CITY_PRESETS.length >= 35);
  assert.equal(formatTimeUntil(10_000 + 135 * 60_000, 10_000), 'in 2h 15m');
});

test('sanitizeThemePreference rejects malformed payloads and clamps/drops invalid coordinates', () => {
  assert.equal(sanitizeThemePreference(null), null);
  assert.equal(sanitizeThemePreference('dark'), null);
  assert.equal(sanitizeThemePreference([]), null);

  const sanitized = sanitizeThemePreference({
    mode: 'invalid_mode',
    latitude: 250,
    longitude: -999,
    cityId: 'nonexistent_city',
    timeZone: 'Invalid/Zone',
    locationPermissionState: 'bogus',
    manualOverride: { theme: 'purple', expiresAt: 'not-a-date' },
  });
  assert.ok(sanitized);
  assert.equal(sanitized.mode, 'system');
  assert.equal(sanitized.latitude, undefined);
  assert.equal(sanitized.longitude, undefined);
  assert.equal(sanitized.cityId, undefined);
  assert.equal(sanitized.locationPermissionState, 'prompt');
  assert.equal(sanitized.manualOverride, null);
});
