import { useRef, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { playKeyboardTick } from '../lib/soundEngine';
import {
  ArrowUp,
  AudioLines,
  Bot,
  FileSearch,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from '../types/chat';
import type { GuestConversionReason } from '../lib/guestAccess';
import { AuthenticatedImage } from './AuthenticatedImage';

export type ExecutionMode = 'chat' | 'autonomous';
export type ComposerMediaMode = 'text' | 'image';

const ASPECT_RATIO_OPTIONS: ImageAspectRatio[] = ['1:1', '16:9', '4:3', '3:4', '9:16'];

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  onStartVoice: () => void;
  isLoading: boolean;
  isCompactLandscape?: boolean;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  isGuest?: boolean;
  guestRemainingMessages?: number | null;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
  composerMediaMode?: ComposerMediaMode;
  onChangeComposerMediaMode?: (mode: ComposerMediaMode) => void;
  imageAspectRatio?: ImageAspectRatio;
  onChangeImageAspectRatio?: (ratio: ImageAspectRatio) => void;
  imageQuality?: ImageQualityTier;
  onChangeImageQuality?: (quality: ImageQualityTier) => void;
  pendingImages?: ChatImageAttachment[];
  isUploadingImage?: boolean;
  onUploadImages?: (files: FileList) => void;
  onRemovePendingImage?: (mediaId: string) => void;
  editingSourceImage?: ChatImageAttachment | null;
  onClearEditingSourceImage?: () => void;
  onOpenDocumentPicker?: (tab: 'device' | 'cloud') => void;
  isAnalyzingDoc?: boolean;
  onAnalyzeDocumentFile?: (file: File) => void;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onCancel,
  onStartVoice,
  isLoading,
  isCompactLandscape = false,
  executionMode,
  onChangeExecutionMode,
  isGuest = false,
  guestRemainingMessages = null,
  onRequestGuestConversion,
  composerMediaMode = 'text',
  onChangeComposerMediaMode,
  imageAspectRatio = '1:1',
  onChangeImageAspectRatio,
  imageQuality = 'standard',
  onChangeImageQuality,
  pendingImages = [],
  isUploadingImage = false,
  onUploadImages,
  onRemovePendingImage,
  editingSourceImage = null,
  onClearEditingSourceImage,
  onOpenDocumentPicker,
  isAnalyzingDoc = false,
  onAnalyzeDocumentFile,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const analyzeDocInputRef = useRef<HTMLInputElement | null>(null);

  const canSend =
    !isGuest &&
    !isLoading &&
    !isUploadingImage &&
    (Boolean(value.trim()) || (composerMediaMode === 'text' && pendingImages.length > 0));

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isGuest) {
      onRequestGuestConversion?.('ai_chat');
      return;
    }
    if (canSend) {
      onSubmit();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isGuest) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        onRequestGuestConversion?.('ai_chat');
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  };

  const handleImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0 && onUploadImages) {
      onUploadImages(e.target.files);
    }
    e.target.value = '';
  };

  const isImageStudioActive = executionMode === 'chat' && composerMediaMode === 'image';

  return (
    <div
      className={`omni-surface-composer border-t ${
        isCompactLandscape ? 'px-3.5 py-1.5 sm:px-6 sm:py-2' : 'px-3.5 py-3 sm:px-6 sm:py-4 lg:px-10'
      }`}
    >
      <div className="mx-auto max-w-3xl xl:max-w-[54rem]">
        {/* Primary Operating Mode Switch: Chat / Automation + Image Studio toggle */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
            isCompactLandscape ? 'mb-1.5' : 'mb-2.5'
          }`}
        >
          <div
            role="group"
            aria-label="Operating mode"
            className="inline-flex h-9 min-w-0 items-center gap-0.5 rounded-xl border border-slate-200/80 bg-white/85 p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_-4px_rgba(15,23,42,0.08)] backdrop-blur-md sm:h-8 shrink-0 dark:border-sky-400/18 dark:bg-[#0b1633]/85"
          >
            <button
              type="button"
              disabled={isLoading}
              aria-pressed={executionMode === 'chat'}
              onClick={() => {
                if (isGuest) {
                  onRequestGuestConversion?.('ai_chat');
                  return;
                }
                onChangeExecutionMode('chat');
              }}
              className={`inline-flex h-full items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                executionMode === 'chat' && !isGuest
                  ? 'omni-btn-primary text-white'
                  : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Chat</span>
              {isGuest && <Lock className="h-3 w-3 opacity-65 shrink-0" aria-hidden="true" />}
            </button>
            <button
              type="button"
              disabled={isLoading}
              aria-pressed={executionMode === 'autonomous'}
              data-testid="composer-automation-mode-btn"
              onClick={() => {
                if (isGuest) {
                  onRequestGuestConversion?.('autonomous');
                  return;
                }
                onChangeExecutionMode('autonomous');
              }}
              className={`inline-flex h-full items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                executionMode === 'autonomous' && !isGuest
                  ? 'omni-btn-primary text-white'
                  : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Automation</span>
              {isGuest && <Lock className="h-3 w-3 opacity-65 shrink-0" aria-hidden="true" />}
            </button>
          </div>

          {executionMode === 'chat' && onChangeComposerMediaMode && (
            <button
              type="button"
              disabled={isLoading}
              data-testid="composer-image-studio-btn"
              aria-pressed={isImageStudioActive}
              onClick={() => {
                if (isGuest) {
                  onRequestGuestConversion?.('image_studio');
                  return;
                }
                onChangeComposerMediaMode(isImageStudioActive ? 'text' : 'image');
              }}
              className={`inline-flex h-9 sm:h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-all whitespace-nowrap backdrop-blur-md ${
                isImageStudioActive && !isGuest
                  ? 'border-[#2563eb]/60 bg-[#eff6ff]/95 text-[#1d4ed8] shadow-[0_2px_10px_-4px_rgba(37,99,235,0.28)] dark:border-sky-400/60 dark:bg-[#122654]/90 dark:text-sky-200'
                  : 'border-slate-200/80 bg-white/85 text-[#334155] hover:border-[#6366f1]/45 hover:bg-white dark:border-sky-400/18 dark:bg-[#0b1633]/85 dark:text-slate-200 dark:hover:bg-[#15244d]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {isImageStudioActive && !isGuest ? (
                <span>Image Studio On</span>
              ) : (
                <>
                  <span className="sm:hidden">Image</span>
                  <span className="hidden sm:inline">Create / Edit Image</span>
                </>
              )}
              {isGuest && <Lock className="h-3 w-3 opacity-65 shrink-0" aria-hidden="true" />}
            </button>
          )}
        </div>

        {/* Image Studio parameters bar (Aspect ratio + Quality) */}
        {isImageStudioActive && (
          <div
            data-testid="image-studio-controls"
            className="omni-glass-card mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-xl px-3 py-1.5 text-[11px]"
          >
            <div className="flex shrink-0 items-center gap-1">
              <span className="mr-0.5 font-semibold uppercase tracking-wider text-[10px] text-[#52607a] dark:text-slate-400">Ratio</span>
              {ASPECT_RATIO_OPTIONS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onChangeImageAspectRatio?.(ratio)}
                  className={`rounded-md px-1.5 py-0.5 font-mono font-semibold transition-all ${
                    imageAspectRatio === ratio
                      ? 'bg-[#2563eb] text-white shadow-[0_2px_6px_-2px_rgba(37,99,235,0.45)] dark:bg-sky-400 dark:text-slate-950'
                      : 'text-[#475569] hover:bg-slate-200/60 hover:text-[#0f172a] dark:text-slate-300 dark:hover:bg-[#182c5c] dark:hover:text-white'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>

            <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-slate-200/55 p-0.5 dark:bg-[#081229]">
              {(['standard', 'hd', 'uhd'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  data-testid={`image-quality-${tier}-btn`}
                  aria-pressed={imageQuality === tier}
                  title={
                    tier === 'uhd'
                      ? 'UHD 4K Ultra Detail (Up to 3840×2160 · Free Tier)'
                      : tier === 'hd'
                        ? 'HD Full Detail (Up to 1920×1080 · Free Tier)'
                        : 'Standard Speed (Up to 1280×720 · Free Tier)'
                  }
                  onClick={() => onChangeImageQuality?.(tier)}
                  className={`rounded-md px-2 py-0.5 font-semibold uppercase transition-all ${
                    imageQuality === tier
                      ? 'bg-[#1e295b] text-white shadow-xs dark:bg-sky-400 dark:text-slate-950'
                      : 'text-[#52607a] hover:text-[#141b3a] dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tier === 'uhd' ? 'UHD' : tier === 'hd' ? 'HD' : 'Std'}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Attached / Editing Image Preview Strip */}
        {(pendingImages.length > 0 || editingSourceImage || isUploadingImage) && (
          <div
            data-testid="composer-image-strip"
            className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#d6e0f5] bg-white/95 px-3 py-2 dark:border-[#233768] dark:bg-[#0c1631]"
          >
            {editingSourceImage && (
              <div className="flex items-center gap-2 rounded-xl border border-[#93c5fd] bg-[#eff6ff] p-1.5 pr-2.5 dark:border-sky-400/50 dark:bg-[#122654]">
                <AuthenticatedImage image={editingSourceImage} compact />
                <div className="min-w-0 text-xs">
                  <span className="block font-semibold text-[#1e3a8a] dark:text-sky-200">
                    Editing Visual
                  </span>
                  <span className="block max-w-[160px] truncate text-[11px] text-[#475569] dark:text-slate-300">
                    {editingSourceImage.fileName || editingSourceImage.prompt || 'Selected image'}
                  </span>
                </div>
                {onClearEditingSourceImage && (
                  <button
                    type="button"
                    onClick={onClearEditingSourceImage}
                    aria-label="Clear source image"
                    className="rounded-lg p-1 text-[#52607a] hover:bg-white hover:text-[#be123c] dark:text-slate-300 dark:hover:bg-[#0b1530]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {pendingImages.map((img) => (
              <div
                key={img.id}
                className="flex items-center gap-2 rounded-xl border border-[#dce3f2] bg-[#f8faff] p-1.5 pr-2.5 dark:border-[#233768] dark:bg-[#09132c]"
              >
                <AuthenticatedImage image={img} compact />
                <div className="min-w-0 text-xs">
                  <span className="block max-w-[140px] truncate font-medium text-[#141b3a] dark:text-slate-100">
                    {img.fileName || 'Image attached'}
                  </span>
                  <span className="block text-[10px] text-[#52607a] dark:text-slate-400">
                    Vision ready
                  </span>
                </div>
                {onRemovePendingImage && (
                  <button
                    type="button"
                    onClick={() => onRemovePendingImage(img.id)}
                    aria-label={`Remove image ${img.fileName || ''}`}
                    className="rounded-lg p-1 text-[#52607a] hover:bg-rose-50 hover:text-[#be123c] dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}

            {isUploadingImage && (
              <div className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-[#2563eb] dark:text-sky-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Uploading image…</span>
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          className={`omni-composer-frame flex items-end gap-1.5 sm:gap-2 rounded-2xl border ${
            isCompactLandscape ? 'p-1.5' : 'p-2'
          }`}
        >
          {/* Left Attachment Triggers */}
          {executionMode === 'chat' && (
            <div className="flex items-center gap-1 shrink-0 pb-0.5">
              {onOpenDocumentPicker && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    if (isGuest) {
                      onRequestGuestConversion?.('file_operations');
                      return;
                    }
                    onOpenDocumentPicker('device');
                  }}
                  aria-label={isGuest ? 'Attach documents (account required)' : 'Attach documents'}
                  title={isGuest ? 'Register for free to attach documents' : 'Attach documents (PDF, DOCX, XLSX, TXT, Code)'}
                  className={`inline-flex items-center justify-center rounded-xl border border-transparent text-[#52607a] transition-colors hover:border-[#cfd8ec] hover:bg-[#eef2ff] hover:text-[#1e295b] disabled:opacity-50 dark:text-slate-300 dark:hover:border-[#24396b] dark:hover:bg-[#15244d] dark:hover:text-white ${
                    isCompactLandscape ? 'h-8 w-8' : 'h-9 w-9'
                  }`}
                >
                  <Paperclip className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              {onAnalyzeDocumentFile && (
                <>
                  <input
                    ref={analyzeDocInputRef}
                    type="file"
                    accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) onAnalyzeDocumentFile(file);
                    }}
                    className="hidden"
                    data-testid="composer-analyze-doc-input"
                  />
                  <button
                    type="button"
                    disabled={isLoading || isAnalyzingDoc}
                    onClick={() => {
                      if (isGuest) {
                        onRequestGuestConversion?.('file_operations');
                        return;
                      }
                      analyzeDocInputRef.current?.click();
                    }}
                    data-testid="composer-analyze-doc-btn"
                    aria-label="Quick analyze PDF, Word, Excel, or PowerPoint"
                    title="Quick analyze PDF, DOCX, XLSX, or PPTX"
                    className={`inline-flex items-center justify-center rounded-xl border border-transparent text-[#52607a] transition-colors hover:border-[#cfd8ec] hover:bg-[#eef2ff] hover:text-[#1e295b] disabled:opacity-50 dark:text-slate-300 dark:hover:border-[#24396b] dark:hover:bg-[#15244d] dark:hover:text-white ${
                      isCompactLandscape ? 'h-8 w-8' : 'h-9 w-9'
                    }`}
                  >
                    {isAnalyzingDoc ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#4f46e5]" aria-hidden="true" />
                    ) : (
                      <FileSearch className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
              {onUploadImages && (
                <>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={handleImageFileChange}
                    className="hidden"
                    data-testid="composer-image-file-input"
                  />
                  <button
                    type="button"
                    disabled={isLoading || isUploadingImage}
                    onClick={() => {
                      if (isGuest) {
                        onRequestGuestConversion?.('image_studio');
                        return;
                      }
                      imageInputRef.current?.click();
                    }}
                    data-testid="composer-upload-image-btn"
                    aria-label={isGuest ? 'Upload image (account required)' : 'Upload image for vision or editing'}
                    title={isGuest ? 'Register for free to upload and edit images' : 'Upload PNG, JPEG, or WEBP image'}
                    className={`inline-flex items-center justify-center rounded-xl border border-transparent text-[#52607a] transition-colors hover:border-[#cfd8ec] hover:bg-[#eef2ff] hover:text-[#1e295b] disabled:opacity-50 dark:text-slate-300 dark:hover:border-[#24396b] dark:hover:bg-[#15244d] dark:hover:text-white ${
                      isCompactLandscape ? 'h-8 w-8' : 'h-9 w-9'
                    }`}
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={isCompactLandscape ? 1 : 2}
            value={isGuest ? '' : value}
            readOnly={isGuest}
            onClick={() => {
              if (isGuest) {
                onRequestGuestConversion?.('ai_chat');
              }
            }}
            onChange={(e) => {
              if (isGuest) {
                onRequestGuestConversion?.('ai_chat');
                return;
              }
              if (e.target.value.length > value.length) {
                playKeyboardTick();
              }
              onChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            aria-label={
              isGuest
                ? 'AI Chat locked in guest overview mode'
                : executionMode === 'autonomous'
                  ? 'Enter automation objective'
                  : isImageStudioActive
                    ? 'Describe image to generate or edit'
                    : 'Message OMNI 2.0'
            }
            placeholder={
              isGuest
                ? 'Register for free or log in to unlock AI Chat, Document Studio, Image Studio & Automation...'
                : executionMode === 'autonomous'
                  ? 'Describe your goal to run an automated workflow...'
                  : isImageStudioActive
                    ? editingSourceImage
                      ? 'Describe edits for this image...'
                      : 'Describe the image you want to create...'
                    : 'Ask OMNI 2.0 anything...'
            }
            className={`flex-1 resize-none bg-transparent px-2 text-[#141b3a] placeholder:text-[#7c89a3] focus:outline-none disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-400 ${
              isCompactLandscape
                ? 'max-h-24 min-h-[34px] py-1 text-sm leading-snug'
                : 'max-h-40 min-h-[42px] py-1.5 text-[14px] sm:text-[15px] leading-relaxed'
            } ${isGuest ? 'cursor-pointer' : ''}`}
          />
          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              if (isGuest) {
                onRequestGuestConversion?.('ai_chat');
                return;
              }
              onStartVoice();
            }}
            aria-label={isGuest ? 'Voice chat (account required)' : 'Start voice conversation'}
            title={isGuest ? 'Register for free to unlock Voice Live' : 'Start voice conversation'}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-[#cfd8ec] bg-[#f2f5fc] px-2.5 text-xs font-medium text-[#1e295b] transition-all duration-150 hover:border-[#6366f1]/55 hover:bg-[#e7edfb] hover:text-[#141b3a] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 dark:border-[#24396b] dark:bg-[#111f42] dark:text-slate-100 dark:hover:border-indigo-400/60 dark:hover:bg-[#182c5c] dark:hover:text-indigo-100 ${
              isCompactLandscape ? 'h-8' : 'h-10 sm:px-3.5'
            }`}
          >
            <AudioLines className="h-4 w-4 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
            <span className="hidden sm:inline">Voice</span>
            {isGuest && <Lock className="hidden sm:inline h-3 w-3 opacity-65 shrink-0" aria-hidden="true" />}
          </button>
          {isLoading && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Stop response"
              title="Stop generating"
              data-testid="stop-generation-btn"
              className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#cfd8ec] bg-[#eef2ff] text-[#3730a3] transition-all duration-150 hover:border-[#6366f1]/60 hover:bg-[#e0e7ff] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/70 ${
                isCompactLandscape ? 'h-8 w-8' : 'h-10 w-10'
              }`}
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!isGuest && !canSend}
              data-testid="composer-submit-btn"
              aria-label={
                isGuest
                  ? 'Unlock AI Chat'
                  : executionMode === 'autonomous'
                    ? 'Run automation'
                    : isImageStudioActive
                      ? 'Generate visual'
                      : 'Send message'
              }
              className={`omni-btn-primary inline-flex shrink-0 items-center justify-center rounded-xl active:scale-[0.96] disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#e4e9f5] disabled:text-[#6b7894] disabled:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:disabled:bg-none dark:disabled:bg-[#192852] dark:disabled:text-slate-300 ${
                isCompactLandscape ? 'h-8 w-8' : 'h-10 w-10'
              }`}
            >
              {isGuest ? (
                <Lock className="h-4 w-4" aria-hidden="true" />
              ) : isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : isImageStudioActive ? (
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </form>
        {!isCompactLandscape && (
          <p className="mt-2 text-center text-[11px] font-medium text-[#52607a] dark:text-slate-400">
            {isGuest
              ? 'Guest Overview Mode · Register for free or log in to unlock AI Chat and all studios'
              : typeof guestRemainingMessages === 'number' && isGuest
                ? `Guest Overview Mode`
                : executionMode === 'autonomous'
                  ? 'Automation Mode · Plans, executes, and verifies your objective automatically'
                  : isImageStudioActive
                    ? 'Image Studio · Describe a scene to generate or attach/pick an image to edit'
                    : 'Enter to send · Shift+Enter for new line'}
          </p>
        )}
      </div>
    </div>
  );
}
