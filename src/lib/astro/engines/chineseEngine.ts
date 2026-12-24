import {
  computeEquationOfTimeMinutes,
  computeSunLongitude,
  gregorianToJulianDay,
} from '../ephemeris.ts';
import type {
  AstroTraditionSpec,
  BaZiPillar,
  ChineseChartResult,
} from '../types.ts';

type FiveElement = 'Wood' | 'Fire' | 'Earth' | 'Metal' | 'Water';

const HEAVENLY_STEMS: Array<{
  char: string;
  pinyin: string;
  element: FiveElement;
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
  element: FiveElement;
  animal: string;
  vietnameseAnimal: string;
  hiddenStems: string[]; // Classical Cang Gan (Main Qi, Middle Qi, Residual Qi)
}> = [
  { char: '子', pinyin: 'Zi', element: 'Water', animal: 'Rat', vietnameseAnimal: 'Rat (Tý)', hiddenStems: ['癸 Gui (Water)'] },
  { char: '丑', pinyin: 'Chou', element: 'Earth', animal: 'Ox', vietnameseAnimal: 'Water Buffalo (Sửu)', hiddenStems: ['己 Ji (Earth)', '癸 Gui (Water)', '辛 Xin (Metal)'] },
  { char: '寅', pinyin: 'Yin', element: 'Wood', animal: 'Tiger', vietnameseAnimal: 'Tiger (Dần)', hiddenStems: ['甲 Jia (Wood)', '丙 Bing (Fire)', '戊 Wu (Earth)'] },
  { char: '卯', pinyin: 'Mao', element: 'Wood', animal: 'Rabbit', vietnameseAnimal: 'Cat (Mão)', hiddenStems: ['乙 Yi (Wood)'] },
  { char: '辰', pinyin: 'Chen', element: 'Earth', animal: 'Dragon', vietnameseAnimal: 'Dragon (Thìn)', hiddenStems: ['戊 Wu (Earth)', '乙 Yi (Wood)', '癸 Gui (Water)'] },
  { char: '巳', pinyin: 'Si', element: 'Fire', animal: 'Snake', vietnameseAnimal: 'Snake (Tỵ)', hiddenStems: ['丙 Bing (Fire)', '庚 Geng (Metal)', '戊 Wu (Earth)'] },
  { char: '午', pinyin: 'Wu', element: 'Fire', animal: 'Horse', vietnameseAnimal: 'Horse (Ngọ)', hiddenStems: ['丁 Ding (Fire)', '己 Ji (Earth)'] },
  { char: '未', pinyin: 'Wei', element: 'Earth', animal: 'Goat', vietnameseAnimal: 'Goat (Mùi)', hiddenStems: ['己 Ji (Earth)', '丁 Ding (Fire)', '乙 Yi (Wood)'] },
  { char: '申', pinyin: 'Shen', element: 'Metal', animal: 'Monkey', vietnameseAnimal: 'Monkey (Thân)', hiddenStems: ['庚 Geng (Metal)', '壬 Ren (Water)', '戊 Wu (Earth)'] },
  { char: '酉', pinyin: 'You', element: 'Metal', animal: 'Rooster', vietnameseAnimal: 'Rooster (Dậu)', hiddenStems: ['辛 Xin (Metal)'] },
  { char: '戌', pinyin: 'Xu', element: 'Earth', animal: 'Dog', vietnameseAnimal: 'Dog (Tuất)', hiddenStems: ['戊 Wu (Earth)', '辛 Xin (Metal)', '丁 Ding (Fire)'] },
  { char: '亥', pinyin: 'Hai', element: 'Water', animal: 'Pig', vietnameseAnimal: 'Pig (Hợi)', hiddenStems: ['壬 Ren (Water)', '甲 Jia (Wood)'] },
];

const ELEMENT_ORDER: FiveElement[] = ['Wood', 'Fire', 'Earth', 'Metal', 'Water'];

/**
 * Computes classical BaZi Ten God (Shi Shen) of a Heavenly Stem relative to the Day Master.
 */
function getTenGod(dayStemIdx: number, targetStemIdx: number, isDayPillar: boolean): string {
  if (isDayPillar) return 'Day Master (Ri Zhu)';
  const dm = HEAVENLY_STEMS[mod(dayStemIdx, 10)];
  const tg = HEAVENLY_STEMS[mod(targetStemIdx, 10)];
  const samePolarity = dm.polarity === tg.polarity;
  const dmEl = ELEMENT_ORDER.indexOf(dm.element);
  const tgEl = ELEMENT_ORDER.indexOf(tg.element);
  const rel = mod(tgEl - dmEl, 5);
  switch (rel) {
    case 0: // Same element
      return samePolarity ? 'Friend (Bi Jian)' : 'Rob Wealth (Jie Cai)';
    case 1: // Day Master produces
      return samePolarity ? 'Eating God (Shi Shen)' : 'Hurting Officer (Shang Guan)';
    case 2: // Day Master controls
      return samePolarity ? 'Indirect Wealth (Pian Cai)' : 'Direct Wealth (Zheng Cai)';
    case 3: // Controls Day Master
      return samePolarity ? 'Seven Killings (Qi Sha)' : 'Direct Officer (Zheng Guan)';
    case 4: // Produces Day Master
    default:
      return samePolarity ? 'Indirect Resource (Pian Yin)' : 'Direct Resource (Zheng Yin)';
  }
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function buildPillar(
  pillar: BaZiPillar['pillar'],
  stemIdx: number,
  branchIdx: number,
  dayStemIdx: number,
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
    tenGod: getTenGod(dayStemIdx, stemIdx, pillar === 'Day'),
    hiddenStems: [...b.hiddenStems],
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
 * Uses solar-term (JieQi) boundaries computed directly from apparent solar longitude
 * and True Local Solar Time (longitude + Equation of Time) when coordinates are known.
 */
export function calculateChineseChart(
  tradition: AstroTraditionSpec,
  year: number,
  month: number,
  day: number,
  hour: number,
  hasBirthTime: boolean,
  options?: {
    minute?: number;
    longitudeDeg?: number | null;
    offsetMinutes?: number;
    jdUtc?: number;
  }
): ChineseChartResult {
  const isVietnamese = tradition.variantMode === 'vietnamese';
  const minute = options?.minute ?? 0;

  let effHourFloat = hasBirthTime ? hour + minute / 60 : 12;
  let trueSolarTimeNote =
    'Using local clock time (add birthplace coordinates for True Local Solar Time correction).';
  const jdForSolar =
    typeof options?.jdUtc === 'number' && Number.isFinite(options.jdUtc)
      ? options.jdUtc
      : gregorianToJulianDay(year, month, day, hasBirthTime ? hour + minute / 60 : 12);

  if (
    hasBirthTime &&
    typeof options?.longitudeDeg === 'number' &&
    Number.isFinite(options.longitudeDeg)
  ) {
    const offsetMinutes = options.offsetMinutes ?? 0;
    const standardMeridianDeg = (offsetMinutes / 60) * 15;
    const lonCorrMin = (options.longitudeDeg - standardMeridianDeg) * 4;
    const eotMin = computeEquationOfTimeMinutes(jdForSolar);
    const totalCorrMin = lonCorrMin + eotMin;
    effHourFloat = hour + minute / 60 + totalCorrMin / 60;
    const sign = totalCorrMin >= 0 ? '+' : '';
    trueSolarTimeNote = `True Local Solar Time applied (${sign}${totalCorrMin.toFixed(1)} min: longitude ${lonCorrMin >= 0 ? '+' : ''}${lonCorrMin.toFixed(1)}m, Eq. of Time ${eotMin >= 0 ? '+' : ''}${eotMin.toFixed(1)}m).`;
  }

  const sunLon = computeSunLongitude(jdForSolar);

  // Solar year changes at Li Chun (apparent solar longitude = 315°, ~Feb 3–5)
  let solarYear = year;
  if (month === 1 || (month === 2 && sunLon < 315 && sunLon > 270)) {
    solarYear -= 1;
  }

  // Year Pillar: 1984 = Jia-Zi (stem 0, branch 0)
  const yearStemIdx = mod(solarYear - 4, 10);
  const yearBranchIdx = mod(solarYear - 4, 12);

  // Day Pillar: anchor 2000-01-01 (JDN 2451545) = Wu-Wu (戊午): stem 4, branch 6
  const dayShift = effHourFloat < 0 ? -1 : effHourFloat >= 24 ? 1 : 0;
  const jdn = Math.floor(gregorianToJulianDay(year, month, day, 12) + 0.5) + dayShift;
  const dayStemIdx = mod(jdn - 2451545 + 4, 10);
  const dayBranchIdx = mod(jdn - 2451545 + 6, 12);

  // Month Pillar (Five Tigers formula): month 0 = Yin (branch 2)
  const solarMonthIdx = getSolarTermMonthIndex(sunLon);
  const firstMonthStemStart = ((yearStemIdx % 5) * 2 + 2) % 10;
  const monthStemIdx = mod(firstMonthStemStart + solarMonthIdx, 10);
  const monthBranchIdx = mod(2 + solarMonthIdx, 12);

  const yearPillar = buildPillar('Year', yearStemIdx, yearBranchIdx, dayStemIdx, isVietnamese);
  const monthPillar = buildPillar('Month', monthStemIdx, monthBranchIdx, dayStemIdx, isVietnamese);
  const dayPillar = buildPillar('Day', dayStemIdx, dayBranchIdx, dayStemIdx, isVietnamese);

  const pillars: BaZiPillar[] = [yearPillar, monthPillar, dayPillar];

  // Hour Pillar (optional — only when birth time is supplied)
  if (hasBirthTime) {
    const solarHour = mod(effHourFloat, 24);
    // Zi hour runs 23:00–00:59 True Solar Time
    const hourBranchIdx = mod(Math.floor((solarHour + 1) / 2), 12);
    const ziHourStemStart = ((dayStemIdx % 5) * 2) % 10;
    const hourStemIdx = mod(ziHourStemStart + hourBranchIdx, 10);
    pillars.push(buildPillar('Hour', hourStemIdx, hourBranchIdx, dayStemIdx, isVietnamese));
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
    trueSolarTimeNote,
    boundaryNote:
      'Year and Month Pillars follow the classical JieQi solar-term boundary (Li Chun at 315° solar longitude, approx. Feb 3–5) rather than Jan 1.',
  };
}
