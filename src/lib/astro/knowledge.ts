import type { AstroKnowledgeEntry } from './types.ts';

/**
 * Structured global astrology knowledge repository with explicit provenance,
 * cultural geography, historical period, and evidence classification
 * (distinguishing documented historical knowledge from modern interpretive claims).
 */
export const ASTRO_KNOWLEDGE_BASE: AstroKnowledgeEntry[] = [
  {
    id: 'kb_vedic_ayanamsha',
    traditionIds: ['indian_vedic', 'parashari', 'jaimini', 'kp_astrology', 'tamil_astrology', 'kerala_astrology', 'bengali_astrology', 'sinhala_astrology', 'nepalese_astrology'],
    region: 'south_asian',
    historicalPeriod: 'Classical Siddhantic era to modern ephem.',
    category: 'methodology',
    evidenceClass: 'documented_historical',
    title: 'Sidereal Zodiac & Ayanamsha (Chitrapaksha / Lahiri)',
    content:
      'South Asian Jyotisha aligns zodiac signs with fixed star constellations (Nirayana / Sidereal). The precession difference between the tropical vernal equinox and the sidereal origin is the Ayanamsha (~24.2° in the 2020s under Lahiri/Chitrapaksha). KP Astrology uses a slightly smaller ayanamsha (~6 arcminutes lower).',
    terms: ['Nirayana', 'Ayanamsha', 'Chitrapaksha', 'Lahiri', 'KP Ayanamsha', 'Precession'],
    provenance: 'Indian Calendar Reform Committee Report (1955); Surya Siddhanta; KP Reader I.',
  },
  {
    id: 'kb_vedic_nakshatra_dasha',
    traditionIds: ['indian_vedic', 'parashari', 'tamil_astrology', 'kerala_astrology', 'bengali_astrology', 'sinhala_astrology', 'nepalese_astrology'],
    region: 'south_asian',
    historicalPeriod: 'c. 1000 BCE – Classical era',
    category: 'calendar',
    evidenceClass: 'documented_historical',
    title: '27 Nakshatras & Vimshottari Dasha Cycle',
    content:
      'The 360° sidereal ecliptic is divided into 27 lunar mansions (Nakshatras) of 13°20′ each, subdivided into 4 Padas (3°20′). Vimshottari Dasha is a 120-year planetary period cycle anchored to the Moon’s exact longitude inside its birth Nakshatra: Ketu (7y), Venus (20y), Sun (6y), Moon (10y), Mars (7y), Rahu (18y), Jupiter (16y), Saturn (19y), and Mercury (17y).',
    terms: ['Nakshatra', 'Pada', 'Vimshottari Dasha', 'Mahadasha', 'Janma Nakshatra'],
    provenance: 'Brihat Parashara Hora Shastra (Ch. 46); Vedanga Jyotisha.',
  },
  {
    id: 'kb_jaimini_karakas',
    traditionIds: ['jaimini'],
    region: 'south_asian',
    historicalPeriod: 'Classical period',
    category: 'methodology',
    evidenceClass: 'documented_historical',
    title: 'Jaimini Chara Karakas',
    content:
      'Unlike fixed Parashari significators, Jaimini assigns 7 variable significators (Atmakaraka, Amatyakaraka, Bhratrukaraka, Matrukaraka, Putrakaraka, Gnatikaraka, Darakaraka) purely by ranking the seven classical planets (Sun–Saturn) from highest to lowest degree within their sign.',
    terms: ['Atmakaraka', 'Amatyakaraka', 'Chara Karaka', 'Rashi Drishti'],
    provenance: 'Jaimini Sutras (Adhyaya 1, Pada 1).',
  },
  {
    id: 'kb_kp_sublord',
    traditionIds: ['kp_astrology'],
    region: 'south_asian',
    historicalPeriod: 'Mid-20th century',
    category: 'methodology',
    evidenceClass: 'modern_interpretive',
    title: 'KP Star-Lord & Sub-Lord Subdivision',
    content:
      'Krishnamurti Paddhati divides each 13°20′ Nakshatra into 9 unequal Sub segments proportional to the 120-year Vimshottari Dasha ratios, starting from the Nakshatra’s own ruling lord. The Sign Lord, Star Lord, and Sub Lord form the signature three-tier KP hierarchy.',
    terms: ['Sub-Lord', 'Star-Lord', 'KP Reader', 'Placidus Cusps'],
    provenance: 'K. S. Krishnamurti, KP Readers I–VI (1960s).',
  },
  {
    id: 'kb_nadi_tradition',
    traditionIds: ['nadi_astrology'],
    region: 'south_asian',
    historicalPeriod: 'Medieval South India',
    category: 'history',
    evidenceClass: 'documented_historical',
    title: 'Nadi Palm-Leaf Manuscript Tradition',
    content:
      'Nadi astrology refers to palm-leaf collections (such as Agastya Nadi in Tamil Nadu and Bhrigu Samhita in North India) indexed traditionally by thumbprint classification or planetary combinations. Because authentic readings depend on specific physical archive bundles, OMNI ASTRO labels Nadi strictly as knowledge-based rather than simulated calculation.',
    terms: ['Nadi Grantha', 'Agastya Nadi', 'Bhrigu Samhita', 'Kandam'],
    provenance: 'South Indian palm-leaf archive historiography.',
  },
  {
    id: 'kb_western_tropical',
    traditionIds: ['western_tropical', 'modern_western', 'traditional_western', 'hellenistic', 'medieval_astrology', 'renaissance_astrology', 'psychological_astrology', 'evolutionary_astrology', 'horary_astrology', 'electional_astrology', 'mundane_astrology'],
    region: 'western',
    historicalPeriod: '2nd century CE – present',
    category: 'methodology',
    evidenceClass: 'documented_historical',
    title: 'Tropical Seasonal Zodiac & Ptolemaic Aspects',
    content:
      'Western astrology anchors 0° Aries to the northern-hemisphere vernal equinox (Sayana / Tropical zodiac), aligning signs with Earth’s seasonal cycle rather than fixed star backdrops. Major Ptolemaic aspects examine angular separations: Conjunction (0°), Sextile (60°), Square (90°), Trine (120°), and Opposition (180°).',
    terms: ['Tropical Zodiac', 'Vernal Equinox', 'Ascendant', 'Midheaven', 'Ptolemaic Aspects'],
    provenance: 'Claudius Ptolemy, Tetrabiblos (2nd century CE).',
  },
  {
    id: 'kb_hellenistic_whole_sign',
    traditionIds: ['hellenistic', 'traditional_western', 'medieval_astrology'],
    region: 'western',
    historicalPeriod: 'c. 1st century BCE – 17th century CE',
    category: 'methodology',
    evidenceClass: 'documented_historical',
    title: 'Whole Sign Houses & Essential Dignities',
    content:
      'Hellenistic and early traditional astrology predominantly used Whole Sign Houses (the entire rising sign forms the 1st house, the next sign the 2nd, etc.) and evaluated planetary strength via domicile rulership, exaltation, detriment, and fall across the seven classical visible planets (Sun through Saturn).',
    terms: ['Whole Sign Houses', 'Domicile', 'Exaltation', 'Detriment', 'Fall', 'Sect'],
    provenance: 'Vettius Valens, Anthology; Dorotheus of Sidon; William Lilly, Christian Astrology.',
  },
  {
    id: 'kb_psych_evo_modern',
    traditionIds: ['psychological_astrology', 'evolutionary_astrology', 'modern_western'],
    region: 'western',
    historicalPeriod: '20th–21st centuries',
    category: 'interpretation',
    evidenceClass: 'modern_interpretive',
    title: 'Psychological & Evolutionary Symbolic Frameworks',
    content:
      'Modern psychological astrology reframes natal placements as inner archetypes, developmental drives, and communication styles rather than fixed external fate. Evolutionary astrology highlights the Lunar Nodal axis as a metaphor for comfort patterns (South Node) versus growth intentions (North Node).',
    terms: ['Archetype', 'Individuation', 'Nodal Axis', 'Growth Intent'],
    provenance: 'Dane Rudhyar, Liz Greene, Stephen Arroyo, Steven Forrest.',
  },
  {
    id: 'kb_chinese_bazi',
    traditionIds: ['chinese_astrology', 'bazi', 'chinese_zodiac', 'japanese_astrology', 'korean_astrology', 'vietnamese_astrology'],
    region: 'east_asian',
    historicalPeriod: 'Han–Song dynasties to present',
    category: 'calendar',
    evidenceClass: 'documented_historical',
    title: 'Sexagenary Cycle (Ganzhi) & Solar Terms (JieQi)',
    content:
      'Chinese BaZi (Four Pillars of Destiny), Japanese Shichu Suimei, Korean Saju Palja, and Vietnamese Can Chi combine 10 Heavenly Stems (Tian Gan) with 12 Earthly Branches (Di Zhi) into a 60-term cycle. Crucially, BaZi Year and Month Pillars shift on solar terms (JieQi, beginning at Li Chun around Feb 4), NOT on the Gregorian Jan 1 boundary.',
    terms: ['Tian Gan', 'Di Zhi', 'Wu Xing', 'JieQi', 'Li Chun', 'Day Master', 'Can Chi'],
    provenance: 'Yuan Hai Zi Ping; Di Tian Sui; classical East Asian calendrical astronomy.',
  },
  {
    id: 'kb_vietnamese_zodiac',
    traditionIds: ['vietnamese_astrology'],
    region: 'east_asian',
    historicalPeriod: 'Historical Vietnamese tradition',
    category: 'terminology',
    evidenceClass: 'documented_historical',
    title: 'Distinct Vietnamese Zodiac Animals',
    content:
      'While sharing the sexagenary Can Chi mathematical structure, the Vietnamese zodiac honors the Cat (Mão) instead of the Rabbit and the Water Buffalo (Sửu) instead of the Ox—a cultural distinction that OMNI ASTRO preserves verbatim.',
    terms: ['Mão (Cat)', 'Sửu (Water Buffalo)', 'Can Chi', 'Con Giáp'],
    provenance: 'Vietnamese cultural calendar historiography.',
  },
  {
    id: 'kb_mayan_tzolkin_haab',
    traditionIds: ['mayan_astrology', 'aztec_calendar'],
    region: 'european_other_cultural',
    historicalPeriod: 'Classic Maya & Postclassic Aztec (c. 250–1521 CE)',
    category: 'calendar',
    evidenceClass: 'documented_historical',
    title: '260-Day Sacred Count (Tzolk’in / Tonalpohualli) & Haab’',
    content:
      'Mesoamerican calendrical systems interlace a sacred 260-day count (13 numbers × 20 day signs) with a 365-day vague solar year (18 months of 20 days plus 5 Wayeb/Nemontemi days), creating the 52-year Calendar Round. Conversion from Gregorian dates uses the scholarly Goodman-Martinez-Thompson (GMT 584283) correlation constant.',
    terms: ['Tzolk’in', 'Haab’', 'Long Count', 'Tonalpohualli', 'GMT 584283', 'Calendar Round'],
    provenance: 'Dresden Codex; Codex Borgia; Barbara Tedlock (1982).',
  },
  {
    id: 'kb_middle_eastern_heritage',
    traditionIds: ['persian_astrology', 'arabic_astrology', 'babylonian_astrology', 'mesopotamian_astrology', 'egyptian_astrology', 'islamic_era_astrology'],
    region: 'middle_eastern_historical',
    historicalPeriod: 'c. 2500 BCE – 16th century CE',
    category: 'history',
    evidenceClass: 'documented_historical',
    title: 'Mesopotamian, Egyptian, Persian & Arabic Foundations',
    content:
      'Ancient Babylon codified the 12×30° ecliptic zodiac (c. 5th c. BCE) and omen texts (MUL.APIN, Enuma Anu Enlil). Egypt contributed 36 ten-day stellar decans and the 365-day civil calendar. Medieval Persian and Arabic scholars (Abu Ma’shar, Al-Biruni) synthesized Hellenistic, Indian, and Persian tables (Zij) and developed the 28 Lunar Mansions (Manazil al-Qamar).',
    terms: ['MUL.APIN', 'Decans', 'Sopdet', 'Zij', 'Manazil al-Qamar', 'Al-Biruni'],
    provenance: 'Neugebauer & Parker; Rochberg; Al-Biruni, Book of Instruction (1029 CE).',
  },
  {
    id: 'kb_celtic_norse_distinction',
    traditionIds: ['celtic_astrology', 'norse_germanic', 'indigenous_calendrical'],
    region: 'european_other_cultural',
    historicalPeriod: 'Antiquity to modern era',
    category: 'history',
    evidenceClass: 'comparative_note',
    title: 'Historical Calendars vs Modern Symbolic Revivals',
    content:
      'Scholarly honesty requires separating attested ancient calendar artifacts (such as the Gaulish Coligny Calendar, Old Norse seasonal Misseri reckoning, or Polynesian star compasses) from 20th-century literary inventions such as the popular Celtic Tree Zodiac or modern runic birth signs.',
    terms: ['Coligny Calendar', 'Misseri', 'Cultural Astronomy', 'Historical Provenance'],
    provenance: 'Modern archaeoastronomy and ethnoastronomy consensus.',
  },
  {
    id: 'kb_tibetan_mongolian',
    traditionIds: ['tibetan_astrology', 'mongolian_astrology'],
    region: 'european_other_cultural',
    historicalPeriod: '11th–18th centuries CE to present',
    category: 'methodology',
    evidenceClass: 'documented_historical',
    title: 'Tibetan Kar-tsis / Jung-tsis & Mongolian Zurkhai',
    content:
      'Tibetan and Mongolian calendrical sciences unite Kalachakra mathematical astronomy (Kar-tsis) with East Asian elemental cycles (Jung-tsis), integrating the 12-animal cycle, 5 elements, 8 trigrams (Parkha), and 9 squares (Mewa / Menge).',
    terms: ['Kar-tsis', 'Jung-tsis', 'Mewa', 'Parkha', 'Zurkhai', 'Rabjung'],
    provenance: 'Vaidurya dKar-po (1685); Tegus Buyantu Zurkhai manuals.',
  },
  {
    id: 'kb_sidereal_vs_tropical',
    traditionIds: ['indian_vedic', 'western_tropical', 'hellenistic', 'chinese_astrology', 'mayan_astrology'],
    region: 'western',
    historicalPeriod: 'Cross-cultural comparison',
    category: 'methodology',
    evidenceClass: 'comparative_note',
    title: 'Why Different Traditions Yield Different Signs',
    content:
      'Because of axial precession (~1° every 71.6 years), Sidereal (Vedic) and Tropical (Western) Zodiac signs currently differ by roughly 24°. Meanwhile, East Asian BaZi uses solar-term stem-branch pairs rather than ecliptic zodiac signs, and Maya/Aztec systems use a 260-day sacred day count. These frameworks must never be treated as interchangeable.',
    terms: ['Axial Precession', 'Ayanamsha', 'Sidereal vs Tropical', 'Calendar Round'],
    provenance: 'IAU astronomical precession standards; comparative historiography.',
  },
];

/**
 * Lightweight deterministic RAG-style retrieval over the provenance-tagged
 * global astrology knowledge repository.
 */
export function retrieveAstroKnowledge(
  traditionId: string,
  query = '',
  limit = 4
): AstroKnowledgeEntry[] {
  const cleanTrad = traditionId.trim().toLowerCase();
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scored = ASTRO_KNOWLEDGE_BASE.map((entry) => {
    let score = 0;
    if (entry.traditionIds.includes(cleanTrad)) score += 10;
    if (tokens.length > 0) {
      const hay = `${entry.title} ${entry.content} ${entry.terms.join(' ')} ${entry.provenance}`.toLowerCase();
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 3;
      }
    }
    return { entry, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(8, limit)));

  return scored.map((x) => x.entry);
}
