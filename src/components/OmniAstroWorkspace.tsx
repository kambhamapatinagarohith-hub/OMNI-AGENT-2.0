import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Download,
  FileText,
  GitCompare,
  Globe,
  Loader2,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import {
  ASTRO_LANGUAGES,
  ASTRO_REGION_LABELS,
  ASTRO_RESPONSIBLE_USE_NOTICE,
  ASTRO_TRADITIONS,
  getAstroLanguage,
  getAstroTradition,
  searchAstroCities,
  searchAstroTraditions,
  type AstroBirthInput,
  type AstroBirthProfile,
  type AstroCityEntry,
  type AstroCalculationResponse,
  type AstroComparisonResponse,
  type AstroInterpretationFocus,
  type AstroRegion,
  type AstroRouterTrace,
  type ChineseChartResult,
  type MayanAztecChartResult,
  type VedicChartResult,
  type WesternChartResult,
} from '../lib/astro';
import {
  calculateAstroChartApi,
  compareAstroChartsApi,
  deleteAstroProfileApi,
  downloadUniversalDocumentFile,
  fetchAstroProfilesApi,
  generateAstroReportApi,
  interpretAstroChartApi,
  saveAstroProfileApi,
} from '../lib/autonomousClient';
import type { GeneratedDocumentRecord } from '../lib/documentEngineShared';
import { assetPersistenceEngine } from '../lib/assetPersistenceQueue';
import { generatePersistenceKey } from '../lib/creationsShared';
import { MarkdownRenderer } from './MarkdownRenderer';

interface OmniAstroWorkspaceProps {
  onReturnHome: () => void;
  isGuest?: boolean;
  activeConversationId?: string;
  onRequestSignIn?: () => void;
  onReportGenerated?: (doc: GeneratedDocumentRecord) => void;
}

type AstroTab = 'chart' | 'interpret' | 'compare' | 'knowledge';

const FOCUS_OPTIONS: Array<{ value: AstroInterpretationFocus; label: string }> = [
  { value: 'general', label: 'General Overview' },
  { value: 'personality', label: 'Personality' },
  { value: 'relationships', label: 'Relationships' },
  { value: 'career', label: 'Career' },
  { value: 'education', label: 'Education' },
  { value: 'finance', label: 'Finance' },
  { value: 'family', label: 'Family' },
  { value: 'wellbeing', label: 'General Wellbeing' },
  { value: 'planetary_cycles', label: 'Planetary Cycles' },
  { value: 'compatibility', label: 'Compatibility' },
  { value: 'transits', label: 'Transits' },
  { value: 'remedies', label: 'Traditional Remedies' },
];

const SHORT_BODY: Record<string, string> = {
  Sun: 'Su',
  Moon: 'Mo',
  Mercury: 'Me',
  Venus: 'Ve',
  Mars: 'Ma',
  Jupiter: 'Ju',
  Saturn: 'Sa',
  'Rahu (Mean North Node)': 'Ra',
  'Ketu (Mean South Node)': 'Ke',
  'North Node': 'NN',
  'South Node': 'SN',
  'Ascendant (Lagna)': 'Lg',
  Ascendant: 'As',
};

const VedicDiamondChart: React.FC<{ data: VedicChartResult }> = ({ data }) => {
  // Coordinates for the 12 house centroids in a classic North Indian diamond Kundali (320x320)
  const housePos: Record<number, [number, number]> = {
    1: [160, 82],
    2: [86, 46],
    3: [46, 86],
    4: [84, 160],
    5: [46, 234],
    6: [86, 274],
    7: [160, 238],
    8: [234, 274],
    9: [274, 234],
    10: [236, 160],
    11: [274, 86],
    12: [234, 46],
  };

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 320 320" className="h-64 w-64 select-none sm:h-72 sm:w-72" role="img" aria-label="Vedic North Indian Diamond Chart">
        <rect x="8" y="8" width="304" height="304" rx="12" fill="var(--bg-app)" stroke="var(--accent-primary)" strokeWidth="1.5" strokeOpacity="0.5" />
        <line x1="8" y1="8" x2="312" y2="312" stroke="var(--border-subtle)" strokeWidth="1.2" />
        <line x1="312" y1="8" x2="8" y2="312" stroke="var(--border-subtle)" strokeWidth="1.2" />
        <polygon points="160,8 312,160 160,312 8,160" fill="none" stroke="var(--accent-primary)" strokeWidth="1.4" strokeOpacity="0.65" />
        {data.houses.map((h) => {
          const [cx, cy] = housePos[h.house] ?? [160, 160];
          const signNum = ((h.house - 1 + (data.ascendant?.signIndex ?? data.planets[1]?.signIndex ?? 0)) % 12) + 1;
          const labels = h.planets.map((p) => SHORT_BODY[p] ?? p.slice(0, 2)).join(' ');
          return (
            <g key={h.house}>
              <text x={cx} y={cy - 10} textAnchor="middle" fontSize="9.5" fill="var(--text-muted)" fontWeight="600">
                H{h.house} · {signNum}
              </text>
              <text x={cx} y={cy + 6} textAnchor="middle" fontSize="10.5" fill="var(--text-primary)" fontWeight="600">
                {labels || '—'}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
        {data.ascendant
          ? `Lagna: ${data.ascendant.sign} (${data.ascendant.signSanskrit}) ${data.ascendant.degreeInSign.toFixed(1)}°`
          : 'Chandra Lagna reference (add birth time & coordinates for exact Lagna)'}
      </p>
    </div>
  );
};

const WesternZodiacWheel: React.FC<{ data: WesternChartResult }> = ({ data }) => {
  const cx = 160;
  const cy = 160;
  const outerR = 148;
  const signR = 122;
  const planetR = 92;
  const aspectR = 72;
  const signAbbr = ['Ar', 'Ta', 'Ge', 'Ca', 'Le', 'Vi', 'Li', 'Sc', 'Sg', 'Cp', 'Aq', 'Pi'];

  const degToPt = (deg: number, r: number): [number, number] => {
    const rad = ((180 - deg) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };

  const aspectColor = (type: string) => {
    if (type === 'Square' || type === 'Opposition') return '#ef4444';
    if (type === 'Trine' || type === 'Sextile') return '#10b981';
    return '#f59e0b';
  };

  const planetByName = new Map(data.planets.map((p) => [p.body, p]));

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 320 320" className="h-64 w-64 select-none sm:h-72 sm:w-72" role="img" aria-label="Western Tropical Zodiac Wheel">
        <circle cx={cx} cy={cy} r={outerR} fill="var(--bg-app)" stroke="var(--accent-primary)" strokeWidth="1.4" strokeOpacity="0.5" />
        <circle cx={cx} cy={cy} r={signR} fill="none" stroke="var(--border-subtle)" strokeWidth="1.1" />
        <circle cx={cx} cy={cy} r={aspectR} fill="none" stroke="var(--border-subtle)" strokeWidth="0.9" strokeOpacity="0.6" />

        {signAbbr.map((abbr, idx) => {
          const [x1, y1] = degToPt(idx * 30, signR);
          const [x2, y2] = degToPt(idx * 30, outerR);
          const [lx, ly] = degToPt(idx * 30 + 15, (signR + outerR) / 2);
          return (
            <g key={abbr}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--border-subtle)" strokeWidth="0.8" />
              <text x={lx} y={ly + 3.5} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--text-secondary)">
                {abbr}
              </text>
            </g>
          );
        })}

        {data.aspects.slice(0, 12).map((asp, idx) => {
          const pA = planetByName.get(asp.bodyA);
          const pB = planetByName.get(asp.bodyB);
          if (!pA || !pB) return null;
          const [x1, y1] = degToPt(pA.longitude, aspectR);
          const [x2, y2] = degToPt(pB.longitude, aspectR);
          return (
            <line
              key={`${asp.bodyA}-${asp.bodyB}-${idx}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={aspectColor(asp.aspect)}
              strokeWidth="1"
              strokeOpacity="0.5"
            />
          );
        })}

        {data.planets.slice(0, 8).map((p) => {
          const [px, py] = degToPt(p.longitude, planetR);
          return (
            <g key={p.body}>
              <circle cx={px} cy={py} r="10" fill="var(--bg-elevated)" stroke="var(--accent-primary)" strokeWidth="1" strokeOpacity="0.7" />
              <text x={px} y={py + 3.2} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--text-primary)">
                {SHORT_BODY[p.body] ?? p.body.slice(0, 2)}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
        Sun: {data.sunSign} · Moon: {data.moonSign}
        {data.ascendant ? ` · Rising: ${data.ascendant.sign}` : ''}
      </p>
    </div>
  );
};

const ChinesePillarsView: React.FC<{ data: ChineseChartResult }> = ({ data }) => (
  <div className="space-y-4">
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {data.pillars.map((pillar) => (
        <div
          key={pillar.pillar}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-center"
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {pillar.pillar} Pillar
          </div>
          {pillar.tenGod && (
            <div className="mt-0.5 text-[9.5px] font-medium text-[var(--accent-primary)]">
              {pillar.tenGod}
            </div>
          )}
          <div className="mt-1 text-2xl font-bold text-[var(--accent-primary)]">
            {pillar.heavenlyStem}
          </div>
          <div className="text-[11px] font-medium text-[var(--text-primary)]">
            {pillar.heavenlyStemPinyin} · {pillar.polarity} {pillar.stemElement}
          </div>
          <div className="my-2 border-t border-[var(--border-subtle)]" />
          <div className="text-2xl font-bold text-[var(--text-primary)]">
            {pillar.earthlyBranch}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {pillar.earthlyBranchPinyin} · {pillar.branchAnimal}
          </div>
          {pillar.hiddenStems && pillar.hiddenStems.length > 0 && (
            <div className="mt-1.5 border-t border-[var(--border-subtle)]/60 pt-1.5 text-[9.5px] leading-snug text-[var(--text-muted)]">
              {pillar.hiddenStems.join(' · ')}
            </div>
          )}
        </div>
      ))}
    </div>
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
      <div className="mb-2 text-[11px] font-semibold text-[var(--text-primary)]">
        Five Elements (Wu Xing) Balance
      </div>
      <div className="grid grid-cols-5 gap-2 text-center">
        {(Object.entries(data.fiveElementsBalance) as Array<[string, number]>).map(([el, count]) => (
          <div key={el} className="rounded-lg bg-[var(--bg-surface)] px-2 py-1.5">
            <div className="text-[10px] text-[var(--text-muted)]">{el}</div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{count}</div>
          </div>
        ))}
      </div>
      {data.trueSolarTimeNote && (
        <p className="mt-2 text-[10.5px] font-medium text-[var(--accent-primary)]">{data.trueSolarTimeNote}</p>
      )}
      <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">{data.boundaryNote}</p>
    </div>
  </div>
);

const MayanAztecView: React.FC<{ data: MayanAztecChartResult }> = ({ data }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Maya Long Count (GMT {data.correlationConstant})
      </div>
      <div className="mt-1 font-mono text-2xl font-bold text-[var(--accent-primary)]">
        {data.longCount}
      </div>
      <div className="mt-2 text-[12px] text-[var(--text-secondary)]">
        Tzolk’in: <strong className="text-[var(--text-primary)]">{data.tzolkin.number} {data.tzolkin.daySign}</strong>
      </div>
      <div className="mt-1 text-[11px] text-[var(--text-muted)]">{data.tzolkin.meaning}</div>
      <div className="mt-2 text-[12px] text-[var(--text-secondary)]">
        Haab’: <strong className="text-[var(--text-primary)]">{data.haab.formatted}</strong> · Lord of the Night: <strong>{data.lordOfTheNight}</strong>
      </div>
    </div>
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Aztec Tonalpohualli (Sacred 260-Day Count)
      </div>
      <div className="mt-1 text-xl font-bold text-[var(--text-primary)]">
        {data.aztecTonalpohualli.number} {data.aztecTonalpohualli.nahuatlName}
      </div>
      <div className="text-[12px] text-[var(--text-secondary)]">
        Day Sign: {data.aztecTonalpohualli.daySign}
      </div>
      <div className="mt-2 text-[12px] text-[var(--text-secondary)]">
        Trecena: <strong className="text-[var(--text-primary)]">{data.aztecTonalpohualli.trecena}</strong>
      </div>
    </div>
  </div>
);

export const OmniAstroWorkspace: React.FC<OmniAstroWorkspaceProps> = ({
  onReturnHome,
  isGuest = false,
  activeConversationId,
  onRequestSignIn,
  onReportGenerated,
}) => {
  const [regionFilter, setRegionFilter] = useState<AstroRegion | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTraditionId, setSelectedTraditionId] = useState('indian_vedic');
  const [compareTraditionId, setCompareTraditionId] = useState('western_tropical');
  const [activeTab, setActiveTab] = useState<AstroTab>('chart');

  const [birthDate, setBirthDate] = useState('1995-05-15');
  const [birthTime, setBirthTime] = useState('10:30');
  const [birthPlace, setBirthPlace] = useState('');
  const [cityMenuOpen, setCityMenuOpen] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [languageCode, setLanguageCode] = useState('en');
  const [focus, setFocus] = useState<AstroInterpretationFocus>('general');
  const [userQuestion, setUserQuestion] = useState('');
  const citySuggestions = useMemo(() => searchAstroCities(birthPlace, 7), [birthPlace]);
  const handleSelectCity = (city: AstroCityEntry) => {
    setBirthPlace(`${city.name}, ${city.country}`);
    setLatitude(city.latitude.toFixed(4));
    setLongitude(city.longitude.toFixed(4));
    setTimezone(city.timezone);
    setCityMenuOpen(false);
  };
  const [profileLabel, setProfileLabel] = useState('');

  const [profiles, setProfiles] = useState<AstroBirthProfile[]>([]);
  const [calcResult, setCalcResult] = useState<AstroCalculationResponse | null>(null);
  const [calcTrace, setCalcTrace] = useState<AstroRouterTrace | null>(null);
  const [comparison, setComparison] = useState<AstroComparisonResponse | null>(null);
  const [interpretation, setInterpretation] = useState<string>('');
  const [interpretMeta, setInterpretMeta] = useState<{ modelUsed: string; fallbackUsed: boolean } | null>(null);

  const [busyCalc, setBusyCalc] = useState(false);
  const [busyInterpret, setBusyInterpret] = useState(false);
  const [busyCompare, setBusyCompare] = useState(false);
  const [busyReport, setBusyReport] = useState(false);
  const [busyDownload, setBusyDownload] = useState(false);
  const [reportFormat, setReportFormat] = useState<'pdf' | 'docx' | 'md' | 'html' | 'txt'>('pdf');
  const [generatedReport, setGeneratedReport] = useState<{
    id: string;
    title: string;
    fileName: string;
    format: string;
    downloadUrl: string;
    sizeBytes: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const filteredTraditions = useMemo(
    () => searchAstroTraditions(searchQuery, regionFilter),
    [searchQuery, regionFilter]
  );

  const activeTradition = useMemo(
    () => getAstroTradition(selectedTraditionId) ?? ASTRO_TRADITIONS[0],
    [selectedTraditionId]
  );

  const activeLanguage = useMemo(() => getAstroLanguage(languageCode), [languageCode]);

  useEffect(() => {
    if (isGuest) return;
    void fetchAstroProfilesApi()
      .then((list) => setProfiles(list))
      .catch(() => {});
  }, [isGuest]);

  const buildBirthInput = (): AstroBirthInput => ({
    birthDate: birthDate.trim(),
    birthTime: birthTime.trim() || undefined,
    birthPlace: birthPlace.trim() || undefined,
    latitude: latitude.trim() ? Number(latitude) : undefined,
    longitude: longitude.trim() ? Number(longitude) : undefined,
    timezone: timezone.trim() || 'UTC',
    calendarSystem: 'gregorian',
    preferredTradition: selectedTraditionId,
    preferredLanguage: languageCode,
  });

  const handleCalculate = async (tradId = selectedTraditionId) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyCalc(true);
    try {
      const res = await calculateAstroChartApi({
        traditionId: tradId,
        birthInput: buildBirthInput(),
      });
      setCalcResult(res.calculation);
      setCalcTrace(res.trace);
      setActiveTab('chart');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Calculation failed.');
    } finally {
      setBusyCalc(false);
    }
  };

  const handleInterpret = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyInterpret(true);
    setActiveTab('interpret');
    try {
      const res = await interpretAstroChartApi({
        traditionId: selectedTraditionId,
        birthInput: buildBirthInput(),
        languageCode,
        focus,
        userQuestion: userQuestion.trim() || undefined,
      });
      setCalcResult(res.calculation);
      setCalcTrace(res.trace);
      setInterpretation(res.interpretation);
      setInterpretMeta({ modelUsed: res.modelUsed, fallbackUsed: res.fallbackUsed });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Interpretation failed.');
    } finally {
      setBusyInterpret(false);
    }
  };

  const handleCompare = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyCompare(true);
    setActiveTab('compare');
    try {
      const res = await compareAstroChartsApi({
        traditionAId: selectedTraditionId,
        traditionBId: compareTraditionId,
        birthInput: buildBirthInput(),
      });
      setComparison(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setBusyCompare(false);
    }
  };

  const handleSaveProfile = async () => {
    if (isGuest) {
      setErrorMsg('Sign in to save private astrology profiles.');
      return;
    }
    const label = profileLabel.trim() || 'My Profile';
    setErrorMsg(null);
    try {
      const saved = await saveAstroProfileApi({
        id: `ap_${Date.now()}`,
        label,
        birthDate: birthDate.trim(),
        birthTime: birthTime.trim() || undefined,
        birthPlace: birthPlace.trim() || undefined,
        latitude: latitude.trim() ? Number(latitude) : undefined,
        longitude: longitude.trim() ? Number(longitude) : undefined,
        timezone: timezone.trim() || 'UTC',
        calendarSystem: 'gregorian',
        preferredTradition: selectedTraditionId,
        preferredLanguage: languageCode,
      });
      setProfiles((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setProfileLabel('');
      setStatusMsg(`Saved private profile "${saved.label}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save profile.');
    }
  };

  const handleLoadProfile = (p: AstroBirthProfile) => {
    setBirthDate(p.birthDate || '');
    setBirthTime(p.birthTime || '');
    setBirthPlace(p.birthPlace || '');
    setLatitude(typeof p.latitude === 'number' ? String(p.latitude) : '');
    setLongitude(typeof p.longitude === 'number' ? String(p.longitude) : '');
    setTimezone(p.timezone || 'UTC');
    if (p.preferredTradition) setSelectedTraditionId(p.preferredTradition);
    if (p.preferredLanguage) setLanguageCode(p.preferredLanguage);
    setStatusMsg(`Loaded profile "${p.label}".`);
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      await deleteAstroProfileApi(id);
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      setStatusMsg('Deleted saved profile.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete profile.');
    }
  };

  const buildReportMarkdown = (): string => {
    const lines: string[] = [
      `# ${activeTradition.name} — OMNI ASTRO Report`,
      '',
      `- **Region:** ${ASTRO_REGION_LABELS[activeTradition.region]}`,
      `- **Support Level:** ${activeTradition.supportLevel === 'calculated' ? 'Calculated Engine' : 'Knowledge-Based Reference Only'}`,
      `- **Language:** ${activeLanguage.name} (${activeLanguage.nativeName})`,
      `- **Geography & Period:** ${activeTradition.geography} · ${activeTradition.historicalPeriod}`,
      `- **Methodology:** ${activeTradition.methodology}`,
    ];

    if (birthDate.trim()) {
      lines.push(`- **Input Date:** ${birthDate.trim()}${birthTime.trim() ? ` · ${birthTime.trim()}` : ''} (${timezone.trim() || 'UTC'})`);
    }

    if (calcResult) {
      lines.push('', '## Calculation Results');
      const calc = calcResult.calculation;
      if (calc.kind === 'vedic') {
        lines.push(
          `- **Ayanamsha:** ${calc.ayanamshaDegrees.toFixed(4)}° (${calc.ayanamshaSystem})`,
          `- **Moon Nakshatra:** ${calc.moonNakshatra.name} (Pada ${calc.moonNakshatra.pada}, Balance ${calc.moonNakshatra.balanceYears} yrs)`,
          `- **Panchanga:** ${calc.panchanga.paksha} ${calc.panchanga.tithi} · ${calc.panchanga.yoga} · ${calc.panchanga.karana}`,
          calc.ascendant
            ? `- **Ascendant (Lagna):** ${calc.ascendant.sign} (${calc.ascendant.signSanskrit}) ${calc.ascendant.dms ?? `${calc.ascendant.degreeInSign.toFixed(2)}°`}`
            : '- **Ascendant (Lagna):** Chandra Lagna reference (pick a city or add latitude & longitude for exact Lagna)',
          '',
          '| Graha | Rashi | Degree (DMS) | D9 Navamsa | Nakshatra | Sub-Lord | H | Status |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          ...calc.planets.map((p) => {
            const flags = [p.retrograde ? 'R' : '', p.combust ? 'Combust' : '', p.vargottama ? 'Vargottama' : '', p.dignity ?? ''].filter(Boolean).join(', ');
            return `| ${p.body} | ${p.sign} (${p.signSanskrit}) | ${p.dms ?? `${p.degreeInSign.toFixed(2)}°`} | ${p.navamsaSign ?? '—'} | ${p.nakshatra} P${p.pada} | ${p.subLord} | ${p.house ?? '—'} | ${flags || '—'} |`;
          }),
          '',
          '### Vimshottari Mahadasha',
          ...calc.vimshottariDasha.map(
            (d) => `- **${d.lord}:** ${d.startDate.slice(0, 4)}–${d.endDate.slice(0, 4)}${d.isCurrent ? ' (Current)' : ''}`
          )
        );
        if (calc.currentAntardashas && calc.currentAntardashas.length > 0) {
          lines.push(
            '',
            '### Active Mahadasha Antardashas (Bhuktis)',
            ...calc.currentAntardashas.map(
              (a) => `- **${a.mahadashaLord} / ${a.antardashaLord}:** ${a.startDate} → ${a.endDate}${a.isCurrent ? ' (Current)' : ''}`
            )
          );
        }
        if (calc.currentTransits && calc.currentTransits.length > 0) {
          lines.push(
            '',
            '### Current Gochar Transits',
            '| Planet | Sign | DMS | House from Moon | House from Lagna |',
            '| --- | --- | --- | --- | --- |',
            ...calc.currentTransits.map(
              (t) => `| ${t.body}${t.retrograde ? ' (R)' : ''} | ${t.sign} | ${t.dms} | H${t.houseFromMoon ?? '—'} | ${t.houseFromLagna ? `H${t.houseFromLagna}` : '—'} |`
            )
          );
        }
      } else if (calc.kind === 'western') {
        lines.push(
          `- **Sun Sign:** ${calc.sunSign}`,
          `- **Moon Sign:** ${calc.moonSign}`,
          calc.ascendant ? `- **Rising (Ascendant):** ${calc.ascendant.sign} ${calc.ascendant.dms ?? ''}` : '- **Rising:** Not calculated (coordinates required)',
          calc.partOfFortune ? `- **Part of Fortune:** ${calc.partOfFortune.sign} ${calc.partOfFortune.dms} (House ${calc.partOfFortune.house ?? '—'})` : '',
          '',
          '| Body | Sign | Degree (DMS) | Dignity | House |',
          '| --- | --- | --- | --- | --- |',
          ...calc.planets.map(
            (p) =>
              `| ${p.body}${p.retrograde ? ' (R)' : ''} | ${p.sign} | ${p.dms ?? `${p.degreeInSign.toFixed(2)}°`} | ${p.dignity ?? '—'} | ${p.house ?? '—'} |`
          )
        );
        if (calc.aspects.length > 0) {
          lines.push(
            '',
            '### Major Ptolemaic Aspects',
            ...calc.aspects.slice(0, 15).map((a) => `- ${a.bodyA} **${a.aspect}** ${a.bodyB} (orb ${a.orb}°${a.applying != null ? `, ${a.applying ? 'applying' : 'separating'}` : ''})`)
          );
        }
        if (calc.currentTransits && calc.currentTransits.length > 0) {
          const hits = calc.currentTransits.filter((t) => t.natalAspect);
          if (hits.length > 0) {
            lines.push(
              '',
              '### Active Transit-to-Natal Aspects',
              ...hits.map((t) => `- Transiting **${t.body}** (${t.sign} ${t.dms}): ${t.natalAspect}`)
            );
          }
        }
      } else if (calc.kind === 'chinese') {
        lines.push(
          '',
          '| Pillar | Heavenly Stem | Earthly Branch | Animal | Ten God | Hidden Stems |',
          '| --- | --- | --- | --- | --- | --- |',
          ...calc.pillars.map(
            (p) =>
              `| ${p.pillar} | ${p.heavenlyStem} (${p.heavenlyStemPinyin}) | ${p.earthlyBranch} (${p.earthlyBranchPinyin}) | ${p.branchAnimal} | ${p.tenGod ?? '—'} | ${(p.hiddenStems ?? []).join(', ') || '—'} |`
          ),
          '',
          calc.trueSolarTimeNote ? `- **Solar Time:** ${calc.trueSolarTimeNote}` : '',
          `- **Boundary Note:** ${calc.boundaryNote}`
        );
      } else if (calc.kind === 'mayan_aztec') {
        lines.push(
          `- **Maya Long Count (GMT ${calc.correlationConstant}):** ${calc.longCount}`,
          `- **Tzolk’in:** ${calc.tzolkin.number} ${calc.tzolkin.daySign} — ${calc.tzolkin.meaning}`,
          `- **Haab’:** ${calc.haab.formatted}`,
          `- **Lord of the Night:** ${calc.lordOfTheNight}`,
          `- **Aztec Tonalpohualli:** ${calc.aztecTonalpohualli.number} ${calc.aztecTonalpohualli.nahuatlName} (${calc.aztecTonalpohualli.daySign})`,
          `- **Trecena:** ${calc.aztecTonalpohualli.trecena}`
        );
      } else if (calc.kind === 'knowledge_only') {
        lines.push(`- **Knowledge-Based Reference Only:** ${calc.note}`, `- **Historical Context:** ${calc.historicalContext}`);
      }
      if (calcResult.accuracyNote) {
        lines.push('', `*${calcResult.accuracyNote}*`);
      }
    } else {
      lines.push(
        '',
        '## Methodology & Reference Sources',
        activeTradition.methodology,
        '',
        '### Limitations',
        ...activeTradition.limitations.map((lim) => `- ${lim}`),
        '',
        `Sources: ${activeTradition.sources.join('; ')}`
      );
    }

    if (interpretation) {
      lines.push('', '## Interpretation', interpretation);
    }

    if (comparison) {
      lines.push(
        '',
        `## Cross-Tradition Comparison (${comparison.traditionA.tradition.name} vs ${comparison.traditionB.tradition.name})`,
        `> ${comparison.equivalenceWarning}`,
        '',
        '| Dimension | ' + comparison.traditionA.tradition.name + ' | ' + comparison.traditionB.tradition.name + ' |',
        '| --- | --- | --- |',
        ...comparison.keyContrasts.map((r) => `| ${r.dimension} | ${r.systemA} | ${r.systemB} |`),
        '',
        ...comparison.methodologicalDifferences.map((d) => `- ${d}`)
      );
    }

    lines.push('', '## Responsible-Use Notice', ASTRO_RESPONSIBLE_USE_NOTICE);
    return lines.join('\n');
  };

  const handleDownloadReport = async (doc: {
    id: string;
    title: string;
    fileName: string;
    format: string;
    downloadUrl: string;
    sizeBytes: number;
  }) => {
    setErrorMsg(null);
    setBusyDownload(true);
    try {
      await downloadUniversalDocumentFile(doc);
      setStatusMsg(`Downloaded ${doc.fileName} (${Math.max(1, Math.round(doc.sizeBytes / 1024))} KB).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Could not download ${doc.fileName}.`);
    } finally {
      setBusyDownload(false);
    }
  };

  const handleGenerateReport = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyReport(true);
    const idempotencyKey = generatePersistenceKey('astro_report');
    try {
      const res = await generateAstroReportApi({
        title: `OMNI ASTRO — ${activeTradition.name}`,
        format: reportFormat,
        markdownContent: buildReportMarkdown(),
        conversationId: isGuest ? undefined : activeConversationId,
        idempotencyKey,
      });
      setGeneratedReport(res.document);
      if (!isGuest) {
        void assetPersistenceEngine.registerGeneratedAsset({
          kind: 'document',
          assetId: res.document.id,
          title: res.document.title,
          fileName: res.document.fileName,
          format: res.document.format,
          sourceStudio: 'document_studio',
          conversationId: res.document.conversationId ?? activeConversationId,
          idempotencyKey: res.document.idempotencyKey || idempotencyKey,
          recoveryPayload: {
            format: res.document.format,
            category: res.document.category,
            sourcePrompt: res.document.sourcePrompt,
          },
        });
      }
      onReportGenerated?.(res.document);
      await downloadUniversalDocumentFile(res.document);
      setStatusMsg(
        `Exported & downloaded ${res.document.fileName} (${Math.max(1, Math.round(res.document.sizeBytes / 1024))} KB).${
          isGuest ? '' : ' Saved to My Creations and Chat Assets.'
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Report export failed.');
    } finally {
      setBusyReport(false);
    }
  };

  return (
    <div
      data-testid="omni-astro-workspace"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]"
    >
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onReturnHome}
            data-testid="astro-return-home-btn"
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Home</span>
          </button>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-primary)]">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-[13.5px] font-bold tracking-[0.04em] text-[var(--text-primary)]">
                OMNI ASTRO
              </h1>
              <p className="text-[10.5px] text-[var(--text-muted)]">
                Universal Global Astrology Intelligence Engine
              </p>
            </div>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 sm:flex-initial">
            <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <select
              value={languageCode}
              onChange={(e) => setLanguageCode(e.target.value)}
              aria-label="Interpretation language"
              className="min-w-0 flex-1 truncate bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none sm:max-w-[185px]"
            >
              {ASTRO_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[var(--bg-surface)]">
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <select
              value={reportFormat}
              onChange={(e) => setReportFormat(e.target.value as 'pdf' | 'docx' | 'md' | 'html' | 'txt')}
              aria-label="Report export format"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
            >
              <option value="pdf">PDF</option>
              <option value="docx">DOCX</option>
              <option value="md">Markdown</option>
              <option value="html">HTML</option>
              <option value="txt">TXT</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateReport}
              disabled={busyReport}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
            >
              {busyReport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              <span>Export Report</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Split Layout */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[310px_1fr] lg:overflow-hidden">
        {/* Left Catalog & Adaptive Form Rail */}
        <aside className="flex shrink-0 flex-col border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          {/* Search & Region Selector */}
          <div className="shrink-0 space-y-2 border-b border-[var(--border-subtle)] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search global traditions..."
                data-testid="astro-catalog-search"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] py-1.5 pl-8 pr-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value as AstroRegion | 'all')}
              aria-label="Filter by region"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] focus:outline-none"
            >
              <option value="all">All 5 Global Regions ({ASTRO_TRADITIONS.length})</option>
              {(Object.entries(ASTRO_REGION_LABELS) as Array<[AstroRegion, string]>).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* Searchable Tradition List */}
          <div
            data-testid="astro-tradition-list"
            className="h-60 min-h-[216px] shrink-0 space-y-1 overflow-y-auto overscroll-contain border-b border-[var(--border-subtle)] p-2 sm:h-64 lg:h-[224px] lg:min-h-[200px] lg:max-h-[38vh] xl:h-[260px]"
          >
            {filteredTraditions.length === 0 ? (
              <p className="px-2.5 py-6 text-center text-[11.5px] text-[var(--text-muted)]">
                No matching traditions found.
              </p>
            ) : (
              filteredTraditions.map((trad) => {
                const selected = trad.id === selectedTraditionId;
                return (
                  <button
                    key={trad.id}
                    type="button"
                    onClick={() => {
                      setSelectedTraditionId(trad.id);
                      setErrorMsg(null);
                    }}
                    className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition sm:min-h-[34px] sm:py-1.5 ${
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] ring-1 ring-[var(--accent-primary)]/40'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words text-[12px] font-medium leading-snug sm:truncate sm:text-[11.5px]">
                      {trad.name}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                        trad.supportLevel === 'calculated'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {trad.supportLevel === 'calculated' ? 'Calc' : 'Knowledge'}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Adaptive Birth Input Form */}
          <div className="space-y-2.5 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Adaptive Inputs
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">
                {activeTradition.supportLevel === 'calculated' ? 'Independent Engine' : 'Reference Only'}
              </span>
            </div>

            {activeTradition.requirements.requiresBirthDate && (
              <div>
                <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">Date of Birth</label>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            )}

            {(activeTradition.requirements.requiresBirthTime || activeTradition.requirements.optionalBirthTime) && (
              <div>
                <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">
                  Birth Time {activeTradition.requirements.requiresBirthTime ? '(required)' : '(optional for Ascendant / Hour Pillar)'}
                </label>
                <input
                  type="time"
                  value={birthTime}
                  onChange={(e) => setBirthTime(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
            )}

            {(activeTradition.requirements.requiresBirthPlace || activeTradition.requirements.optionalBirthPlace) && (
              <>
                <div className="relative">
                  <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">
                    Birthplace City (auto-fills lat/lon & timezone)
                  </label>
                  <input
                    type="text"
                    value={birthPlace}
                    data-testid="astro-city-search"
                    onFocus={() => setCityMenuOpen(true)}
                    onBlur={() => setTimeout(() => setCityMenuOpen(false), 160)}
                    onChange={(e) => {
                      setBirthPlace(e.target.value);
                      setCityMenuOpen(true);
                    }}
                    placeholder="e.g. Hyderabad, Mumbai, New York, London"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  {cityMenuOpen && citySuggestions.length > 0 && (
                    <div
                      data-testid="astro-city-suggestions"
                      className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg"
                    >
                      {citySuggestions.map((city) => (
                        <button
                          key={`${city.name}-${city.country}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectCity(city);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11.5px] text-[var(--text-primary)] transition hover:bg-[var(--accent-soft)]"
                        >
                          <span className="truncate font-medium">
                            {city.name}, {city.country}
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] text-[var(--text-muted)]">
                            {city.latitude.toFixed(2)}, {city.longitude.toFixed(2)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">Timezone (IANA)</label>
                  <input
                    type="text"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    placeholder="e.g. Asia/Kolkata, America/New_York"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      placeholder="17.3850"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      placeholder="78.4867"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCalculate()}
                disabled={busyCalc}
                data-testid="astro-calculate-btn"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-[12px] font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
              >
                {busyCalc ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Compass className="h-3.5 w-3.5" />}
                <span>{activeTradition.supportLevel === 'calculated' ? 'Calculate' : 'Inspect'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleInterpret()}
                disabled={busyInterpret}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
              >
                {busyInterpret ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>Interpret</span>
              </button>
            </div>

            {/* Private Saved Profiles */}
            {isGuest ? (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <UserCheck className="h-3 w-3" />
                  <span>Saved Profiles</span>
                </div>
                <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                  Guest access includes full calculations, interpretations, and comparisons. Sign in to save private birth profiles.
                </p>
                {onRequestSignIn && (
                  <button
                    type="button"
                    data-testid="astro-guest-signin-btn"
                    onClick={onRequestSignIn}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-primary)] transition hover:border-[var(--accent-primary)]"
                  >
                    Sign In to Save Profiles
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <UserCheck className="h-3 w-3" />
                  <span>Saved Profiles ({profiles.length})</span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={profileLabel}
                    onChange={(e) => setProfileLabel(e.target.value)}
                    placeholder="Profile label"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveProfile()}
                    className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                  >
                    <Save className="h-3 w-3" />
                    <span>Save</span>
                  </button>
                </div>
                {profiles.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-1 rounded-lg bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadProfile(p)}
                      className="min-w-0 flex-1 truncate text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                    >
                      {p.label} · {p.birthDate}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProfile(p.id)}
                      aria-label={`Delete profile ${p.label}`}
                      className="p-0.5 text-[var(--text-muted)] hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Content Area */}
        <main className="flex shrink-0 flex-col p-3.5 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {/* Active Tradition Banner */}
          <div className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {activeTradition.name}
                  </h2>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      activeTradition.supportLevel === 'calculated'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {activeTradition.supportLevel === 'calculated' ? 'Calculated Engine' : 'Knowledge-Based Only'}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{activeTradition.summary}</p>
              </div>
              <span className="text-[10.5px] text-[var(--text-muted)]">
                {activeTradition.geography} · {activeTradition.historicalPeriod}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {activeTradition.terminology.slice(0, 8).map((term) => (
                <span
                  key={term}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
                >
                  {term}
                </span>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-700 dark:text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {statusMsg && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-800 dark:text-emerald-400">
              <span>{statusMsg}</span>
              {generatedReport && (
                <button
                  type="button"
                  data-testid="astro-download-again-btn"
                  disabled={busyDownload}
                  onClick={() => void handleDownloadReport(generatedReport)}
                  className="flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold underline transition hover:opacity-80 disabled:opacity-50"
                >
                  {busyDownload ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>Download {generatedReport.fileName}</span>
                </button>
              )}
            </div>
          )}

          {/* Navigation Tabs */}
          <div className="mb-4 flex flex-wrap gap-1 border-b border-[var(--border-subtle)] pb-2">
            {(
              [
                { id: 'chart', label: 'Chart & Calculation', icon: Compass },
                { id: 'interpret', label: 'Interpretation', icon: Sparkles },
                { id: 'compare', label: 'Cross-Tradition Compare', icon: GitCompare },
                { id: 'knowledge', label: 'Knowledge & Sources', icon: BookOpen },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition ${
                  activeTab === id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Tab Content */}
          {activeTab === 'chart' && (
            <div className="space-y-4">
              {!calcResult ? (
                <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
                  <Compass className="mx-auto h-8 w-8 text-[var(--accent-primary)] opacity-70" />
                  <p className="mt-2 text-[13px] font-medium text-[var(--text-primary)]">
                    Select any global tradition and click Calculate
                  </p>
                  <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                    Each engine runs independently using its own coordinate system, calendar rules, and terminology.
                  </p>
                </div>
              ) : (
                <>
                  {calcResult.warnings.length > 0 && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px] font-medium text-amber-800 dark:text-amber-300">
                      {calcResult.warnings.join(' ')}
                    </div>
                  )}

                  {calcResult.calculation.kind === 'vedic' && (
                    <div className="grid gap-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 2xl:grid-cols-[290px_1fr]">
                      <VedicDiamondChart data={calcResult.calculation} />
                      <div className="space-y-3 overflow-x-auto">
                        <div className="grid grid-cols-2 gap-2 text-[11.5px] sm:grid-cols-4">
                          <div className="rounded-lg bg-[var(--bg-app)] p-2">
                            <div className="text-[10px] text-[var(--text-muted)]">Ayanamsha</div>
                            <div className="font-semibold">{calcResult.calculation.ayanamshaDegrees.toFixed(2)}° ({calcResult.calculation.ayanamshaSystem})</div>
                          </div>
                          <div className="rounded-lg bg-[var(--bg-app)] p-2">
                            <div className="text-[10px] text-[var(--text-muted)]">Moon Nakshatra</div>
                            <div className="font-semibold">{calcResult.calculation.moonNakshatra.name} P{calcResult.calculation.moonNakshatra.pada}</div>
                          </div>
                          <div className="rounded-lg bg-[var(--bg-app)] p-2">
                            <div className="text-[10px] text-[var(--text-muted)]">Tithi</div>
                            <div className="font-semibold">{calcResult.calculation.panchanga.paksha} {calcResult.calculation.panchanga.tithi}</div>
                          </div>
                          <div className="rounded-lg bg-[var(--bg-app)] p-2">
                            <div className="text-[10px] text-[var(--text-muted)]">Yoga / Karana</div>
                            <div className="font-semibold">{calcResult.calculation.panchanga.yoga} · {calcResult.calculation.panchanga.karana}</div>
                          </div>
                        </div>
                        <table className="w-full text-left text-[11.5px]">
                          <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                            <tr>
                              <th className="py-1.5 pr-2">Graha</th>
                              <th className="py-1.5 pr-2">Rashi</th>
                              <th className="py-1.5 pr-2">Deg (DMS)</th>
                              <th className="py-1.5 pr-2">D9 Navamsa</th>
                              <th className="py-1.5 pr-2">Nakshatra</th>
                              <th className="py-1.5 pr-2">Sub-Lord</th>
                              <th className="py-1.5">H</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]/50">
                            {calcResult.calculation.planets.map((p) => (
                              <tr key={p.body}>
                                <td className="py-1.5 pr-2 font-medium">
                                  <span>{p.body}{p.retrograde ? ' (R)' : ''}</span>
                                  {(p.dignity || p.vargottama || p.combust) && (
                                    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
                                      {p.dignity && (
                                        <span className="rounded bg-emerald-500/15 px-1 py-0.2 text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                                          {p.dignity}
                                        </span>
                                      )}
                                      {p.vargottama && (
                                        <span className="rounded bg-indigo-500/15 px-1 py-0.2 text-[9px] font-semibold text-indigo-700 dark:text-indigo-400">
                                          Varg.
                                        </span>
                                      )}
                                      {p.combust && (
                                        <span className="rounded bg-amber-500/15 px-1 py-0.2 text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                                          Comb.
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 pr-2">{p.sign} ({p.signSanskrit})</td>
                                <td className="py-1.5 pr-2 font-mono text-[11px]">{p.dms ?? `${p.degreeInSign.toFixed(2)}°`}</td>
                                <td className="py-1.5 pr-2 text-[11px] text-[var(--text-secondary)]">{p.navamsaSign ?? '—'}</td>
                                <td className="py-1.5 pr-2">{p.nakshatra} P{p.pada}</td>
                                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">{p.subLord}</td>
                                <td className="py-1.5">{p.house ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div>
                          <div className="mb-1.5 text-[11px] font-semibold">Vimshottari Mahadasha</div>
                          <div className="flex flex-wrap gap-1.5">
                            {calcResult.calculation.vimshottariDasha.map((d) => (
                              <div
                                key={`${d.lord}-${d.startDate}`}
                                className={`rounded-lg border px-2 py-1 text-[10.5px] ${
                                  d.isCurrent
                                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)]'
                                }`}
                              >
                                <strong>{d.lord}</strong> {d.startDate.slice(0, 4)}–{d.endDate.slice(0, 4)}
                              </div>
                            ))}
                          </div>
                        </div>
                        {calcResult.calculation.currentAntardashas && calcResult.calculation.currentAntardashas.length > 0 && (
                          <div>
                            <div className="mb-1.5 text-[11px] font-semibold">
                              Active Antardashas ({calcResult.calculation.currentAntardashas[0].mahadashaLord} Mahadasha)
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {calcResult.calculation.currentAntardashas.map((a) => (
                                <div
                                  key={`${a.mahadashaLord}-${a.antardashaLord}`}
                                  className={`rounded-lg border px-2 py-1 text-[10px] ${
                                    a.isCurrent
                                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]'
                                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {a.mahadashaLord}/{a.antardashaLord}: {a.startDate.slice(0, 7)}–{a.endDate.slice(0, 7)}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {calcResult.calculation.currentTransits && calcResult.calculation.currentTransits.length > 0 && (
                          <div>
                            <div className="mb-1.5 text-[11px] font-semibold">Live Gochar Transits</div>
                            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                              {calcResult.calculation.currentTransits.map((t) => (
                                <div
                                  key={`vt-${t.body}`}
                                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[10.5px]"
                                >
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    {t.body}{t.retrograde ? ' (R)' : ''}
                                  </span>{' '}
                                  <span className="text-[var(--text-secondary)]">{t.sign}</span>
                                  <div className="font-mono text-[9.5px] text-[var(--text-muted)]">
                                    {t.dms} · H{t.houseFromMoon ?? '—'} Moon{t.houseFromLagna ? ` · H${t.houseFromLagna} Lagna` : ''}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {calcResult.calculation.jaiminiKarakas && (
                          <div>
                            <div className="mb-1.5 text-[11px] font-semibold">Jaimini Chara Karakas</div>
                            <div className="flex flex-wrap gap-1.5">
                              {calcResult.calculation.jaiminiKarakas.map((k) => (
                                <span key={k.karaka} className="rounded bg-[var(--bg-app)] px-2 py-1 text-[10.5px]">
                                  <strong>{k.karaka}</strong>: {k.body} ({k.degreeInSign.toFixed(2)}°)
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {calcResult.calculation.kind === 'western' && (
                    <div className="grid gap-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 2xl:grid-cols-[290px_1fr]">
                      <WesternZodiacWheel data={calcResult.calculation} />
                      <div className="space-y-3 overflow-x-auto">
                        <div className="grid grid-cols-2 gap-2 text-[11.5px] sm:grid-cols-4">
                          {(Object.entries(calcResult.calculation.elements) as Array<[string, number]>).map(([el, n]) => (
                            <div key={el} className="rounded-lg bg-[var(--bg-app)] p-2 text-center">
                              <div className="text-[10px] text-[var(--text-muted)]">{el}</div>
                              <div className="font-bold">{n}</div>
                            </div>
                          ))}
                        </div>
                        {calcResult.calculation.partOfFortune && (
                          <div className="rounded-lg bg-[var(--bg-app)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                            <strong className="text-[var(--text-primary)]">Part of Fortune:</strong>{' '}
                            {calcResult.calculation.partOfFortune.sign}{' '}
                            <span className="font-mono">{calcResult.calculation.partOfFortune.dms}</span>
                            {calcResult.calculation.partOfFortune.house ? ` · House ${calcResult.calculation.partOfFortune.house}` : ''}
                          </div>
                        )}
                        <table className="w-full text-left text-[11.5px]">
                          <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                            <tr>
                              <th className="py-1.5 pr-2">Body</th>
                              <th className="py-1.5 pr-2">Sign</th>
                              <th className="py-1.5 pr-2">Degree (DMS)</th>
                              <th className="py-1.5 pr-2">Dignity</th>
                              <th className="py-1.5">House</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]/50">
                            {calcResult.calculation.planets.map((p) => (
                              <tr key={p.body}>
                                <td className="py-1.5 pr-2 font-medium">{p.body}{p.retrograde ? ' (R)' : ''}</td>
                                <td className="py-1.5 pr-2">{p.sign}</td>
                                <td className="py-1.5 pr-2 font-mono text-[11px]">{p.dms ?? `${p.degreeInSign.toFixed(2)}°`}</td>
                                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">{p.dignity ?? '—'}</td>
                                <td className="py-1.5">{p.house ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {calcResult.calculation.aspects.length > 0 && (
                          <div>
                            <div className="mb-1.5 text-[11px] font-semibold">Major Ptolemaic Aspects</div>
                            <div className="flex flex-wrap gap-1.5">
                              {calcResult.calculation.aspects.slice(0, 14).map((asp, i) => (
                                <span key={i} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-0.5 text-[10.5px]">
                                  {asp.bodyA} <strong>{asp.aspect}</strong> {asp.bodyB} ({asp.orb}°{asp.applying != null ? ` · ${asp.applying ? 'app' : 'sep'}` : ''})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {calcResult.calculation.currentTransits && calcResult.calculation.currentTransits.some((t) => t.natalAspect) && (
                          <div>
                            <div className="mb-1.5 text-[11px] font-semibold">Active Transit-to-Natal Hits</div>
                            <div className="flex flex-wrap gap-1.5">
                              {calcResult.calculation.currentTransits
                                .filter((t) => t.natalAspect)
                                .map((t) => (
                                  <span
                                    key={`wt-${t.body}`}
                                    className="rounded border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px]"
                                  >
                                    <strong>T.{t.body}</strong> ({t.sign}) {t.natalAspect}
                                  </span>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {calcResult.calculation.kind === 'chinese' && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                      <ChinesePillarsView data={calcResult.calculation} />
                    </div>
                  )}

                  {calcResult.calculation.kind === 'mayan_aztec' && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                      <MayanAztecView data={calcResult.calculation} />
                    </div>
                  )}

                  {calcResult.calculation.kind === 'knowledge_only' && (
                    <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-[12.5px]">
                      <div className="font-semibold text-amber-800 dark:text-amber-400">Knowledge-Based Reference Only</div>
                      <p className="text-[var(--text-secondary)]">{calcResult.calculation.note}</p>
                      <p className="text-[11.5px] text-[var(--text-muted)]">{calcResult.calculation.historicalContext}</p>
                    </div>
                  )}

                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    {calcResult.accuracyNote}
                    {calcTrace ? ` · Router: ${calcTrace.engineInvoked} engine (${calcTrace.knowledgeEntriesRetrieved} sources)` : ''}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'interpret' && (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={focus}
                  onChange={(e) => setFocus(e.target.value as AstroInterpretationFocus)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)]"
                >
                  {FOCUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Focus: {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={userQuestion}
                  onChange={(e) => setUserQuestion(e.target.value)}
                  placeholder="Optional question in this tradition..."
                  className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleInterpret()}
                  disabled={busyInterpret}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {busyInterpret ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>Generate in {activeLanguage.nativeName}</span>
                </button>
              </div>
              {interpretation ? (
                <div dir={activeLanguage.rtl ? 'rtl' : 'ltr'} className="prose prose-sm max-w-none pt-2 text-[var(--text-primary)]">
                  <MarkdownRenderer content={interpretation} />
                  {interpretMeta && (
                    <p className="mt-3 text-[10px] text-[var(--text-muted)]">
                      Engine: {interpretMeta.modelUsed}{interpretMeta.fallbackUsed ? ' (resilient fallback)' : ''} · Language: {activeLanguage.name}
                    </p>
                  )}
                </div>
              ) : (
                <p className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                  Click Generate to synthesize a culturally respectful interpretation in {activeLanguage.name} ({activeLanguage.nativeName}).
                </p>
              )}
            </div>
          )}

          {activeTab === 'compare' && (
            <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Compare <strong>{activeTradition.name}</strong> with:
                </span>
                <select
                  value={compareTraditionId}
                  onChange={(e) => setCompareTraditionId(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)]"
                >
                  {ASTRO_TRADITIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleCompare()}
                  disabled={busyCompare}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {busyCompare ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitCompare className="h-3.5 w-3.5" />}
                  <span>Compare Separately</span>
                </button>
              </div>
              {comparison && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px] font-medium text-amber-800 dark:text-amber-300">
                    {comparison.equivalenceWarning}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11.5px]">
                      <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 pr-3">Dimension</th>
                          <th className="py-2 pr-3">{comparison.traditionA.tradition.name}</th>
                          <th className="py-2">{comparison.traditionB.tradition.name}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]/50">
                        {comparison.keyContrasts.map((row) => (
                          <tr key={row.dimension}>
                            <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{row.dimension}</td>
                            <td className="py-2 pr-3 text-[var(--text-secondary)]">{row.systemA}</td>
                            <td className="py-2 text-[var(--text-secondary)]">{row.systemB}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-[11.5px] text-[var(--text-secondary)]">
                    {comparison.methodologicalDifferences.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {activeTab === 'knowledge' && (
            <div className="space-y-3">
              {(calcResult?.knowledge ?? []).length === 0 ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-[12px] text-[var(--text-secondary)]">
                  <p className="font-semibold text-[var(--text-primary)]">{activeTradition.name} — Methodology & Limitations</p>
                  <p className="mt-1">{activeTradition.methodology}</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {activeTradition.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[11px] text-[var(--text-muted)]">
                    Sources: {activeTradition.sources.join('; ')}
                  </p>
                </div>
              ) : (
                calcResult!.knowledge.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{entry.title}</h3>
                      <span className="rounded bg-[var(--bg-app)] px-2 py-0.5 text-[10px] font-medium uppercase text-[var(--text-muted)]">
                        {entry.evidenceClass.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      {entry.content}
                    </p>
                    <p className="mt-2 text-[10.5px] text-[var(--text-muted)]">
                      Source: {entry.provenance} · Period: {entry.historicalPeriod}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Responsible-Use Footer */}
          <footer className="mt-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-3.5 py-2.5 text-[10.5px] leading-relaxed text-[var(--text-muted)]">
            {ASTRO_RESPONSIBLE_USE_NOTICE}
          </footer>
        </main>
      </div>
    </div>
  );
};
