import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Expand,
  ImageOff,
  Loader2,
  Pencil,
  RotateCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatImageAttachment } from '../types/chat';
import { fetchProtectedMediaObjectUrl } from '../lib/autonomousClient';
import {
  exportImageSourceAsFormat,
  IMAGE_EXPORT_FORMAT_OPTIONS,
  type ImageExportFormat,
} from '../lib/imageExportClient';
import { formatSaveStatusLabel } from '../lib/creationsShared';

interface AuthenticatedImageProps {
  image: ChatImageAttachment;
  onPreview?: (image: ChatImageAttachment, objectUrl: string) => void;
  onEditImage?: (image: ChatImageAttachment) => void;
  onRename?: (image: ChatImageAttachment, newTitle: string) => Promise<void> | void;
  onRegenerate?: (image: ChatImageAttachment) => Promise<void> | void;
  onDelete?: (image: ChatImageAttachment) => void;
  compact?: boolean;
  className?: string;
}

export async function downloadAuthenticatedImage(
  image: ChatImageAttachment,
  format: ImageExportFormat = 'png'
): Promise<string> {
  const objectUrl = await fetchProtectedMediaObjectUrl(image.url);
  return exportImageSourceAsFormat({
    sourceUrl: objectUrl,
    sourceMimeType: image.mimeType,
    baseFileName: image.fileName || image.title || image.prompt || `omni-image-${image.id}`,
    format,
  });
}

export function AuthenticatedImage({
  image,
  onPreview,
  onEditImage,
  onRename,
  onRegenerate,
  onDelete,
  compact = false,
  className = '',
}: AuthenticatedImageProps) {
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(
    image.title || image.fileName || image.prompt || 'OMNI Visual'
  );
  const [isRenaming, setIsRenaming] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [exportFormat, setExportFormat] = useState<ImageExportFormat>(() =>
    image.mimeType === 'image/svg+xml'
      ? 'svg'
      : image.mimeType === 'image/jpeg'
        ? 'jpeg'
        : image.mimeType === 'image/webp'
          ? 'webp'
          : 'png'
  );

  useEffect(() => {
    let active = true;
    if (image.saveStatus === 'failed') {
      setSrcUrl(null);
      setError('Image file missing on persistent storage.');
      setLoading(false);
      return () => {
        active = false;
      };
    }
    setLoading(true);
    setError(null);
    void fetchProtectedMediaObjectUrl(image.url)
      .then((url) => {
        if (!active) return;
        setSrcUrl(url);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load image.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [image.url, image.saveStatus]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadAuthenticatedImage(image, exportFormat);
    } finally {
      setDownloading(false);
    }
  };

  const commitRename = async () => {
    if (!onRename) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) return;
    setIsRenaming(true);
    try {
      await onRename(image, trimmed);
      setIsEditingTitle(false);
    } finally {
      setIsRenaming(false);
    }
  };

  const handleRegenerateClick = async () => {
    if (!onRegenerate || isRegenerating) return;
    setIsRegenerating(true);
    try {
      await onRegenerate(image);
    } finally {
      setIsRegenerating(false);
    }
  };

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center rounded-2xl border border-[#dce3f2] bg-[#f4f7fe] text-[#52607a] dark:border-[#223564] dark:bg-[#0d1936] dark:text-slate-400 ${
          compact ? 'h-20 w-20' : 'h-60 w-full sm:h-72'
        } ${className}`}
      >
        <Loader2 className="h-6 w-6 animate-spin text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
      </div>
    );
  }

  if (error || !srcUrl) {
    return (
      <div
        title={error || 'Image unavailable'}
        className={`group/img relative flex flex-col items-center justify-center gap-1 rounded-2xl border border-rose-200/80 bg-rose-50/50 px-2 py-2 text-center text-xs text-rose-700 dark:border-rose-500/35 dark:bg-rose-950/25 dark:text-rose-300 ${
          compact ? 'h-20 w-20 shrink-0 rounded-xl' : 'min-h-[180px] w-full px-4 py-6 sm:min-h-[220px]'
        } ${className}`}
      >
        {compact && onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(image);
            }}
            aria-label={`Remove ${image.title || image.fileName || 'missing image'}`}
            title="Remove from Chat Assets"
            className="absolute top-1 right-1 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-600/90 text-white shadow-xs transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-500"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={compact ? 'text-[10px] font-medium leading-tight' : 'line-clamp-2 max-w-md'}>
          {compact ? 'Missing file' : error || 'Image unavailable'}
        </span>
      </div>
    );
  }

  return (
    <div
      data-testid={`authenticated-image-${image.id}`}
      className={`group/img relative overflow-hidden rounded-2xl border border-[#d6e0f5] bg-[#0b132b]/5 shadow-[0_6px_22px_-14px_rgba(20,27,58,0.22)] transition-shadow hover:shadow-[0_12px_28px_-14px_rgba(37,99,235,0.28)] dark:border-[#24396b] dark:bg-[#070f24] dark:shadow-[0_10px_28px_-16px_rgba(2,6,23,0.75)] ${
        compact ? 'h-20 w-20 shrink-0 rounded-xl shadow-none' : 'w-full'
      } ${className}`}
    >
      {compact && onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(image);
          }}
          aria-label={`Delete ${image.title || image.fileName || 'image'}`}
          title="Delete image"
          className="absolute top-1 right-1 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0f172a]/75 text-white shadow-xs backdrop-blur-xs transition-colors hover:bg-rose-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onPreview?.(image, srcUrl)}
        aria-label={`Open image preview: ${image.title || image.fileName || image.prompt || 'attachment'}`}
        className={`${
          compact ? 'block h-20 w-20' : 'block w-full text-left'
        } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]`}
      >
        <img
          src={srcUrl}
          alt={image.title || image.prompt || image.fileName || 'OMNI 2.0 visual attachment'}
          className={`block w-full transition-transform duration-200 group-hover/img:scale-[1.01] ${
            compact
              ? 'h-20 w-20 object-cover'
              : image.mimeType === 'image/svg+xml'
                ? 'min-h-[220px] max-h-[460px] bg-[#091229]/5 object-contain sm:min-h-[280px] sm:max-h-[560px] dark:bg-[#060c1d]'
                : 'min-h-[220px] max-h-[440px] object-cover sm:min-h-[280px] sm:max-h-[540px]'
          }`}
        />
      </button>
      {!compact && (
        <div className="flex flex-col gap-2 border-t border-[#e1e8f6] bg-white/95 px-3.5 py-2.5 text-xs sm:px-4 sm:py-3 dark:border-[#1e3160] dark:bg-[#0b1633]/95">
          {isEditingTitle ? (
            <div className="flex min-w-0 items-center gap-1.5">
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
                aria-label="Image title"
                autoFocus
                className="min-w-0 flex-1 rounded-md border border-[#2563eb] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#141b3a] focus:outline-none dark:border-sky-400 dark:bg-[#081127] dark:text-white"
              />
              <button
                type="button"
                disabled={isRenaming}
                onClick={() => void commitRename()}
                aria-label="Save image name"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#2563eb] text-white"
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
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#cfd8ec] text-[#52607a] dark:border-[#24396b] dark:text-slate-300"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 truncate text-[12.5px] font-semibold text-[#1e295b] sm:text-[13px] dark:text-slate-100">
                {image.title || image.fileName ? (
                  image.title || image.fileName
                ) : (
                  <>
                    {image.source === 'generated'
                      ? 'Generated '
                      : image.source === 'edited'
                        ? 'Edited '
                        : 'Uploaded '}
                    {image.source === 'uploaded' ? 'Image' : 'Visual'}
                  </>
                )}
                {image.aspectRatio ? ` · ${image.aspectRatio}` : ''}
                {image.quality === 'uhd' ? ' · UHD 4K' : image.quality === 'hd' ? ' · HD' : ''}
              </div>
              {image.saveStatus && (
                <span
                  data-testid={`image-save-status-${image.id}`}
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    image.saveStatus === 'failed'
                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : image.saveStatus === 'pending' || image.saveStatus === 'saving'
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  {formatSaveStatusLabel(image.saveStatus)}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {onPreview && (
              <button
                type="button"
                onClick={() => onPreview(image, srcUrl)}
                title="Expand preview"
                aria-label="Expand image preview"
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#1e295b] dark:text-slate-300 dark:hover:bg-[#172855] dark:hover:text-white"
              >
                <Expand className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {onEditImage && (
              <button
                type="button"
                onClick={() => onEditImage(image)}
                title="Edit this image with prompt"
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#3730a3] transition-colors hover:bg-[#eef2ff] dark:text-indigo-300 dark:hover:bg-[#172855]"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
            {onRegenerate && (
              <button
                type="button"
                disabled={isRegenerating}
                onClick={() => void handleRegenerateClick()}
                title="Regenerate visual"
                aria-label="Regenerate visual"
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1e295b] transition-colors hover:bg-[#eef2ff] disabled:opacity-50 dark:text-slate-200 dark:hover:bg-[#172855]"
              >
                {isRegenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            {onRename && (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(image.title || image.fileName || image.prompt || 'OMNI Visual');
                  setIsEditingTitle(true);
                }}
                title="Rename visual"
                aria-label="Rename visual"
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#1e295b] dark:text-slate-300 dark:hover:bg-[#172855]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <select
              aria-label="Select image download format"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as ImageExportFormat)}
              className="min-h-[34px] rounded-lg border border-[#d6e0f5] bg-[#f8faff] px-2 py-1 font-mono text-[11px] font-semibold text-[#1e295b] focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-200"
            >
              {IMAGE_EXPORT_FORMAT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              title={`Download as ${exportFormat.toUpperCase()}`}
              aria-label={`Download image as ${exportFormat.toUpperCase()}`}
              className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#1d4ed8] transition-colors hover:bg-[#eff6ff] disabled:opacity-50 dark:text-sky-300 dark:hover:bg-[#172855]"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Download</span>
            </button>
            {onDelete && (
              <button
                type="button"
                data-testid={`image-delete-btn-${image.id}`}
                onClick={() => onDelete(image)}
                title="Delete image"
                aria-label="Delete image"
                className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-rose-50 hover:text-[#be123c] dark:text-slate-300 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
