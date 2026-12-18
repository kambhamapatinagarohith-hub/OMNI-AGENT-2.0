import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Presentation,
  Trash2,
  X,
} from 'lucide-react';
import {
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  type GeneratedDocumentRecord,
  type UniversalDocumentFormat,
} from '../lib/documentEngineShared';
import { formatSaveStatusLabel } from '../lib/creationsShared';
import { downloadUniversalDocumentFile } from '../lib/autonomousClient';

interface GeneratedDocumentCardProps {
  document: GeneratedDocumentRecord;
  onInspect: (doc: GeneratedDocumentRecord) => void;
  onRename?: (doc: GeneratedDocumentRecord, newTitle: string) => Promise<void> | void;
  onDelete?: (doc: GeneratedDocumentRecord) => void;
  onNotify?: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export function renderUniversalFormatIcon(format: UniversalDocumentFormat) {
  if (format === 'xlsx' || format === 'csv' || format === 'ods') {
    return (
      <FileSpreadsheet
        className="h-4 w-4 text-emerald-700 dark:text-emerald-300"
        aria-hidden="true"
      />
    );
  }
  if (format === 'pptx' || format === 'odp') {
    return (
      <Presentation
        className="h-4 w-4 text-amber-700 dark:text-amber-300"
        aria-hidden="true"
      />
    );
  }
  if (format === 'html' || format === 'json' || format === 'xml') {
    return (
      <Code2
        className="h-4 w-4 text-indigo-700 dark:text-indigo-300"
        aria-hidden="true"
      />
    );
  }
  return (
    <FileText
      className="h-4 w-4 text-[#2563eb] dark:text-sky-300"
      aria-hidden="true"
    />
  );
}

export function formatDocumentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '—';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GeneratedDocumentCard({
  document: doc,
  onInspect,
  onRename,
  onDelete,
  onNotify,
}: GeneratedDocumentCardProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(doc.title);
  const [isRenaming, setIsRenaming] = useState(false);
  const formatMeta = DOCUMENT_FORMAT_META[doc.format];
  const categoryLabel = getDocumentCategoryLabel(doc.category);

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      await downloadUniversalDocumentFile(doc);
      onNotify?.('success', `Downloaded ${doc.fileName}`);
    } catch (err) {
      onNotify?.(
        'error',
        err instanceof Error ? err.message : `Could not download ${doc.fileName}.`
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const commitRename = async () => {
    if (!onRename) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      onNotify?.('warning', 'Please enter a valid document title.');
      return;
    }
    setIsRenaming(true);
    try {
      await onRename(doc, trimmed);
      setIsEditingTitle(false);
    } finally {
      setIsRenaming(false);
    }
  };

  return (
    <div
      data-testid={`generated-doc-card-${doc.id}`}
      className="flex flex-col gap-2.5 rounded-xl border border-[#d6e0f5] bg-[#f8faff]/90 p-3.5 transition-colors hover:border-[#9fb4e8] dark:border-[#223564] dark:bg-[#09142e]/90 dark:hover:border-[#3b5aa3]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#d6e0f5] bg-white dark:border-[#24396b] dark:bg-[#0e1c3f]">
            {renderUniversalFormatIcon(doc.format)}
          </div>
          <div className="min-w-0 flex-1">
            {isEditingTitle ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitRename();
                    } else if (e.key === 'Escape') {
                      setIsEditingTitle(false);
                    }
                  }}
                  aria-label="Document title"
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-[#2563eb] bg-white px-2 py-1 text-xs font-semibold text-[#141b3a] focus:outline-none dark:border-sky-400 dark:bg-[#081127] dark:text-white"
                />
                <button
                  type="button"
                  disabled={isRenaming}
                  onClick={() => void commitRename()}
                  aria-label="Save document name"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {isRenaming ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={isRenaming}
                  onClick={() => setIsEditingTitle(false)}
                  aria-label="Cancel rename"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#cfd8ec] text-[#52607a] hover:bg-white dark:border-[#24396b] dark:text-slate-300"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h4 className="truncate text-[13px] font-semibold text-[#141b3a] dark:text-slate-100">
                  {doc.title}
                </h4>
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#2563eb] dark:text-sky-300">
                  .{formatMeta.extension}
                </span>
                {doc.version && doc.version > 1 && (
                  <span className="font-mono text-[10px] text-[#52607a] dark:text-slate-400">
                    v{doc.version}
                  </span>
                )}
              </div>
            )}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#52607a] dark:text-slate-400">
              <span>{categoryLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{formatMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDocumentSize(doc.sizeBytes)}</span>
              {(() => {
                const status = doc.saveStatus ?? (doc.verified ? 'saved' : 'pending');
                const label = formatSaveStatusLabel(status);
                const statusClasses =
                  status === 'failed'
                    ? 'text-rose-700 dark:text-rose-300'
                    : status === 'pending'
                      ? 'text-amber-700 dark:text-amber-300'
                      : status === 'saving'
                        ? 'text-sky-700 dark:text-sky-300'
                        : 'text-emerald-700 dark:text-emerald-300';
                return (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      data-testid={`doc-save-status-${doc.id}`}
                      className={`inline-flex items-center gap-1 font-sans font-medium ${statusClasses}`}
                    >
                      {status === 'failed' ? (
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      ) : status === 'pending' ? (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      ) : status === 'saving' ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      )}
                      {label}
                    </span>
                  </>
                );
              })()}
            </div>
            {doc.summary && (
              <p className="mt-1 line-clamp-2 text-xs text-[#475569] dark:text-slate-300">
                {doc.summary}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid={`doc-preview-btn-${doc.id}`}
            onClick={() => onInspect(doc)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1e295b] transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]"
          >
            <Eye className="h-3.5 w-3.5 text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
            <span>Preview &amp; Edit</span>
          </button>
          <button
            type="button"
            disabled={isDownloading}
            data-testid={`doc-download-btn-${doc.id}`}
            onClick={() => void handleDownload()}
            className="omni-btn-primary inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {isDownloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Download</span>
          </button>
          {onRename && (
            <button
              type="button"
              data-testid={`doc-rename-btn-${doc.id}`}
              onClick={() => {
                setTitleDraft(doc.title);
                setIsEditingTitle(true);
              }}
              aria-label={`Rename ${doc.title}`}
              title="Rename document"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#cfd8ec] bg-white text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:bg-[#15244d]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              data-testid={`doc-delete-btn-${doc.id}`}
              onClick={() => onDelete(doc)}
              aria-label={`Delete ${doc.title}`}
              title="Delete document"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#cfd8ec] bg-white text-[#52607a] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-[#be123c] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
