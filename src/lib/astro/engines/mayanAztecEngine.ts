import { gregorianToJulianDay } from '../ephemeris.ts';
import type {
  AstroTraditionSpec,
  MayanAztecChartResult,
} from '../types.ts';

/**
 * Standard Goodman-Martinez-Thompson (GMT) correlation constant.
 * Long Count 0.0.0.0.0 (4 Ajaw 8 Kumk'u) = JDN 584283 (Aug 11, 3114 BCE proleptic Gregorian).
 */
export const GMT_CORRELATION = 584283;

const MAYAN_TZOLKIN_SIGNS: Array<{ name: string; meaning: string }> = [
  { name: 'Imix', meaning: 'Primordial waters, origins, nurturing potential' },
  { name: 'Ik’', meaning: 'Wind, breath, inspiration, communication' },
  { name: 'Ak’b’al', meaning: 'Night, threshold, dreams, inner reflection' },
  { name: 'K’an', meaning: 'Seed, abundance, ripening, vitality' },
  { name: 'Chikchan', meaning: 'Serpent, life force, instinct, awakening' },
  { name: 'Kimi', meaning: 'Transformation, release, ancestral connection' },
  { name: 'Manik’', meaning: 'Deer, harmony, stewardship, healing craft' },
  { name: 'Lamat', meaning: 'Star / Venus, radiance, balance, artistry' },
  { name: 'Muluk', meaning: 'Water, emotion, offering, purification' },
  { name: 'Ok', meaning: 'Dog, loyalty, companionship, guidance' },
  { name: 'Chuwen', meaning: 'Monkey, playfulness, weaving, ingenuity' },
  { name: 'Eb’', meaning: 'Road, journey, community path, fortune' },
  { name: 'Ben', meaning: 'Reed, leadership, home, growth toward light' },
  { name: 'Ix', meaning: 'Jaguar, earth intuition, mystery, protection' },
  { name: 'Men', meaning: 'Eagle, higher vision, perspective, freedom' },
  { name: 'K’ib’', meaning: 'Wisdom, forgiveness, ancestral memory' },
  { name: 'Kab’an', meaning: 'Earth, movement, synchronicity, thought' },
  { name: 'Etz’nab’', meaning: 'Flint mirror, clarity, truth, discernment' },
  { name: 'Kawak', meaning: 'Storm, renewal, catalysis, endurance' },
  { name: 'Ajaw', meaning: 'Sun / Lord, enlightenment, completion, mastery' },
];

const MAYAN_HAAB_MONTHS = [
  'Pop', 'Wo’', 'Sip', 'Sotz’', 'Sek', 'Xul', 'Yaxk’in', 'Mol', 'Ch’en',
  'Yax', 'Sak’', 'Keh', 'Mak', 'K’ank’in', 'Muwan', 'Pax', 'K’ayab’', 'Kumk’u',
  'Wayeb’',
];

const AZTEC_DAY_SIGNS: Array<{ english: string; nahuatl: string }> = [
  { english: 'Crocodile', nahuatl: 'Cipactli' },
  { english: 'Wind', nahuatl: 'Ehecatl' },
  { english: 'House', nahuatl: 'Calli' },
  { english: 'Lizard', nahuatl: 'Cuetzpalin' },
  { english: 'Serpent', nahuatl: 'Coatl' },
  { english: 'Death / Transformation', nahuatl: 'Miquiztli' },
  { english: 'Deer', nahuatl: 'Mazatl' },
  { english: 'Rabbit', nahuatl: 'Tochtli' },
  { english: 'Water', nahuatl: 'Atl' },
  { english: 'Dog', nahuatl: 'Itzcuintli' },
  { english: 'Monkey', nahuatl: 'Ozomatli' },
  { english: 'Grass', nahuatl: 'Malinalli' },
  { english: 'Reed', nahuatl: 'Acatl' },
  { english: 'Jaguar', nahuatl: 'Ocelotl' },
  { english: 'Eagle', nahuatl: 'Cuauhtli' },
  { english: 'Vulture', nahuatl: 'Cozcacuauhtli' },
  { english: 'Movement', nahuatl: 'Ollin' },
  { english: 'Flint', nahuatl: 'Tecpatl' },
  { english: 'Rain', nahuatl: 'Quiahuitl' },
  { english: 'Flower', nahuatl: 'Xochitl' },
];

const LORDS_OF_THE_NIGHT = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * Independent Mesoamerican Calendrical Engine.
 * Implements exact GMT 584283 conversion for Mayan Long Count, Tzolk'in, Haab',
 * Lord of the Night, and Aztec Tonalpohualli + Trecena.
 */
export function calculateMayanAztecChart(
  tradition: AstroTraditionSpec,
  year: number,
  month: number,
  day: number
): MayanAztecChartResult {
  // Whole Julian Day Number at local noon (matches classic epigraphic convention)
  const jdn = Math.floor(gregorianToJulianDay(year, month, day, 12) + 0.5);
  const daysSinceCreation = jdn - GMT_CORRELATION;

  // Long Count decomposition (Baktun.Katun.Tun.Winal.Kin)
  let rem = daysSinceCreation;
  const baktun = Math.floor(rem / 144000);
  rem -= baktun * 144000;
  const katun = Math.floor(rem / 7200);
  rem -= katun * 7200;
  const tun = Math.floor(rem / 360);
  rem -= tun * 360;
  const winal = Math.floor(rem / 20);
  const kin = rem - winal * 20;
  const longCount = `${baktun}.${katun}.${tun}.${winal}.${kin}`;

  // Anchor at 0.0.0.0.0: 4 Ajaw (number index 3 -> 4, sign index 19 -> Ajaw)
  const tzolkinNumber = mod(daysSinceCreation + 3, 13) + 1; // 1..13
  const tzolkinSignIdx = mod(daysSinceCreation + 19, 20); // 0..19
  const tzSign = MAYAN_TZOLKIN_SIGNS[tzolkinSignIdx];

  // Anchor at 0.0.0.0.0: 8 Kumk'u (17 * 20 + 8 = day 348 of 365)
  const haabDayOfYear = mod(daysSinceCreation + 348, 365);
  const haabMonthIdx = Math.floor(haabDayOfYear / 20);
  const haabDay = haabDayOfYear % 20;
  const haabMonth = MAYAN_HAAB_MONTHS[haabMonthIdx];

  // Aztec Tonalpohualli aligns identically with the 260-day count cycle
  const aztecSign = AZTEC_DAY_SIGNS[tzolkinSignIdx];
  // Trecena starts on day number 1 of the current 13-day week
  const trecenaStartSignIdx = mod(tzolkinSignIdx - (tzolkinNumber - 1), 20);
  const trecenaSign = AZTEC_DAY_SIGNS[trecenaStartSignIdx];

  // Classic Maya Lord of the Night (G9 at 0.0.0.0.0)
  const lordIdx = mod(daysSinceCreation + 8, 9);

  return {
    kind: 'mayan_aztec',
    traditionId: tradition.id,
    variantMode: tradition.variantMode === 'aztec' ? 'aztec' : 'mayan',
    julianDay: jdn,
    longCount,
    tzolkin: {
      number: tzolkinNumber,
      daySign: tzSign.name,
      meaning: tzSign.meaning,
    },
    haab: {
      day: haabDay,
      month: haabMonth,
      formatted: `${haabDay} ${haabMonth}`,
    },
    aztecTonalpohualli: {
      number: tzolkinNumber,
      daySign: aztecSign.english,
      nahuatlName: aztecSign.nahuatl,
      trecena: `1 ${trecenaSign.nahuatl} (${trecenaSign.english})`,
    },
    lordOfTheNight: LORDS_OF_THE_NIGHT[lordIdx],
    correlationConstant: GMT_CORRELATION,
  };
}
