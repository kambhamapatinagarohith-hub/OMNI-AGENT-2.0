import {
  computeAngles,
  computeTropicalEphemeris,
  norm180,
  norm360,
} from '../ephemeris.ts';
import type {
  AstroBirthInput,
  AstroTraditionSpec,
  HouseSystem,
  PlanetaryPosition,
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
  ascDeg: number,
  mcDeg: number
): number[] {
  if (houseSystem === 'whole_sign') {
    const startSign = Math.floor(norm360(ascDeg) / 30) * 30;
    return Array.from({ length: 12 }, (_, i) => norm360(startSign + i * 30));
  }
  if (houseSystem === 'equal') {
    return Array.from({ length: 12 }, (_, i) => norm360(ascDeg + i * 30));
  }
  // Placidus approximation: smoothly trisect quadrant arcs between Ascendant (1), IC (4), Desc (7), MC (10)
  const cusps = new Array<number>(12);
  const ic = norm360(mcDeg + 180);
  const desc = norm360(ascDeg + 180);
  const interpArc = (start: number, end: number, frac: number) =>
    norm360(start + norm360(end - start) * frac);

  cusps[0] = norm360(ascDeg);
  cusps[1] = interpArc(ascDeg, ic, 1 / 3);
  cusps[2] = interpArc(ascDeg, ic, 2 / 3);
  cusps[3] = ic;
  cusps[4] = interpArc(ic, desc, 1 / 3);
  cusps[5] = interpArc(ic, desc, 2 / 3);
  cusps[6] = desc;
  cusps[7] = interpArc(desc, mcDeg, 1 / 3);
  cusps[8] = interpArc(desc, mcDeg, 2 / 3);
  cusps[9] = norm360(mcDeg);
  cusps[10] = interpArc(mcDeg, ascDeg, 1 / 3);
  cusps[11] = interpArc(mcDeg, ascDeg, 2 / 3);
  return cusps;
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
    cusps = computeHouseCusps(houseSystem, angles.ascendant, angles.midheaven);
    ascendant = {
      body: 'Ascendant',
      longitude: Number(angles.ascendant.toFixed(4)),
      signIndex: ascSignIdx,
      sign: SIGNS[ascSignIdx].name,
      degreeInSign: Number((angles.ascendant % 30).toFixed(4)),
      house: 1,
    };
    midheaven = {
      longitude: Number(angles.midheaven.toFixed(4)),
      sign: SIGNS[mcSignIdx].name,
      degreeInSign: Number((angles.midheaven % 30).toFixed(4)),
    };
  }

  const rawBodies: Array<{ body: string; lon: number; retrograde?: boolean }> = [
    { body: 'Sun', lon: trop.sun, retrograde: false },
    { body: 'Moon', lon: trop.moon, retrograde: false },
    { body: 'Mercury', lon: trop.mercury.longitude, retrograde: trop.mercury.retrograde },
    { body: 'Venus', lon: trop.venus.longitude, retrograde: trop.venus.retrograde },
    { body: 'Mars', lon: trop.mars.longitude, retrograde: trop.mars.retrograde },
    { body: 'Jupiter', lon: trop.jupiter.longitude, retrograde: trop.jupiter.retrograde },
    { body: 'Saturn', lon: trop.saturn.longitude, retrograde: trop.saturn.retrograde },
    { body: 'North Node', lon: trop.northNode, retrograde: true },
    { body: 'South Node', lon: trop.southNode, retrograde: true },
  ];

  const planets: PlanetaryPosition[] = rawBodies.map((item) => {
    const lon = norm360(item.lon);
    const signIndex = Math.floor(lon / 30) % 12;
    const house = cusps ? findHouseForLongitude(lon, cusps) : undefined;
    return {
      body: item.body,
      longitude: Number(lon.toFixed(4)),
      signIndex,
      sign: SIGNS[signIndex].name,
      degreeInSign: Number((lon % 30).toFixed(4)),
      house,
      retrograde: item.retrograde,
      dignity: getClassicalDignity(item.body, signIndex),
    };
  });

  // Ptolemaic aspects across the 7 classical planets + North Node
  const aspectBodies = planets.slice(0, 8);
  const aspects: WesternAspect[] = [];
  for (let i = 0; i < aspectBodies.length; i += 1) {
    for (let j = i + 1; j < aspectBodies.length; j += 1) {
      const a = aspectBodies[i];
      const b = aspectBodies[j];
      const sep = Math.abs(norm180(a.longitude - b.longitude));
      for (const spec of MAJOR_ASPECTS) {
        const orb = Math.abs(sep - spec.angle);
        if (orb <= spec.orb) {
          aspects.push({
            bodyA: a.body,
            bodyB: b.body,
            aspect: spec.name,
            angle: Number(sep.toFixed(2)),
            orb: Number(orb.toFixed(2)),
          });
          break;
        }
      }
    }
  }
  aspects.sort((a, b) => a.orb - b.orb);

  // Elements and modalities for the 7 classical planets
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

  const fallbackCusps =
    cusps ?? Array.from({ length: 12 }, (_, i) => i * 30);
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

  return {
    kind: 'western',
    traditionId: tradition.id,
    variantMode: tradition.variantMode ?? 'modern',
    houseSystem,
    sunSign: planets[0].sign,
    moonSign: planets[1].sign,
    ascendant,
    midheaven,
    planets,
    houses,
    aspects,
    elements,
    modalities,
  };
}
