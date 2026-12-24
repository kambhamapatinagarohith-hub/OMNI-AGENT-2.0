import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  DOCUMENT_FORMAT_GROUPS,
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  type DocumentCategory,
  type GeneratedDocumentRecord,
  type UniversalDocumentFormat,
} from '../lib/documentEngineShared';
import {
  generateUniversalDocumentApi,
  GuestRestrictedError,
  listUniversalDocumentsApi,
} from '../lib/autonomousClient';
import { assetPersistenceEngine } from '../lib/assetPersistenceQueue';
import { generatePersistenceKey } from '../lib/creationsShared';
import type { GuestConversionReason } from '../lib/guestAccess';
import { GeneratedDocumentCard } from './GeneratedDocumentCard';

interface DocumentStudioWorkspaceProps {
  refreshSignal?: number;
  externalCreatedDocs?: GeneratedDocumentRecord[];
  removedDocIds?: string[];
  activeConversationId?: string;
  onInspectDocument: (doc: GeneratedDocumentRecord) => void;
  onDocumentsCreated?: (docs: GeneratedDocumentRecord[]) => void;
  onRenameDocument?: (doc: GeneratedDocumentRecord, newTitle: string) => Promise<void> | void;
  onDeleteDocument?: (doc: GeneratedDocumentRecord) => void;
  onNotify: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
}

const STUDIO_CATEGORIES: DocumentCategory[] = [
  'report',
  'proposal',
  'business_plan',
  'project_plan',
  'technical_doc',
  'sop',
  'meeting_minutes',
  'spreadsheet',
  'presentation',
  'resume',
  'cover_letter',
  'invoice',
  'quotation',
  'template',
  'general',
];

const QUICK_DOC_PRESETS: ReadonlyArray<{
  label: string;
  category: DocumentCategory;
  formats: UniversalDocumentFormat[];
  title: string;
  prompt: string;
}> = [
  {
    label: 'Executive Report',
    category: 'report',
    formats: ['pdf', 'docx'],
    title: 'Quarterly Operational Performance Report',
    prompt:
      'Create an executive quarterly operational performance report covering KPI variance, cost optimization initiatives, risk mitigation, and next-quarter roadmap.',
  },
  {
    label: 'Financial Workbook',
    category: 'spreadsheet',
    formats: ['xlsx', 'csv'],
    title: 'Annual Departmental Budget & Forecast',
    prompt:
      'Create a structured annual departmental budget and forecast workbook with monthly spend categories, variance assumptions, and headcount projections.',
  },
  {
    label: 'Strategy Deck',
    category: 'presentation',
    formats: ['pptx'],
    title: 'Product Expansion Strategy Deck',
    prompt:
      'Prepare a 6-slide leadership presentation covering market opportunity, competitive positioning, launch milestones, resource requirements, and revenue targets.',
  },
  {
    label: 'Technical SOP',
    category: 'sop',
    formats: ['docx', 'md'],
    title: 'Production Incident Response SOP',
    prompt:
      'Draft a standard operating procedure for production incident triage, severity classification, escalation matrix, communication templates, and post-mortem verification.',
  },
];

export function DocumentStudioWorkspace({
  refreshSignal = 0,
  externalCreatedDocs = [],
  removedDocIds = [],
  activeConversationId,
  onInspectDocument,
  onDocumentsCreated,
  onRenameDocument,
  onDeleteDocument,
  onNotify,
  onRequestGuestConversion,
}: DocumentStudioWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('report');
  const [selectedFormats, setSelectedFormats] = useState<UniversalDocumentFormat[]>([
    'pdf',
  ]);
  const [documents, setDocuments] = useState<GeneratedDocumentRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | UniversalDocumentFormat>('all');

  const fetchDocuments = useCallback(async () => {
    setLoadingList(true);
    try {
      const items = await listUniversalDocumentsApi();
      setDocuments(items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load generated documents.'
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void fetchDocuments();
  }, [fetchDocuments, refreshSignal]);

  const mergedDocuments = useMemo(() => {
    const removedSet = new Set(removedDocIds);
    const map = new Map<string, GeneratedDocumentRecord>();
    for (const d of documents) {
      if (!removedSet.has(d.id)) {
        map.set(d.id, d);
      }
    }
    for (const d of externalCreatedDocs) {
      if (!removedSet.has(d.id)) {
        map.set(d.id, d);
      }
    }
    return [...map.values()].sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
    );
  }, [documents, externalCreatedDocs, removedDocIds]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedDocuments.filter((doc) => {
      if (formatFilter !== 'all' && doc.format !== formatFilter) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        doc.format.toLowerCase().includes(q) ||
        getDocumentCategoryLabel(doc.category).toLowerCase().includes(q)
      );
    });
  }, [mergedDocuments, searchQuery, formatFilter]);

  const toggleFormat = (fmt: UniversalDocumentFormat) => {
    setSelectedFormats((prev) => {
      if (prev.includes(fmt)) {
        return prev.length > 1 ? prev.filter((item) => item !== fmt) : prev;
      }
      if (prev.length >= 6) {
        onNotify('info', 'Select up to 6 formats per generation batch.');
        return prev;
      }
      return [...prev, fmt];
    });
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length < 8) {
      setError('Please describe the document you want to create (at least 8 characters).');
      return;
    }
    setError(null);
    setIsGenerating(true);
    const idempotencyKey = generatePersistenceKey('docstudio');
    try {
      const result = await generateUniversalDocumentApi({
        prompt: trimmedPrompt,
        formats: selectedFormats,
        category,
        title: title.trim() || undefined,
        conversationId: activeConversationId,
        sourceStudio: 'document_studio',
        idempotencyKey,
      });
      setDocuments((prev) => {
        const nextMap = new Map(prev.map((d) => [d.id, d]));
        for (const created of result.documents) {
          nextMap.set(created.id, created);
          void assetPersistenceEngine.registerGeneratedAsset({
            kind: 'document',
            assetId: created.id,
            title: created.title,
            fileName: created.fileName,
            format: created.format,
            sourceStudio: 'document_studio',
            conversationId: created.conversationId ?? activeConversationId,
            idempotencyKey: created.idempotencyKey || `${idempotencyKey}_${created.format}`,
            recoveryPayload: {
              format: created.format,
              category: created.category,
              sourcePrompt: trimmedPrompt,
            },
          });
        }
        return [...nextMap.values()];
      });
      onDocumentsCreated?.(result.documents);
      onNotify(
        'success',
        `Generated ${result.documents.length} verified ${
          result.documents.length === 1 ? 'document' : 'documents'
        } & saved to My Creations and Chat Assets.`
      );
      if (result.documents[0]) {
        onInspectDocument(result.documents[0]);
      }
    } catch (err) {
      if (err instanceof GuestRestrictedError) {
        onRequestGuestConversion?.(err.conversionReason);
      }
      setError(err instanceof Error ? err.message : 'Document generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      data-testid="document-studio-workspace"
      className="flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6"
    >
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce3f2] pb-4 dark:border-[#1d2d57]">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#141b3a] dark:text-white">
              Universal Document Studio
            </h1>
            <p className="mt-0.5 text-xs text-[#52607a] dark:text-slate-400">
              Generate, preview, edit with AI, convert across 13 office &amp; structured formats, and download verified files.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Automatically saved to your records
            </span>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-[#3730a3] dark:text-indigo-300">
              {mergedDocuments.length} {mergedDocuments.length === 1 ? 'file' : 'files'}
            </span>
            <button
              type="button"
              onClick={() => void fetchDocuments()}
              disabled={loadingList}
              aria-label="Refresh document library"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs font-semibold text-[#1e295b] transition-colors hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Prompt & Multi-Format Builder */}
          <form
            onSubmit={(e) => void handleGenerate(e)}
            className="lg:col-span-5 space-y-4 rounded-2xl border border-[#dce3f2] bg-white p-4 sm:p-5 shadow-xs dark:border-[#1f3263] dark:bg-[#0b1533]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#3730a3] dark:text-indigo-300">
                Create Document
              </span>
              <span className="font-mono text-[11px] text-[#52607a] dark:text-slate-400">
                {selectedFormats.length} selected
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {error}
              </div>
            )}

            {/* Quick Templates */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#52607a] dark:text-slate-400">
                Quick Templates
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_DOC_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setTitle(preset.title);
                      setCategory(preset.category);
                      setSelectedFormats(preset.formats);
                      setPrompt(preset.prompt);
                      setError(null);
                    }}
                    className="rounded-lg border border-[#dce3f2] bg-[#f8faff] px-2.5 py-1 text-[11px] font-medium text-[#1e295b] transition-colors hover:border-[#4f46e5]/50 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0e1b3f] dark:text-slate-200 dark:hover:bg-[#172855]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="doc-studio-title"
                  className="mb-1 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300"
                >
                  Document Title (optional)
                </label>
                <input
                  id="doc-studio-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Auto-inferred from prompt"
                  className="w-full rounded-xl border border-[#cfd8ec] bg-[#f8faff] px-3 py-2 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100 dark:placeholder:text-slate-400"
                />
              </div>
              <div>
                <label
                  htmlFor="doc-studio-category"
                  className="mb-1 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300"
                >
                  Document Category
                </label>
                <select
                  id="doc-studio-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                  className="w-full rounded-xl border border-[#cfd8ec] bg-[#f8faff] px-3 py-2 text-xs text-[#141b3a] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
                >
                  {STUDIO_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {getDocumentCategoryLabel(cat)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="doc-studio-prompt"
                className="mb-1 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300"
              >
                Instructions &amp; Content Brief
              </label>
              <textarea
                id="doc-studio-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe what OMNI 2.0 should research, structure, and format into downloadable documents..."
                className="w-full resize-y rounded-xl border border-[#cfd8ec] bg-[#f8faff] p-3 text-xs leading-relaxed text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100 dark:placeholder:text-slate-400"
              />
            </div>

            {/* Grouped 13-Format Multi-Selector */}
            <div className="space-y-2.5">
              <span className="block text-[11px] font-semibold text-[#52607a] dark:text-slate-300">
                Output Formats (select one or multiple)
              </span>
              <div className="space-y-2 rounded-xl border border-[#e5ebf7] bg-[#f8faff] p-3 dark:border-[#1e3160] dark:bg-[#081127]">
                {DOCUMENT_FORMAT_GROUPS.map((group) => (
                  <div key={group.label} className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b] dark:text-slate-400">
                      {group.label}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.formats.map((fmt) => {
                        const active = selectedFormats.includes(fmt);
                        const meta = DOCUMENT_FORMAT_META[fmt];
                        return (
                          <button
                            key={fmt}
                            type="button"
                            data-testid={`doc-format-toggle-${fmt}`}
                            aria-pressed={active}
                            title={meta.sublabel}
                            onClick={() => toggleFormat(fmt)}
                            className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold uppercase transition-colors ${
                              active
                                ? 'border-[#2563eb] bg-[#2563eb] text-white dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                                : 'border-[#d6e0f5] bg-white text-[#2b364f] hover:border-[#6366f1]/60 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:bg-[#15244d]'
                            }`}
                          >
                            .{meta.extension}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isGenerating || prompt.trim().length < 8}
              data-testid="doc-studio-generate-btn"
              className="omni-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Generating &amp; Verifying…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Generate {selectedFormats.map((f) => `.${f.toUpperCase()}`).join(' + ')}
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Right: Generated Documents Library */}
          <div className="lg:col-span-7 flex flex-col gap-3 rounded-2xl border border-[#dce3f2] bg-white p-4 sm:p-5 shadow-xs dark:border-[#1f3263] dark:bg-[#0b1533]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-[#141b3a] dark:text-white">
                  Generated Files ({filteredDocuments.length})
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter files…"
                    aria-label="Filter generated documents"
                    className="w-40 sm:w-48 rounded-lg border border-[#cfd8ec] bg-[#f8faff] py-1 pl-8 pr-2.5 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
                  />
                </div>
                <select
                  aria-label="Filter by format"
                  value={formatFilter}
                  onChange={(e) =>
                    setFormatFilter(e.target.value as 'all' | UniversalDocumentFormat)
                  }
                  className="rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
                >
                  <option value="all">All formats</option>
                  {DOCUMENT_FORMAT_GROUPS.flatMap((g) => g.formats).map((fmt) => (
                    <option key={fmt} value={fmt}>
                      .{fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loadingList && mergedDocuments.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-16 text-xs text-[#52607a] dark:text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" aria-hidden="true" />
                Loading generated documents…
              </div>
            ) : filteredDocuments.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#cfd8ec] bg-[#f8faff]/70 px-6 py-14 text-center dark:border-[#223564] dark:bg-[#081127]/70">
                <FileText className="mb-2.5 h-8 w-8 text-[#94a3b8] dark:text-slate-500" aria-hidden="true" />
                <p className="text-xs font-semibold text-[#1e295b] dark:text-slate-200">
                  {mergedDocuments.length === 0
                    ? 'No generated documents yet'
                    : 'No documents match your filter'}
                </p>
                <p className="mt-1 max-w-sm text-[11px] text-[#52607a] dark:text-slate-400">
                  {mergedDocuments.length === 0
                    ? 'Choose a template or write a custom brief on the left to produce verified DOCX, PDF, XLSX, PPTX, HTML, or OpenDocument files.'
                    : 'Clear your search or select "All formats" to view all generated files.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                {filteredDocuments.map((doc) => (
                  <GeneratedDocumentCard
                    key={doc.id}
                    document={doc}
                    onInspect={onInspectDocument}
                    onRename={onRenameDocument}
                    onDelete={onDeleteDocument}
                    onNotify={onNotify}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
