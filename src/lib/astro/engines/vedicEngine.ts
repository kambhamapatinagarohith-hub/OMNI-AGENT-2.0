import {
  computeAngles,
  computeAyanamsha,
  computeTropicalEphemeris,
  norm360,
} from '../ephemeris.ts';
import type {
  AstroBirthInput,
  AstroTraditionSpec,
  AyanamshaSystem,
  HouseSystem,
  PlanetaryPosition,
  VedicChartResult,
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
  retrograde?: boolean,
  ascSignIdx?: number | null
): PlanetaryPosition {
  const lon = norm360(siderealLon);
  const signIndex = Math.floor(lon / 30) % 12;
  const rashi = RASHIS[signIndex];
  const nak = computeNakshatraAndSubLord(lon);
  const house =
    ascSignIdx != null ? ((signIndex - ascSignIdx + 12) % 12) + 1 : undefined;

  return {
    body,
    longitude: Number(lon.toFixed(4)),
    signIndex,
    sign: rashi.name,
    signSanskrit: rashi.sanskrit,
    degreeInSign: Number((lon % 30).toFixed(4)),
    house,
    retrograde,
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

  for (let i = 0; i < 9; i += 1) {
    const entry = VIMSHOTTARI_ORDER[(startIdx + i) % 9];
    const durationYears = i === 0 ? balanceYears : entry.years;
    const durationDays = durationYears * DAYS_PER_YEAR;
    const startDate = addDaysIso(birthUtc, cursorDays);
    const endDate = addDaysIso(birthUtc, cursorDays + durationDays);
    const isCurrent =
      nowDaysFromBirth >= cursorDays && nowDaysFromBirth < cursorDays + durationDays;

    dashas.push({
      lord: entry.lord,
      startDate,
      endDate,
      durationYears: Number(durationYears.toFixed(2)),
      isCurrent,
    });
    cursorDays += durationDays;
  }

  return { balanceYears: Number(balanceYears.toFixed(2)), dashas };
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
    ascendant = makeVedicPosition('Ascendant (Lagna)', sidAsc, false, ascSignIdx);
  }

  const planets: PlanetaryPosition[] = [
    makeVedicPosition('Sun', trop.sun - ayanamshaDeg, false, ascSignIdx),
    makeVedicPosition('Moon', trop.moon - ayanamshaDeg, false, ascSignIdx),
    makeVedicPosition('Mercury', trop.mercury.longitude - ayanamshaDeg, trop.mercury.retrograde, ascSignIdx),
    makeVedicPosition('Venus', trop.venus.longitude - ayanamshaDeg, trop.venus.retrograde, ascSignIdx),
    makeVedicPosition('Mars', trop.mars.longitude - ayanamshaDeg, trop.mars.retrograde, ascSignIdx),
    makeVedicPosition('Jupiter', trop.jupiter.longitude - ayanamshaDeg, trop.jupiter.retrograde, ascSignIdx),
    makeVedicPosition('Saturn', trop.saturn.longitude - ayanamshaDeg, trop.saturn.retrograde, ascSignIdx),
    makeVedicPosition('Rahu (Mean North Node)', trop.northNode - ayanamshaDeg, true, ascSignIdx),
    makeVedicPosition('Ketu (Mean South Node)', trop.southNode - ayanamshaDeg, true, ascSignIdx),
  ];

  const sun = planets[0];
  const moon = planets[1];
  const moonNak = computeNakshatraAndSubLord(moon.longitude);
  const panchanga = computePanchanga(sun.longitude, moon.longitude);
  const { balanceYears, dashas } = computeVimshottariDashas(
    birthUtc,
    moonNak.nakshatraLord,
    moonNak.fractionInNakshatra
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

  // Always compute Jaimini 7 Chara Karakas for Jaimini mode (and optionally expose)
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
    jaiminiKarakas,
    houses,
  };
}
