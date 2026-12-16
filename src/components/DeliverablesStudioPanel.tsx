import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  DeliverableOutputFormat,
  DeliverableTemplateSpec,
  DeliverableTypeId,
  GeneratedDeliverableRecord,
} from '../lib/deliverables';
import type { KnowledgePlatform } from '../lib/ragEngine';
import type { EnterpriseRole } from '../lib/securityGuard';
import {
  deleteDeliverableApi,
  downloadDeliverableFileApi,
  fetchDeliverablesApi,
  generateDeliverableApi,
} from '../lib/phase2Client';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DeliverablesStudioPanelProps {
  userRole: EnterpriseRole;
}

const PLATFORMS: Array<{ value: KnowledgePlatform; label: string }> = [
  { value: 'workday', label: 'Workday' },
  { value: 'sap', label: 'SAP' },
  { value: 'oracle', label: 'Oracle Fusion' },
  { value: 'dynamics365', label: 'Dynamics 365' },
  { value: 'salesforce', label: 'Salesforce' },
  { value: 'servicenow', label: 'ServiceNow' },
  { value: 'other_erp', label: 'Other ERP' },
  { value: 'integration', label: 'Enterprise Integration' },
  { value: 'ai_automation', label: 'AI & Automation' },
  { value: 'general', label: 'Cross-Platform / General' },
];

function formatIcon(fmt: DeliverableOutputFormat) {
  if (fmt === 'xlsx') return <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />;
  if (fmt === 'pptx') return <Presentation className="h-3.5 w-3.5 text-amber-700" />;
  return <FileText className="h-3.5 w-3.5 text-[#1d4ed8]" />;
}

export function DeliverablesStudioPanel({ userRole }: DeliverablesStudioPanelProps) {
  const canGenerate = userRole !== 'viewer';
  const canDelete = userRole === 'admin';

  const [templates, setTemplates] = useState<DeliverableTemplateSpec[]>([]);
  const [deliverables, setDeliverables] = useState<GeneratedDeliverableRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedType, setSelectedType] = useState<DeliverableTypeId>('fdd');
  const [title, setTitle] = useState('Workday Hire-to-Retire Integration Specification');
  const [platform, setPlatform] = useState<KnowledgePlatform>('workday');
  const [mod, setMod] = useState('Integrations');
  const [businessProcess, setBusinessProcess] = useState('Hire to Retire');
  const [scenarioContext, setScenarioContext] = useState(
    'Design OAuth 2.0 secured outbound employee onboarding synchronization from Workday HCM to ServiceNow HRSD with idempotent retries, error alerts, and approval-gated replay.'
  );
  const [format, setFormat] = useState<DeliverableOutputFormat>('docx');
  const [useAi, setUseAi] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activePreview, setActivePreview] = useState<GeneratedDeliverableRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDeliverablesApi();
      setTemplates(res.templates);
      setDeliverables(res.deliverables);
      if (!activePreview && res.deliverables.length > 0) {
        setActivePreview(res.deliverables[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Deliverables Studio.');
    } finally {
      setLoading(false);
    }
  }, [activePreview]);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentTemplate = templates.find((t) => t.id === selectedType) ?? templates[0];

  const handleSelectTemplate = (tpl: DeliverableTemplateSpec) => {
    setSelectedType(tpl.id);
    setFormat(tpl.defaultFormat);
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!canGenerate) return;
    setIsGenerating(true);
    setError(null);
    try {
      const created = await generateDeliverableApi({
        typeId: selectedType,
        title: title.trim() || `${currentTemplate?.shortLabel || 'Deliverable'} Draft`,
        platform,
        module: mod.trim() || 'Core Operations',
        businessProcess: businessProcess.trim() || 'Business Process',
        scenarioContext: scenarioContext.trim(),
        format,
        useAi,
      });
      setDeliverables((prev) => [created, ...prev]);
      setActivePreview(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate deliverable.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteDeliverableApi(id);
      setDeliverables((prev) => prev.filter((d) => d.id !== id));
      if (activePreview?.id === id) setActivePreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete deliverable.');
    }
  };

  if (loading && templates.length === 0) {
    return (
      <div className="flex items-center justify-center py-12 text-xs text-slate-500 dark:text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb] dark:text-sky-400" />
        Loading Deliverables Studio…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: 11 Template Selector */}
        <div className="lg:col-span-5 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
            Enterprise Deliverable Templates ({templates.length})
          </div>
          <div className="max-h-[430px] divide-y divide-slate-200/80 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:divide-[#1e3160] dark:border-[#223564] dark:bg-[#09142e]">
            {templates.map((tpl) => {
              const selected = tpl.id === selectedType;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl)}
                  className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                    selected
                      ? 'bg-[#d8eafd]/70 dark:bg-[#132959]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#0f1e44]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tpl.label}</span>
                    <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-slate-400 shrink-0">
                      {tpl.supportedFormats.join(' / ')}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">{tpl.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Configuration Form */}
        <form
          onSubmit={(e) => void handleGenerate(e)}
          className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-[#223564] dark:bg-[#09142e]"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-[#1e3160]">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {currentTemplate?.label ?? 'Configure Deliverable'}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Grounded automatically via hybrid RAG · validated OpenXML binary & required sections
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Deliverable Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Target Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as KnowledgePlatform)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Module / Domain
              </label>
              <input
                type="text"
                value={mod}
                onChange={(e) => setMod(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Business Process
              </label>
              <input
                type="text"
                value={businessProcess}
                onChange={(e) => setBusinessProcess(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Output Format
              </label>
              <div className="flex items-center gap-1.5">
                {(currentTemplate?.supportedFormats ?? ['docx', 'md']).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormat(fmt)}
                    className={`flex-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase transition-colors ${
                      format === fmt
                        ? 'border-[#2563eb] bg-[#eef5fe] text-[#1d4ed8] dark:border-sky-400 dark:bg-[#132959] dark:text-sky-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-300 dark:hover:bg-[#112046]'
                    }`}
                  >
                    .{fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Scenario Brief & Scope Requirements
            </label>
            <textarea
              value={scenarioContext}
              onChange={(e) => setScenarioContext(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
            />
          </div>

          {currentTemplate && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              <strong className="text-slate-700 dark:text-slate-200">Validated sections:</strong>{' '}
              {currentTemplate.requiredSections.join(' · ')}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                className="rounded border-slate-300 text-[#2563eb] dark:border-[#2e4682] dark:bg-[#081127]"
              />
              <Sparkles className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-400" />
              <span>AI-drafted narrative (uses server Gemini; unchecked = instant grounded template)</span>
            </label>
            <button
              type="submit"
              disabled={!canGenerate || isGenerating}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {isGenerating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isGenerating ? 'Building & Validating…' : `Generate .${format.toUpperCase()}`}
            </button>
          </div>
          {!canGenerate && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Viewers have read-only access. Ask an Operator, Architect, or Administrator to generate deliverables.
            </p>
          )}
        </form>
      </div>

      {/* Generated Deliverables History & Preview */}
      <div className="space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
          Generated Deliverables ({deliverables.length})
        </div>

        {deliverables.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-[#223564] dark:text-slate-400">
            No deliverables generated yet. Select one of the 11 templates above and click Generate.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-[#1e3160] dark:border-[#223564] dark:bg-[#09142e]">
            {deliverables.map((d) => (
              <div
                key={d.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs ${
                  activePreview?.id === d.id
                    ? 'bg-[#eef5fe]/60 dark:bg-[#132959]/80'
                    : 'hover:bg-slate-50 dark:hover:bg-[#0f1e44]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActivePreview(d)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  {formatIcon(d.format)}
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{d.title}</div>
                    <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {d.typeLabel} · {d.platform.toUpperCase()} · {d.format.toUpperCase()} ·{' '}
                      {(d.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                      <span className={d.validation.passed ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
                        {d.validation.completenessPct}% validated
                      </span>
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void downloadDeliverableFileApi(d)}
                    className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-[#eef5fe] dark:border-[#24396b] dark:bg-[#081127] dark:text-sky-300 dark:hover:bg-[#15244d]"
                  >
                    <Download className="h-3 w-3" /> Download .{d.format}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(d.id)}
                      aria-label={`Delete ${d.title}`}
                      className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:border-[#24396b] dark:bg-[#081127] dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {activePreview && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 dark:border-[#223564] dark:bg-[#09142e]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-[#1e3160]">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{activePreview.title}</h4>
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {activePreview.fileName} · {(activePreview.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                  {activePreview.sourceReferences.length} RAG citation(s) ·{' '}
                  {activePreview.generatedWithAi ? 'AI-drafted' : 'Structured template'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void downloadDeliverableFileApi(activePreview)}
                className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
              >
                <Download className="h-3.5 w-3.5" />
                Download Verified File
              </button>
            </div>

            {/* Validation checks */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activePreview.validation.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11px] dark:border-[#1e3160] dark:bg-[#0c1836]"
                >
                  {chk.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">{chk.label}</div>
                    <div className="text-slate-600 dark:text-slate-400">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Process Diagram SVG preview when applicable */}
            {activePreview.diagramSteps && activePreview.diagramSteps.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-[#1e3160] dark:bg-[#081127]">
                <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                  Visual Process Diagram Preview
                </div>
                <svg
                  viewBox={`0 0 ${Math.max(640, activePreview.diagramSteps.length * 165)} 110`}
                  className="h-28 w-full min-w-[600px]"
                  role="img"
                  aria-label="Process flow diagram"
                >
                  {activePreview.diagramSteps.map((step, i) => {
                    const x = 16 + i * 160;
                    const isLast = i === activePreview.diagramSteps!.length - 1;
                    return (
                      <g key={step.id}>
                        <rect
                          x={x}
                          y={20}
                          width={132}
                          height={64}
                          rx={step.gate ? 16 : 8}
                          fill={step.gate ? '#eef5fe' : '#ffffff'}
                          stroke={step.gate ? '#2563eb' : '#cbd5e1'}
                          strokeWidth={step.gate ? 1.8 : 1.2}
                        />
                        <text x={x + 66} y={44} textAnchor="middle" fontSize={10} fontWeight={700} fill="#0f172a">
                          {step.label.slice(0, 18)}
                        </text>
                        <text x={x + 66} y={62} textAnchor="middle" fontSize={9} fill="#64748b">
                          {step.owner.slice(0, 18)}
                        </text>
                        {step.gate && (
                          <text x={x + 66} y={76} textAnchor="middle" fontSize={8} fontWeight={600} fill="#1d4ed8">
                            APPROVAL GATE
                          </text>
                        )}
                        {!isLast && (
                          <path
                            d={`M ${x + 132} 52 L ${x + 158} 52 M ${x + 152} 47 L ${x + 158} 52 L ${x + 152} 57`}
                            stroke="#64748b"
                            strokeWidth={1.4}
                            fill="none"
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {/* Markdown preview */}
            <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200/80 bg-slate-50/40 p-4 dark:border-[#1e3160] dark:bg-[#081127]">
              <MarkdownRenderer content={activePreview.markdownPreview} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
