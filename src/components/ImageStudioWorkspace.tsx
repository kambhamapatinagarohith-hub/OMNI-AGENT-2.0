import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Download,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from '../types/chat';
import {
  editImageApi,
  generateImageApi,
  GuestRestrictedError,
  uploadMediaImageApi,
} from '../lib/autonomousClient';
import { assetPersistenceEngine } from '../lib/assetPersistenceQueue';
import { formatSaveStatusLabel, generatePersistenceKey } from '../lib/creationsShared';
import type { GuestConversionReason } from '../lib/guestAccess';
import {
  IMAGE_EXPORT_FORMAT_OPTIONS,
  type ImageExportFormat,
} from '../lib/imageExportClient';
import {
  AuthenticatedImage,
  downloadAuthenticatedImage,
} from './AuthenticatedImage';

interface ImageStudioWorkspaceProps {
  images: ChatImageAttachment[];
  aspectRatio: ImageAspectRatio;
  onChangeAspectRatio: (ratio: ImageAspectRatio) => void;
  quality: ImageQualityTier;
  onChangeQuality: (tier: ImageQualityTier) => void;
  initialEditImage?: ChatImageAttachment | null;
  activeConversationId?: string;
  onClearInitialEditImage?: () => void;
  onImageProduced: (image: ChatImageAttachment, caption?: string) => void;
  onRenameImage?: (image: ChatImageAttachment, newTitle: string) => Promise<void> | void;
  onRegenerateImage?: (image: ChatImageAttachment) => Promise<void> | void;
  onDeleteImage?: (image: ChatImageAttachment) => void;
  onNotify: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
}

const ASPECT_RATIO_OPTIONS: ImageAspectRatio[] = ['1:1', '16:9', '4:3', '3:4', '9:16'];

const QUICK_IMAGE_PROMPTS = [
  'Minimalist architectural glass pavilion at blue hour, crisp reflections, editorial photography',
  'Isometric 3D enterprise cloud topology diagram in deep navy and electric cyan',
  'Clean studio product hero shot of matte cobalt hardware module on soft slate surface',
  'Modern geometric brand emblem with precision vector symmetry on dark indigo backdrop',
];

export function ImageStudioWorkspace({
  images,
  aspectRatio,
  onChangeAspectRatio,
  quality,
  onChangeQuality,
  initialEditImage = null,
  activeConversationId,
  onClearInitialEditImage,
  onImageProduced,
  onRenameImage,
  onRegenerateImage,
  onDeleteImage,
  onNotify,
  onRequestGuestConversion,
}: ImageStudioWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [sourceImage, setSourceImage] = useState<ChatImageAttachment | null>(
    initialEditImage
  );
  const [selectedImage, setSelectedImage] = useState<ChatImageAttachment | null>(
    initialEditImage ?? images[0] ?? null
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<ImageExportFormat | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialEditImage) {
      setSourceImage(initialEditImage);
      setSelectedImage(initialEditImage);
    }
  }, [initialEditImage]);

  const resolvedSelected = selectedImage
    ? images.find((img) => img.id === selectedImage.id) ?? selectedImage
    : null;
  const activePreview = resolvedSelected ?? images[0] ?? null;

  const handleUploadSource = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const file = files[0];
    const mime = file.type.toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      setError('Unsupported image format. Upload PNG, JPEG, or WebP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Image exceeds the 8 MB upload limit.');
      return;
    }

    setError(null);
    setIsUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
        reader.readAsDataURL(file);
      });
      const idempotencyKey = generatePersistenceKey('imgupload');
      const uploaded = await uploadMediaImageApi({
        base64Data: dataUrl,
        mimeType: mime,
        fileName: file.name,
        conversationId: activeConversationId,
        sourceStudio: 'image_studio',
        idempotencyKey,
      });
      void assetPersistenceEngine.registerGeneratedAsset({
        kind: 'image',
        assetId: uploaded.id,
        title: uploaded.title || uploaded.fileName || file.name,
        fileName: uploaded.fileName || file.name,
        format: uploaded.mimeType.split('/')[1] || 'png',
        sourceStudio: 'image_studio',
        conversationId: uploaded.conversationId ?? activeConversationId,
        idempotencyKey: uploaded.idempotencyKey || idempotencyKey,
        recoveryPayload: {
          fallbackMimeType: mime,
          fallbackSvgOrBase64: dataUrl,
        },
      });
      setSourceImage(uploaded);
      setSelectedImage(uploaded);
      onImageProduced(uploaded, `Uploaded ${uploaded.fileName || 'source visual'}`);
      onNotify('success', 'Source image ready & automatically saved to your records.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 3) {
      setError('Please describe the visual you want to generate or edit.');
      return;
    }
    setError(null);
    setIsGenerating(true);
    const idempotencyKey = generatePersistenceKey(sourceImage ? 'imgedit' : 'imgstudio');
    try {
      const result = sourceImage
        ? await editImageApi({
            prompt: trimmed,
            sourceMediaId: sourceImage.id,
            aspectRatio,
            quality,
            conversationId: activeConversationId,
            sourceStudio: 'image_studio',
            idempotencyKey,
          })
        : await generateImageApi({
            prompt: trimmed,
            aspectRatio,
            quality,
            conversationId: activeConversationId,
            sourceStudio: 'image_studio',
            idempotencyKey,
          });
      void assetPersistenceEngine.registerGeneratedAsset({
        kind: 'image',
        assetId: result.image.id,
        title: result.image.title || result.image.fileName || trimmed.slice(0, 64),
        fileName: result.image.fileName || `${result.image.id}.png`,
        format: result.image.mimeType.split('/')[1]?.replace('+xml', '') || 'png',
        sourceStudio: 'image_studio',
        conversationId: result.image.conversationId ?? activeConversationId,
        idempotencyKey: result.image.idempotencyKey || idempotencyKey,
        recoveryPayload: {
          sourcePrompt: trimmed,
          aspectRatio,
          quality,
          fallbackMimeType: result.image.mimeType,
        },
      });
      setSelectedImage(result.image);
      onImageProduced(result.image, result.caption);
      onNotify(
        'success',
        sourceImage
          ? 'Image edit completed & automatically saved to your records.'
          : 'Generated visual & automatically saved to your records.'
      );
      setPrompt('');
    } catch (err) {
      if (err instanceof GuestRestrictedError) {
        onRequestGuestConversion?.(err.conversionReason);
      }
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleMultiFormatExport = async (
    targetImage: ChatImageAttachment,
    format: ImageExportFormat
  ) => {
    if (downloadingFormat) return;
    setDownloadingFormat(format);
    try {
      const fileName = await downloadAuthenticatedImage(targetImage, format);
      onNotify('success', `Exported ${fileName}`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Could not export image.'
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  return (
    <div
      data-testid="image-studio-workspace"
      className="flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6"
    >
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce3f2] pb-4 dark:border-[#1d2d57]">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#141b3a] dark:text-white">
              AI Image Studio
            </h1>
            <p className="mt-0.5 text-xs text-[#52607a] dark:text-slate-400">
              Generate Standard, HD, or UHD 4K visuals, edit uploaded images, and export in PNG, JPEG, WebP, or SVG.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Automatically saved to your records
            </span>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-[#3730a3] dark:text-indigo-300">
              {images.length} {images.length === 1 ? 'asset' : 'assets'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Generator & Editor Controls */}
          <form
            onSubmit={(e) => void handleGenerate(e)}
            className="lg:col-span-5 space-y-4 rounded-2xl border border-[#dce3f2] bg-white p-4 sm:p-5 shadow-xs dark:border-[#1f3263] dark:bg-[#0b1533]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#3730a3] dark:text-indigo-300">
                {sourceImage ? 'Edit Source Visual' : 'Generate Visual'}
              </span>
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadSource(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading || isGenerating}
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1 text-[11px] font-semibold text-[#1e295b] hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:bg-[#15244d]"
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Upload Image</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {error}
              </div>
            )}

            {sourceImage && (
              <div className="flex items-center gap-3 rounded-xl border border-[#93c5fd] bg-[#eff6ff] p-2.5 dark:border-sky-400/50 dark:bg-[#122654]">
                <AuthenticatedImage image={sourceImage} compact />
                <div className="min-w-0 flex-1 text-xs">
                  <span className="block font-semibold text-[#1e3a8a] dark:text-sky-200">
                    Editing Reference Active
                  </span>
                  <span className="block truncate text-[11px] text-[#475569] dark:text-slate-300">
                    {sourceImage.fileName || sourceImage.prompt || 'Selected asset'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSourceImage(null);
                    onClearInitialEditImage?.();
                  }}
                  aria-label="Clear source image"
                  className="rounded-lg p-1 text-[#52607a] hover:bg-white hover:text-[#be123c] dark:text-slate-300 dark:hover:bg-[#09132c]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <div>
              <label
                htmlFor="image-studio-prompt"
                className="mb-1 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300"
              >
                {sourceImage ? 'Edit Instruction' : 'Visual Prompt'}
              </label>
              <textarea
                id="image-studio-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  sourceImage
                    ? 'Describe the modifications you want to apply to the reference image...'
                    : 'Describe composition, lighting, colors, subject, and style...'
                }
                className="w-full resize-y rounded-xl border border-[#cfd8ec] bg-[#f8faff] p-3 text-xs leading-relaxed text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100 dark:placeholder:text-slate-400"
              />
            </div>

            {!sourceImage && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-[#52607a] dark:text-slate-400">
                  Prompt Starters
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_IMAGE_PROMPTS.map((sample, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setPrompt(sample)}
                      className="max-w-full truncate rounded-lg border border-[#dce3f2] bg-[#f8faff] px-2.5 py-1 text-[11px] font-medium text-[#1e295b] transition-colors hover:border-[#4f46e5]/50 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0e1b3f] dark:text-slate-200 dark:hover:bg-[#172855]"
                    >
                      {sample.split(',')[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Aspect Ratio & Resolution Quality */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300">
                  Aspect Ratio
                </span>
                <div className="flex flex-wrap gap-1">
                  {ASPECT_RATIO_OPTIONS.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => onChangeAspectRatio(ratio)}
                      className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-[#2563eb] text-white dark:bg-sky-500 dark:text-slate-950'
                          : 'border border-[#dce3f2] bg-[#f8faff] text-[#334155] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-300'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[11px] font-semibold text-[#52607a] dark:text-slate-300">
                  Resolution Tier (Free)
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#dce3f2] bg-[#f8faff] p-1 dark:border-[#24396b] dark:bg-[#081127]">
                  {(['standard', 'hd', 'uhd'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      aria-pressed={quality === tier}
                      onClick={() => onChangeQuality(tier)}
                      className={`rounded-lg py-1 text-[11px] font-semibold uppercase transition-colors ${
                        quality === tier
                          ? 'bg-[#1e295b] text-white dark:bg-sky-400 dark:text-slate-950'
                          : 'text-[#52607a] hover:text-[#141b3a] dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      {tier === 'uhd' ? 'UHD 4K' : tier === 'hd' ? 'HD' : 'Std'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isGenerating || prompt.trim().length < 3}
              data-testid="image-studio-generate-btn"
              className="omni-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{sourceImage ? 'Applying AI Edit…' : 'Rendering Visual…'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{sourceImage ? 'Apply Edit' : 'Generate Visual'}</span>
                </>
              )}
            </button>
          </form>

          {/* Right: Active Preview + Multi-Format Export + Session Gallery */}
          <div className="lg:col-span-7 flex flex-col gap-4 rounded-2xl border border-[#dce3f2] bg-white p-4 sm:p-5 shadow-xs dark:border-[#1f3263] dark:bg-[#0b1533]">
            {activePreview ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-display text-sm font-bold text-[#141b3a] dark:text-white">
                      {activePreview.title || activePreview.fileName || activePreview.prompt || 'Selected Visual'}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#52607a] dark:text-slate-400">
                      <span>
                        {activePreview.aspectRatio ?? '1:1'} ·{' '}
                        {activePreview.quality === 'uhd'
                          ? 'UHD 4K'
                          : activePreview.quality === 'hd'
                            ? 'HD'
                            : 'Standard'}
                      </span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {formatSaveStatusLabel(activePreview.saveStatus ?? 'saved')}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSourceImage(activePreview)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-[#f8faff] px-2.5 py-1.5 text-xs font-semibold text-[#3730a3] hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-indigo-300 dark:hover:bg-[#15244d]"
                  >
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Use for AI Edit</span>
                  </button>
                </div>

                <AuthenticatedImage
                  image={activePreview}
                  onEditImage={(img) => setSourceImage(img)}
                  onRename={onRenameImage}
                  onRegenerate={onRegenerateImage}
                  onDelete={onDeleteImage}
                />

                {/* Multi-format Export Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5ebf7] bg-[#f8faff] px-3 py-2.5 dark:border-[#1e3160] dark:bg-[#081127]">
                  <span className="text-[11px] font-semibold text-[#52607a] dark:text-slate-300">
                    Export Image As:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {IMAGE_EXPORT_FORMAT_OPTIONS.map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        disabled={Boolean(downloadingFormat)}
                        onClick={() => void handleMultiFormatExport(activePreview, fmt.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#1e295b] transition-colors hover:border-[#2563eb] hover:bg-[#eff6ff] hover:text-[#1d4ed8] disabled:opacity-50 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-sky-400 dark:hover:bg-[#15244d]"
                      >
                        {downloadingFormat === fmt.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{fmt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#cfd8ec] bg-[#f8faff]/70 px-6 py-14 text-center dark:border-[#223564] dark:bg-[#081127]/70">
                <ImageIcon className="mb-2.5 h-8 w-8 text-[#94a3b8] dark:text-slate-500" aria-hidden="true" />
                <p className="text-xs font-semibold text-[#1e295b] dark:text-slate-200">
                  No images in studio yet
                </p>
                <p className="mt-1 max-w-sm text-[11px] text-[#52607a] dark:text-slate-400">
                  Describe a scene on the left or upload an image to edit and export across PNG, JPEG, WebP, and SVG.
                </p>
              </div>
            )}

            {images.length > 0 && (
              <div className="space-y-2 border-t border-[#e5ebf7] pt-3 dark:border-[#1e3160]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                  Workspace Visual Gallery ({images.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {images.map((img) => {
                    const isSelected = activePreview?.id === img.id;
                    return (
                      <div
                        key={img.id}
                        className={`overflow-hidden rounded-xl border-2 p-0.5 transition-all ${
                          isSelected
                            ? 'border-[#2563eb] dark:border-sky-400'
                            : 'border-transparent hover:border-[#9fb4e8] dark:hover:border-[#3b5aa3]'
                        }`}
                      >
                        <AuthenticatedImage
                          image={img}
                          compact
                          onPreview={() => setSelectedImage(img)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
