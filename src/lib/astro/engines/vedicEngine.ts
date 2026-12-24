import {
  computeAngles,
  computeAyanamsha,
  computeTropicalEphemeris,
  dateToJulianDay,
  formatDMS,
  norm180,
  norm360,
} from '../ephemeris.ts';
import type {
  AstroBirthInput,
  AstroTraditionSpec,
  AyanamshaSystem,
  HouseSystem,
  PlanetaryPosition,
  TransitPlacement,
  VedicChartResult,
  VimshottariAntardashaItem,
} from '../types.ts';

const RASHIS = [
  { name: 'Aries', sanskrit: 'Mesha', lord: 'Mars' },
  { name: 'Taurus', sanskrit: 'Vrishabha', lord: 'Venus' },
  { name: 'Gemini', sanskrit: 'Mithuna', lord: 'Mercury' },
  { name: 'Cancer', sanskrit: 'Karka', lord: 'Moon' },
  { name: 'Leo', sanskrit: 'Simha', lord: 'Sun' },
  { name: 'Virgo', sanskrit: 'Kanya', lord: 'Mercury' },
  { name: 'Libra', sanskrit: 'Tula', lord: 'Venus' },
  { name: 'Scorpio', sanskrit: 'Vrishchika', lord: 'Mars' },
  { name: 'Sagittarius', sanskrit: 'Dhanu', lord: 'Jupiter' },
  { name: 'Capricorn', sanskrit: 'Makara', lord: 'Saturn' },
  { name: 'Aquarius', sanskrit: 'Kumbha', lord: 'Saturn' },
  { name: 'Pisces', sanskrit: 'Meena', lord: 'Jupiter' },
] as const;

const VEDIC_EXALTATION: Record<string, number> = {
  Sun: 0,      // Aries
  Moon: 1,     // Taurus
  Mars: 9,     // Capricorn
  Mercury: 5,  // Virgo
  Jupiter: 3,  // Cancer
  Venus: 11,   // Pisces
  Saturn: 6,   // Libra
};

function getVedicDignity(body: string, signIndex: number): string | undefined {
  if (!(body in VEDIC_EXALTATION)) return undefined;
  if (VEDIC_EXALTATION[body] === signIndex) return 'Exalted';
  if ((VEDIC_EXALTATION[body] + 6) % 12 === signIndex) return 'Debilitated';
  if (RASHIS[signIndex].lord === body) return 'Own Sign';
  return undefined;
}

function isCombust(
  body: string,
  siderealLon: number,
  sunSiderealLon: number,
  retrograde?: boolean
): boolean | undefined {
  if (body === 'Sun' || body.startsWith('Rahu') || body.startsWith('Ketu')) {
    return undefined;
  }
  const orbs: Record<string, number> = {
    Moon: 12,
    Mars: 17,
    Mercury: retrograde ? 12 : 14,
    Jupiter: 11,
    Venus: retrograde ? 8 : 10,
    Saturn: 15,
  };
  const limit = orbs[body];
  if (limit == null) return undefined;
  return Math.abs(norm180(siderealLon - sunSiderealLon)) <= limit;
}

const NAKSHATRAS: Array<{ name: string; lord: string }> = [
  { name: 'Ashwini', lord: 'Ketu' },
  { name: 'Bharani', lord: 'Venus' },
  { name: 'Krittika', lord: 'Sun' },
  { name: 'Rohini', lord: 'Moon' },
  { name: 'Mrigashira', lord: 'Mars' },
  { name: 'Ardra', lord: 'Rahu' },
  { name: 'Punarvasu', lord: 'Jupiter' },
  { name: 'Pushya', lord: 'Saturn' },
  { name: 'Ashlesha', lord: 'Mercury' },
  { name: 'Magha', lord: 'Ketu' },
  { name: 'Purva Phalguni', lord: 'Venus' },
  { name: 'Uttara Phalguni', lord: 'Sun' },
  { name: 'Hasta', lord: 'Moon' },
  { name: 'Chitra', lord: 'Mars' },
  { name: 'Swati', lord: 'Rahu' },
  { name: 'Vishakha', lord: 'Jupiter' },
  { name: 'Anuradha', lord: 'Saturn' },
  { name: 'Jyeshtha', lord: 'Mercury' },
  { name: 'Mula', lord: 'Ketu' },
  { name: 'Purva Ashadha', lord: 'Venus' },
  { name: 'Uttara Ashadha', lord: 'Sun' },
  { name: 'Shravana', lord: 'Moon' },
  { name: 'Dhanishta', lord: 'Mars' },
  { name: 'Shatabhisha', lord: 'Rahu' },
  { name: 'Purva Bhadrapada', lord: 'Jupiter' },
  { name: 'Uttara Bhadrapada', lord: 'Saturn' },
  { name: 'Revati', lord: 'Mercury' },
];

const VIMSHOTTARI_ORDER = [
  { lord: 'Ketu', years: 7 },
  { lord: 'Venus', years: 20 },
  { lord: 'Sun', years: 6 },
  { lord: 'Moon', years: 10 },
  { lord: 'Mars', years: 7 },
  { lord: 'Rahu', years: 18 },
  { lord: 'Jupiter', years: 16 },
  { lord: 'Saturn', years: 19 },
  { lord: 'Mercury', years: 17 },
] as const;

const TITHI_NAMES = [
  'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
  'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
  'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Purnima',
  'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
  'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
  'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Amavasya',
];

const YOGA_NAMES = [
  'Vishkambha', 'Priti', 'Ayushman', 'Saubhagya', 'Shobhana', 'Atiganda',
  'Sukarma', 'Dhriti', 'Shula', 'Ganda', 'Vriddhi', 'Dhruva', 'Vyaghata',
  'Harshana', 'Vajra', 'Siddhi', 'Vyatipata', 'Variyan', 'Parigha', 'Shiva',
  'Siddha', 'Sadhya', 'Shubha', 'Shukla', 'Brahma', 'Indra', 'Vaidhriti',
];

const KARANA_ROTATION = ['Bava', 'Balava', 'Kaulava', 'Taitila', 'Gara', 'Vanija', 'Vishti'];

const NAKSHATRA_SPAN = 360 / 27; // 13.333333...°

function computeNakshatraAndSubLord(siderealLon: number): {
  nakshatra: string;
  nakshatraIndex: number;
  nakshatraLord: string;
  pada: number;
  subLord: string;
  fractionInNakshatra: number;
} {
  const norm = norm360(siderealLon);
  const idx = Math.floor(norm / NAKSHATRA_SPAN) % 27;
  const offset = norm - idx * NAKSHATRA_SPAN;
  const fraction = offset / NAKSHATRA_SPAN;
  const pada = Math.min(4, Math.floor(fraction * 4) + 1);
  const nak = NAKSHATRAS[idx];

  // KP Sub-Lord divides the 13°20' Nakshatra proportionally to 120-year Vimshottari periods
  const startOrderIdx = VIMSHOTTARI_ORDER.findIndex((item) => item.lord === nak.lord);
  let cumulative = 0;
  let subLord: string = nak.lord;
  const targetYears = fraction * 120;
  for (let i = 0; i < 9; i += 1) {
    const entry = VIMSHOTTARI_ORDER[(startOrderIdx + i) % 9];
    cumulative += entry.years;
    if (targetYears <= cumulative + 1e-9) {
      subLord = entry.lord;
      break;
    }
  }

  return {
    nakshatra: nak.name,
    nakshatraIndex: idx,
    nakshatraLord: nak.lord,
    pada,
    subLord,
    fractionInNakshatra: fraction,
  };
}

function makeVedicPosition(
  body: string,
  siderealLon: number,
  options: {
    retrograde?: boolean;
    speedDegPerDay?: number;
    ascSignIdx?: number | null;
    sunSiderealLon?: number;
  } = {}
): PlanetaryPosition {
  const lon = norm360(siderealLon);
  const signIndex = Math.floor(lon / 30) % 12;
  const degreeInSign = lon % 30;
  const rashi = RASHIS[signIndex];
  const nak = computeNakshatraAndSubLord(lon);
  const house =
    options.ascSignIdx != null
      ? ((signIndex - options.ascSignIdx + 12) % 12) + 1
      : undefined;

  // D9 Navamsa: each sign divided into 9 parts of 3°20' (30/9°), cycling continuously from Aries
  const navamsaIndex = Math.floor(lon / (30 / 9)) % 12;
  const navamsaRashi = RASHIS[navamsaIndex];
  const vargottama = navamsaIndex === signIndex;

  return {
    body,
    longitude: Number(lon.toFixed(4)),
    signIndex,
    sign: rashi.name,
    signSanskrit: rashi.sanskrit,
    degreeInSign: Number(degreeInSign.toFixed(4)),
    dms: formatDMS(degreeInSign),
    house,
    retrograde: options.retrograde,
    speedDegPerDay: options.speedDegPerDay,
    combust:
      options.sunSiderealLon != null
        ? isCombust(body, lon, options.sunSiderealLon, options.retrograde)
        : undefined,
    navamsaSign: `${navamsaRashi.name} (${navamsaRashi.sanskrit})`,
    vargottama,
    dignity: getVedicDignity(body, signIndex),
    nakshatra: nak.nakshatra,
    nakshatraIndex: nak.nakshatraIndex,
    nakshatraLord: nak.nakshatraLord,
    pada: nak.pada,
    subLord: nak.subLord,
  };
}

function computePanchanga(sunSidereal: number, moonSidereal: number) {
  const diff = norm360(moonSidereal - sunSidereal);
  const tithiNumber = Math.floor(diff / 12) + 1; // 1..30
  const paksha: 'Shukla' | 'Krishna' = tithiNumber <= 15 ? 'Shukla' : 'Krishna';
  const tithi = TITHI_NAMES[(tithiNumber - 1) % 30];

  const yogaSum = norm360(sunSidereal + moonSidereal);
  const yoga = YOGA_NAMES[Math.floor(yogaSum / NAKSHATRA_SPAN) % 27];

  const halfTithi = Math.floor(diff / 6) + 1; // 1..60
  let karana = 'Kimstughna';
  if (halfTithi === 1) karana = 'Kimstughna';
  else if (halfTithi === 58) karana = 'Shakuni';
  else if (halfTithi === 59) karana = 'Chatushpada';
  else if (halfTithi === 60) karana = 'Naga';
  else karana = KARANA_ROTATION[(halfTithi - 2) % 7];

  return { tithi, tithiNumber, paksha, yoga, karana };
}

function addDaysIso(date: Date, days: number): string {
  const ms = date.getTime() + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function computeVimshottariDashas(
  birthUtc: Date,
  moonNakLord: string,
  fractionElapsed: number,
  nowUtc = new Date()
) {
  const startIdx = VIMSHOTTARI_ORDER.findIndex((item) => item.lord === moonNakLord);
  const firstEntry = VIMSHOTTARI_ORDER[startIdx];
  const balanceYears = firstEntry.years * (1 - fractionElapsed);
  const DAYS_PER_YEAR = 365.2425;

  const dashas: VedicChartResult['vimshottariDasha'] = [];
  let cursorDays = 0;
  const nowDaysFromBirth = (nowUtc.getTime() - birthUtc.getTime()) / 86_400_000;
  let activeMahaStartDaysFromBirth = 0;
  let activeMahaLordIdx = startIdx;
  let activeMahaFound = false;

  for (let i = 0; i < 9; i += 1) {
    const orderIdx = (startIdx + i) % 9;
    const entry = VIMSHOTTARI_ORDER[orderIdx];
    const durationYears = i === 0 ? balanceYears : entry.years;
    const durationDays = durationYears * DAYS_PER_YEAR;
    const startDate = addDaysIso(birthUtc, cursorDays);
    const endDate = addDaysIso(birthUtc, cursorDays + durationDays);
    const isCurrent =
      nowDaysFromBirth >= cursorDays && nowDaysFromBirth < cursorDays + durationDays;

    if (isCurrent) {
      activeMahaFound = true;
      activeMahaLordIdx = orderIdx;
      // Align full Mahadasha start back by elapsed fraction when birth balance is active
      activeMahaStartDaysFromBirth =
        i === 0 ? -firstEntry.years * fractionElapsed * DAYS_PER_YEAR : cursorDays;
    }

    dashas.push({
      lord: entry.lord,
      startDate,
      endDate,
      durationYears: Number(durationYears.toFixed(2)),
      isCurrent,
    });
    cursorDays += durationDays;
  }

  // Compute Antardasha (Bhukti) sub-periods for the active Mahadasha
  const currentAntardashas: VimshottariAntardashaItem[] = [];
  if (activeMahaFound) {
    const maha = VIMSHOTTARI_ORDER[activeMahaLordIdx];
    let subCursor = activeMahaStartDaysFromBirth;
    for (let j = 0; j < 9; j += 1) {
      const antar = VIMSHOTTARI_ORDER[(activeMahaLordIdx + j) % 9];
      const antarDays = ((maha.years * antar.years) / 120) * DAYS_PER_YEAR;
      const startIso = addDaysIso(birthUtc, subCursor);
      const endIso = addDaysIso(birthUtc, subCursor + antarDays);
      const isCurrent =
        nowDaysFromBirth >= subCursor && nowDaysFromBirth < subCursor + antarDays;
      currentAntardashas.push({
        mahadashaLord: maha.lord,
        antardashaLord: antar.lord,
        startDate: startIso,
        endDate: endIso,
        isCurrent,
      });
      subCursor += antarDays;
    }
  }

  return {
    balanceYears: Number(balanceYears.toFixed(2)),
    dashas,
    currentAntardashas,
  };
}

function computeVedicTransits(
  ayanamshaSystem: AyanamshaSystem,
  natalMoonSignIdx: number,
  natalAscSignIdx: number | null,
  referenceDate: Date = new Date()
): TransitPlacement[] {
  const nowJd = dateToJulianDay(referenceDate);
  const nowAyan = computeAyanamsha(nowJd, ayanamshaSystem);
  const nowTrop = computeTropicalEphemeris(nowJd);

  const items: Array<{ body: string; lon: number; retrograde?: boolean }> = [
    { body: 'Sun', lon: nowTrop.sun - nowAyan, retrograde: false },
    { body: 'Moon', lon: nowTrop.moon - nowAyan, retrograde: false },
    { body: 'Mars', lon: nowTrop.mars.longitude - nowAyan, retrograde: nowTrop.mars.retrograde },
    { body: 'Mercury', lon: nowTrop.mercury.longitude - nowAyan, retrograde: nowTrop.mercury.retrograde },
    { body: 'Jupiter', lon: nowTrop.jupiter.longitude - nowAyan, retrograde: nowTrop.jupiter.retrograde },
    { body: 'Venus', lon: nowTrop.venus.longitude - nowAyan, retrograde: nowTrop.venus.retrograde },
    { body: 'Saturn', lon: nowTrop.saturn.longitude - nowAyan, retrograde: nowTrop.saturn.retrograde },
    { body: 'Rahu', lon: nowTrop.northNode - nowAyan, retrograde: true },
    { body: 'Ketu', lon: nowTrop.southNode - nowAyan, retrograde: true },
  ];

  return items.map((item) => {
    const lon = norm360(item.lon);
    const signIndex = Math.floor(lon / 30) % 12;
    const deg = lon % 30;
    const rashi = RASHIS[signIndex];
    return {
      body: item.body,
      sign: `${rashi.name} (${rashi.sanskrit})`,
      degreeInSign: Number(deg.toFixed(2)),
      dms: formatDMS(deg),
      retrograde: item.retrograde,
      houseFromMoon: ((signIndex - natalMoonSignIdx + 12) % 12) + 1,
      houseFromLagna:
        natalAscSignIdx != null ? ((signIndex - natalAscSignIdx + 12) % 12) + 1 : undefined,
    };
  });
}

const JAIMINI_KARAKA_LABELS = [
  'Atmakaraka (AK)',
  'Amatyakaraka (AmK)',
  'Bhratrukaraka (BK)',
  'Matrukaraka (MK)',
  'Putrakaraka (PK)',
  'Gnatikaraka (GK)',
  'Darakaraka (DK)',
];

/**
 * Independent South Asian Sidereal Jyotisha Engine.
 * Supports Parashari, Jaimini, KP, and regional South Asian modes.
 * Never mixes tropical/Western rules into sidereal calculations.
 */
export function calculateVedicChart(
  tradition: AstroTraditionSpec,
  birthInput: AstroBirthInput,
  jd: number,
  birthUtc: Date,
  hasBirthTime: boolean
): VedicChartResult {
  const ayanamshaSystem: AyanamshaSystem =
    birthInput.ayanamsha ?? tradition.defaultAyanamsha ?? 'lahiri';
  const houseSystem: HouseSystem =
    birthInput.houseSystem ?? tradition.defaultHouseSystem ?? 'whole_sign';
  const ayanamshaDeg = computeAyanamsha(jd, ayanamshaSystem);
  const trop = computeTropicalEphemeris(jd);

  let ascendant: PlanetaryPosition | null = null;
  let ascSignIdx: number | null = null;
  if (
    hasBirthTime &&
    typeof birthInput.latitude === 'number' &&
    typeof birthInput.longitude === 'number' &&
    Number.isFinite(birthInput.latitude) &&
    Number.isFinite(birthInput.longitude)
  ) {
    const angles = computeAngles(jd, birthInput.latitude, birthInput.longitude);
    const sidAsc = norm360(angles.ascendant - ayanamshaDeg);
    ascSignIdx = Math.floor(sidAsc / 30) % 12;
    ascendant = makeVedicPosition('Ascendant (Lagna)', sidAsc, {
      retrograde: false,
      ascSignIdx,
    });
  }

  const sunSid = norm360(trop.sun - ayanamshaDeg);
  const planets: PlanetaryPosition[] = [
    makeVedicPosition('Sun', sunSid, { retrograde: false, speedDegPerDay: 0.9856, ascSignIdx }),
    makeVedicPosition('Moon', trop.moon - ayanamshaDeg, { retrograde: false, speedDegPerDay: 13.1764, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Mercury', trop.mercury.longitude - ayanamshaDeg, { retrograde: trop.mercury.retrograde, speedDegPerDay: trop.mercury.speedDegPerDay, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Venus', trop.venus.longitude - ayanamshaDeg, { retrograde: trop.venus.retrograde, speedDegPerDay: trop.venus.speedDegPerDay, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Mars', trop.mars.longitude - ayanamshaDeg, { retrograde: trop.mars.retrograde, speedDegPerDay: trop.mars.speedDegPerDay, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Jupiter', trop.jupiter.longitude - ayanamshaDeg, { retrograde: trop.jupiter.retrograde, speedDegPerDay: trop.jupiter.speedDegPerDay, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Saturn', trop.saturn.longitude - ayanamshaDeg, { retrograde: trop.saturn.retrograde, speedDegPerDay: trop.saturn.speedDegPerDay, ascSignIdx, sunSiderealLon: sunSid }),
    makeVedicPosition('Rahu (Mean North Node)', trop.northNode - ayanamshaDeg, { retrograde: true, speedDegPerDay: -0.053, ascSignIdx }),
    makeVedicPosition('Ketu (Mean South Node)', trop.southNode - ayanamshaDeg, { retrograde: true, speedDegPerDay: -0.053, ascSignIdx }),
  ];

  const sun = planets[0];
  const moon = planets[1];
  const moonNak = computeNakshatraAndSubLord(moon.longitude);
  const panchanga = computePanchanga(sun.longitude, moon.longitude);
  const { balanceYears, dashas, currentAntardashas } = computeVimshottariDashas(
    birthUtc,
    moonNak.nakshatraLord,
    moonNak.fractionInNakshatra
  );

  // Live Gochar transits anchored to queryDate (if supplied) or current time
  const transitRefDate =
    birthInput.queryDate && /^\d{4}-\d{2}-\d{2}$/.test(birthInput.queryDate.trim())
      ? new Date(`${birthInput.queryDate.trim()}T12:00:00Z`)
      : new Date();
  const currentTransits = computeVedicTransits(
    ayanamshaSystem,
    moon.signIndex,
    ascSignIdx,
    transitRefDate
  );

  // Houses anchored to Lagna if known, otherwise Chandra Lagna (Moon sign) labeled cleanly
  const baseSignIdx = ascSignIdx ?? moon.signIndex;
  const houses = Array.from({ length: 12 }, (_, idx) => {
    const signIndex = (baseSignIdx + idx) % 12;
    const rashi = RASHIS[signIndex];
    const occupants = planets.filter((p) => p.signIndex === signIndex).map((p) => p.body);
    return {
      house: idx + 1,
      sign: `${rashi.name} (${rashi.sanskrit})`,
      lord: rashi.lord,
      planets: occupants,
    };
  });

  // Always compute Jaimini 7 Chara Karakas for Jaimini mode
  const sevenClassical = planets.slice(0, 7);
  const sortedForJaimini = [...sevenClassical].sort((a, b) => b.degreeInSign - a.degreeInSign);
  const jaiminiKarakas =
    tradition.variantMode === 'jaimini'
      ? sortedForJaimini.map((p, idx) => ({
          karaka: JAIMINI_KARAKA_LABELS[idx],
          body: p.body,
          degreeInSign: p.degreeInSign,
        }))
      : undefined;

  return {
    kind: 'vedic',
    traditionId: tradition.id,
    variantMode: tradition.variantMode ?? 'parashari',
    ayanamshaSystem,
    ayanamshaDegrees: Number(ayanamshaDeg.toFixed(4)),
    houseSystem,
    ascendant,
    planets,
    moonNakshatra: {
      name: moonNak.nakshatra,
      index: moonNak.nakshatraIndex,
      lord: moonNak.nakshatraLord,
      pada: moonNak.pada,
      balanceYears,
    },
    panchanga,
    vimshottariDasha: dashas,
    currentAntardashas,
    currentTransits,
    jaiminiKarakas,
    houses,
  };
}
