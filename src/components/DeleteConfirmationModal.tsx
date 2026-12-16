import { useEffect } from 'react';
import { AlertTriangle, FileText, Image as ImageIcon, Loader2, Trash2, X } from 'lucide-react';

export interface DeleteCreationTarget {
  kind: 'document' | 'image';
  id: string;
  title: string;
}

interface DeleteConfirmationModalProps {
  isOpen: boolean;
  items: DeleteCreationTarget[];
  isDeleting: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmationModal({
  isOpen,
  items,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: DeleteConfirmationModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isDeleting, onCancel]);

  if (!isOpen || items.length === 0) return null;

  const isBulk = items.length > 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-creation-modal-title"
      data-testid="delete-confirmation-modal"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#060d1f]/75 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#cfd8ec] bg-white text-[#141b3a] shadow-2xl dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e5ebf7] bg-[#fff5f6] px-5 py-4 dark:border-[#1c2e5b] dark:bg-[#190e1d]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="delete-creation-modal-title"
                className="font-display text-sm font-bold text-[#141b3a] dark:text-white"
              >
                {isBulk
                  ? `Delete ${items.length} Selected Creations`
                  : `Delete ${items[0].kind === 'document' ? 'Document' : 'Image'}`}
              </h2>
              <p className="text-[11px] text-[#64748b] dark:text-slate-400">
                Permanent asset removal
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            aria-label="Cancel deletion"
            className="rounded-lg p-1 text-[#52607a] transition-colors hover:bg-white/80 hover:text-[#141b3a] disabled:opacity-40 dark:text-slate-400 dark:hover:bg-[#15244d] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4 text-xs">
          <p className="text-[13px] font-medium leading-relaxed text-[#1e295b] dark:text-slate-100">
            Are you sure you want to delete this item? This action cannot be undone.
          </p>

          <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-[#dce3f2] bg-[#f8faff] p-2.5 dark:border-[#1e3160] dark:bg-[#0b1633]">
            {items.slice(0, 8).map((item) => (
              <div
                key={`${item.kind}_${item.id}`}
                className="flex items-center gap-2 text-[11.5px] font-medium text-[#1e295b] dark:text-slate-200"
              >
                {item.kind === 'document' ? (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
                )}
                <span className="truncate">{item.title}</span>
              </div>
            ))}
            {items.length > 8 && (
              <p className="pl-5 text-[11px] text-[#64748b] dark:text-slate-400">
                +{items.length - 8} more selected items
              </p>
            )}
          </div>

          <p className="rounded-lg border border-[#d6e0f5] bg-[#f4f7fe] px-3 py-2 text-[11px] text-[#475569] dark:border-[#1e3160] dark:bg-[#0c1838] dark:text-slate-300">
            Removing assets will not delete any AI Chat conversation.
          </p>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#e5ebf7] bg-[#f8faff] px-5 py-3.5 dark:border-[#1c2e5b] dark:bg-[#0c1631]">
          <button
            type="button"
            disabled={isDeleting}
            data-testid="cancel-delete-btn"
            onClick={onCancel}
            className="rounded-xl border border-[#cfd8ec] bg-white px-3.5 py-2 text-xs font-semibold text-[#1e295b] transition-colors hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            data-testid="confirm-delete-permanently-btn"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#be123c] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#9f1239] disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-500"
          >
            {isDeleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isDeleting ? 'Deleting…' : 'Delete Permanently'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
