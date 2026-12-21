import { ASTRO_RESPONSIBLE_USE_NOTICE } from '../catalog.ts';
import type {
  AstroCalculationResponse,
  AstroComparisonResponse,
} from '../types.ts';

function summarizeSystemHeadline(res: AstroCalculationResponse): string {
  const c = res.calculation;
  if (c.kind === 'vedic') {
    const sun = c.planets.find((p) => p.body === 'Sun');
    const moon = c.planets.find((p) => p.body === 'Moon');
    return `Sidereal Sun: ${sun?.sign ?? '—'}, Moon: ${moon?.sign ?? '—'} (${c.moonNakshatra.name} Pada ${c.moonNakshatra.pada})${c.ascendant ? `, Lagna: ${c.ascendant.sign}` : ''}`;
  }
  if (c.kind === 'western') {
    return `Tropical Sun: ${c.sunSign}, Moon: ${c.moonSign}${c.ascendant ? `, Rising: ${c.ascendant.sign}` : ''}`;
  }
  if (c.kind === 'chinese') {
    const dm = c.dayMaster ? `, Day Master: ${c.dayMaster.pinyin} ${c.dayMaster.element}` : '';
    return `${c.zodiacElement} ${c.zodiacAnimal} (${c.sexagenaryCycle})${dm}`;
  }
  if (c.kind === 'mayan_aztec') {
    return c.variantMode === 'aztec'
      ? `Tonalpohualli: ${c.aztecTonalpohualli.number} ${c.aztecTonalpohualli.nahuatlName} (${c.aztecTonalpohualli.daySign}), Trecena ${c.aztecTonalpohualli.trecena}`
      : `Long Count ${c.longCount}, Tzolk’in ${c.tzolkin.number} ${c.tzolkin.daySign}, Haab’ ${c.haab.formatted}`;
  }
  return 'Knowledge-based historical & cultural framework (no calculated chart output)';
}

function summarizeReferenceFrame(res: AstroCalculationResponse): string {
  const z = res.tradition.zodiacType;
  if (z === 'sidereal') return 'Sidereal ecliptic (fixed star backdrop via Ayanamsha)';
  if (z === 'tropical') return 'Tropical ecliptic (seasonal vernal equinox 0° Aries)';
  if (z === 'lunar_solar_sexagenary') return 'Solar-term (JieQi) 60-year stem-branch cycle';
  if (z === 'calendrical_symbolic') return '260-day sacred count + 365-day vague year (GMT 584283)';
  return 'Historical/cultural symbolic framework';
}

/**
 * Cross-tradition comparison engine.
 * Keeps original calculations completely separate and never fabricates
 * equivalence between unrelated cosmological or calendrical systems.
 */
export function buildAstroComparison(
  traditionA: AstroCalculationResponse,
  traditionB: AstroCalculationResponse
): AstroComparisonResponse {
  const methodologicalDifferences: string[] = [];

  if (traditionA.tradition.zodiacType !== traditionB.tradition.zodiacType) {
    methodologicalDifferences.push(
      `${traditionA.tradition.name} uses a ${traditionA.tradition.zodiacType ?? 'symbolic'} reference framework, whereas ${traditionB.tradition.name} uses a ${traditionB.tradition.zodiacType ?? 'symbolic'} framework. Signs or day labels are NOT directly equivalent.`
    );
  }
  if (
    (traditionA.calculation.kind === 'vedic' && traditionB.calculation.kind === 'western') ||
    (traditionA.calculation.kind === 'western' && traditionB.calculation.kind === 'vedic')
  ) {
    const vedic = traditionA.calculation.kind === 'vedic' ? traditionA.calculation : traditionB.calculation;
    if (vedic.kind === 'vedic') {
      methodologicalDifferences.push(
        `Precession offset (Ayanamsha = ${vedic.ayanamshaDegrees.toFixed(2)}° under ${vedic.ayanamshaSystem}) explains why planets frequently fall in an earlier sign in Sidereal Jyotisha than in Tropical Western astrology.`
      );
    }
  }
  if (traditionA.calculation.kind === 'chinese' || traditionB.calculation.kind === 'chinese') {
    methodologicalDifferences.push(
      'East Asian sexagenary systems (BaZi, Chinese Zodiac, Shichu Suimei, Saju Palja, Can Chi) divide time by solar terms (JieQi) and Heavenly Stems / Earthly Branches rather than ecliptic zodiac constellations.'
    );
  }
  if (traditionA.calculation.kind === 'mayan_aztec' || traditionB.calculation.kind === 'mayan_aztec') {
    methodologicalDifferences.push(
      'Mayan and Aztec sacred calendars track a 260-day interlocking cycle of 13 numbers × 20 day signs alongside a 365-day year — fundamentally distinct from planetary horoscopy.'
    );
  }
  if (traditionA.supportLevel !== traditionB.supportLevel) {
    methodologicalDifferences.push(
      'One tradition uses a verified analytical calculation engine while the other is honestly provided as documented historical/knowledge-based context.'
    );
  }
  if (methodologicalDifferences.length === 0) {
    methodologicalDifferences.push(
      `Both traditions share the same broad astronomical foundation (${traditionA.tradition.zodiacType ?? 'symbolic'}) but differ in school rules, house/ayanamsha settings, or interpretive lineage.`
    );
  }

  const keyContrasts: AstroComparisonResponse['keyContrasts'] = [
    {
      dimension: 'Support Level',
      systemA: traditionA.supportLevel === 'calculated' ? 'Calculated Engine' : 'Knowledge-Based Only',
      systemB: traditionB.supportLevel === 'calculated' ? 'Calculated Engine' : 'Knowledge-Based Only',
      note: 'OMNI ASTRO never fabricates unsupported calculations.',
    },
    {
      dimension: 'Reference Framework',
      systemA: summarizeReferenceFrame(traditionA),
      systemB: summarizeReferenceFrame(traditionB),
      note: 'Each engine calculates exclusively inside its own coordinate system.',
    },
    {
      dimension: 'Core Placement Summary',
      systemA: summarizeSystemHeadline(traditionA),
      systemB: summarizeSystemHeadline(traditionB),
      note: 'Kept strictly separate — never mapped 1-to-1.',
    },
    {
      dimension: 'Primary Methodology',
      systemA: traditionA.tradition.methodology,
      systemB: traditionB.tradition.methodology,
      note: 'Historical rules and terminology are preserved per lineage.',
    },
    {
      dimension: 'Historical Period',
      systemA: traditionA.tradition.historicalPeriod,
      systemB: traditionB.tradition.historicalPeriod,
      note: 'Distinct cultural origins and textual corpora.',
    },
  ];

  // If both are Vedic & Western, show direct Sun/Moon degree comparison without merging
  if (
    (traditionA.calculation.kind === 'vedic' && traditionB.calculation.kind === 'western') ||
    (traditionA.calculation.kind === 'western' && traditionB.calculation.kind === 'vedic')
  ) {
    const aSun =
      traditionA.calculation.kind === 'vedic' || traditionA.calculation.kind === 'western'
        ? traditionA.calculation.planets.find((p) => p.body === 'Sun')
        : null;
    const bSun =
      traditionB.calculation.kind === 'vedic' || traditionB.calculation.kind === 'western'
        ? traditionB.calculation.planets.find((p) => p.body === 'Sun')
        : null;
    const aMoon =
      traditionA.calculation.kind === 'vedic' || traditionA.calculation.kind === 'western'
        ? traditionA.calculation.planets.find((p) => p.body === 'Moon')
        : null;
    const bMoon =
      traditionB.calculation.kind === 'vedic' || traditionB.calculation.kind === 'western'
        ? traditionB.calculation.planets.find((p) => p.body === 'Moon')
        : null;

    if (aSun && bSun) {
      keyContrasts.push({
        dimension: 'Sun Position',
        systemA: `${aSun.sign} ${aSun.degreeInSign.toFixed(2)}°`,
        systemB: `${bSun.sign} ${bSun.degreeInSign.toFixed(2)}°`,
        note: 'Difference equals the active Ayanamsha precession offset.',
      });
    }
    if (aMoon && bMoon) {
      keyContrasts.push({
        dimension: 'Moon Position',
        systemA: `${aMoon.sign} ${aMoon.degreeInSign.toFixed(2)}°`,
        systemB: `${bMoon.sign} ${bMoon.degreeInSign.toFixed(2)}°`,
        note: 'Same physical Moon, measured from two different zodiac zero-points.',
      });
    }
  }

  return {
    ok: true,
    traditionA,
    traditionB,
    methodologicalDifferences,
    keyContrasts,
    equivalenceWarning:
      'Original calculations remain strictly separate. OMNI ASTRO never equates signs, animals, or day glyphs across unrelated cultural traditions.',
    responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
  };
}
