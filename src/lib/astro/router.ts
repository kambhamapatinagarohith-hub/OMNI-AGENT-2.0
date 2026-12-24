import {
  ASTRO_RESPONSIBLE_USE_NOTICE,
  getAstroLanguage,
  getAstroTradition,
} from './catalog.ts';
import { findExactAstroCity } from './cities.ts';
import { parseBirthDateTimeToJD } from './ephemeris.ts';
import { calculateChineseChart } from './engines/chineseEngine.ts';
import { buildAstroComparison } from './engines/comparisonEngine.ts';
import { calculateMayanAztecChart } from './engines/mayanAztecEngine.ts';
import { calculateVedicChart } from './engines/vedicEngine.ts';
import { calculateWesternChart } from './engines/westernEngine.ts';
import { retrieveAstroKnowledge } from './knowledge.ts';
import type {
  AstroBirthInput,
  AstroCalculationResponse,
  AstroComparisonResponse,
  AstroInterpretationFocus,
  AstroRouterRequest,
  AstroRouterTrace,
  AstroTraditionSpec,
  KnowledgeOnlyChartResult,
} from './types.ts';

const ACCURACY_NOTE_EPHEMERIS =
  'Computed with OMNI ASTRO high-precision Meeus ELP-2000-82 / JPL J2000.0 analytical ephemeris with ΔT, nutation, GAST, Jupiter–Saturn Great Inequality perturbations, Pluto series, official IAE Lahiri ayanamsha, and iterative Placidus cusps (approx. ±0.005° Sun, ±0.01°–0.03° Moon, ±0.02°–0.1° planets).';

const KEYWORD_TRADITION_MAP: Array<{ pattern: RegExp; id: string }> = [
  { pattern: /\b(kp astrology|krishnamurti|sub[- ]?lord)\b/i, id: 'kp_astrology' },
  { pattern: /\bjaimini\b/i, id: 'jaimini' },
  { pattern: /\bnadi\b/i, id: 'nadi_astrology' },
  { pattern: /\btamil\b/i, id: 'tamil_astrology' },
  { pattern: /\bkerala|prasna\b/i, id: 'kerala_astrology' },
  { pattern: /\bbengali|panji\b/i, id: 'bengali_astrology' },
  { pattern: /\bsinhala|kendara\b/i, id: 'sinhala_astrology' },
  { pattern: /\bnepalese|nepali\b/i, id: 'nepalese_astrology' },
  { pattern: /\bparashari\b/i, id: 'parashari' },
  { pattern: /\b(kundali|kundli|jyotish|jyotisha|vedic|nakshatra|vimshottari|dasha|panchanga)\b/i, id: 'indian_vedic' },
  { pattern: /\b(hellenistic|whole sign)\b/i, id: 'hellenistic' },
  { pattern: /\b(traditional western|domicile|exaltation)\b/i, id: 'traditional_western' },
  { pattern: /\bmedieval\b/i, id: 'medieval_astrology' },
  { pattern: /\brenaissance|william lilly\b/i, id: 'renaissance_astrology' },
  { pattern: /\bpsychological astrology\b/i, id: 'psychological_astrology' },
  { pattern: /\bevolutionary astrology\b/i, id: 'evolutionary_astrology' },
  { pattern: /\bhorary\b/i, id: 'horary_astrology' },
  { pattern: /\belectional\b/i, id: 'electional_astrology' },
  { pattern: /\bmundane\b/i, id: 'mundane_astrology' },
  { pattern: /\b(western|tropical|birth chart|natal chart|rising sign)\b/i, id: 'western_tropical' },
  { pattern: /\b(zi wei|purple star)\b/i, id: 'zi_wei_dou_shu' },
  { pattern: /\b(bazi|four pillars|day master)\b/i, id: 'bazi' },
  { pattern: /\bchinese zodiac|shengxiao\b/i, id: 'chinese_zodiac' },
  { pattern: /\bchinese astrology\b/i, id: 'chinese_astrology' },
  { pattern: /\b(japanese|shichu suimei|kyusei)\b/i, id: 'japanese_astrology' },
  { pattern: /\b(korean|saju)\b/i, id: 'korean_astrology' },
  { pattern: /\b(vietnamese|can chi|tu vi)\b/i, id: 'vietnamese_astrology' },
  { pattern: /\bpersian|iranian\b/i, id: 'persian_astrology' },
  { pattern: /\barabic|manazil\b/i, id: 'arabic_astrology' },
  { pattern: /\bbabylonian\b/i, id: 'babylonian_astrology' },
  { pattern: /\bmesopotamian|sumerian\b/i, id: 'mesopotamian_astrology' },
  { pattern: /\begyptian|dendera|decan\b/i, id: 'egyptian_astrology' },
  { pattern: /\bislamic[- ]era\b/i, id: 'islamic_era_astrology' },
  { pattern: /\bceltic|coligny\b/i, id: 'celtic_astrology' },
  { pattern: /\bnorse|germanic\b/i, id: 'norse_germanic' },
  { pattern: /\b(mayan|maya|tzolk|haab|long count)\b/i, id: 'mayan_astrology' },
  { pattern: /\b(aztec|tonalpohualli|trecena)\b/i, id: 'aztec_calendar' },
  { pattern: /\btibetan|kalachakra\b/i, id: 'tibetan_astrology' },
  { pattern: /\bmongolian|zurkhai\b/i, id: 'mongolian_astrology' },
  { pattern: /\bindigenous|ethnoastronomy\b/i, id: 'indigenous_calendrical' },
];

export function detectTraditionFromPrompt(prompt = ''): string {
  for (const item of KEYWORD_TRADITION_MAP) {
    if (item.pattern.test(prompt)) return item.id;
  }
  return 'indian_vedic';
}

export function detectAstroOperation(
  prompt = '',
  explicit?: AstroRouterRequest['operation']
): AstroRouterRequest['operation'] & string {
  if (explicit) return explicit;
  if (/\b(compare|versus|vs\.?|difference between)\b/i.test(prompt)) return 'compare';
  if (/\b(explain|meaning|interpret|tell me about|overview|history)\b/i.test(prompt)) {
    return 'interpret';
  }
  return 'calculate';
}

export function executeAstroCalculation(
  traditionId: string,
  birthInput: AstroBirthInput,
  knowledgeQuery = ''
): AstroCalculationResponse {
  const tradition: AstroTraditionSpec =
    getAstroTradition(traditionId) ?? getAstroTradition('indian_vedic')!;
  const knowledge = retrieveAstroKnowledge(tradition.id, knowledgeQuery || tradition.name, 4);
  const warnings: string[] = [];
  const missingOptionalInputs: string[] = [];

  // Knowledge-only traditions never simulate calculations
  if (tradition.supportLevel === 'knowledge_only' || tradition.engineId === 'knowledge') {
    const payload: KnowledgeOnlyChartResult = {
      kind: 'knowledge_only',
      traditionId: tradition.id,
      note: `${tradition.name} is provided strictly as documented historical & cultural knowledge. OMNI ASTRO does not simulate unsupported calculations for this tradition.`,
      keyConcepts: tradition.terminology,
      historicalContext: `${tradition.historicalPeriod} — ${tradition.geography}. ${tradition.summary}`,
      limitations: tradition.limitations,
    };
    return {
      ok: true,
      tradition,
      supportLevel: 'knowledge_only',
      validationStatus: 'knowledge_based_only',
      warnings,
      missingOptionalInputs,
      normalizedUtcIso: null,
      julianDay: null,
      timezoneUsed: null,
      calculation: payload,
      knowledge,
      accuracyNote: 'Knowledge-based reference only (no simulated ephemeris calculation).',
      responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
    };
  }

  // Auto-resolve birthplace coordinates & IANA timezone when user entered a known city without coordinates
  let resolvedBirthInput: AstroBirthInput = birthInput;
  const hasCoords =
    typeof birthInput.latitude === 'number' &&
    typeof birthInput.longitude === 'number' &&
    Number.isFinite(birthInput.latitude) &&
    Number.isFinite(birthInput.longitude);
  if (!hasCoords && birthInput.birthPlace?.trim()) {
    const matchedCity = findExactAstroCity(birthInput.birthPlace);
    if (matchedCity) {
      resolvedBirthInput = {
        ...birthInput,
        latitude: matchedCity.latitude,
        longitude: matchedCity.longitude,
        timezone:
          birthInput.timezone && birthInput.timezone.trim() && birthInput.timezone.trim().toUpperCase() !== 'UTC'
            ? birthInput.timezone.trim()
            : matchedCity.timezone,
      };
    }
  }

  const birthDate = (resolvedBirthInput.birthDate || '').trim();
  const parsed = parseBirthDateTimeToJD(
    birthDate,
    resolvedBirthInput.birthTime,
    resolvedBirthInput.timezone
  );

  if (!parsed) {
    return {
      ok: false,
      tradition,
      supportLevel: tradition.supportLevel,
      validationStatus: 'partial_inputs',
      warnings: ['Please enter a valid birth date in YYYY-MM-DD format.'],
      missingOptionalInputs,
      normalizedUtcIso: null,
      julianDay: null,
      timezoneUsed: null,
      calculation: {
        kind: 'knowledge_only',
        traditionId: tradition.id,
        note: 'Calculation paused until a valid birth date (YYYY-MM-DD) is supplied.',
        keyConcepts: tradition.terminology,
        historicalContext: tradition.summary,
        limitations: tradition.limitations,
      },
      knowledge,
      accuracyNote: ACCURACY_NOTE_EPHEMERIS,
      responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
    };
  }

  if (tradition.engineId === 'vedic') {
    if (!parsed.hasExplicitTime) {
      missingOptionalInputs.push('birthTime');
      warnings.push('No birth time provided: planetary positions use 12:00 local time and Ascendant (Lagna) is omitted.');
    }
    if (typeof resolvedBirthInput.latitude !== 'number' || typeof resolvedBirthInput.longitude !== 'number') {
      missingOptionalInputs.push('latitude/longitude');
      if (parsed.hasExplicitTime) {
        warnings.push('Coordinates not provided: Ascendant (Lagna) requires latitude and longitude (pick a city or enter lat/lon).');
      }
    }
    const calc = calculateVedicChart(
      tradition,
      resolvedBirthInput,
      parsed.julianDay,
      parsed.utcDate,
      parsed.hasExplicitTime
    );
    return {
      ok: true,
      tradition,
      supportLevel: 'calculated',
      validationStatus: warnings.length > 0 ? 'partial_inputs' : 'validated',
      warnings,
      missingOptionalInputs,
      normalizedUtcIso: parsed.utcDate.toISOString(),
      julianDay: Number(parsed.julianDay.toFixed(5)),
      timezoneUsed: parsed.timezoneUsed,
      calculation: calc,
      knowledge,
      accuracyNote: ACCURACY_NOTE_EPHEMERIS,
      responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
    };
  }

  if (tradition.engineId === 'western') {
    if (!parsed.hasExplicitTime) {
      missingOptionalInputs.push('birthTime');
      warnings.push('No birth time provided: houses, Ascendant, and Midheaven are omitted; Sun/Moon/planet positions use 12:00 local time.');
    }
    if (typeof resolvedBirthInput.latitude !== 'number' || typeof resolvedBirthInput.longitude !== 'number') {
      missingOptionalInputs.push('latitude/longitude');
      if (parsed.hasExplicitTime) {
        warnings.push('Coordinates not provided: Ascendant, Midheaven, and house cusps require latitude and longitude (pick a city or enter lat/lon).');
      }
    }
    const calc = calculateWesternChart(
      tradition,
      resolvedBirthInput,
      parsed.julianDay,
      parsed.hasExplicitTime
    );
    return {
      ok: true,
      tradition,
      supportLevel: 'calculated',
      validationStatus: warnings.length > 0 ? 'partial_inputs' : 'validated',
      warnings,
      missingOptionalInputs,
      normalizedUtcIso: parsed.utcDate.toISOString(),
      julianDay: Number(parsed.julianDay.toFixed(5)),
      timezoneUsed: parsed.timezoneUsed,
      calculation: calc,
      knowledge,
      accuracyNote: ACCURACY_NOTE_EPHEMERIS,
      responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
    };
  }

  if (tradition.engineId === 'chinese') {
    if (!parsed.hasExplicitTime && tradition.variantMode !== 'chinese_zodiac') {
      missingOptionalInputs.push('birthTime');
      warnings.push('No birth time provided: Year, Month, and Day pillars are calculated; Hour Pillar is omitted.');
    }
    const calc = calculateChineseChart(
      tradition,
      parsed.year,
      parsed.month,
      parsed.day,
      parsed.hour,
      parsed.hasExplicitTime,
      {
        minute: parsed.minute,
        longitudeDeg: resolvedBirthInput.longitude,
        offsetMinutes: parsed.offsetMinutes,
        jdUtc: parsed.julianDay,
      }
    );
    return {
      ok: true,
      tradition,
      supportLevel: 'calculated',
      validationStatus: warnings.length > 0 ? 'partial_inputs' : 'validated',
      warnings,
      missingOptionalInputs,
      normalizedUtcIso: parsed.utcDate.toISOString(),
      julianDay: Number(parsed.julianDay.toFixed(5)),
      timezoneUsed: parsed.timezoneUsed,
      calculation: calc,
      knowledge,
      accuracyNote: 'Solar-term (JieQi) boundaries computed from apparent solar longitude (~0.01°).',
      responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
    };
  }

  // Mayan / Aztec calendrical engine
  const calc = calculateMayanAztecChart(tradition, parsed.year, parsed.month, parsed.day);
  return {
    ok: true,
    tradition,
    supportLevel: 'calculated',
    validationStatus: 'validated',
    warnings,
    missingOptionalInputs,
    normalizedUtcIso: parsed.utcDate.toISOString(),
    julianDay: calc.julianDay,
    timezoneUsed: parsed.timezoneUsed,
    calculation: calc,
    knowledge,
    accuracyNote: 'Exact Goodman-Martinez-Thompson (GMT 584283) correlation conversion.',
    responsibleUseNotice: ASTRO_RESPONSIBLE_USE_NOTICE,
  };
}

/**
 * 8-step Universal Astrology Request Router connecting OMNI ASTRO to OMNI orchestration.
 */
export function routeAstroRequest(req: AstroRouterRequest): {
  trace: AstroRouterTrace;
  calculation: AstroCalculationResponse;
  comparison?: AstroComparisonResponse;
} {
  const steps: string[] = [];

  // 1. Identify requested tradition
  const identifiedTradition =
    req.traditionId?.trim() || detectTraditionFromPrompt(req.prompt || '');
  steps.push(`1. Identified tradition: ${identifiedTradition}`);

  // 2. Identify requested operation
  const identifiedOperation = detectAstroOperation(req.prompt || '', req.operation);
  steps.push(`2. Identified operation: ${identifiedOperation}`);

  // 3. Determine required inputs
  const tradition = getAstroTradition(identifiedTradition) ?? getAstroTradition('indian_vedic')!;
  const needsDate = tradition.requirements.requiresBirthDate;
  const requiredInputsSatisfied = !needsDate || /^\d{4}-\d{2}-\d{2}$/.test((req.birthInput.birthDate || '').trim());
  steps.push(
    `3. Input check: requiresBirthDate=${needsDate}, satisfied=${requiredInputsSatisfied}`
  );

  // 4. Route to appropriate isolated engine
  const calculation = executeAstroCalculation(tradition.id, req.birthInput, req.prompt || '');
  steps.push(`4. Invoked isolated engine: ${tradition.engineId} (${calculation.supportLevel})`);

  // 5. Validate calculation outputs
  const validationPassed = calculation.ok;
  steps.push(`5. Validation status: ${calculation.validationStatus}`);

  // 6. Retrieve tradition-specific provenance knowledge
  steps.push(`6. Retrieved ${calculation.knowledge.length} provenance-tagged knowledge entries`);

  let comparison: AstroComparisonResponse | undefined;
  if (identifiedOperation === 'compare' && req.compareWithTraditionId) {
    const calcB = executeAstroCalculation(req.compareWithTraditionId, req.birthInput, req.prompt || '');
    comparison = buildAstroComparison(calculation, calcB);
    steps.push(`7. Prepared isolated comparison against ${calcB.tradition.id}`);
  } else {
    steps.push('7. Ready for tradition-accurate Gemini interpretation layer');
  }

  steps.push('8. Returned unified OMNI ASTRO response');

  return {
    trace: {
      identifiedTradition: tradition.id,
      identifiedOperation,
      requiredInputsSatisfied,
      engineInvoked: tradition.engineId,
      validationPassed,
      knowledgeEntriesRetrieved: calculation.knowledge.length,
      steps,
    },
    calculation,
    comparison,
  };
}

/**
 * Builds a strict, culturally respectful, non-deterministic prompt for Gemini interpretation.
 * Personal names or birthplaces are intentionally omitted to avoid leaking unnecessary PII to models.
 */
export function buildAstroInterpretationPrompt(params: {
  result: AstroCalculationResponse;
  languageCode?: string;
  focus?: AstroInterpretationFocus;
  comparison?: AstroComparisonResponse;
  userQuestion?: string;
}): string {
  const lang = getAstroLanguage(params.languageCode);
  const focus = params.focus ?? 'general';
  const trad = params.result.tradition;

  const knowledgeBlock = params.result.knowledge
    .map(
      (k) =>
        `- [${k.evidenceClass}] ${k.title}: ${k.content} (Source: ${k.provenance})`
    )
    .join('\n');

  const baseRules = [
    `You are OMNI ASTRO — a senior, scholarly real-time astrologer operating inside OMNI 2.0.`,
    `Respond strictly in ${lang.name} (${lang.nativeName}).`,
    lang.terminologyNote ? `Terminology guidance: ${lang.terminologyNote}` : '',
    `Tradition: ${trad.name} (${trad.region}). Support level: ${params.result.supportLevel}.`,
    `Methodology: ${trad.methodology}`,
    `STRICT RULES:`,
    `1. Interpret EXCLUSIVELY within the ${trad.name} framework. Never mix rules from incompatible traditions.`,
    `2. Cite EXACT computed degrees (DMS), signs, houses, Nakshatra/Pada/Sub-Lord, D9 Navamsa, Vargottama/combustion/dignity, active Vimshottari Mahadasha + Antardasha, current transits (Gochar or transit-to-natal aspects), applying vs separating aspects, Part of Fortune, or BaZi True Solar Time / Hidden Stems / Ten Gods whenever present in the data.`,
    `3. Act like a seasoned live astrologer: synthesize interactions between chart ruler, luminaries, dignities, active time-lord periods, and current transits — never dump generic horoscope clichés.`,
    `4. Explain technical concepts clearly in plain language while preserving traditional terms.`,
    `5. Clearly distinguish documented historical knowledge from modern symbolic interpretation.`,
    `6. Never claim astrological statements are scientifically proven predictions.`,
    `7. Never make deterministic predictions about death, serious illness, accidents, or guaranteed financial outcomes.`,
    `8. If support level is "knowledge_only", explicitly state that no calculated chart was simulated.`,
    params.result.warnings.length > 0
      ? `Input caveats to disclose honestly: ${params.result.warnings.join(' | ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  // Redact PII: only pass astronomical/calendrical calculation payload
  const sanitizedPayload = JSON.stringify(params.result.calculation, null, 2).slice(0, 11000);

  const comparisonBlock = params.comparison
    ? `\n\nSEPARATE TRADITION COMPARISON (${params.comparison.traditionB.tradition.name}):\n${JSON.stringify(
        params.comparison.traditionB.calculation,
        null,
        2
      ).slice(0, 4500)}\nMethodological differences:\n${params.comparison.methodologicalDifferences.join('\n')}\nEquivalence warning: ${params.comparison.equivalenceWarning}`
    : '';

  return `${baseRules}

INTERPRETATION FOCUS: ${focus}
${params.userQuestion ? `USER QUESTION: ${params.userQuestion.slice(0, 500)}` : ''}

PROVENANCE-TAGGED KNOWLEDGE CONTEXT:
${knowledgeBlock || '- General catalog context only.'}

CALCULATED DATA (use exact values; do not alter or invent placements):
${sanitizedPayload}${comparisonBlock}

Structure your answer with crisp Markdown headings covering:
1. Real-Time Astrologer Synthesis & Core Chart Architecture
2. Exact Key Placements, Dignities, Divisional/House Dynamics & Calendar Factors (cite DMS & D9/aspects/Ten Gods)
3. Active Timing Cycles & Live Transits (Mahadasha/Antardasha + Gochar, or transit-to-natal aspects)
4. Deep Focus Area Guidance (${focus}) — Practical, Reflective & Nuanced
5. Historical vs Modern Context, Limitations & Traditional Terms/Sources Used`;
}
