import { computeSunLongitude, gregorianToJulianDay } from '../ephemeris.ts';
import type {
  AstroTraditionSpec,
  BaZiPillar,
  ChineseChartResult,
} from '../types.ts';

const HEAVENLY_STEMS: Array<{
  char: string;
  pinyin: string;
  element: 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';
  polarity: 'Yin' | 'Yang';
}> = [
  { char: '甲', pinyin: 'Jia', element: 'Wood', polarity: 'Yang' },
  { char: '乙', pinyin: 'Yi', element: 'Wood', polarity: 'Yin' },
  { char: '丙', pinyin: 'Bing', element: 'Fire', polarity: 'Yang' },
  { char: '丁', pinyin: 'Ding', element: 'Fire', polarity: 'Yin' },
  { char: '戊', pinyin: 'Wu', element: 'Earth', polarity: 'Yang' },
  { char: '己', pinyin: 'Ji', element: 'Earth', polarity: 'Yin' },
  { char: '庚', pinyin: 'Geng', element: 'Metal', polarity: 'Yang' },
  { char: '辛', pinyin: 'Xin', element: 'Metal', polarity: 'Yin' },
  { char: '壬', pinyin: 'Ren', element: 'Water', polarity: 'Yang' },
  { char: '癸', pinyin: 'Gui', element: 'Water', polarity: 'Yin' },
];

const EARTHLY_BRANCHES: Array<{
  char: string;
  pinyin: string;
  element: 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';
  animal: string;
  vietnameseAnimal: string;
}> = [
  { char: '子', pinyin: 'Zi', element: 'Water', animal: 'Rat', vietnameseAnimal: 'Rat (Tý)' },
  { char: '丑', pinyin: 'Chou', element: 'Earth', animal: 'Ox', vietnameseAnimal: 'Water Buffalo (Sửu)' },
  { char: '寅', pinyin: 'Yin', element: 'Wood', animal: 'Tiger', vietnameseAnimal: 'Tiger (Dần)' },
  { char: '卯', pinyin: 'Mao', element: 'Wood', animal: 'Rabbit', vietnameseAnimal: 'Cat (Mão)' },
  { char: '辰', pinyin: 'Chen', element: 'Earth', animal: 'Dragon', vietnameseAnimal: 'Dragon (Thìn)' },
  { char: '巳', pinyin: 'Si', element: 'Fire', animal: 'Snake', vietnameseAnimal: 'Snake (Tỵ)' },
  { char: '午', pinyin: 'Wu', element: 'Fire', animal: 'Horse', vietnameseAnimal: 'Horse (Ngọ)' },
  { char: '未', pinyin: 'Wei', element: 'Earth', animal: 'Goat', vietnameseAnimal: 'Goat (Mùi)' },
  { char: '申', pinyin: 'Shen', element: 'Metal', animal: 'Monkey', vietnameseAnimal: 'Monkey (Thân)' },
  { char: '酉', pinyin: 'You', element: 'Metal', animal: 'Rooster', vietnameseAnimal: 'Rooster (Dậu)' },
  { char: '戌', pinyin: 'Xu', element: 'Earth', animal: 'Dog', vietnameseAnimal: 'Dog (Tuất)' },
  { char: '亥', pinyin: 'Hai', element: 'Water', animal: 'Pig', vietnameseAnimal: 'Pig (Hợi)' },
];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function buildPillar(
  pillar: BaZiPillar['pillar'],
  stemIdx: number,
  branchIdx: number,
  isVietnamese: boolean
): BaZiPillar {
  const s = HEAVENLY_STEMS[mod(stemIdx, 10)];
  const b = EARTHLY_BRANCHES[mod(branchIdx, 12)];
  return {
    pillar,
    heavenlyStem: s.char,
    heavenlyStemPinyin: s.pinyin,
    earthlyBranch: b.char,
    earthlyBranchPinyin: b.pinyin,
    stemElement: s.element,
    polarity: s.polarity,
    branchAnimal: isVietnamese ? b.vietnameseAnimal : b.animal,
  };
}

/**
 * Determines the BaZi solar-term month index (0 = Tiger/Yin starting at Sun 315° / Li Chun).
 */
function getSolarTermMonthIndex(sunTropicalLon: number): number {
  // Li Chun = 315° -> month 0 (寅 Yin), Jingzhe = 345° -> month 1 (卯 Mao), ...
  return Math.floor(mod(sunTropicalLon - 315, 360) / 30);
}

/**
 * Independent East Asian Sexagenary / BaZi Four Pillars Calculation Engine.
 * Covers Chinese Astrology, BaZi, Chinese Zodiac, Japanese Shichu Suimei,
 * Korean Saju Palja, and Vietnamese Can Chi (with Cat & Water Buffalo).
 * Uses solar-term (JieQi) boundaries computed directly from apparent solar longitude.
 */
export function calculateChineseChart(
  tradition: AstroTraditionSpec,
  year: number,
  month: number,
  day: number,
  hour: number,
  hasBirthTime: boolean
): ChineseChartResult {
  const isVietnamese = tradition.variantMode === 'vietnamese';
  const jdLocalNoon = gregorianToJulianDay(year, month, day, hasBirthTime ? hour : 12);
  const sunLon = computeSunLongitude(jdLocalNoon);

  // Solar year changes at Li Chun (apparent solar longitude = 315°, ~Feb 3–5)
  let solarYear = year;
  if (month === 1 || (month === 2 && sunLon < 315 && sunLon > 270)) {
    solarYear -= 1;
  }

  // Year Pillar: 1984 = Jia-Zi (stem 0, branch 0)
  const yearStemIdx = mod(solarYear - 4, 10);
  const yearBranchIdx = mod(solarYear - 4, 12);
  const yearPillar = buildPillar('Year', yearStemIdx, yearBranchIdx, isVietnamese);

  // Month Pillar (Five Tigers formula): month 0 = Yin (branch 2)
  const solarMonthIdx = getSolarTermMonthIndex(sunLon);
  const firstMonthStemStart = ((yearStemIdx % 5) * 2 + 2) % 10;
  const monthStemIdx = mod(firstMonthStemStart + solarMonthIdx, 10);
  const monthBranchIdx = mod(2 + solarMonthIdx, 12);
  const monthPillar = buildPillar('Month', monthStemIdx, monthBranchIdx, isVietnamese);

  // Day Pillar: exact Gregorian Julian Day Number reference (JDN 2445701 = 1984-01-01 = Jia-Zi? Actually 1984-02-02 = JDN 2445733 = Jia-Zi)
  // Verified anchor: 2000-01-01 (JDN 2451545) is Wu-Wu (戊午): stem 4, branch 6 -> cycle index 54
  const jdn = Math.floor(gregorianToJulianDay(year, month, day, 12) + 0.5);
  const dayStemIdx = mod(jdn - 2451545 + 4, 10);
  const dayBranchIdx = mod(jdn - 2451545 + 6, 12);
  const dayPillar = buildPillar('Day', dayStemIdx, dayBranchIdx, isVietnamese);

  const pillars: BaZiPillar[] = [yearPillar, monthPillar, dayPillar];

  // Hour Pillar (optional — only when birth time is supplied)
  if (hasBirthTime) {
    // Zi hour runs 23:00–00:59
    const hourBranchIdx = mod(Math.floor((hour + 1) / 2), 12);
    const ziHourStemStart = ((dayStemIdx % 5) * 2) % 10;
    const hourStemIdx = mod(ziHourStemStart + hourBranchIdx, 10);
    pillars.push(buildPillar('Hour', hourStemIdx, hourBranchIdx, isVietnamese));
  }

  // Five Elements balance tally across all calculated pillar stems & branches
  const fiveElementsBalance: ChineseChartResult['fiveElementsBalance'] = {
    Wood: 0,
    Fire: 0,
    Earth: 0,
    Metal: 0,
    Water: 0,
  };
  for (const p of pillars) {
    fiveElementsBalance[p.stemElement] += 1;
    const branchObj = EARTHLY_BRANCHES.find((b) => b.char === p.earthlyBranch);
    if (branchObj) fiveElementsBalance[branchObj.element] += 1;
  }

  const dayStem = HEAVENLY_STEMS[dayStemIdx];
  const yearStem = HEAVENLY_STEMS[yearStemIdx];
  const yearBranch = EARTHLY_BRANCHES[yearBranchIdx];

  return {
    kind: 'chinese',
    traditionId: tradition.id,
    variantMode: tradition.variantMode ?? 'bazi',
    solarYearUsed: solarYear,
    zodiacAnimal: isVietnamese ? yearBranch.vietnameseAnimal : yearBranch.animal,
    zodiacElement: yearStem.element,
    zodiacPolarity: yearStem.polarity,
    sexagenaryCycle: `${yearStem.pinyin}-${yearBranch.pinyin} (${yearStem.char}${yearBranch.char})`,
    dayMaster:
      tradition.variantMode === 'chinese_zodiac'
        ? null
        : {
            stem: dayStem.char,
            pinyin: dayStem.pinyin,
            element: dayStem.element,
            polarity: dayStem.polarity,
          },
    pillars: tradition.variantMode === 'chinese_zodiac' ? [yearPillar] : pillars,
    fiveElementsBalance,
    boundaryNote:
      'Year and Month Pillars follow the classical JieQi solar-term boundary (Li Chun at 315° solar longitude, approx. Feb 3–5) rather than Jan 1.',
  };
}
