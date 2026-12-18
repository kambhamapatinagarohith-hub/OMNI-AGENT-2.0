import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  GitBranch,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DOCUMENT_FORMAT_GROUPS,
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  type DocumentPreviewPayload,
  type GeneratedDocumentRecord,
  type UniversalDocumentFormat,
} from '../lib/documentEngineShared';
import {
  downloadUniversalDocumentFile,
  performUniversalDocumentActionApi,
  previewUniversalDocumentApi,
} from '../lib/autonomousClient';
import { assetPersistenceEngine } from '../lib/assetPersistenceQueue';
import { generatePersistenceKey } from '../lib/creationsShared';
import { formatDocumentSize, renderUniversalFormatIcon } from './GeneratedDocumentCard';
import { MarkdownRenderer } from './MarkdownRenderer';

interface DocumentStudioModalProps {
  isOpen: boolean;
  documentRecord: GeneratedDocumentRecord | null;
  onClose: () => void;
  onDocumentUpdated?: (
    updatedDoc: GeneratedDocumentRecord,
    mode: 'replace' | 'append'
  ) => void;
  onNotify?: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

type InspectorTab = 'document' | 'slides' | 'sheets' | 'qa';

export function DocumentStudioModal({
  isOpen,
  documentRecord,
  onClose,
  onDocumentUpdated,
  onNotify,
}: DocumentStudioModalProps) {
  const [payload, setPayload] = useState<DocumentPreviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('document');
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [editInstruction, setEditInstruction] = useState('');
  const [convertFormat, setConvertFormat] = useState<UniversalDocumentFormat>('pdf');

  useEffect(() => {
    if (!isOpen || !documentRecord) {
      setPayload(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    setActiveSheetIdx(0);
    setConvertFormat(documentRecord.format === 'pdf' ? 'docx' : 'pdf');

    void previewUniversalDocumentApi(documentRecord.id)
      .then((res) => {
        if (!active) return;
        setPayload(res);
        if (
          (documentRecord.format === 'pptx' || documentRecord.format === 'odp') &&
          res.spec.slides.length > 0
        ) {
          setActiveTab('slides');
        } else if (
          (documentRecord.format === 'xlsx' ||
            documentRecord.format === 'csv' ||
            documentRecord.format === 'ods') &&
          res.spec.sheets.length > 0
        ) {
          setActiveTab('sheets');
        } else {
          setActiveTab('document');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Document preview is no longer available in active server memory.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, documentRecord]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !documentRecord) return null;

  const activeDoc = payload?.document ?? documentRecord;
  const spec = payload?.spec;

  const runAction = async (
    action: 'edit' | 'convert' | 'regenerate' | 'alternative',
    extra?: { instruction?: string; targetFormat?: UniversalDocumentFormat }
  ) => {
    if (actionBusy) return;
    setActionBusy(action);
    setError(null);
    const idempotencyKey = generatePersistenceKey('docmodal');
    try {
      const studioSource = activeDoc.sourceStudio ?? 'document_studio';
      const res = await performUniversalDocumentActionApi({
        docId: activeDoc.id,
        action,
        instruction: extra?.instruction,
        targetFormat: extra?.targetFormat,
        conversationId: activeDoc.conversationId,
        sourceStudio: studioSource,
        idempotencyKey,
      });
      void assetPersistenceEngine.registerGeneratedAsset({
        kind: 'document',
        assetId: res.document.id,
        title: res.document.title,
        fileName: res.document.fileName,
        format: res.document.format,
        sourceStudio: res.document.sourceStudio ?? studioSource,
        conversationId: res.document.conversationId,
        idempotencyKey: res.document.idempotencyKey || idempotencyKey,
        recoveryPayload: {
          format: res.document.format,
          category: res.document.category,
          sourcePrompt: res.document.sourcePrompt,
        },
      });
      setPayload(res);
      if (action === 'edit') {
        setEditInstruction('');
      }
      onDocumentUpdated?.(
        res.document,
        action === 'convert' || action === 'alternative' ? 'append' : 'replace'
      );
      const label =
        action === 'convert'
          ? `Converted to ${res.document.fileName} & saved to your records`
          : action === 'alternative'
            ? `Created executive version: ${res.document.fileName} & saved to your records`
            : action === 'regenerate'
              ? `Regenerated ${res.document.fileName} & saved to your records`
              : `Updated ${res.document.fileName} & saved to your records`;
      onNotify?.('success', label);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document update failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDownload = async () => {
    try {
      await downloadUniversalDocumentFile(activeDoc);
      onNotify?.('success', `Downloaded ${activeDoc.fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Document Studio: ${activeDoc.title}`}
      data-testid="document-studio-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060d1f]/75 p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#cfd8ec] bg-white text-[#141b3a] shadow-2xl dark:border-[#223564] dark:bg-[#09132c] dark:text-slate-100"
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1e7f5] bg-[#f8faff] px-4 py-3 sm:px-5 dark:border-[#1e3160] dark:bg-[#0c1836]">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#d6e0f5] bg-white dark:border-[#24396b] dark:bg-[#112046]">
              {renderUniversalFormatIcon(activeDoc.format)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-sm sm:text-base font-bold">
                  {activeDoc.title}
                </h2>
                <span className="font-mono text-[11px] font-bold uppercase text-[#2563eb] dark:text-sky-300">
                  .{DOCUMENT_FORMAT_META[activeDoc.format].extension}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[#52607a] dark:text-slate-400">
                <span>{getDocumentCategoryLabel(activeDoc.category)}</span>
                <span>·</span>
                <span>{formatDocumentSize(activeDoc.sizeBytes)}</span>
                {activeDoc.verified && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-sans font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {activeDoc.verificationSummary}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="omni-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document studio"
              className="rounded-lg p-1.5 text-[#52607a] transition-colors hover:bg-[#e5ecfa] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* View Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5ebf7] bg-white px-4 py-2 sm:px-5 dark:border-[#1e3160] dark:bg-[#09132c]">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Document view modes">
            {(
              [
                { id: 'document', label: 'Rendered Document', show: true },
                {
                  id: 'slides',
                  label: `Slides (${spec?.slides.length ?? 0})`,
                  show: Boolean(spec && spec.slides.length > 0),
                },
                {
                  id: 'sheets',
                  label: `Spreadsheet (${spec?.sheets.length ?? 0})`,
                  show: Boolean(spec && spec.sheets.length > 0),
                },
                { id: 'qa', label: 'Extracted QA Text', show: Boolean(payload?.extractedText) },
              ] as const
            )
              .filter((tab) => tab.show)
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#eef2ff] text-[#3730a3] dark:bg-[#172855] dark:text-indigo-200'
                      : 'text-[#52607a] hover:bg-[#f4f7fe] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#111e42] dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(actionBusy) || loading}
              onClick={() => void runAction('regenerate')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1 text-xs font-medium text-[#2b364f] hover:bg-[#f4f7fe] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
            >
              {actionBusy === 'regenerate' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Regenerate</span>
            </button>
            <button
              type="button"
              disabled={Boolean(actionBusy) || loading}
              onClick={() => void runAction('alternative')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1 text-xs font-medium text-[#2b364f] hover:bg-[#f4f7fe] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
            >
              {actionBusy === 'alternative' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Alternative Version</span>
            </button>
          </div>
        </div>

        {/* Main Scrollable Inspector */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#f4f6fc] p-4 sm:p-6 dark:bg-[#060c1f]">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#52607a] dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" aria-hidden="true" />
              <span>Loading document structure &amp; QA verification…</span>
            </div>
          ) : !spec ? (
            <div className="rounded-xl border border-[#dce3f2] bg-white p-6 text-center text-xs text-[#52607a] dark:border-[#223564] dark:bg-[#0b1533] dark:text-slate-400">
              Preview data is unavailable for this document. You can still download the file above.
            </div>
          ) : (
            <div className="space-y-4">
              {activeTab === 'document' && (
                <div className="rounded-2xl border border-[#dce3f2] bg-white p-5 sm:p-7 shadow-xs dark:border-[#223564] dark:bg-[#0b1533]">
                  {spec.chart && spec.chart.labels.length > 0 && (
                    <div className="mb-5 rounded-xl border border-[#e1e7f5] bg-[#f8faff] p-4 dark:border-[#223564] dark:bg-[#0e1b3f]">
                      <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-[#141b3a] dark:text-slate-100">
                        <span>{spec.chart.title}</span>
                        {spec.chart.unit && (
                          <span className="font-mono text-[11px] text-[#52607a] dark:text-slate-400">
                            {spec.chart.unit}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {(() => {
                          const maxVal = Math.max(...spec.chart.values, 1);
                          return spec.chart.labels.map((lbl, i) => {
                            const val = spec.chart!.values[i] ?? 0;
                            const pct = Math.max(4, Math.round((val / maxVal) * 100));
                            return (
                              <div key={`${lbl}_${i}`} className="flex items-center gap-3 text-xs">
                                <span className="w-32 shrink-0 truncate font-medium text-[#334155] dark:text-slate-300">
                                  {lbl}
                                </span>
                                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#e4ebf8] dark:bg-[#172855]">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-[#273582] to-[#2563eb] dark:from-[#4f46e5] dark:to-[#38bdf8]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="w-16 shrink-0 text-right font-mono text-[11px] tabular-nums text-[#141b3a] dark:text-slate-200">
                                  {val.toLocaleString()}
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  )}
                  <MarkdownRenderer content={spec.markdownContent} />
                </div>
              )}

              {activeTab === 'slides' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {spec.slides.map((slide, idx) => (
                    <div
                      key={`${slide.title}_${idx}`}
                      className="flex flex-col justify-between rounded-2xl border border-[#dce3f2] bg-white p-5 shadow-xs dark:border-[#223564] dark:bg-[#0b1533]"
                    >
                      <div>
                        <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-[#52607a] dark:text-slate-400">
                          <span>SLIDE {String(idx + 1).padStart(2, '0')}</span>
                        </div>
                        <h3 className="font-display text-sm font-bold text-[#141b3a] dark:text-white">
                          {slide.title}
                        </h3>
                        {slide.subtitle && (
                          <p className="mt-0.5 text-xs text-[#4f46e5] dark:text-indigo-300">
                            {slide.subtitle}
                          </p>
                        )}
                        <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-[#2b364f] dark:text-slate-300">
                          {slide.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{b}</li>
                          ))}
                        </ul>
                      </div>
                      {slide.speakerNotes && (
                        <p className="mt-4 border-t border-[#e7ecf7] pt-2.5 text-[11px] italic text-[#52607a] dark:border-[#1e3160] dark:text-slate-400">
                          Speaker notes: {slide.speakerNotes}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'sheets' && spec.sheets.length > 0 && (
                <div className="rounded-2xl border border-[#dce3f2] bg-white p-4 dark:border-[#223564] dark:bg-[#0b1533]">
                  {spec.sheets.length > 1 && (
                    <div className="mb-3 flex flex-wrap gap-1.5 border-b border-[#e5ebf7] pb-2.5 dark:border-[#1e3160]">
                      {spec.sheets.map((sh, sIdx) => (
                        <button
                          key={sh.name}
                          type="button"
                          onClick={() => setActiveSheetIdx(sIdx)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            activeSheetIdx === sIdx
                              ? 'bg-[#2563eb] text-white'
                              : 'bg-[#f4f7fe] text-[#334155] hover:bg-[#e7edfb] dark:bg-[#112046] dark:text-slate-300'
                          }`}
                        >
                          {sh.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {(() => {
                    const sheet = spec.sheets[activeSheetIdx] ?? spec.sheets[0];
                    if (!sheet) return null;
                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="border-b border-[#cbd6ec] bg-[#eef2fb] dark:border-[#2a407a] dark:bg-[#112046]">
                              {sheet.headers.map((h, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="px-3 py-2 font-sans font-bold text-[#141b3a] dark:text-slate-100 whitespace-nowrap"
                                >
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#e4eaf6] dark:divide-[#1e3160]">
                            {sheet.rows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-[#f8faff] dark:hover:bg-[#101e44]">
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="px-3 py-2 text-[#2b364f] dark:text-slate-200">
                                    {cell === null || cell === undefined ? '' : String(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              )}

              {activeTab === 'qa' && payload?.extractedText && (
                <div className="rounded-2xl border border-[#dce3f2] bg-white p-4 dark:border-[#223564] dark:bg-[#0b1533]">
                  <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#334155] dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <FileCheck2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                      Extracted Text QA Verification ({activeDoc.format.toUpperCase()})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(payload.extractedText ?? '');
                        onNotify?.('success', 'Copied extracted QA text');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] px-2 py-1 text-[11px] font-medium hover:bg-[#f4f7fe] dark:border-[#24396b] dark:hover:bg-[#15244d]"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copy Text
                    </button>
                  </div>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl border border-[#e5ebf7] bg-[#f8faff] p-3 font-mono text-[11.5px] leading-relaxed text-[#1e295b] dark:border-[#1e3160] dark:bg-[#060c1f] dark:text-slate-300">
                    {payload.extractedText}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Controls: Edit with AI + Convert to Any Supported Format */}
        <div className="flex flex-col gap-3 border-t border-[#e1e7f5] bg-[#f8faff] px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between dark:border-[#1e3160] dark:bg-[#0c1836]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (editInstruction.trim().length >= 3) {
                void runAction('edit', { instruction: editInstruction.trim() });
              }
            }}
            className="flex flex-1 items-center gap-2"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
            <input
              type="text"
              value={editInstruction}
              onChange={(e) => setEditInstruction(e.target.value)}
              disabled={Boolean(actionBusy)}
              placeholder="Refine with AI (e.g., Add a Q4 risk matrix and executive KPIs)…"
              aria-label="Edit and refine document with AI"
              className="min-w-0 flex-1 rounded-xl border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100 dark:placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={Boolean(actionBusy) || editInstruction.trim().length < 3}
              className="omni-btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {actionBusy === 'edit' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Apply Edit</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label
              htmlFor="studio-convert-format"
              className="text-[11px] font-semibold text-[#52607a] dark:text-slate-400"
            >
              Convert to:
            </label>
            <select
              id="studio-convert-format"
              value={convertFormat}
              disabled={Boolean(actionBusy)}
              onChange={(e) => setConvertFormat(e.target.value as UniversalDocumentFormat)}
              className="rounded-xl border border-[#cfd8ec] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
            >
              {DOCUMENT_FORMAT_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.formats.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      .{DOCUMENT_FORMAT_META[fmt].extension.toUpperCase()} — {DOCUMENT_FORMAT_META[fmt].label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              disabled={Boolean(actionBusy)}
              onClick={() => void runAction('convert', { targetFormat: convertFormat })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs font-semibold text-[#1e295b] transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]"
            >
              {actionBusy === 'convert' && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              )}
              <span>Convert</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
