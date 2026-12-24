import {
  computeAngles,
  computePlacidusCusps,
  computeTropicalEphemeris,
  dateToJulianDay,
  formatDMS,
  norm180,
  norm360,
} from '../ephemeris.ts';
import type {
  AstroBirthInput,
  AstroTraditionSpec,
  HouseSystem,
  PlanetaryPosition,
  TransitPlacement,
  WesternAspect,
  WesternChartResult,
} from '../types.ts';

const SIGNS = [
  { name: 'Aries', element: 'Fire', modality: 'Cardinal', ruler: 'Mars' },
  { name: 'Taurus', element: 'Earth', modality: 'Fixed', ruler: 'Venus' },
  { name: 'Gemini', element: 'Air', modality: 'Mutable', ruler: 'Mercury' },
  { name: 'Cancer', element: 'Water', modality: 'Cardinal', ruler: 'Moon' },
  { name: 'Leo', element: 'Fire', modality: 'Fixed', ruler: 'Sun' },
  { name: 'Virgo', element: 'Earth', modality: 'Mutable', ruler: 'Mercury' },
  { name: 'Libra', element: 'Air', modality: 'Cardinal', ruler: 'Venus' },
  { name: 'Scorpio', element: 'Water', modality: 'Fixed', ruler: 'Mars' },
  { name: 'Sagittarius', element: 'Fire', modality: 'Mutable', ruler: 'Jupiter' },
  { name: 'Capricorn', element: 'Earth', modality: 'Cardinal', ruler: 'Saturn' },
  { name: 'Aquarius', element: 'Air', modality: 'Fixed', ruler: 'Saturn' },
  { name: 'Pisces', element: 'Water', modality: 'Mutable', ruler: 'Jupiter' },
] as const;

// Classical essential dignities (Ptolemaic/traditional rulership table)
const EXALTATION_SIGNS: Record<string, number> = {
  Sun: 0, // Aries
  Moon: 1, // Taurus
  Mercury: 5, // Virgo
  Venus: 11, // Pisces
  Mars: 9, // Capricorn
  Jupiter: 3, // Cancer
  Saturn: 6, // Libra
};

function getClassicalDignity(body: string, signIndex: number): string | undefined {
  if (!(body in EXALTATION_SIGNS)) return undefined;
  const ruler = SIGNS[signIndex].ruler;
  if (ruler === body) return 'Domicile';
  const oppRuler = SIGNS[(signIndex + 6) % 12].ruler;
  if (oppRuler === body) return 'Detriment';
  if (EXALTATION_SIGNS[body] === signIndex) return 'Exaltation';
  if ((EXALTATION_SIGNS[body] + 6) % 12 === signIndex) return 'Fall';
  return 'Peregrine';
}

const MAJOR_ASPECTS: Array<{
  name: WesternAspect['aspect'];
  angle: number;
  orb: number;
}> = [
  { name: 'Conjunction', angle: 0, orb: 8 },
  { name: 'Sextile', angle: 60, orb: 6 },
  { name: 'Square', angle: 90, orb: 7 },
  { name: 'Trine', angle: 120, orb: 8 },
  { name: 'Opposition', angle: 180, orb: 8 },
];

function computeHouseCusps(
  houseSystem: HouseSystem,
  jd: number,
  latitudeDeg: number,
  longitudeDeg: number,
  ascDeg: number
): number[] {
  if (houseSystem === 'whole_sign') {
    const startSign = Math.floor(norm360(ascDeg) / 30) * 30;
    return Array.from({ length: 12 }, (_, i) => norm360(startSign + i * 30));
  }
  if (houseSystem === 'equal') {
    return Array.from({ length: 12 }, (_, i) => norm360(ascDeg + i * 30));
  }
  return computePlacidusCusps(jd, latitudeDeg, longitudeDeg);
}

function findHouseForLongitude(lon: number, cusps: number[]): number {
  const target = norm360(lon);
  for (let i = 0; i < 12; i += 1) {
    const start = cusps[i];
    const end = cusps[(i + 1) % 12];
    const span = norm360(end - start);
    const offset = norm360(target - start);
    if (offset < span || Math.abs(offset) < 1e-6) {
      return i + 1;
    }
  }
  return 1;
}

function computeWesternTransits(
  natalPlanets: PlanetaryPosition[],
  natalCusps: number[] | null,
  referenceDate: Date = new Date()
): TransitPlacement[] {
  const nowJd = dateToJulianDay(referenceDate);
  const nowTrop = computeTropicalEphemeris(nowJd);
  const transitBodies: Array<{ body: string; lon: number; retrograde?: boolean }> = [
    { body: 'Sun', lon: nowTrop.sun, retrograde: false },
    { body: 'Moon', lon: nowTrop.moon, retrograde: false },
    { body: 'Mercury', lon: nowTrop.mercury.longitude, retrograde: nowTrop.mercury.retrograde },
    { body: 'Venus', lon: nowTrop.venus.longitude, retrograde: nowTrop.venus.retrograde },
    { body: 'Mars', lon: nowTrop.mars.longitude, retrograde: nowTrop.mars.retrograde },
    { body: 'Jupiter', lon: nowTrop.jupiter.longitude, retrograde: nowTrop.jupiter.retrograde },
    { body: 'Saturn', lon: nowTrop.saturn.longitude, retrograde: nowTrop.saturn.retrograde },
    { body: 'Uranus', lon: nowTrop.uranus.longitude, retrograde: nowTrop.uranus.retrograde },
    { body: 'Neptune', lon: nowTrop.neptune.longitude, retrograde: nowTrop.neptune.retrograde },
    { body: 'Pluto', lon: nowTrop.pluto.longitude, retrograde: nowTrop.pluto.retrograde },
  ];

  const natalTargets = natalPlanets.filter((p) => !p.body.includes('Node'));

  return transitBodies.map((tb) => {
    const lon = norm360(tb.lon);
    const signIndex = Math.floor(lon / 30) % 12;
    const deg = lon % 30;
    let bestAspect: { label: string; orb: number } | null = null;
    for (const np of natalTargets) {
      const sep = Math.abs(norm180(lon - np.longitude));
      for (const spec of MAJOR_ASPECTS) {
        const orb = Math.abs(sep - spec.angle);
        if (orb <= 3.0 && (!bestAspect || orb < bestAspect.orb)) {
          bestAspect = {
            label: `${spec.name} natal ${np.body} (${orb.toFixed(1)}°)`,
            orb,
          };
        }
      }
    }
    return {
      body: tb.body,
      sign: SIGNS[signIndex].name,
      degreeInSign: Number(deg.toFixed(2)),
      dms: formatDMS(deg),
      retrograde: tb.retrograde,
      houseFromLagna: natalCusps ? findHouseForLongitude(lon, natalCusps) : undefined,
      natalAspect: bestAspect?.label,
    };
  });
}

/**
 * Independent Western Tropical Astrology Engine.
 * Supports modern, traditional, Hellenistic, medieval, Renaissance,
 * psychological, evolutionary, horary, electional, and mundane modes.
 * Never imports Vedic ayanamsha or sidereal rules.
 */
export function calculateWesternChart(
  tradition: AstroTraditionSpec,
  birthInput: AstroBirthInput,
  jd: number,
  hasBirthTime: boolean
): WesternChartResult {
  const houseSystem: HouseSystem =
    birthInput.houseSystem ?? tradition.defaultHouseSystem ?? 'whole_sign';
  const trop = computeTropicalEphemeris(jd);

  let ascendant: PlanetaryPosition | null = null;
  let midheaven: WesternChartResult['midheaven'] = null;
  let cusps: number[] | null = null;

  if (
    hasBirthTime &&
    typeof birthInput.latitude === 'number' &&
    typeof birthInput.longitude === 'number' &&
    Number.isFinite(birthInput.latitude) &&
    Number.isFinite(birthInput.longitude)
  ) {
    const angles = computeAngles(jd, birthInput.latitude, birthInput.longitude);
    const ascSignIdx = Math.floor(angles.ascendant / 30) % 12;
    const mcSignIdx = Math.floor(angles.midheaven / 30) % 12;
    cusps = computeHouseCusps(
      houseSystem,
      jd,
      birthInput.latitude,
      birthInput.longitude,
      angles.ascendant
    );
    ascendant = {
      body: 'Ascendant',
      longitude: Number(angles.ascendant.toFixed(4)),
      signIndex: ascSignIdx,
      sign: SIGNS[ascSignIdx].name,
      degreeInSign: Number((angles.ascendant % 30).toFixed(4)),
      dms: formatDMS(angles.ascendant % 30),
      house: 1,
    };
    midheaven = {
      longitude: Number(angles.midheaven.toFixed(4)),
      sign: SIGNS[mcSignIdx].name,
      degreeInSign: Number((angles.midheaven % 30).toFixed(4)),
      dms: formatDMS(angles.midheaven % 30),
    };
  }

  const rawBodies: Array<{
    body: string;
    lon: number;
    retrograde?: boolean;
    speedDegPerDay?: number;
  }> = [
    { body: 'Sun', lon: trop.sun, retrograde: false, speedDegPerDay: 0.9856 },
    { body: 'Moon', lon: trop.moon, retrograde: false, speedDegPerDay: 13.1764 },
    { body: 'Mercury', lon: trop.mercury.longitude, retrograde: trop.mercury.retrograde, speedDegPerDay: trop.mercury.speedDegPerDay },
    { body: 'Venus', lon: trop.venus.longitude, retrograde: trop.venus.retrograde, speedDegPerDay: trop.venus.speedDegPerDay },
    { body: 'Mars', lon: trop.mars.longitude, retrograde: trop.mars.retrograde, speedDegPerDay: trop.mars.speedDegPerDay },
    { body: 'Jupiter', lon: trop.jupiter.longitude, retrograde: trop.jupiter.retrograde, speedDegPerDay: trop.jupiter.speedDegPerDay },
    { body: 'Saturn', lon: trop.saturn.longitude, retrograde: trop.saturn.retrograde, speedDegPerDay: trop.saturn.speedDegPerDay },
    { body: 'Uranus', lon: trop.uranus.longitude, retrograde: trop.uranus.retrograde, speedDegPerDay: trop.uranus.speedDegPerDay },
    { body: 'Neptune', lon: trop.neptune.longitude, retrograde: trop.neptune.retrograde, speedDegPerDay: trop.neptune.speedDegPerDay },
    { body: 'Pluto', lon: trop.pluto.longitude, retrograde: trop.pluto.retrograde, speedDegPerDay: trop.pluto.speedDegPerDay },
    { body: 'North Node', lon: trop.northNode, retrograde: true, speedDegPerDay: -0.053 },
    { body: 'South Node', lon: trop.southNode, retrograde: true, speedDegPerDay: -0.053 },
  ];

  const planets: PlanetaryPosition[] = rawBodies.map((item) => {
    const lon = norm360(item.lon);
    const signIndex = Math.floor(lon / 30) % 12;
    const deg = lon % 30;
    const house = cusps ? findHouseForLongitude(lon, cusps) : undefined;
    return {
      body: item.body,
      longitude: Number(lon.toFixed(4)),
      signIndex,
      sign: SIGNS[signIndex].name,
      degreeInSign: Number(deg.toFixed(4)),
      dms: formatDMS(deg),
      house,
      retrograde: item.retrograde,
      speedDegPerDay: item.speedDegPerDay,
      dignity: getClassicalDignity(item.body, signIndex),
    };
  });

  // Part of Fortune (Arabic Lot): diurnal = ASC + Moon - Sun; nocturnal = ASC + Sun - Moon
  let partOfFortune: WesternChartResult['partOfFortune'] = null;
  if (ascendant && cusps) {
    const sunHouse = planets[0].house ?? 1;
    const isDiurnal = sunHouse >= 7 && sunHouse <= 12;
    const pofLon = norm360(
      isDiurnal
        ? ascendant.longitude + planets[1].longitude - planets[0].longitude
        : ascendant.longitude + planets[0].longitude - planets[1].longitude
    );
    const pofSignIdx = Math.floor(pofLon / 30) % 12;
    const pofDeg = pofLon % 30;
    partOfFortune = {
      longitude: Number(pofLon.toFixed(4)),
      sign: SIGNS[pofSignIdx].name,
      degreeInSign: Number(pofDeg.toFixed(4)),
      dms: formatDMS(pofDeg),
      house: findHouseForLongitude(pofLon, cusps),
    };
  }

  // Ptolemaic aspects across planets + outer planets + North Node
  const aspectBodies = planets.slice(0, 11);
  const aspects: WesternAspect[] = [];
  for (let i = 0; i < aspectBodies.length; i += 1) {
    for (let j = i + 1; j < aspectBodies.length; j += 1) {
      const a = aspectBodies[i];
      const b = aspectBodies[j];
      const sep = Math.abs(norm180(a.longitude - b.longitude));
      for (const spec of MAJOR_ASPECTS) {
        const orb = Math.abs(sep - spec.angle);
        if (orb <= spec.orb) {
          // Determine applying vs separating by stepping 1 hour forward using speeds
          const dt = 1 / 24;
          const aNext = a.longitude + (a.speedDegPerDay ?? 0) * dt;
          const bNext = b.longitude + (b.speedDegPerDay ?? 0) * dt;
          const orbNext = Math.abs(Math.abs(norm180(aNext - bNext)) - spec.angle);
          aspects.push({
            bodyA: a.body,
            bodyB: b.body,
            aspect: spec.name,
            angle: Number(sep.toFixed(2)),
            orb: Number(orb.toFixed(2)),
            applying: orbNext < orb,
          });
          break;
        }
      }
    }
  }
  aspects.sort((a, b) => a.orb - b.orb);

  // Elements and modalities strictly for the 7 classical planets (total = 7)
  const elements: Record<'Fire' | 'Earth' | 'Air' | 'Water', number> = {
    Fire: 0,
    Earth: 0,
    Air: 0,
    Water: 0,
  };
  const modalities: Record<'Cardinal' | 'Fixed' | 'Mutable', number> = {
    Cardinal: 0,
    Fixed: 0,
    Mutable: 0,
  };
  for (const p of planets.slice(0, 7)) {
    const s = SIGNS[p.signIndex];
    elements[s.element] += 1;
    modalities[s.modality] += 1;
  }

  const fallbackCusps = cusps ?? Array.from({ length: 12 }, (_, i) => i * 30);
  const houses = fallbackCusps.map((cusp, idx) => {
    const houseNum = idx + 1;
    const signIndex = Math.floor(norm360(cusp) / 30) % 12;
    return {
      house: houseNum,
      sign: SIGNS[signIndex].name,
      cuspDegree: Number(norm360(cusp).toFixed(2)),
      planets: planets.filter((p) => p.house === houseNum).map((p) => p.body),
    };
  });

  // Live transits anchored to queryDate or now
  const transitRefDate =
    birthInput.queryDate && /^\d{4}-\d{2}-\d{2}$/.test(birthInput.queryDate.trim())
      ? new Date(`${birthInput.queryDate.trim()}T12:00:00Z`)
      : new Date();
  const currentTransits = computeWesternTransits(planets, cusps, transitRefDate);

  return {
    kind: 'western',
    traditionId: tradition.id,
    variantMode: tradition.variantMode ?? 'modern',
    houseSystem,
    sunSign: planets[0].sign,
    moonSign: planets[1].sign,
    ascendant,
    midheaven,
    partOfFortune,
    planets,
    houses,
    aspects,
    currentTransits,
    elements,
    modalities,
  };
}
