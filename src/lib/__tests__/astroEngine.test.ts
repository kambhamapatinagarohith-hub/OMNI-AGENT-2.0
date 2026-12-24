import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ASTRO_LANGUAGES,
  ASTRO_TRADITIONS,
  buildAstroComparison,
  buildAstroInterpretationPrompt,
  computeAyanamsha,
  computeMoonLongitude,
  computeSunLongitude,
  executeAstroCalculation,
  getAstroTradition,
  gregorianToJulianDay,
  parseBirthDateTimeToJD,
  retrieveAstroKnowledge,
  routeAstroRequest,
  searchAstroTraditions,
} from '../astro/index.ts';

test('OMNI ASTRO catalog covers all 5 regions, 26+ languages, and honest labeling', () => {
  assert.ok(ASTRO_LANGUAGES.length >= 26, 'Expected at least 26 prioritized languages');
  assert.ok(ASTRO_LANGUAGES.some((l) => l.code === 'ar' && l.rtl === true));
  assert.ok(ASTRO_LANGUAGES.some((l) => l.code === 'ur' && l.rtl === true));
  assert.ok(ASTRO_LANGUAGES.some((l) => l.code === 'te'));
  assert.ok(ASTRO_LANGUAGES.some((l) => l.code === 'hi'));

  const regions = new Set(ASTRO_TRADITIONS.map((t) => t.region));
  assert.deepEqual(regions.size, 5);

  // Unsupported/manuscript/historical traditions MUST remain knowledge_only
  for (const id of ['nadi_astrology', 'zi_wei_dou_shu', 'persian_astrology', 'egyptian_astrology', 'celtic_astrology', 'indigenous_calendrical']) {
    const t = getAstroTradition(id);
    assert.ok(t, `Missing tradition ${id}`);
    assert.equal(t.supportLevel, 'knowledge_only', `${id} must stay knowledge_only`);
    const calc = executeAstroCalculation(id, { birthDate: '1995-05-15' });
    assert.equal(calc.supportLevel, 'knowledge_only');
    assert.equal(calc.calculation.kind, 'knowledge_only');
  }

  assert.ok(searchAstroTraditions('bazi', 'east_asian').length >= 1);
  assert.ok(searchAstroTraditions('mayan', 'european_other_cultural').length >= 1);
});

test('Ephemeris accuracy against J2000.0 astronomical references & historical timezones', () => {
  // J2000.0 = 2000-01-01 12:00 UT = JD 2451545.0
  const jd = gregorianToJulianDay(2000, 1, 1, 12);
  assert.ok(Math.abs(jd - 2451545.0) < 1e-6);

  // Sun longitude at J2000.0 ≈ 280.46° (Capricorn ~10.46°)
  const sunJ2000 = computeSunLongitude(jd);
  assert.ok(Math.abs(sunJ2000 - 280.46) < 0.25, `Expected ~280.46°, got ${sunJ2000}`);

  // Moon longitude at J2000.0 ≈ 223.3° (Scorpio)
  const moonJ2000 = computeMoonLongitude(jd);
  assert.ok(Math.abs(moonJ2000 - 223.3) < 1.5, `Expected ~223.3°, got ${moonJ2000}`);

  // Lahiri Ayanamsha at J2000.0 ≈ 23.85°
  const lahiri = computeAyanamsha(jd, 'lahiri');
  assert.ok(Math.abs(lahiri - 23.853) < 0.05);
  assert.ok(computeAyanamsha(jd, 'kp') < lahiri);

  // Historical IANA timezone DST offset check (America/New_York in July = EDT UTC-4)
  const nySummer = parseBirthDateTimeToJD('1995-07-15', '12:00', 'America/New_York');
  assert.ok(nySummer);
  assert.equal(nySummer.utcDate.getUTCHours(), 16);

  // Asia/Kolkata = IST UTC+5:30
  const ist = parseBirthDateTimeToJD('1995-05-15', '10:30', 'Asia/Kolkata');
  assert.ok(ist);
  assert.equal(ist.utcDate.getUTCHours(), 5);
  assert.equal(ist.utcDate.getUTCMinutes(), 0);
});

test('Vedic engine computes Parashari, Jaimini Chara Karakas, KP Sub-Lords, Nakshatra & Vimshottari Dasha', () => {
  const input = {
    birthDate: '1995-05-15',
    birthTime: '10:30',
    timezone: 'Asia/Kolkata',
    latitude: 17.385,
    longitude: 78.4867,
  };
  const parashari = executeAstroCalculation('indian_vedic', input);
  assert.equal(parashari.ok, true);
  assert.equal(parashari.validationStatus, 'validated');
  assert.equal(parashari.calculation.kind, 'vedic');
  if (parashari.calculation.kind === 'vedic') {
    assert.ok(parashari.calculation.ascendant);
    assert.equal(parashari.calculation.planets.length, 9);
    assert.equal(parashari.calculation.vimshottariDasha.length, 9);
    assert.ok(parashari.calculation.moonNakshatra.pada >= 1 && parashari.calculation.moonNakshatra.pada <= 4);
  }

  const jaimini = executeAstroCalculation('jaimini', input);
  assert.equal(jaimini.calculation.kind, 'vedic');
  if (jaimini.calculation.kind === 'vedic') {
    assert.equal(jaimini.calculation.jaiminiKarakas?.length, 7);
    assert.equal(jaimini.calculation.jaiminiKarakas?.[0].karaka, 'Atmakaraka (AK)');
  }

  const kp = executeAstroCalculation('kp_astrology', input);
  assert.equal(kp.calculation.kind, 'vedic');
  if (kp.calculation.kind === 'vedic') {
    assert.equal(kp.calculation.ayanamshaSystem, 'kp');
    assert.ok(kp.calculation.planets[0].subLord);
  }
});

test('Western engine computes tropical signs, houses, Ptolemaic aspects, and classical dignities', () => {
  const res = executeAstroCalculation('hellenistic', {
    birthDate: '1995-05-15',
    birthTime: '10:30',
    timezone: 'America/New_York',
    latitude: 40.7128,
    longitude: -74.006,
  });
  assert.equal(res.ok, true);
  assert.equal(res.calculation.kind, 'western');
  if (res.calculation.kind === 'western') {
    assert.equal(res.calculation.sunSign, 'Taurus');
    assert.ok(res.calculation.ascendant);
    assert.ok(res.calculation.midheaven);
    assert.equal(res.calculation.houses.length, 12);
    const totalElements =
      res.calculation.elements.Fire +
      res.calculation.elements.Earth +
      res.calculation.elements.Air +
      res.calculation.elements.Water;
    assert.equal(totalElements, 7);
  }
});

test('East Asian engine honors JieQi solar boundary and Vietnamese distinct animals (Cat / Water Buffalo)', () => {
  // 1984-06-15 -> Jia-Zi (Wood Rat)
  const z1984 = executeAstroCalculation('chinese_zodiac', { birthDate: '1984-06-15' });
  assert.equal(z1984.calculation.kind, 'chinese');
  if (z1984.calculation.kind === 'chinese') {
    assert.equal(z1984.calculation.zodiacAnimal, 'Rat');
    assert.equal(z1984.calculation.zodiacElement, 'Wood');
    assert.ok(z1984.calculation.sexagenaryCycle.includes('Jia-Zi'));
  }

  // Jan 15, 2000 is BEFORE Li Chun (~Feb 4), so solar year MUST be 1999 (Earth Rabbit / Vietnamese Cat)
  const preLiChun = executeAstroCalculation('bazi', { birthDate: '2000-01-15', birthTime: '08:00' });
  assert.equal(preLiChun.calculation.kind, 'chinese');
  if (preLiChun.calculation.kind === 'chinese') {
    assert.equal(preLiChun.calculation.solarYearUsed, 1999);
    assert.equal(preLiChun.calculation.zodiacAnimal, 'Rabbit');
    assert.equal(preLiChun.calculation.pillars.length, 4);
    assert.ok(preLiChun.calculation.dayMaster);
  }

  // Vietnamese variant preserves Cat (Mão) instead of Rabbit
  const viet = executeAstroCalculation('vietnamese_astrology', { birthDate: '1999-06-15' });
  assert.equal(viet.calculation.kind, 'chinese');
  if (viet.calculation.kind === 'chinese') {
    assert.ok(viet.calculation.zodiacAnimal.includes('Cat'));
  }
});

test('Mayan/Aztec engine matches iconic GMT 584283 milestone (2012-12-21 = 13.0.0.0.0 4 Ajaw 3 K’ank’in)', () => {
  const m = executeAstroCalculation('mayan_astrology', { birthDate: '2012-12-21' });
  assert.equal(m.ok, true);
  assert.equal(m.calculation.kind, 'mayan_aztec');
  if (m.calculation.kind === 'mayan_aztec') {
    assert.equal(m.calculation.longCount, '13.0.0.0.0');
    assert.equal(m.calculation.tzolkin.number, 4);
    assert.equal(m.calculation.tzolkin.daySign, 'Ajaw');
    assert.equal(m.calculation.haab.formatted, '3 K’ank’in');
  }

  const az = executeAstroCalculation('aztec_calendar', { birthDate: '2012-12-21' });
  assert.equal(az.calculation.kind, 'mayan_aztec');
  if (az.calculation.kind === 'mayan_aztec') {
    assert.equal(az.calculation.variantMode, 'aztec');
    assert.equal(az.calculation.aztecTonalpohualli.nahuatlName, 'Xochitl');
  }
});

test('Cross-tradition comparison keeps calculations strictly separate', () => {
  const input = { birthDate: '1995-05-15', birthTime: '10:30', timezone: 'UTC' };
  const vedic = executeAstroCalculation('indian_vedic', input);
  const western = executeAstroCalculation('western_tropical', input);
  const cmp = buildAstroComparison(vedic, western);

  assert.equal(cmp.ok, true);
  assert.equal(cmp.traditionA.calculation.kind, 'vedic');
  assert.equal(cmp.traditionB.calculation.kind, 'western');
  assert.ok(cmp.methodologicalDifferences.length >= 2);
  assert.ok(cmp.equivalenceWarning.includes('strictly separate'));
});

test('8-step router, provenance RAG retrieval, and zero-PII interpretation prompt builder', () => {
  const routed = routeAstroRequest({
    prompt: 'Compare my Kundali and Western birth chart',
    compareWithTraditionId: 'western_tropical',
    birthInput: {
      label: 'SECRET_NAME_DO_NOT_LEAK',
      birthPlace: 'SECRET_ADDRESS_DO_NOT_LEAK',
      birthDate: '1995-05-15',
    },
  });
  assert.equal(routed.trace.identifiedTradition, 'indian_vedic');
  assert.equal(routed.trace.identifiedOperation, 'compare');
  assert.equal(routed.trace.steps.length, 8);
  assert.ok(routed.comparison);

  const kb = retrieveAstroKnowledge('indian_vedic', 'nakshatra dasha', 3);
  assert.ok(kb.length >= 1);
  assert.ok(kb.every((entry) => Boolean(entry.provenance)));

  const prompt = buildAstroInterpretationPrompt({
    result: routed.calculation,
    languageCode: 'te',
    focus: 'career',
    comparison: routed.comparison,
  });
  assert.ok(prompt.includes('Telugu'));
  assert.ok(!prompt.includes('SECRET_NAME_DO_NOT_LEAK'));
  assert.ok(!prompt.includes('SECRET_ADDRESS_DO_NOT_LEAK'));
  assert.ok(prompt.includes('Never make deterministic predictions'));
});

test('Upgraded ephemeris, city auto-fill, D9/Antardasha/Transits, Placidus, and BaZi True Solar Time', async () => {
  const {
    computePlacidusCusps,
    computePlanetLongitude,
    findExactAstroCity,
    searchAstroCities,
  } = await import('../astro/index.ts');

  // 1. High-precision Moon at J2000.0 (exact JPL DE405 reference ≈ 223.32° ± 0.1°)
  const jdJ2000 = gregorianToJulianDay(2000, 1, 1, 12);
  const moonJ2000 = computeMoonLongitude(jdJ2000);
  assert.ok(Math.abs(moonJ2000 - 223.32) < 0.2, `Expected ELP-2000-82 Moon ~223.32°, got ${moonJ2000}`);

  // 2. Jupiter, Saturn, Uranus, Neptune, Pluto at J2000.0
  // J2000.0 geocentric ecliptic longitudes (USNO/JPL): Jupiter ~25.25°, Saturn ~40.39°, Pluto ~251.4°
  const jup = computePlanetLongitude('Jupiter', jdJ2000);
  const sat = computePlanetLongitude('Saturn', jdJ2000);
  const plu = computePlanetLongitude('Pluto', jdJ2000);
  assert.ok(Math.abs(jup.longitude - 25.25) < 0.5, `Jupiter J2000 ~25.25°, got ${jup.longitude}`);
  assert.ok(Math.abs(sat.longitude - 40.39) < 0.5, `Saturn J2000 ~40.39°, got ${sat.longitude}`);
  assert.ok(Math.abs(plu.longitude - 251.4) < 0.6, `Pluto J2000 ~251.4°, got ${plu.longitude}`);

  // 3. Global city lookup & auto-resolution (no manual lat/lon supplied)
  assert.ok(searchAstroCities('hyd').some((c) => c.name === 'Hyderabad'));
  const ny = findExactAstroCity('New York');
  assert.ok(ny && Math.abs(ny.latitude - 40.7128) < 0.05);

  const autoVedic = executeAstroCalculation('indian_vedic', {
    birthDate: '1995-05-15',
    birthTime: '10:30',
    birthPlace: 'Hyderabad',
  });
  assert.equal(autoVedic.validationStatus, 'validated');
  assert.equal(autoVedic.timezoneUsed, 'Asia/Kolkata');
  if (autoVedic.calculation.kind === 'vedic') {
    assert.ok(autoVedic.calculation.ascendant, 'Ascendant must be calculated from auto-resolved city');
    assert.ok(autoVedic.calculation.planets[0].dms?.includes('′'));
    assert.ok(autoVedic.calculation.planets[0].navamsaSign);
    assert.ok((autoVedic.calculation.currentAntardashas?.length ?? 0) === 9);
    assert.ok((autoVedic.calculation.currentTransits?.length ?? 0) === 9);
  }

  // 4. Iterative Placidus house cusps & Western outer planets + Part of Fortune
  const cusps = computePlacidusCusps(jdJ2000, 40.7128, -74.006);
  assert.equal(cusps.length, 12);
  // Opposite cusps are strictly 180° apart in Placidus
  const oppDiff = Math.abs(((cusps[6] - cusps[0] + 360) % 360) - 180);
  assert.ok(oppDiff < 1e-4);

  const west = executeAstroCalculation('western_tropical', {
    birthDate: '1995-05-15',
    birthTime: '10:30',
    birthPlace: 'London',
    houseSystem: 'placidus_approx',
  });
  if (west.calculation.kind === 'western') {
    assert.ok(west.calculation.planets.some((p) => p.body === 'Uranus'));
    assert.ok(west.calculation.planets.some((p) => p.body === 'Neptune'));
    assert.ok(west.calculation.planets.some((p) => p.body === 'Pluto'));
    assert.ok(west.calculation.partOfFortune?.dms);
    assert.ok(west.calculation.aspects.every((a) => typeof a.applying === 'boolean'));
  }

  // 5. BaZi True Solar Time, Ten Gods, and Hidden Stems
  const bazi = executeAstroCalculation('bazi', {
    birthDate: '1990-08-20',
    birthTime: '14:15',
    birthPlace: 'Beijing',
  });
  if (bazi.calculation.kind === 'chinese') {
    assert.ok(bazi.calculation.trueSolarTimeNote?.includes('True Local Solar Time applied'));
    assert.ok(bazi.calculation.pillars.every((p) => Boolean(p.tenGod)));
    assert.ok(bazi.calculation.pillars.every((p) => (p.hiddenStems?.length ?? 0) >= 1));
    assert.ok(bazi.calculation.pillars.some((p) => p.tenGod === 'Day Master (Ri Zhu)'));
  }
});

