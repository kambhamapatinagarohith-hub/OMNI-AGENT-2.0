import { Cloud, ExternalLink, HardDrive, Trash2, X } from 'lucide-react';
import { formatFileSize, type AttachedDocument } from '../lib/documents';
import { estimateReadTime } from '../lib/readTime';
import { renderCategoryIcon } from './DocumentLibraryModal';

interface DocumentPreviewModalProps {
  document: AttachedDocument | null;
  onClose: () => void;
  onRemove?: (documentId: string) => void;
}

export function DocumentPreviewModal({
  document,
  onClose,
  onRemove,
}: DocumentPreviewModalProps) {
  if (!document) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-2 sm:p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${document.name}`}
    >
      <div className="flex max-h-[calc(100%-0.5rem)] sm:max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#1e3a6d] dark:bg-[#08152d]">
        <div className="flex items-center justify-between border-b border-[#4886d2]/40 bg-[#d8eafd] px-5 py-3.5 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#1d5ca8] dark:bg-[#122b57] dark:text-sky-300">
              {renderCategoryIcon(document.category)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {document.name}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-1">
                  {document.source === 'cloud' ? (
                    <Cloud className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <HardDrive className="h-3 w-3" aria-hidden="true" />
                  )}
                  {document.formatLabel}
                </span>
                <span>·</span>
                <span className="font-mono">{formatFileSize(document.sizeBytes)}</span>
                {document.textContent && (() => {
                  const est = estimateReadTime(document.textContent);
                  if (!est.label) return null;
                  return (
                    <>
                      <span>·</span>
                      <span className="font-mono tabular-nums" title={`${est.words} words`}>
                        {est.label} ({est.words} words)
                      </span>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {document.cloudUrl && (
            <a
              href={document.cloudUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4886d2]/40 bg-[#eef5fe] px-3 py-1.5 text-xs font-medium text-[#1d4ed8] hover:bg-[#d8eafd] dark:border-sky-500/40 dark:bg-[#122b57] dark:text-sky-200 dark:hover:bg-[#17366d]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="truncate max-w-md">{document.cloudUrl}</span>
            </a>
          )}

          {document.textContent ? (
            <pre className="max-h-[48vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 dark:border-[#1e3a6d] dark:bg-[#071126] dark:text-slate-200">
              {document.textContent}
            </pre>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-600 dark:border-[#1e3a6d] dark:bg-[#0c1b36] dark:text-slate-300">
              {document.base64Data
                ? 'Attached as a binary/visual document — OmniAgent can read this file directly when you send a prompt.'
                : 'Document metadata and link attached for OmniAgent reference.'}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-[#1e3a6d] dark:bg-[#071126]">
          {onRemove ? (
            <button
              type="button"
              onClick={() => {
                onRemove(document.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-rose-500/40 dark:bg-[#0c1b36] dark:text-rose-300 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remove</span>
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-[#24467d] dark:bg-[#0c1b36] dark:text-slate-100 dark:hover:bg-[#122b57]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
