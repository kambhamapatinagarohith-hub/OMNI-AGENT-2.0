/**
 * OMNI ASTRO — Universal Global Astrology Intelligence Engine
 * Shared TypeScript contracts ensuring strict separation of traditions,
 * honest calculation-vs-knowledge capability labeling, and privacy safety.
 */

export type AstroRegion =
  | 'south_asian'
  | 'western'
  | 'east_asian'
  | 'middle_eastern_historical'
  | 'european_other_cultural';

export type AstroSupportLevel = 'calculated' | 'knowledge_only';

export type AstroEngineId =
  | 'vedic'
  | 'western'
  | 'chinese'
  | 'mayan_aztec'
  | 'knowledge';

export type AstroCalendarSystem =
  | 'gregorian'
  | 'julian'
  | 'hindu_lunar'
  | 'chinese_lunar'
  | 'islamic_hijri'
  | 'persian_solar'
  | 'mayan_long_count';

export type AyanamshaSystem = 'lahiri' | 'raman' | 'kp' | 'fagan_bradley';

export type HouseSystem = 'whole_sign' | 'equal' | 'placidus_approx';

export type AstroInterpretationFocus =
  | 'general'
  | 'personality'
  | 'relationships'
  | 'career'
  | 'education'
  | 'finance'
  | 'family'
  | 'wellbeing'
  | 'planetary_cycles'
  | 'compatibility'
  | 'transits'
  | 'remedies';

export interface AstroLanguageOption {
  code: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
  terminologyNote?: string;
}

export interface AstroInputRequirements {
  requiresBirthDate: boolean;
  requiresBirthTime: boolean;
  requiresBirthPlace: boolean;
  optionalBirthTime?: boolean;
  optionalBirthPlace?: boolean;
}

export interface AstroTraditionSpec {
  id: string;
  name: string;
  region: AstroRegion;
  engineId: AstroEngineId;
  supportLevel: AstroSupportLevel;
  methodology: string;
  zodiacType?: 'sidereal' | 'tropical' | 'lunar_solar_sexagenary' | 'calendrical_symbolic' | 'none';
  defaultAyanamsha?: AyanamshaSystem;
  defaultHouseSystem?: HouseSystem;
  requirements: AstroInputRequirements;
  terminology: string[];
  limitations: string[];
  historicalPeriod: string;
  geography: string;
  summary: string;
  sources: string[];
  variantMode?:
    | 'parashari'
    | 'jaimini'
    | 'kp'
    | 'nadi'
    | 'regional'
    | 'modern'
    | 'traditional'
    | 'hellenistic'
    | 'medieval'
    | 'renaissance'
    | 'psychological'
    | 'evolutionary'
    | 'horary'
    | 'electional'
    | 'mundane'
    | 'chinese_zodiac'
    | 'bazi'
    | 'vietnamese'
    | 'mayan'
    | 'aztec';
}

export interface AstroBirthInput {
  label?: string;
  birthDate: string; // YYYY-MM-DD (or year for year-only systems)
  birthTime?: string; // HH:MM (24h)
  birthPlace?: string;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string; // IANA timezone e.g. Asia/Kolkata
  calendarSystem?: AstroCalendarSystem;
  preferredTradition?: string;
  preferredLanguage?: string;
  ayanamsha?: AyanamshaSystem;
  houseSystem?: HouseSystem;
  queryDate?: string; // For transits / horary / electional
}

export interface AstroBirthProfile extends AstroBirthInput {
  id: string;
  label: string;
  birthDate: string;
  calendarSystem: AstroCalendarSystem;
  preferredTradition: string;
  preferredLanguage: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanetaryPosition {
  body: string;
  longitude: number; // 0..360
  signIndex: number; // 0..11
  sign: string;
  signSanskrit?: string;
  degreeInSign: number; // 0..30
  dms?: string; // e.g. 12° 34′ 56″
  house?: number; // 1..12
  retrograde?: boolean;
  speedDegPerDay?: number;
  combust?: boolean;
  navamsaSign?: string; // D9 sign (Vedic)
  vargottama?: boolean; // Same sign in D1 & D9 (Vedic)
  nakshatra?: string;
  nakshatraIndex?: number; // 0..26
  nakshatraLord?: string;
  pada?: number; // 1..4
  subLord?: string; // KP sub-lord
  dignity?: string;
}

export interface VimshottariAntardashaItem {
  mahadashaLord: string;
  antardashaLord: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface TransitPlacement {
  body: string;
  sign: string;
  degreeInSign: number;
  dms: string;
  retrograde?: boolean;
  houseFromMoon?: number;
  houseFromLagna?: number;
  natalAspect?: string;
}

export interface VedicChartResult {
  kind: 'vedic';
  traditionId: string;
  variantMode: string;
  ayanamshaSystem: AyanamshaSystem;
  ayanamshaDegrees: number;
  houseSystem: HouseSystem;
  ascendant: PlanetaryPosition | null;
  planets: PlanetaryPosition[];
  moonNakshatra: {
    name: string;
    index: number;
    lord: string;
    pada: number;
    balanceYears: number;
  };
  panchanga: {
    tithi: string;
    tithiNumber: number;
    paksha: 'Shukla' | 'Krishna';
    yoga: string;
    karana: string;
  };
  vimshottariDasha: Array<{
    lord: string;
    startDate: string;
    endDate: string;
    durationYears: number;
    isCurrent: boolean;
  }>;
  currentAntardashas?: VimshottariAntardashaItem[];
  currentTransits?: TransitPlacement[];
  jaiminiKarakas?: Array<{ karaka: string; body: string; degreeInSign: number }>;
  houses: Array<{ house: number; sign: string; lord: string; planets: string[] }>;
}

export interface WesternAspect {
  bodyA: string;
  bodyB: string;
  aspect: 'Conjunction' | 'Sextile' | 'Square' | 'Trine' | 'Opposition';
  angle: number;
  orb: number;
  applying?: boolean;
}

export interface WesternChartResult {
  kind: 'western';
  traditionId: string;
  variantMode: string;
  houseSystem: HouseSystem;
  sunSign: string;
  moonSign: string;
  ascendant: PlanetaryPosition | null;
  midheaven: { longitude: number; sign: string; degreeInSign: number; dms?: string } | null;
  partOfFortune?: { longitude: number; sign: string; degreeInSign: number; dms: string; house?: number } | null;
  planets: PlanetaryPosition[];
  houses: Array<{ house: number; sign: string; cuspDegree: number; planets: string[] }>;
  aspects: WesternAspect[];
  currentTransits?: TransitPlacement[];
  elements: Record<'Fire' | 'Earth' | 'Air' | 'Water', number>;
  modalities: Record<'Cardinal' | 'Fixed' | 'Mutable', number>;
}

export interface BaZiPillar {
  pillar: 'Year' | 'Month' | 'Day' | 'Hour';
  heavenlyStem: string;
  heavenlyStemPinyin: string;
  earthlyBranch: string;
  earthlyBranchPinyin: string;
  stemElement: 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';
  polarity: 'Yin' | 'Yang';
  branchAnimal: string;
  tenGod?: string;
  hiddenStems?: string[];
}

export interface ChineseChartResult {
  kind: 'chinese';
  traditionId: string;
  variantMode: string;
  solarYearUsed: number;
  zodiacAnimal: string;
  zodiacElement: 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';
  zodiacPolarity: 'Yin' | 'Yang';
  sexagenaryCycle: string;
  dayMaster: {
    stem: string;
    pinyin: string;
    element: 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';
    polarity: 'Yin' | 'Yang';
  } | null;
  pillars: BaZiPillar[];
  fiveElementsBalance: Record<'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water', number>;
  trueSolarTimeNote?: string;
  boundaryNote: string;
}

export interface MayanAztecChartResult {
  kind: 'mayan_aztec';
  traditionId: string;
  variantMode: 'mayan' | 'aztec';
  julianDay: number;
  longCount: string;
  tzolkin: {
    number: number; // 1..13
    daySign: string;
    meaning: string;
  };
  haab: {
    day: number; // 0..19 (or 0..4 for Wayeb)
    month: string;
    formatted: string;
  };
  aztecTonalpohualli: {
    number: number; // 1..13
    daySign: string;
    nahuatlName: string;
    trecena: string;
  };
  lordOfTheNight: string;
  correlationConstant: number;
}

export interface KnowledgeOnlyChartResult {
  kind: 'knowledge_only';
  traditionId: string;
  note: string;
  keyConcepts: string[];
  historicalContext: string;
  limitations: string[];
}

export type AstroCalculationPayload =
  | VedicChartResult
  | WesternChartResult
  | ChineseChartResult
  | MayanAztecChartResult
  | KnowledgeOnlyChartResult;

export interface AstroCalculationResponse {
  ok: boolean;
  tradition: AstroTraditionSpec;
  supportLevel: AstroSupportLevel;
  validationStatus: 'validated' | 'partial_inputs' | 'knowledge_based_only';
  warnings: string[];
  missingOptionalInputs: string[];
  normalizedUtcIso: string | null;
  julianDay: number | null;
  timezoneUsed: string | null;
  calculation: AstroCalculationPayload;
  knowledge: AstroKnowledgeEntry[];
  accuracyNote: string;
  responsibleUseNotice: string;
}

export interface AstroKnowledgeEntry {
  id: string;
  traditionIds: string[];
  region: AstroRegion;
  historicalPeriod: string;
  category: 'methodology' | 'terminology' | 'interpretation' | 'history' | 'calendar';
  evidenceClass: 'documented_historical' | 'modern_interpretive' | 'comparative_note';
  title: string;
  content: string;
  terms: string[];
  provenance: string;
}

export interface AstroComparisonResponse {
  ok: boolean;
  traditionA: AstroCalculationResponse;
  traditionB: AstroCalculationResponse;
  methodologicalDifferences: string[];
  keyContrasts: Array<{
    dimension: string;
    systemA: string;
    systemB: string;
    note: string;
  }>;
  equivalenceWarning: string;
  responsibleUseNotice: string;
}

export interface AstroRouterRequest {
  traditionId?: string;
  prompt?: string;
  operation?: 'calculate' | 'interpret' | 'compare' | 'knowledge';
  compareWithTraditionId?: string;
  focus?: AstroInterpretationFocus;
  birthInput: AstroBirthInput;
}

export interface AstroRouterTrace {
  identifiedTradition: string;
  identifiedOperation: 'calculate' | 'interpret' | 'compare' | 'knowledge';
  requiredInputsSatisfied: boolean;
  engineInvoked: AstroEngineId;
  validationPassed: boolean;
  knowledgeEntriesRetrieved: number;
  steps: string[];
}
