import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  Bot,
  Box,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  HardDrive,
  History,
  ImagePlus,
  Languages,
  Layers,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Orbit,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Type,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { AutonomousTask, GeneratedOutputArtifact } from '../lib/autonomous';
import {
  chunkSpeechText,
  formatShareableExchange,
  stripMarkdownForSpeech,
} from '../lib/chatResponseHelpers';
import type { GeneratedDocumentRecord } from '../lib/documentEngineShared';
import type { AttachedDocument } from '../lib/documents';
import { readDeviceFiles } from '../lib/documentClient';
import {
  IMAGE_EXPORT_FORMAT_OPTIONS,
  type ImageExportFormat,
} from '../lib/imageExportClient';
import {
  computeEditorRows,
  getTurnDeletionScope,
  hasExceededTouchMoveThreshold,
  shouldOpenTouchSheetOnTap,
  TOUCH_LONG_PRESS_MS,
  validateEditedPrompt,
  type DeleteMessageMode,
} from '../lib/messageActions';
import type { QuickPrompt } from '../lib/prompts';
import type { GuestConversionReason } from '../lib/guestAccess';
import {
  collectSessionAssets,
  type ChatSessionArtifactRef,
  type ProjectItem,
} from '../lib/sessions';
import type { ChatImageAttachment, ChatMessage } from '../types/chat';
import {
  AuthenticatedImage,
  downloadAuthenticatedImage,
} from './AuthenticatedImage';
import { AutonomousTaskCard } from './AutonomousTaskCard';
import { renderCategoryIcon } from './DocumentCategoryIcon';
import { GeneratedDocumentCard } from './GeneratedDocumentCard';
import { GuestLockedPanel } from './GuestLockedPanel';
import { MarkdownRenderer } from './MarkdownRenderer';
import { estimateReadTime } from '../lib/readTime';
import {
  classifyErrorHeading,
  STATUS_TONE_STYLES,
  type SemanticStatusTone,
} from '../lib/statusTone';
import { MAX_PROMPT_CHARS } from '../lib/validation';

interface MessageListProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isCompactLandscape?: boolean;
  isGuest?: boolean;
  quickPrompts: QuickPrompt[];
  activeProject: ProjectItem | null;
  attachedDocuments: AttachedDocument[];
  sessionGeneratedDocuments?: GeneratedDocumentRecord[];
  sessionGeneratedImages?: ChatImageAttachment[];
  sessionArtifacts?: ChatSessionArtifactRef[];
  autonomousTasks: AutonomousTask[];
  savedCloudArtifactIds?: Set<string>;
  onInspectDocument?: (doc: GeneratedDocumentRecord) => void;
  onEditGeneratedImage?: (image: ChatImageAttachment) => void;
  onRenameDocument?: (doc: GeneratedDocumentRecord, newTitle: string) => Promise<void> | void;
  onDeleteDocument?: (doc: GeneratedDocumentRecord) => void;
  onRenameImage?: (image: ChatImageAttachment, newTitle: string) => Promise<void> | void;
  onRegenerateImage?: (image: ChatImageAttachment) => Promise<void> | void;
  onDeleteImage?: (image: ChatImageAttachment) => void;
  onTriggerWelcomeUploadImage?: () => void;
  onTriggerWelcomeImageStudio?: () => void;
  onOpenAudioStudio?: () => void;
  onOpen3dStudio?: () => void;
  onOpenAstroStudio?: () => void;
  onSelectQuickPrompt: (prompt: string) => void;
  onRetryLastError?: () => void;
  onOpenDocumentPicker: (tab: 'device' | 'cloud') => void;
  onAttachDroppedDocuments: (docs: AttachedDocument[]) => void;
  onUploadError?: (err: unknown) => void;
  onRemoveDocument: (documentId: string) => void;
  onRemoveChatAsset?: (target: { kind: 'uploaded' | 'artifact'; id: string; title: string }) => void;
  onPreviewDocument: (doc: AttachedDocument) => void;
  onCompleteProject?: (projectId: string) => void;
  onReopenProject?: (projectId: string) => void;
  onOpenProjectHistory?: (projectId: string) => void;
  onApproveTaskStep: (taskId: string, stepId: string, decision: 'approved' | 'rejected') => void;
  onPauseAutonomousTask?: (taskId: string) => void;
  onResumeAutonomousTask: (taskId: string) => void;
  onContinueAutonomousTask?: (taskId: string, followUpObjective: string) => Promise<void> | void;
  onSaveOutputToCloud: (artifact: GeneratedOutputArtifact) => void;
  onDownloadOutput?: (artifact: GeneratedOutputArtifact) => void;
  onOpenAutomationDashboard: () => void;
  onEditMessage?: (messageId: string, newText: string) => Promise<void> | void;
  onDeleteMessage?: (messageId: string, mode: DeleteMessageMode) => Promise<void> | void;
  onRegenerateMessage?: (assistantMessageId: string) => Promise<void> | void;
  onNotify?: (tone: SemanticStatusTone, message: string) => void;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
  onRequestRegister?: () => void;
  onRequestLogin?: () => void;
  onSubmitFeedback?: (payload: {
    messageId: string;
    rating: 'positive' | 'negative';
    category?: 'accuracy' | 'relevance' | 'completeness' | 'formatting' | 'citation' | 'other';
    comment?: string;
    modelId?: string;
    promptVersion?: string;
    specialistName?: string;
    promptSnippet?: string;
    responseSnippet?: string;
  }) => Promise<void> | void;
}

function summarizeForAria(text: string, maxLen = 36): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'message';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen).trimEnd()}…` : cleaned;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatLatency(latencyMs?: number): string | null {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs <= 0) return null;
  if (latencyMs >= 1000) return `${(latencyMs / 1000).toFixed(1)}s`;
  return `${Math.round(latencyMs)}ms`;
}

export function MessageList({
  messages,
  isLoading,
  isCompactLandscape = false,
  isGuest = false,
  quickPrompts,
  activeProject,
  attachedDocuments,
  sessionGeneratedDocuments,
  sessionGeneratedImages,
  sessionArtifacts,
  autonomousTasks,
  savedCloudArtifactIds,
  onInspectDocument,
  onEditGeneratedImage,
  onRenameDocument,
  onDeleteDocument,
  onRenameImage,
  onRegenerateImage,
  onDeleteImage,
  onTriggerWelcomeUploadImage,
  onTriggerWelcomeImageStudio,
  onOpenAudioStudio,
  onOpen3dStudio,
  onOpenAstroStudio,
  onSelectQuickPrompt,
  onRetryLastError,
  onOpenDocumentPicker,
  onAttachDroppedDocuments,
  onUploadError,
  onRemoveDocument,
  onRemoveChatAsset,
  onPreviewDocument,
  onCompleteProject,
  onReopenProject,
  onOpenProjectHistory,
  onApproveTaskStep,
  onPauseAutonomousTask,
  onResumeAutonomousTask,
  onContinueAutonomousTask,
  onSaveOutputToCloud,
  onDownloadOutput,
  onOpenAutomationDashboard,
  onEditMessage,
  onDeleteMessage,
  onRegenerateMessage,
  onNotify,
  onRequestGuestConversion,
  onRequestRegister,
  onRequestLogin,
  onSubmitFeedback,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const autoScrollUntilRef = useRef(0);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const speechRunIdRef = useRef(0);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    image: ChatImageAttachment;
    objectUrl: string;
  } | null>(null);
  const [lightboxExportFormat, setLightboxExportFormat] = useState<ImageExportFormat>('png');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isChatAssetsOpen, setIsChatAssetsOpen] = useState(false);
  const [chatAssetFilter, setChatAssetFilter] = useState<'all' | 'uploads' | 'documents' | 'images'>('all');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [sharedMsgId, setSharedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editOriginalText, setEditOriginalText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedbackOpenId, setFeedbackOpenId] = useState<string | null>(null);
  const [feedbackCategory, setFeedbackCategory] = useState<
    'accuracy' | 'relevance' | 'completeness' | 'formatting' | 'citation' | 'other'
  >('accuracy');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);
  const [transparencyOpenId, setTransparencyOpenId] = useState<string | null>(null);
  const [touchSheetMsgId, setTouchSheetMsgId] = useState<string | null>(null);
  const [pressingMsgId, setPressingMsgId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ msgId: string; x: number; y: number; moved: boolean } | null>(null);
  const longPressFiredRef = useRef(false);
  const userBubbleRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [visibleLimit, setVisibleLimit] = useState(40);
  const conversationRootId = messages[0]?.id ?? '';

  const triggerHaptic = (durationMs: number) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(durationMs);
      }
    } catch {
      // Haptics unavailable in this browser context
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleUserBubblePointerDown = (e: PointerEvent<HTMLDivElement>, msgId: string) => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    clearLongPressTimer();
    longPressFiredRef.current = false;
    touchStartRef.current = { msgId, x: e.clientX, y: e.clientY, moved: false };
    setPressingMsgId(msgId);
    if (typeof window !== 'undefined') {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        if (!touchStartRef.current || touchStartRef.current.moved) return;
        longPressFiredRef.current = true;
        setPressingMsgId(null);
        triggerHaptic(12);
        setTouchSheetMsgId(msgId);
      }, TOUCH_LONG_PRESS_MS);
    }
  };

  const handleUserBubblePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start) return;
    if (hasExceededTouchMoveThreshold(start.x, start.y, e.clientX, e.clientY)) {
      start.moved = true;
      clearLongPressTimer();
      setPressingMsgId(null);
    }
  };

  const handleUserBubblePointerUp = (e: PointerEvent<HTMLDivElement>, msgId: string) => {
    const start = touchStartRef.current;
    clearLongPressTimer();
    setPressingMsgId(null);
    touchStartRef.current = null;
    const hasActiveSelection = Boolean(
      typeof window !== 'undefined' && window.getSelection?.()?.toString().trim()
    );
    const shouldOpen = shouldOpenTouchSheetOnTap({
      pointerType: e.pointerType,
      moved: !start || start.moved,
      longPressTriggered: longPressFiredRef.current,
      hasActiveSelection,
      isBusy: isLoading,
    });
    longPressFiredRef.current = false;
    if (shouldOpen) {
      triggerHaptic(6);
      setTouchSheetMsgId(msgId);
    }
  };

  const handleUserBubblePointerCancel = () => {
    clearLongPressTimer();
    setPressingMsgId(null);
    touchStartRef.current = null;
    longPressFiredRef.current = false;
  };

  const handleSelectBubbleText = (msgId: string) => {
    const el = userBubbleRefs.current.get(msgId);
    if (!el || typeof window === 'undefined' || typeof document === 'undefined') return;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      onNotify?.('info', 'Text selected — tap Copy from your phone menu.');
    } catch {
      // Programmatic selection unavailable
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
    };
  }, []);

  useEffect(() => {
    if (!touchSheetMsgId || typeof window === 'undefined') return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTouchSheetMsgId(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [touchSheetMsgId]);

  useEffect(() => {
    setVisibleLimit(40);
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    setTouchSheetMsgId(null);
  }, [conversationRootId]);

  const hiddenCount =
    messages.length > 45 ? Math.max(0, messages.length - visibleLimit) : 0;
  const renderedMessages =
    hiddenCount > 0 ? messages.slice(hiddenCount) : messages;

  // Close transient edit/delete UI if the referenced message disappears or a stream begins
  useEffect(() => {
    if (isLoading) {
      setEditingMsgId(null);
      setConfirmDeleteId(null);
      setEditError(null);
    }
  }, [isLoading]);

  useEffect(() => {
    if (editingMsgId && !messages.some((m) => m.id === editingMsgId)) {
      setEditingMsgId(null);
      setEditError(null);
    }
    if (confirmDeleteId && !messages.some((m) => m.id === confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
    if (touchSheetMsgId && !messages.some((m) => m.id === touchSheetMsgId)) {
      setTouchSheetMsgId(null);
    }
  }, [messages, editingMsgId, confirmDeleteId, touchSheetMsgId]);

  useEffect(() => {
    if (!editingMsgId) return;
    const el = editTextareaRef.current;
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editingMsgId]);

  const startEditingMessage = (msg: ChatMessage) => {
    if (isLoading) return;
    setConfirmDeleteId(null);
    setEditingMsgId(msg.id);
    setEditDraft(msg.text);
    setEditOriginalText(msg.text);
    setEditError(null);
  };

  const cancelEditingMessage = () => {
    setEditingMsgId(null);
    setEditDraft('');
    setEditOriginalText('');
    setEditError(null);
  };

  const commitEditMessage = (messageId: string) => {
    if (isLoading || !onEditMessage) return;
    const validation = validateEditedPrompt(editDraft, editOriginalText, MAX_PROMPT_CHARS);
    if (!validation.valid) {
      if (validation.unchanged) {
        setEditError('Edit your prompt to generate an updated answer, or press Cancel.');
        return;
      }
      setEditError(validation.error ?? 'Please enter a valid prompt.');
      return;
    }
    setEditingMsgId(null);
    setEditDraft('');
    setEditOriginalText('');
    setEditError(null);
    void onEditMessage(messageId, validation.trimmed);
  };

  const handleEditKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, messageId: string) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEditingMessage();
      return;
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
      e.preventDefault();
      commitEditMessage(messageId);
    }
  };

  const writeToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below for restricted iframe contexts
    }
    try {
      if (typeof document === 'undefined') return false;
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', 'true');
      helper.className = 'fixed -left-[9999px] top-0 opacity-0 pointer-events-none';
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(helper);
      return copied;
    } catch {
      return false;
    }
  };

  const stopReadAloud = () => {
    speechRunIdRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech synthesis cancel errors
      }
    }
    setSpeakingMsgId(null);
  };

  useEffect(() => {
    return () => {
      speechRunIdRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore unmount cleanup error
        }
      }
    };
  }, []);

  useEffect(() => {
    if (speakingMsgId && !messages.some((m) => m.id === speakingMsgId)) {
      stopReadAloud();
    }
  }, [messages, speakingMsgId]);

  const handleToggleReadAloud = (msgId: string, markdownText: string) => {
    if (speakingMsgId === msgId) {
      stopReadAloud();
      return;
    }
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      onNotify?.('warning', 'Read aloud is not supported in this browser.');
      return;
    }

    const plainText = stripMarkdownForSpeech(markdownText);
    const chunks = chunkSpeechText(plainText, 240);
    if (chunks.length === 0) {
      onNotify?.('warning', 'There is no readable text in this response.');
      return;
    }

    stopReadAloud();
    const runId = speechRunIdRef.current;
    setSpeakingMsgId(msgId);

    const speakChunk = (chunkIdx: number) => {
      if (speechRunIdRef.current !== runId) return;
      if (chunkIdx >= chunks.length) {
        setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[chunkIdx]);
      utterance.rate = 1;
      utterance.onend = () => {
        if (speechRunIdRef.current !== runId) return;
        speakChunk(chunkIdx + 1);
      };
      utterance.onerror = (ev) => {
        if (speechRunIdRef.current !== runId) return;
        setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
        if (ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled') {
          onNotify?.('warning', 'Unable to play audio in this browser context.');
        }
      };
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
        onNotify?.('warning', 'Unable to start read aloud right now.');
      }
    };

    speakChunk(0);
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    const ok = await writeToClipboard(text);
    if (ok) {
      setCopiedMsgId(msgId);
      setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1800);
    } else {
      onNotify?.('warning', 'Unable to access clipboard in this browser.');
    }
  };

  const handleShareMessage = async (
    msgId: string,
    params: { prompt?: string; response: string; specialistName?: string }
  ) => {
    const formatted = formatShareableExchange(params);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'OMNI 2.0 Response',
          text: formatted,
        });
        setSharedMsgId(msgId);
        setTimeout(() => {
          setSharedMsgId((prev) => (prev === msgId ? null : prev));
        }, 2000);
        return;
      } catch (err) {
        if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
          return;
        }
        // Fall through to clipboard copy fallback in iframe/desktop browsers
      }
    }
    const ok = await writeToClipboard(formatted);
    if (ok) {
      setSharedMsgId(msgId);
      setTimeout(() => {
        setSharedMsgId((prev) => (prev === msgId ? null : prev));
      }, 2000);
      onNotify?.('success', 'Response copied — ready to share.');
    } else {
      onNotify?.('warning', 'Unable to share or copy in this browser.');
    }
  };

  const lastMsg = messages[messages.length - 1];
  const linkedTask = lastMsg?.autonomousTaskId
    ? autonomousTasks.find((t) => t.id === lastMsg.autonomousTaskId)
    : undefined;
  const streamSignature = `${lastMsg?.id ?? ''}:${lastMsg?.text.length ?? 0}:${
    lastMsg?.images?.length ?? 0
  }:${lastMsg?.toolCalls?.length ?? 0}:${linkedTask?.updatedAt ?? ''}`;

  const handleScrollMessages = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 120;
    const movedUpward = el.scrollTop < lastScrollTopRef.current - 4;
    const inAutoScrollWindow = Date.now() < autoScrollUntilRef.current;
    lastScrollTopRef.current = el.scrollTop;

    if (nearBottom) {
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
      return;
    }

    if (movedUpward || !inAutoScrollWindow) {
      isNearBottomRef.current = false;
      setShowJumpToLatest(true);
    }
  };

  const scrollToLatest = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    isNearBottomRef.current = true;
    autoScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 500 : 180);
    setShowJumpToLatest(false);
    if (behavior === 'auto' && el) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    } else {
      bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
    }
  };

  useEffect(() => {
    if (messages.length === 0) return;
    const el = scrollContainerRef.current;
    const userJustSent = lastMsg?.role === 'user';
    if (userJustSent) {
      isNearBottomRef.current = true;
      autoScrollUntilRef.current = Date.now() + 500;
      setShowJumpToLatest(false);
      if (el) {
        el.scrollTop = el.scrollHeight;
        lastScrollTopRef.current = el.scrollTop;
      } else {
        bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      }
      return;
    }
    if (isNearBottomRef.current) {
      autoScrollUntilRef.current = Date.now() + 450;
      setShowJumpToLatest(false);
      if (el) {
        el.scrollTop = el.scrollHeight;
        lastScrollTopRef.current = el.scrollTop;
      } else {
        bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      }
    }
  }, [messages.length, isLoading, streamSignature, lastMsg?.role]);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (isGuest) return;
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      setIsDraggingFiles(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDraggingFiles(false);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    if (isGuest) {
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        setIsDraggingFiles(false);
        onRequestGuestConversion?.('file_operations');
      }
      return;
    }
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      setIsDraggingFiles(false);
      try {
        const parsed = await readDeviceFiles(e.dataTransfer.files);
        if (parsed.length > 0) {
          onAttachDroppedDocuments(parsed);
        } else {
          onUploadError?.(new Error('Unsupported or empty file dropped.'));
        }
      } catch (err) {
        onUploadError?.(err);
      }
    } else {
      setIsDraggingFiles(false);
    }
  };

  const sessionAssets = useMemo(
    () =>
      collectSessionAssets({
        id: activeProject?.id ?? 'active',
        title: '',
        messages,
        pinned: false,
        projectId: activeProject?.id ?? null,
        createdAt: '',
        updatedAt: '',
        attachedDocuments,
        generatedDocuments: sessionGeneratedDocuments,
        generatedImages: sessionGeneratedImages,
        artifacts: sessionArtifacts,
      }),
    [
      activeProject?.id,
      messages,
      attachedDocuments,
      sessionGeneratedDocuments,
      sessionGeneratedImages,
      sessionArtifacts,
    ]
  );

  const attachedDocById = useMemo(
    () => new Map(attachedDocuments.map((d) => [d.id, d])),
    [attachedDocuments]
  );

  const showDocumentBar =
    !isGuest && (Boolean(activeProject) || attachedDocuments.length > 0 || sessionAssets.totalCount > 0);

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {isDraggingFiles && (
        <div className="omni-notice-enter pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#4f46e5] bg-[#eef2ff]/95 text-center shadow-sm backdrop-blur-xs dark:border-indigo-400 dark:bg-[#0d1738]/95">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#dbeafe] text-[#1d4ed8] ring-1 ring-[#bfdbfe] dark:bg-indigo-500/20 dark:text-indigo-200 dark:ring-indigo-400/30">
            <Upload className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[#141b3a] dark:text-white">
            Drop documents to attach to {activeProject ? activeProject.name : 'current chat'}
          </p>
          <p className="mt-1 text-xs text-[#52607a] dark:text-slate-300">
            PDF, Word, Excel, CSV, PowerPoint, Markdown, JSON, Code, Images &amp; more
          </p>
        </div>
      )}

      {showDocumentBar && (
        <div
          className={`border-b border-[#d9e1f2] bg-[#f1f4fb]/90 backdrop-blur-xs dark:border-[#1d2d57] dark:bg-[#09122a]/90 ${
            isCompactLandscape ? 'px-3.5 py-1.5 sm:px-6' : 'px-3.5 py-2.5 sm:px-6 lg:px-10'
          }`}
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-1.5 xl:max-w-[54rem]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs">
                <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                <span className="truncate font-semibold text-[#141b3a] dark:text-slate-100">
                  {activeProject ? activeProject.name : attachedDocuments.length > 0 ? 'Chat Documents' : 'Chat Assets'}
                </span>
                <span className="font-mono text-[11px] text-[#52607a] tabular-nums dark:text-slate-400">
                  · {attachedDocuments.length > 0
                    ? `${attachedDocuments.length} ${attachedDocuments.length === 1 ? 'file' : 'files'}`
                    : `${sessionAssets.totalCount} saved`}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeProject && onOpenProjectHistory && (
                  <button
                    type="button"
                    data-testid="active-project-history-btn"
                    onClick={() => onOpenProjectHistory(activeProject.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d1daf0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#2b364f] shadow-2xs transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] hover:text-[#1e295b] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100"
                  >
                    <History className="h-3 w-3 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                    <span>History</span>
                  </button>
                )}
                {activeProject &&
                  (activeProject.status === 'completed' ? (
                    onReopenProject && (
                      <button
                        type="button"
                        data-testid="active-project-reopen-btn"
                        onClick={() => onReopenProject(activeProject.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-[#3730a3] transition-colors hover:bg-indigo-100 dark:border-indigo-400/35 dark:bg-indigo-500/15 dark:text-indigo-200"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reopen</span>
                      </button>
                    )
                  ) : (
                    onCompleteProject && (
                      <button
                        type="button"
                        data-testid="active-project-complete-btn"
                        onClick={() => onCompleteProject(activeProject.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>Complete</span>
                      </button>
                    )
                  ))}
                {sessionAssets.totalCount > 0 && (
                  <button
                    type="button"
                    data-testid="chat-assets-toggle-btn"
                    onClick={() => setIsChatAssetsOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium shadow-2xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                      isChatAssetsOpen
                        ? 'border-[#4f46e5]/70 bg-[#eef2ff] text-[#3730a3] dark:border-indigo-400/70 dark:bg-[#1a2b5d] dark:text-indigo-200'
                        : 'border-[#d1daf0] bg-white text-[#2b364f] hover:border-[#6366f1]/60 hover:bg-[#eef2ff] hover:text-[#1e295b] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/70 dark:hover:bg-[#15244d] dark:hover:text-indigo-200'
                    }`}
                  >
                    <Layers className="h-3 w-3 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                    <span>Assets ({sessionAssets.totalCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenDocumentPicker('device')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d1daf0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#2b364f] shadow-2xs transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/70 dark:hover:bg-[#15244d] dark:hover:text-indigo-200"
                >
                  <HardDrive className="h-3 w-3 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                  <span>Browse Device</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDocumentPicker('cloud')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d1daf0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#2b364f] shadow-2xs transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/70 dark:hover:bg-[#15244d] dark:hover:text-indigo-200"
                >
                  <Cloud className="h-3 w-3 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                  <span>Cloud Formats</span>
                </button>
              </div>
            </div>

            {isChatAssetsOpen && sessionAssets.totalCount > 0 && (
              <div
                data-testid="chat-assets-panel"
                className="mt-1 rounded-xl border border-[#d1daf0] bg-white/95 p-2.5 shadow-xs dark:border-[#243766] dark:bg-[#0b1633]/95"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {([
                      { id: 'all', label: `All (${sessionAssets.totalCount})` },
                      { id: 'uploads', label: `Uploads (${sessionAssets.uploadCount})` },
                      { id: 'documents', label: `Docs (${sessionAssets.docCount})` },
                      { id: 'images', label: `Images (${sessionAssets.imageCount})` },
                    ] as const).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setChatAssetFilter(tab.id)}
                        className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                          chatAssetFilter === tab.id
                            ? 'bg-[#3730a3] text-white dark:bg-indigo-500 dark:text-white'
                            : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#1e295b] dark:text-slate-300 dark:hover:bg-[#15244d]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsChatAssetsOpen(false)}
                    aria-label="Close chat assets panel"
                    className="rounded p-0.5 text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#15244d] dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-0.5">
                  {(chatAssetFilter === 'all' || chatAssetFilter === 'images') && sessionAssets.images.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {sessionAssets.images.map((img) => (
                        <div key={img.id} className="min-w-0">
                          <AuthenticatedImage
                            image={img}
                            compact
                            onPreview={(previewImg, objectUrl) =>
                              setLightboxImage({ image: previewImg, objectUrl })
                            }
                            onEditImage={onEditGeneratedImage}
                            onRename={onRenameImage}
                            onRegenerate={onRegenerateImage}
                            onDelete={onDeleteImage}
                            className="h-16 w-full"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {(chatAssetFilter === 'all' || chatAssetFilter === 'documents') &&
                    (sessionAssets.generatedDocuments.length > 0 || sessionAssets.artifacts.length > 0) && (
                      <div className="flex flex-wrap gap-1.5">
                        {sessionAssets.generatedDocuments.map((doc) => (
                          <div
                            key={doc.id}
                            className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#d4ddf2] bg-[#f6f8fe] pl-2.5 pr-1 py-1 text-[11px] font-medium text-[#141b3a] transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0f1f45] dark:text-slate-100 dark:hover:border-indigo-400/70"
                          >
                            <button
                              type="button"
                              onClick={() => onInspectDocument?.(doc)}
                              title={`Open ${doc.title}`}
                              className="flex min-w-0 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5]"
                            >
                              <FileText className="h-3 w-3 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                              <span className="max-w-[160px] truncate">{doc.title || doc.fileName}</span>
                              <span className="rounded bg-[#eef2ff] px-1 py-0.5 font-mono text-[9.5px] uppercase text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                                {doc.format}
                              </span>
                            </button>
                            {onDeleteDocument && (
                              <button
                                type="button"
                                data-testid={`chat-asset-delete-doc-${doc.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteDocument(doc);
                                }}
                                aria-label={`Delete ${doc.title || doc.fileName}`}
                                title="Delete document"
                                className="rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-500 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                        {sessionAssets.artifacts.map((art) => (
                          <div
                            key={art.id}
                            className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#d4ddf2] bg-[#f6f8fe] pl-2.5 pr-1 py-1 text-[11px] font-medium text-[#141b3a] transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0f1f45] dark:text-slate-100"
                          >
                            <a
                              href={art.downloadUrl || '#'}
                              target={art.downloadUrl ? '_blank' : undefined}
                              rel={art.downloadUrl ? 'noopener noreferrer' : undefined}
                              onClick={(e) => {
                                if (!art.downloadUrl) e.preventDefault();
                              }}
                              className="flex min-w-0 items-center gap-1.5"
                            >
                              <Download className="h-3 w-3 shrink-0 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                              <span className="max-w-[160px] truncate">{art.fileName}</span>
                            </a>
                            {onRemoveChatAsset && (
                              <button
                                type="button"
                                data-testid={`chat-asset-remove-artifact-${art.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveChatAsset({
                                    kind: 'artifact',
                                    id: art.id,
                                    title: art.fileName,
                                  });
                                }}
                                aria-label={`Remove ${art.fileName}`}
                                title="Remove from Chat Assets"
                                className="rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-500 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                  {(chatAssetFilter === 'all' || chatAssetFilter === 'uploads') && sessionAssets.uploadedDocuments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {sessionAssets.uploadedDocuments.map((doc) => {
                        const richDoc = attachedDocById.get(doc.id) ?? doc;
                        return (
                          <div
                            key={doc.id}
                            className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#dce3f2] bg-[#f8faff] pl-2.5 pr-1 py-1 text-[11px] font-medium text-[#141b3a] transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/70"
                          >
                            <button
                              type="button"
                              onClick={() => onPreviewDocument(richDoc)}
                              title={`Preview uploaded file ${doc.name}`}
                              className="flex min-w-0 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5]"
                            >
                              <span className="text-[#3730a3] shrink-0 dark:text-indigo-300">
                                {doc.source === 'cloud' ? (
                                  <Cloud className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  renderCategoryIcon(doc.category, 'h-3 w-3')
                                )}
                              </span>
                              <span className="max-w-[160px] truncate">{doc.name}</span>
                              <span className="rounded bg-[#eef2ff] px-1 py-0.5 font-mono text-[9.5px] text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                                {doc.formatLabel}
                              </span>
                            </button>
                            <button
                              type="button"
                              data-testid={`chat-asset-remove-upload-${doc.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onRemoveChatAsset) {
                                  onRemoveChatAsset({
                                    kind: 'uploaded',
                                    id: doc.id,
                                    title: doc.name,
                                  });
                                } else {
                                  onRemoveDocument(doc.id);
                                }
                              }}
                              aria-label={`Remove ${doc.name}`}
                              title="Remove from Chat Assets"
                              className="rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-500 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {attachedDocuments.length === 0 ? (
              !isChatAssetsOpen && (
                <p className="text-[11px] text-[#52607a] dark:text-slate-400">
                  {sessionAssets.totalCount > 0
                    ? 'All files, documents, and images from this conversation stay saved here. Click Assets to open any item anytime.'
                    : 'Add any documents from your device or cloud saved formats so OMNI 2.0 can read and reference them here.'}
                </p>
              )
            ) : (
              <div
                className={`flex flex-wrap gap-1.5 ${
                  isCompactLandscape ? 'max-h-16 overflow-y-auto' : ''
                }`}
                aria-label="Attached project documents"
              >
                {attachedDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#dce3f2] bg-white pl-2 pr-1 py-1 text-[11px] shadow-2xs dark:border-[#243766] dark:bg-[#0d1836]"
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewDocument(doc)}
                      title={`Preview ${doc.name}`}
                      className="flex min-w-0 items-center gap-1.5 text-left text-[#141b3a] hover:text-[#2563eb] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-slate-100 dark:hover:text-sky-300"
                    >
                      <span className="text-[#3730a3] shrink-0 dark:text-indigo-300">
                        {doc.source === 'cloud' ? (
                          <Cloud className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          renderCategoryIcon(doc.category, 'h-3 w-3')
                        )}
                      </span>
                      <span className="max-w-[160px] truncate font-medium">{doc.name}</span>
                      <span className="rounded bg-[#eef2ff] px-1.5 py-0.5 font-mono text-[10px] text-[#3730a3] shrink-0 dark:bg-indigo-500/18 dark:text-indigo-200">
                        {doc.formatLabel}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveDocument(doc.id)}
                      aria-label={`Remove document ${doc.name}`}
                      className="rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {isGuest || messages.length === 0 ? (
        <div
          data-testid="omni-welcome-screen"
          className={`flex flex-1 overflow-y-auto ${
            isCompactLandscape || isGuest ? 'px-4 py-4 sm:px-6 sm:py-5' : 'px-4 py-8 sm:px-8 sm:py-10'
          }`}
        >
          <div className="m-auto w-full max-w-2xl text-center">
            <p className="font-cinema text-[11px] font-bold tracking-[0.26em] text-[#2563eb] uppercase dark:text-sky-300">
              OMNI 2.0
            </p>
            <h1 className="omni-welcome-heading font-display mt-2 text-[clamp(1.65rem,2.2vw+0.9rem,2.5rem)] font-bold leading-[1.14] tracking-[-0.03em] text-balance">
              Intelligence Without Boundaries.
            </h1>
            <p className="mx-auto mt-2 max-w-xl text-[14px] sm:text-[15px] leading-relaxed text-[#475569] dark:text-slate-300">
              One intelligent workspace for conversations, creativity and autonomous productivity.
            </p>

            {isGuest ? (
              <div className="mt-4 space-y-4 text-left" data-testid="guest-public-overview">
                {/* Instant Live Studios — Available to Guests Immediately */}
                {(onOpenAudioStudio || onOpen3dStudio || onOpenAstroStudio) && (
                  <div className="space-y-2" data-testid="guest-live-studios">
                    <p className="text-center text-[11px] font-semibold tracking-wide text-[#2563eb] uppercase dark:text-sky-300">
                      Try Live Now · No Account Required
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {onOpenAudioStudio && (
                        <button
                          type="button"
                          data-testid="guest-live-card-audio"
                          onClick={onOpenAudioStudio}
                          className="group/live flex items-start gap-2.5 rounded-xl border border-[#2563eb]/30 bg-gradient-to-br from-[#eff5ff] to-white p-3 text-left shadow-[0_8px_24px_-16px_rgba(37,99,235,0.45)] transition-all hover:border-[#2563eb] hover:shadow-[0_12px_28px_-14px_rgba(37,99,235,0.5)] dark:border-sky-400/35 dark:from-[#0f224f] dark:to-[#0a1533] dark:hover:border-sky-300"
                        >
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563eb] text-white shadow-xs">
                            <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-1 text-xs font-bold text-[#141b3a] dark:text-white">
                              <span>Audio &amp; Live</span>
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1d4ed8] dark:text-sky-300">
                                Open
                                <ArrowUpRight className="h-3 w-3 transition-transform group-hover/live:translate-x-0.5 group-hover/live:-translate-y-0.5" aria-hidden="true" />
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-[#475569] dark:text-slate-300">
                              Real-time speech translation in 13 languages, live mic captions, and audio uploads.
                            </span>
                          </span>
                        </button>
                      )}
                      {onOpen3dStudio && (
                        <button
                          type="button"
                          data-testid="guest-live-card-3d"
                          onClick={onOpen3dStudio}
                          className="group/live flex items-start gap-2.5 rounded-xl border border-[#2563eb]/30 bg-gradient-to-br from-[#eff5ff] to-white p-3 text-left shadow-[0_8px_24px_-16px_rgba(37,99,235,0.45)] transition-all hover:border-[#2563eb] hover:shadow-[0_12px_28px_-14px_rgba(37,99,235,0.5)] dark:border-sky-400/35 dark:from-[#0f224f] dark:to-[#0a1533] dark:hover:border-sky-300"
                        >
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563eb] text-white shadow-xs">
                            <Box className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-1 text-xs font-bold text-[#141b3a] dark:text-white">
                              <span>3D Studio</span>
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1d4ed8] dark:text-sky-300">
                                Open
                                <ArrowUpRight className="h-3 w-3 transition-transform group-hover/live:translate-x-0.5 group-hover/live:-translate-y-0.5" aria-hidden="true" />
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-[#475569] dark:text-slate-300">
                              Interactive WebGL models with Studio, Obsidian, and Warm lighting plus wireframe.
                            </span>
                          </span>
                        </button>
                      )}
                      {onOpenAstroStudio && (
                        <button
                          type="button"
                          data-testid="guest-live-card-astro"
                          onClick={onOpenAstroStudio}
                          className="group/live flex items-start gap-2.5 rounded-xl border border-[#2563eb]/30 bg-gradient-to-br from-[#eff5ff] to-white p-3 text-left shadow-[0_8px_24px_-16px_rgba(37,99,235,0.45)] transition-all hover:border-[#2563eb] hover:shadow-[0_12px_28px_-14px_rgba(37,99,235,0.5)] dark:border-sky-400/35 dark:from-[#0f224f] dark:to-[#0a1533] dark:hover:border-sky-300"
                        >
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563eb] text-white shadow-xs">
                            <Orbit className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-1 text-xs font-bold text-[#141b3a] dark:text-white">
                              <span>OMNI Astro</span>
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1d4ed8] dark:text-sky-300">
                                Open
                                <ArrowUpRight className="h-3 w-3 transition-transform group-hover/live:translate-x-0.5 group-hover/live:-translate-y-0.5" aria-hidden="true" />
                              </span>
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-[#475569] dark:text-slate-300">
                              Global astrology charts, 5 traditions, 26+ languages, and cross-tradition comparison.
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-center text-[11px] font-semibold tracking-wide text-[#52607a] uppercase dark:text-slate-300">
                    Sign In to Unlock Full Workspace
                  </p>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      {
                        title: 'AI Chat Studio',
                        desc: 'Multi-turn engineering, analytical reasoning, and connected studio orchestration.',
                        reason: 'ai_chat' as const,
                        icon: MessageSquare,
                      },
                      {
                        title: 'Document Studio',
                        desc: 'Create & convert formatted DOCX, PDF, XLSX, PPTX, Markdown & business files.',
                        reason: 'document_studio' as const,
                        icon: FileText,
                      },
                      {
                        title: 'Image Studio',
                        desc: 'Generate, edit, and upscale HD & UHD visuals directly from natural prompts.',
                        reason: 'image_studio' as const,
                        icon: Sparkles,
                      },
                      {
                        title: 'Automation & Specialists',
                        desc: 'Autonomous workflows, Multi-Agent Router, ERP Specialist, OmniMath & ITSM.',
                        reason: 'autonomous' as const,
                        icon: Bot,
                      },
                    ] as const
                  ).map((cap) => {
                    const CapIcon = cap.icon;
                    return (
                      <button
                        key={cap.title}
                        type="button"
                        data-testid={`guest-overview-card-${cap.reason}`}
                        onClick={() => onRequestGuestConversion?.(cap.reason)}
                        className="group/cap flex items-start gap-2.5 rounded-xl border border-[#dce4f3] bg-white/90 p-3 text-left transition-all hover:border-[#2563eb]/60 hover:bg-[#f4f7ff] dark:border-[#1e315d] dark:bg-[#0b1633]/90 dark:hover:border-sky-400/50 dark:hover:bg-[#11214a]"
                      >
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-[#1d4ed8] dark:border-sky-400/30 dark:bg-[#102650] dark:text-sky-300">
                          <CapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2 text-xs font-bold text-[#141b3a] dark:text-white">
                            <span>{cap.title}</span>
                            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover/cap:text-[#2563eb] dark:group-hover/cap:text-sky-300" aria-hidden="true" />
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-[#52607a] dark:text-slate-300">
                            {cap.desc}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                  </div>
                </div>

                <GuestLockedPanel
                  compact
                  featureName="Guest Preview Overview"
                  onSelectRegister={() => onRequestRegister?.()}
                  onSelectLogin={() => onRequestLogin?.()}
                />
              </div>
            ) : (
              <>
                <p className="mt-6 text-xs font-semibold tracking-wide text-[#1e295b] uppercase dark:text-slate-200">
                  What would you like to accomplish today?
                </p>

                {/* Clean prompt starter links — subtle, zero clutter/badges */}
                <div className="mx-auto mt-3.5 grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-2 text-left">
                  {(quickPrompts.length > 0
                    ? quickPrompts.slice(0, 4).map((qp) => ({
                        label: qp.label,
                        prompt: qp.prompt,
                      }))
                    : [
                        {
                          label: 'Analyze & synthesize strategy',
                          prompt: 'Create a structured quarterly engineering roadmap with clear deliverables and risks.',
                        },
                        {
                          label: 'Debug & write clean code',
                          prompt: 'Write a clean async retry helper in TypeScript with exponential backoff and jitter.',
                        },
                        {
                          label: 'Create a visual concept',
                          prompt: 'Generate a minimalist architectural visualization of a modern cobalt-blue AI workstation.',
                        },
                        {
                          label: 'Analyze attached files',
                          prompt: 'Summarize key action items, risks, and figures from my attached workspace documents.',
                        },
                      ]
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => onSelectQuickPrompt(item.prompt)}
                      className="group/wp flex items-center justify-between gap-2.5 rounded-xl border border-[#dce4f3] bg-white/85 px-3.5 py-2.5 text-[13px] font-medium text-[#1e295b] transition-all hover:border-[#2563eb]/50 hover:bg-[#f4f7ff] dark:border-[#1e315d] dark:bg-[#0b1633]/85 dark:text-slate-200 dark:hover:border-sky-400/50 dark:hover:bg-[#11214a]"
                    >
                      <span className="truncate">{item.label}</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-[#64748b] transition-transform group-hover/wp:translate-x-0.5 group-hover/wp:-translate-y-0.5 group-hover/wp:text-[#2563eb] dark:text-slate-400 dark:group-hover/wp:text-sky-300"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>

                {/* Direct multimodal triggers */}
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenDocumentPicker('device')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#dce4f3] bg-white px-3 py-1.5 font-medium text-[#334155] transition-colors hover:border-[#2563eb]/50 hover:text-[#1e3a8a] dark:border-[#1f3260] dark:bg-[#0c1836] dark:text-slate-200 dark:hover:border-sky-400/50"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                    <span>Attach Documents</span>
                  </button>
                  {onTriggerWelcomeUploadImage && (
                    <button
                      type="button"
                      onClick={onTriggerWelcomeUploadImage}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#dce4f3] bg-white px-3 py-1.5 font-medium text-[#334155] transition-colors hover:border-[#2563eb]/50 hover:text-[#1e3a8a] dark:border-[#1f3260] dark:bg-[#0c1836] dark:text-slate-200 dark:hover:border-sky-400/50"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                      <span>Analyze Image</span>
                    </button>
                  )}
                  {onTriggerWelcomeImageStudio && (
                    <button
                      type="button"
                      onClick={onTriggerWelcomeImageStudio}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#dce4f3] bg-white px-3 py-1.5 font-medium text-[#334155] transition-colors hover:border-[#2563eb]/50 hover:text-[#1e3a8a] dark:border-[#1f3260] dark:bg-[#0c1836] dark:text-slate-200 dark:hover:border-sky-400/50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#4f46e5] dark:text-indigo-300" aria-hidden="true" />
                      <span>Create Image</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={handleScrollMessages}
          data-testid="chat-scroll-container"
          className={`flex-1 overflow-y-auto ${
            isCompactLandscape ? 'px-3.5 py-3 sm:px-6' : 'px-3.5 py-5 sm:px-6 sm:py-6 lg:px-10'
          }`}
        >
          <div className="mx-auto max-w-3xl space-y-5 sm:space-y-6 xl:max-w-[54rem]" role="log" aria-live="polite" aria-label="Chat messages">
            {hiddenCount > 0 && (
              <div
                data-testid="earlier-messages-bar"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dce3f2] bg-[#f4f7ff]/90 px-3.5 py-2 text-xs text-[#2b364f] dark:border-[#1f315e] dark:bg-[#09142e]/85 dark:text-slate-300"
              >
                <span className="font-mono tabular-nums text-[11px] text-[#52607a] dark:text-slate-400">
                  Showing latest {renderedMessages.length.toLocaleString()} of {messages.length.toLocaleString()} messages ({hiddenCount.toLocaleString()} earlier hidden)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="show-earlier-messages-btn"
                    onClick={() => setVisibleLimit((prev) => prev + 40)}
                    className="rounded-lg border border-[#ccd7f0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1e3a8a] transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1938] dark:text-indigo-200 dark:hover:bg-[#15244d]"
                  >
                    Show {Math.min(40, hiddenCount)} earlier
                  </button>
                  {hiddenCount > 40 && (
                    <button
                      type="button"
                      data-testid="show-all-messages-btn"
                      onClick={() => setVisibleLimit(messages.length)}
                      className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#52607a] transition-colors hover:bg-[#e8eefc] hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100"
                    >
                      Load all
                    </button>
                  )}
                </div>
              </div>
            )}
            {renderedMessages.map((msg, localIdx) => {
              const idx = hiddenCount + localIdx;
              const isUser = msg.role === 'user';
              if (isUser) {
                const isEditing = editingMsgId === msg.id;
                const isConfirmingDelete = confirmDeleteId === msg.id;
                const ariaSnippet = summarizeForAria(msg.text);
                const editScope = isEditing ? getTurnDeletionScope(messages, msg.id) : null;
                const deletionScope = isConfirmingDelete
                  ? getTurnDeletionScope(messages, msg.id)
                  : null;
                const editValidation = isEditing
                  ? validateEditedPrompt(editDraft, editOriginalText, MAX_PROMPT_CHARS)
                  : null;

                if (isEditing) {
                  const charCount = editDraft.trim().length;
                  const showCharCount = charCount > Math.round(MAX_PROMPT_CHARS * 0.75);
                  return (
                    <div key={msg.id} className="omni-msg-enter flex justify-end">
                      <div className="omni-composer-frame w-full rounded-2xl border-2 border-[#4f46e5]/80 p-3.5 dark:border-indigo-400/80">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-[#52607a] dark:text-slate-400">
                          <span>Edit prompt</span>
                          {showCharCount && (
                            <span
                              className={`font-mono tabular-nums ${
                                charCount > MAX_PROMPT_CHARS ? 'text-[#be123c] font-semibold dark:text-rose-300' : 'text-[#52607a]'
                              }`}
                            >
                              {charCount.toLocaleString()} / {MAX_PROMPT_CHARS.toLocaleString()}
                            </span>
                          )}
                        </div>
                        <textarea
                          ref={editTextareaRef}
                          value={editDraft}
                          onChange={(e) => {
                            setEditDraft(e.target.value);
                            if (editError) setEditError(null);
                          }}
                          onKeyDown={(e) => handleEditKeyDown(e, msg.id)}
                          rows={computeEditorRows(editDraft)}
                          aria-label="Edit prompt text"
                          placeholder="Update your prompt…"
                          className="min-h-[56px] max-h-[320px] w-full resize-y bg-transparent text-[15px] leading-relaxed text-[#141b3a] placeholder:text-[#7a87a0] focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
                        />
                        {editError && (
                          <p role="alert" className="mt-1 text-xs font-medium text-[#be123c] dark:text-rose-300">
                            {editError}
                          </p>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e9f5] pt-2.5 dark:border-[#1f315e]">
                          <span className="hidden text-[11px] text-[#52607a] sm:inline dark:text-slate-400">
                            {editScope?.hasLaterTurns
                              ? 'Automatically updates answer & clears outdated replies below · Esc to cancel'
                              : 'Enter to update answer · Shift+Enter for new line · Esc to cancel'}
                          </span>
                          <div className="ml-auto flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={cancelEditingMessage}
                              className="min-h-[42px] rounded-xl border border-[#d5def0] bg-white px-4 py-2 text-xs font-medium text-[#2b364f] transition-colors hover:border-[#b7c5e4] hover:bg-[#f4f6fc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:min-h-0 sm:rounded-lg sm:px-3 sm:py-1.5 dark:border-[#243766] dark:bg-[#09132c] dark:text-slate-200 dark:hover:bg-[#132248]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editValidation?.valid}
                              onClick={() => commitEditMessage(msg.id)}
                              title="Update prompt and automatically generate a fresh answer"
                              className="omni-btn-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-none disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:min-h-0 sm:rounded-lg sm:px-3.5 sm:py-1.5 dark:disabled:bg-[#112042] dark:disabled:text-slate-500"
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Update</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="omni-msg-enter group flex justify-end items-start gap-2.5">
                    <div className="flex max-w-[92%] flex-col items-end sm:max-w-[82%]">
                      {msg.images && msg.images.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap justify-end gap-2.5">
                          {msg.images.map((img) => (
                            <AuthenticatedImage
                              key={img.id}
                              image={img}
                              onPreview={(previewImg, objectUrl) =>
                                setLightboxImage({ image: previewImg, objectUrl })
                              }
                              onEditImage={onEditGeneratedImage}
                              className="max-w-[280px] sm:max-w-[320px]"
                            />
                          ))}
                        </div>
                      )}
                      {msg.attachedDocuments && msg.attachedDocuments.length > 0 && (
                        <div
                          className="mb-2 flex flex-wrap justify-end gap-1.5"
                          aria-label="Files attached to message"
                        >
                          {msg.attachedDocuments.map((doc) => {
                            const richDoc = attachedDocById.get(doc.id) ?? doc;
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() => onPreviewDocument(richDoc)}
                                title={`Open ${doc.name}`}
                                className="inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[#d1daf0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#141b3a] shadow-2xs transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#243766] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/70 dark:hover:bg-[#15244d]"
                              >
                                <span className="shrink-0 text-[#3730a3] dark:text-indigo-300">
                                  {doc.source === 'cloud' ? (
                                    <Cloud className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    renderCategoryIcon(doc.category, 'h-3 w-3')
                                  )}
                                </span>
                                <span className="truncate">{doc.name}</span>
                                <span className="shrink-0 rounded bg-[#eef2ff] px-1 py-0.5 font-mono text-[9.5px] text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                                  {doc.formatLabel}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {msg.text.trim() && (
                        <div
                          ref={(node) => {
                            if (node) userBubbleRefs.current.set(msg.id, node);
                            else userBubbleRefs.current.delete(msg.id);
                          }}
                          data-testid={`user-bubble-${msg.id}`}
                          onPointerDown={(e) => handleUserBubblePointerDown(e, msg.id)}
                          onPointerMove={handleUserBubblePointerMove}
                          onPointerUp={(e) => handleUserBubblePointerUp(e, msg.id)}
                          onPointerCancel={handleUserBubblePointerCancel}
                          onPointerLeave={handleUserBubblePointerCancel}
                          onContextMenu={(e) => {
                            if (touchStartRef.current?.msgId === msg.id) {
                              e.preventDefault();
                            }
                          }}
                          className={`omni-user-bubble touch-manipulation select-text rounded-2xl rounded-br-md px-4 py-3 text-[15px] leading-relaxed text-white sm:px-5 sm:py-3.5 sm:text-[15.5px] ${
                            pressingMsgId === msg.id ? 'omni-user-bubble-pressed' : ''
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                        </div>
                      )}

                      {isConfirmingDelete && onDeleteMessage && deletionScope ? (
                        <div
                          role="group"
                          aria-label="Confirm prompt deletion"
                          className={`omni-notice-enter mt-2 inline-flex flex-wrap items-center justify-end gap-2 rounded-2xl border px-3.5 py-2.5 text-xs sm:mt-1.5 sm:gap-1.5 sm:rounded-xl sm:px-3 sm:py-1.5 sm:text-[11px] ${STATUS_TONE_STYLES.error.card}`}
                        >
                          <span className={`font-semibold ${STATUS_TONE_STYLES.error.heading}`}>
                            {deletionScope.laterUserTurnCount > 0
                              ? 'Delete & refresh later answers?'
                              : deletionScope.hasPairedReply
                                ? 'Delete prompt & reply?'
                                : 'Delete prompt?'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteMessage(
                                msg.id,
                                deletionScope.hasPairedReply ? 'turn' : 'single'
                              );
                            }}
                            title={
                              deletionScope.laterUserTurnCount > 0
                                ? 'Remove this entry and automatically re-answer remaining questions cleanly'
                                : 'Remove this entry'
                            }
                            className={`min-h-[38px] rounded-xl px-3.5 py-1.5 font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-1 sm:min-h-0 sm:rounded-md sm:px-2.5 sm:py-0.5 ${STATUS_TONE_STYLES.error.primaryButton}`}
                          >
                            {deletionScope.laterUserTurnCount > 0 ? 'Delete & refresh' : 'Delete'}
                          </button>
                          {deletionScope.hasLaterTurns && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteMessage(msg.id, 'from_here');
                              }}
                              title="Remove this prompt and all subsequent messages"
                              className={`min-h-[38px] rounded-xl border px-3 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 sm:min-h-0 sm:rounded-md sm:px-2 sm:py-0.5 ${STATUS_TONE_STYLES.error.secondaryButton}`}
                            >
                              From here
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] rounded-xl px-3 py-1.5 font-medium text-[#52607a] transition-colors hover:bg-white/80 hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] sm:min-h-0 sm:rounded-md sm:px-1.5 sm:py-0.5 dark:text-rose-200/80 dark:hover:bg-rose-900/40 dark:hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-[11px] text-[#5c6a84] sm:mt-1.5 sm:gap-1.5 dark:text-slate-400">
                          <div
                            className={`inline-flex items-center gap-1 transition-opacity duration-150 sm:gap-0.5 ${
                              copiedMsgId === msg.id || touchSheetMsgId === msg.id
                                ? 'opacity-100'
                                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(6);
                                void handleCopyMessage(msg.id, msg.text);
                              }}
                              aria-label={
                                copiedMsgId === msg.id
                                  ? 'Prompt copied'
                                  : `Copy prompt: ${ariaSnippet}`
                              }
                              title={copiedMsgId === msg.id ? 'Copied' : 'Copy prompt'}
                              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#dce3f2] bg-white/90 px-3 text-xs font-medium text-[#334155] transition-colors active:scale-[0.97] hover:bg-[#e8eefc] hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] sm:h-7 sm:min-h-0 sm:w-7 sm:rounded-lg sm:border-transparent sm:bg-transparent sm:px-0 sm:text-[#5c6a84] dark:border-[#213362] dark:bg-[#0c1633]/90 dark:text-slate-200 dark:hover:bg-[#16254f] dark:hover:text-indigo-200 sm:dark:border-transparent sm:dark:bg-transparent sm:dark:text-slate-400"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#047857] dark:text-emerald-300" aria-hidden="true" />
                                  <span className="text-[#047857] sm:hidden dark:text-emerald-300">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span className="sm:hidden">Copy</span>
                                </>
                              )}
                            </button>
                            {onEditMessage && (
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => {
                                  triggerHaptic(6);
                                  startEditingMessage(msg);
                                }}
                                aria-label={`Edit prompt: ${ariaSnippet}`}
                                title="Edit prompt"
                                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#dce3f2] bg-white/90 px-3 text-xs font-medium text-[#334155] transition-colors active:scale-[0.97] hover:bg-[#e8eefc] hover:text-[#1e295b] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] sm:h-7 sm:min-h-0 sm:w-7 sm:rounded-lg sm:border-transparent sm:bg-transparent sm:px-0 sm:text-[#5c6a84] dark:border-[#213362] dark:bg-[#0c1633]/90 dark:text-slate-200 dark:hover:bg-[#16254f] dark:hover:text-indigo-200 sm:dark:border-transparent sm:dark:bg-transparent sm:dark:text-slate-400"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="sm:hidden">Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`user-msg-more-btn-${msg.id}`}
                              onClick={() => {
                                triggerHaptic(6);
                                setTouchSheetMsgId(msg.id);
                              }}
                              aria-label={`More actions for prompt: ${ariaSnippet}`}
                              title="More actions"
                              className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-[#dce3f2] bg-white/90 text-[#334155] transition-colors active:scale-[0.97] hover:bg-[#e8eefc] hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] sm:h-7 sm:w-7 sm:rounded-lg sm:border-transparent sm:bg-transparent sm:text-[#5c6a84] dark:border-[#213362] dark:bg-[#0c1633]/90 dark:text-slate-200 dark:hover:bg-[#16254f] dark:hover:text-indigo-200 sm:dark:border-transparent sm:dark:bg-transparent sm:dark:text-slate-400"
                            >
                              <MoreHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                            </button>
                            {onDeleteMessage && (
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => {
                                  triggerHaptic(8);
                                  setEditingMsgId(null);
                                  setConfirmDeleteId(msg.id);
                                }}
                                aria-label={`Delete prompt: ${ariaSnippet}`}
                                title="Delete entry"
                                className="hidden h-7 w-7 items-center justify-center rounded-lg text-[#5c6a84] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#be123c] sm:inline-flex dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          <span className="font-mono text-[10.5px] tabular-nums sm:text-[11px]">
                            You · {formatMessageTime(msg.createdAt)}
                            {msg.editedAt ? ' · Edited' : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              const isStreamingThisMessage =
                isLoading && idx === messages.length - 1 && !msg.isError;
              const readTime = !msg.isError && msg.text.trim()
                ? estimateReadTime(msg.text)
                : null;

              const hasCardBody =
                !msg.isError &&
                (Boolean(msg.text) ||
                  Boolean(msg.images && msg.images.length > 0) ||
                  Boolean(msg.generatedDocuments && msg.generatedDocuments.length > 0) ||
                  Boolean(msg.toolCalls && msg.toolCalls.length > 0) ||
                  Boolean(msg.autonomousTaskId));
              const errorTone = STATUS_TONE_STYLES.error;
              const processingTone = STATUS_TONE_STYLES.processing;
              const classifiedError = msg.isError ? classifyErrorHeading(msg.text) : null;
              const formattedTime = formatMessageTime(msg.createdAt);
              const formattedLatency = formatLatency(msg.latencyMs);

              return (
                <div
                  key={msg.id}
                  className={
                    hasCardBody
                      ? 'omni-msg-enter omni-ai-card rounded-2xl px-4 py-4 sm:px-6 sm:py-5 lg:px-7 lg:py-6'
                      : 'omni-msg-enter'
                  }
                >
                  {!msg.isError && (readTime?.label || formattedTime || (isStreamingThisMessage && hasCardBody)) && (
                    <div
                      data-testid="assistant-message-header"
                      className="omni-readtime-header mb-3 flex items-center gap-3 select-none sm:mb-3.5"
                    >
                      {isStreamingThisMessage && !readTime?.label ? (
                        <span className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-[#4338ca] dark:text-indigo-300">
                          Responding…
                        </span>
                      ) : readTime?.label ? (
                        <span
                          className="omni-readtime-label font-mono text-[11px] font-medium tracking-[0.06em] uppercase tabular-nums text-[#475569] dark:text-slate-300"
                          title={`${readTime.words} words`}
                        >
                          {readTime.label}
                        </span>
                      ) : null}
                      <span className="omni-readtime-rule h-px flex-1" aria-hidden="true" />
                      {(formattedTime || formattedLatency) && !isStreamingThisMessage && (
                        <span className="font-mono text-[10.5px] tabular-nums text-[#64748b] dark:text-slate-400">
                          {formattedTime}
                          {formattedLatency ? ` · ${formattedLatency}` : ''}
                        </span>
                      )}
                    </div>
                  )}

                  {msg.autonomousTaskId && (() => {
                    const matchedTask = autonomousTasks.find(
                      (t) => t.id === msg.autonomousTaskId
                    );
                    if (!matchedTask) return null;
                    return (
                      <div className="mb-3">
                        <AutonomousTaskCard
                          task={matchedTask}
                          savedCloudArtifactIds={savedCloudArtifactIds}
                          onApproveStep={onApproveTaskStep}
                          onPauseTask={onPauseAutonomousTask}
                          onResumeTask={onResumeAutonomousTask}
                          onContinueTask={onContinueAutonomousTask}
                          onSaveOutputToCloud={onSaveOutputToCloud}
                          onDownloadOutput={onDownloadOutput}
                          onOpenDashboard={onOpenAutomationDashboard}
                        />
                      </div>
                    );
                  })()}

                  {msg.isError ? (
                    <div
                      role="alert"
                      data-testid="error-message-card"
                      className={`omni-notice-enter rounded-2xl border px-4 py-4 text-sm break-words overflow-hidden sm:px-6 sm:py-5 ${errorTone.card}`}
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${errorTone.iconTile}`}
                          aria-hidden="true"
                        >
                          <AlertCircle className="h-[18px] w-[18px]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3
                            className={`font-display text-[13.5px] font-semibold tracking-[-0.01em] ${errorTone.heading}`}
                          >
                            {classifiedError?.heading ?? 'Unable to complete request'}
                          </h3>
                          <p className={`mt-1 text-[13.5px] leading-relaxed ${errorTone.body}`}>
                            {msg.text}
                          </p>
                          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                            {onRetryLastError &&
                              msg.retryable !== false &&
                              msg.id === messages[messages.length - 1]?.id && (
                                <button
                                  type="button"
                                  data-testid="error-retry-btn"
                                  disabled={isLoading}
                                  onClick={onRetryLastError}
                                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 ${errorTone.primaryButton}`}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Retry request</span>
                                </button>
                              )}
                            {onDeleteMessage && (
                              <button
                                type="button"
                                data-testid="error-remove-btn"
                                disabled={isLoading}
                                onClick={() => onDeleteMessage(msg.id, 'single')}
                                aria-label="Remove error message"
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 ${errorTone.secondaryButton}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            )}
                            {msg.errorId && (
                              <span
                                className={`font-mono text-[11px] tabular-nums sm:ml-auto ${errorTone.refText}`}
                              >
                                Ref: {msg.errorId}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : msg.text || (msg.images && msg.images.length > 0) || (msg.generatedDocuments && msg.generatedDocuments.length > 0) ? (
                    <>
                      {msg.images && msg.images.length > 0 && (
                        <div
                          className={`mb-4 grid gap-3.5 sm:mb-5 sm:gap-4 ${
                            msg.images.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                          }`}
                        >
                          {msg.images.map((img) => (
                            <AuthenticatedImage
                              key={img.id}
                              image={img}
                              onPreview={(previewImg, objectUrl) =>
                                setLightboxImage({ image: previewImg, objectUrl })
                              }
                              onEditImage={onEditGeneratedImage}
                              onRename={onRenameImage}
                              onRegenerate={onRegenerateImage}
                              onDelete={onDeleteImage}
                            />
                          ))}
                        </div>
                      )}
                      {msg.text && <MarkdownRenderer content={msg.text} />}
                      {msg.generatedDocuments && msg.generatedDocuments.length > 0 && (
                        <div className="mt-5 space-y-3" aria-label="Generated documents">
                          {msg.generatedDocuments.map((doc) => (
                            <GeneratedDocumentCard
                              key={doc.id}
                              document={doc}
                              onInspect={(targetDoc) => onInspectDocument?.(targetDoc)}
                              onRename={onRenameDocument}
                              onDelete={onDeleteDocument}
                              onNotify={onNotify}
                            />
                          ))}
                        </div>
                      )}
                      {msg.groundingSources && msg.groundingSources.length > 0 && (
                        <div className="mt-5 rounded-2xl border border-[#dce3f2] bg-[#f3f6fd]/85 px-4 py-3.5 dark:border-[#213362] dark:bg-[#09132c]">
                          <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3730a3] dark:text-indigo-300">
                            Verified Web Sources
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.groundingSources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#d4ddf2] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1e3a8a] transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1938] dark:text-sky-300 dark:hover:border-indigo-400/70 dark:hover:bg-[#15244d]"
                              >
                                <span className="truncate max-w-[220px]">{src.title}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                      {!isStreamingThisMessage && (() => {
                        const prevUser = messages
                          .slice(0, idx)
                          .reverse()
                          .find((m) => m.role === 'user');
                        const isSpeaking = speakingMsgId === msg.id;
                        const isCopied = copiedMsgId === msg.id;
                        const isShared = sharedMsgId === msg.id;
                        return (
                          <div
                            className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e9eef8]/90 pt-3 dark:border-[#1a2950]"
                            role="toolbar"
                            aria-label="Response actions"
                          >
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg.id, msg.text)}
                                aria-label={isCopied ? 'Response copied' : 'Copy response'}
                                title={isCopied ? 'Copied' : 'Copy response'}
                                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-[#047857] dark:text-emerald-400" aria-hidden="true" />
                                    <span className="text-[#047857] dark:text-emerald-300">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>

                              {onSubmitFeedback && (
                                <>
                                  <button
                                    type="button"
                                    disabled={submittingFeedbackId === msg.id}
                                    onClick={() => {
                                      setFeedbackOpenId(null);
                                      setSubmittingFeedbackId(msg.id);
                                      Promise.resolve(
                                        onSubmitFeedback({
                                          messageId: msg.id,
                                          rating: 'positive',
                                          modelId: msg.modelId,
                                          promptVersion: msg.promptVersion,
                                          specialistName: msg.specialistName,
                                          promptSnippet: prevUser?.text.slice(0, 200),
                                          responseSnippet: msg.text.slice(0, 200),
                                        })
                                      ).finally(() => setSubmittingFeedbackId(null));
                                    }}
                                    aria-label="Good response"
                                    title="Good response"
                                    className={`inline-flex items-center justify-center rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                                      msg.feedbackRating === 'positive'
                                        ? 'bg-[#ecfdf5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'text-[#52607a] hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100'
                                    }`}
                                  >
                                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submittingFeedbackId === msg.id}
                                    onClick={() => {
                                      if (feedbackOpenId === msg.id) {
                                        setFeedbackOpenId(null);
                                      } else {
                                        setFeedbackCategory('accuracy');
                                        setFeedbackComment('');
                                        setFeedbackOpenId(msg.id);
                                      }
                                    }}
                                    aria-label="Send feedback on response"
                                    title="Feedback / report issue"
                                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                                      msg.feedbackRating === 'negative' || feedbackOpenId === msg.id
                                        ? 'bg-[#fffbeb] text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'text-[#52607a] hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100'
                                    }`}
                                  >
                                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="hidden sm:inline">Feedback</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => handleToggleReadAloud(msg.id, msg.text)}
                                aria-label={isSpeaking ? 'Stop reading aloud' : 'Read response aloud'}
                                aria-pressed={isSpeaking}
                                title={isSpeaking ? 'Stop reading' : 'Read aloud'}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                                  isSpeaking
                                    ? 'bg-[#eef2ff] text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200'
                                    : 'text-[#52607a] hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100'
                                }`}
                              >
                                {isSpeaking ? (
                                  <>
                                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                                    <span>Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="hidden sm:inline">Read aloud</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void handleShareMessage(msg.id, {
                                    prompt: prevUser?.text,
                                    response: msg.text,
                                    specialistName: msg.specialistName,
                                  })
                                }
                                aria-label={isShared ? 'Response shared' : 'Share response'}
                                title={isShared ? 'Ready to share' : 'Share response'}
                                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                              >
                                {isShared ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-[#047857] dark:text-emerald-400" aria-hidden="true" />
                                    <span className="text-[#047857] dark:text-emerald-300">Shared</span>
                                  </>
                                ) : (
                                  <>
                                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="hidden sm:inline">Share</span>
                                  </>
                                )}
                              </button>

                              {onRegenerateMessage && prevUser && (
                                <button
                                  type="button"
                                  disabled={isLoading}
                                  onClick={() => {
                                    if (isSpeaking) stopReadAloud();
                                    void onRegenerateMessage(msg.id);
                                  }}
                                  aria-label="Retry response"
                                  title="Retry response if answer did not come out right"
                                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[#52607a] transition-colors hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Retry</span>
                                </button>
                              )}

                              {(msg.specialistName ||
                                (msg.collaboratingAgents && msg.collaboratingAgents.length > 0) ||
                                (msg.executionTrace && msg.executionTrace.length > 0) ||
                                (msg.sourceCitations && msg.sourceCitations.length > 0)) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTransparencyOpenId((prev) => (prev === msg.id ? null : msg.id))
                                  }
                                  aria-expanded={transparencyOpenId === msg.id}
                                  aria-label="View agent and source transparency"
                                  title="View contributing specialist agents and sources"
                                  data-testid="agent-transparency-toggle"
                                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                                    transparencyOpenId === msg.id
                                      ? 'bg-[#eef2ff] text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200'
                                      : 'text-[#52607a] hover:bg-[#edf2ff] hover:text-[#1e295b] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100'
                                  }`}
                                >
                                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span className="hidden sm:inline">
                                    {msg.sourceCitations && msg.sourceCitations.length > 0
                                      ? `Sources (${msg.sourceCitations.length})`
                                      : msg.executionTrace && msg.executionTrace.length > 1
                                        ? `Agents (${msg.executionTrace.length})`
                                        : 'Sources'}
                                  </span>
                                </button>
                              )}
                            </div>

                            {onDeleteMessage && (
                              <div className="flex items-center">
                                {confirmDeleteId === msg.id ? (
                                  <div
                                    role="group"
                                    aria-label="Confirm response deletion"
                                    className={`omni-notice-enter inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${errorTone.card}`}
                                  >
                                    <span className={`font-semibold ${errorTone.heading}`}>Delete reply?</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isSpeaking) stopReadAloud();
                                        setConfirmDeleteId(null);
                                        void onDeleteMessage(msg.id, 'single');
                                      }}
                                      className={`rounded-md px-2 py-0.5 font-semibold transition-all ${errorTone.primaryButton}`}
                                    >
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="rounded-md px-1.5 py-0.5 font-medium text-[#52607a] transition-colors hover:bg-white/80 hover:text-[#141b3a] dark:text-rose-200/80 dark:hover:bg-rose-900/40 dark:hover:text-white"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={() => {
                                      setEditingMsgId(null);
                                      setConfirmDeleteId(msg.id);
                                    }}
                                    aria-label="Delete response"
                                    title="Delete response"
                                    className="inline-flex items-center justify-center rounded-lg p-1.5 text-[#64738e] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#be123c] dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {feedbackOpenId === msg.id && onSubmitFeedback && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const prevUser = messages
                              .slice(0, idx)
                              .reverse()
                              .find((m) => m.role === 'user');
                            setSubmittingFeedbackId(msg.id);
                            Promise.resolve(
                              onSubmitFeedback({
                                messageId: msg.id,
                                rating: 'negative',
                                category: feedbackCategory,
                                comment: feedbackComment.trim() || undefined,
                                modelId: msg.modelId,
                                promptVersion: msg.promptVersion,
                                specialistName: msg.specialistName,
                                promptSnippet: prevUser?.text.slice(0, 200),
                                responseSnippet: msg.text.slice(0, 200),
                              })
                            ).finally(() => {
                              setSubmittingFeedbackId(null);
                              setFeedbackOpenId(null);
                              setFeedbackComment('');
                            });
                          }}
                          className="omni-notice-enter mt-3 rounded-xl border border-[#dce3f2] bg-[#f4f6fc] p-3 text-xs dark:border-[#213362] dark:bg-[#09132c]"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#141b3a] dark:text-slate-100">
                              Share response feedback (queued for human review)
                            </span>
                            <button
                              type="button"
                              onClick={() => setFeedbackOpenId(null)}
                              className="rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#e7edf9] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-200"
                              aria-label="Close feedback form"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <select
                              value={feedbackCategory}
                              onChange={(e) =>
                                setFeedbackCategory(e.target.value as typeof feedbackCategory)
                              }
                              aria-label="Feedback category"
                              className="rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1.5 text-xs text-[#141b3a] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#0d1938] dark:text-slate-100 dark:focus:border-indigo-400"
                            >
                              <option value="accuracy">Technical accuracy</option>
                              <option value="relevance">Relevance / routing</option>
                              <option value="completeness">Completeness</option>
                              <option value="citation">Source citations</option>
                              <option value="formatting">Formatting / readability</option>
                              <option value="other">Other</option>
                            </select>
                            <input
                              type="text"
                              value={feedbackComment}
                              onChange={(e) => setFeedbackComment(e.target.value)}
                              placeholder="Optional note (never modifies prompts automatically)…"
                              maxLength={400}
                              className="min-w-0 flex-1 rounded-lg border border-[#cfd8ec] bg-white px-2.5 py-1.5 text-xs text-[#141b3a] placeholder:text-[#7a87a0] focus:border-[#4f46e5] focus:outline-none dark:border-[#24396b] dark:bg-[#0d1938] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-indigo-400"
                            />
                            <button
                              type="submit"
                              disabled={submittingFeedbackId === msg.id}
                              className="omni-btn-primary whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold active:scale-[0.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                            >
                              {submittingFeedbackId === msg.id ? 'Saving…' : 'Submit'}
                            </button>
                          </div>
                        </form>
                      )}
                      {transparencyOpenId === msg.id &&
                        (msg.specialistName ||
                          (msg.collaboratingAgents && msg.collaboratingAgents.length > 0) ||
                          (msg.executionTrace && msg.executionTrace.length > 0) ||
                          (msg.sourceCitations && msg.sourceCitations.length > 0)) && (
                          <div
                            data-testid="agent-transparency-panel"
                            role="region"
                            aria-label="Agent and source transparency"
                            className="omni-notice-enter mt-2.5 rounded-xl border border-[#dce3f2] bg-[#f4f6fc] px-3.5 py-2.5 text-xs text-[#2b364f] dark:border-[#213362] dark:bg-[#09132c] dark:text-slate-300"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                {msg.specialistName && (
                                  <span>
                                    <span className="font-medium text-[#52607a] dark:text-slate-400">
                                      Specialist:{' '}
                                    </span>
                                    <span className="font-semibold text-[#141b3a] dark:text-slate-100">
                                      {msg.specialistName}
                                    </span>
                                  </span>
                                )}
                                {msg.collaboratingAgents && msg.collaboratingAgents.length > 0 && (
                                  <span>
                                    <span aria-hidden="true" className="mr-2 text-[#b9c5df] dark:text-slate-600">
                                      ·
                                    </span>
                                    <span className="font-medium text-[#52607a] dark:text-slate-400">
                                      Collaborators:{' '}
                                    </span>
                                    <span className="text-[#2b364f] dark:text-slate-200">
                                      {msg.collaboratingAgents.join(', ')}
                                    </span>
                                  </span>
                                )}
                                {msg.domainLabel && (
                                  <span>
                                    <span aria-hidden="true" className="mr-2 text-[#b9c5df] dark:text-slate-600">
                                      ·
                                    </span>
                                    <span className="text-[#52607a] dark:text-slate-400">
                                      {msg.domainLabel}
                                    </span>
                                  </span>
                                )}
                                {msg.executionLevel && (
                                  <span>
                                    <span aria-hidden="true" className="mr-2 text-[#b9c5df] dark:text-slate-600">
                                      ·
                                    </span>
                                    <span className="font-medium text-[#3730a3] dark:text-indigo-300">
                                      {msg.executionLevel === 1
                                        ? 'Level 1 · Single'
                                        : msg.executionLevel === 2
                                          ? 'Level 2 · Parallel'
                                          : 'Level 3 · Sequential'}
                                    </span>
                                  </span>
                                )}
                                {msg.partialExecution && (
                                  <span className="text-amber-700 dark:text-amber-300 font-medium">
                                    · Partial completion
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setTransparencyOpenId(null)}
                                aria-label="Close transparency details"
                                className="shrink-0 rounded p-0.5 text-[#52607a] transition-colors hover:bg-[#e5ecfa] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            {msg.executionTrace && msg.executionTrace.length > 0 && (
                              <ul
                                data-testid="agent-execution-trace"
                                className="mt-2 space-y-1 border-t border-[#dce3f2] pt-2 text-[11px] dark:border-[#1f315e]"
                              >
                                {msg.executionTrace.map((entry) => (
                                  <li
                                    key={`${entry.nodeId}_${entry.executingAgentId}_${entry.status}`}
                                    className="flex flex-wrap items-baseline gap-x-2 text-[#2b364f] dark:text-slate-300"
                                  >
                                    <span className="font-medium text-[#141b3a] dark:text-slate-100">
                                      {entry.agentName}
                                    </span>
                                    <span className="text-[#52607a] dark:text-slate-400">
                                      · {entry.role}
                                    </span>
                                    <span
                                      className={`font-medium ${
                                        entry.status === 'completed' || entry.status === 'deduplicated'
                                          ? 'text-emerald-700 dark:text-emerald-300'
                                          : entry.status === 'reassigned'
                                            ? 'text-amber-700 dark:text-amber-300'
                                            : 'text-rose-700 dark:text-rose-300'
                                      }`}
                                    >
                                      · {entry.status}
                                    </span>
                                    {entry.durationMs > 0 && (
                                      <span className="font-mono text-[#52607a] dark:text-slate-400">
                                        {Math.round(entry.durationMs)}ms
                                      </span>
                                    )}
                                    {entry.handoffFrom && entry.handoffFrom.length > 0 && (
                                      <span className="text-[#52607a] dark:text-slate-400">
                                        · handoff from {entry.handoffFrom.join(', ')}
                                      </span>
                                    )}
                                    {entry.detail && (entry.fallbackUsed || entry.status !== 'completed') && (
                                      <span className="text-[#52607a] dark:text-slate-400">
                                        ({entry.detail})
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {msg.sourceCitations && msg.sourceCitations.length > 0 && (
                              <ul className="mt-2 space-y-1 border-t border-[#dce3f2] pt-2 text-[11px] dark:border-[#1f315e]">
                                {msg.sourceCitations.map((cite) => (
                                  <li
                                    key={cite.referenceCode}
                                    className="flex flex-wrap items-baseline gap-x-2 text-[#2b364f] dark:text-slate-300"
                                  >
                                    <span className="font-mono font-medium text-[#3730a3] dark:text-indigo-300">
                                      [{cite.referenceCode}]
                                    </span>
                                    <span className="font-medium text-[#141b3a] dark:text-slate-100">
                                      {cite.documentTitle}
                                    </span>
                                    {cite.module && (
                                      <span className="text-[#52607a] dark:text-slate-400">
                                        · {cite.module}
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      {isStreamingThisMessage && (
                        <div
                          className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-[#3730a3] dark:text-indigo-300"
                          role="status"
                        >
                          <span className="inline-flex items-center gap-1" aria-hidden="true">
                            <span className="omni-typing-dot h-1.5 w-1.5 rounded-full bg-[#4f46e5] dark:bg-indigo-400" />
                            <span className="omni-typing-dot omni-typing-dot-2 h-1.5 w-1.5 rounded-full bg-[#3b82f6] dark:bg-sky-400" />
                            <span className="omni-typing-dot omni-typing-dot-3 h-1.5 w-1.5 rounded-full bg-[#6366f1] dark:bg-indigo-300" />
                          </span>
                          <span>{msg.statusMessage || 'Responding…'}</span>
                        </div>
                      )}
                    </>
                  ) : isStreamingThisMessage && !msg.autonomousTaskId ? (
                    <div
                      role="status"
                      className={`omni-notice-enter inline-flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${processingTone.card}`}
                    >
                      <span
                        className="inline-flex items-center gap-1.5"
                        aria-hidden="true"
                      >
                        <span className="omni-typing-dot h-2 w-2 rounded-full bg-[#4f46e5] dark:bg-indigo-400" />
                        <span className="omni-typing-dot omni-typing-dot-2 h-2 w-2 rounded-full bg-[#2563eb] dark:bg-sky-400" />
                        <span className="omni-typing-dot omni-typing-dot-3 h-2 w-2 rounded-full bg-[#6366f1] dark:bg-indigo-300" />
                      </span>
                      <span className={`font-medium ${processingTone.heading}`}>
                        {msg.statusMessage
                          ? msg.statusMessage
                          : msg.toolCalls && msg.toolCalls.length > 0
                            ? 'Applying tool results and composing reply…'
                            : 'OMNI 2.0 is thinking…'}
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {isLoading && lastMsg?.role === 'user' && (
              <div
                role="status"
                className={`omni-notice-enter inline-flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${STATUS_TONE_STYLES.processing.card}`}
              >
                <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                  <span className="omni-typing-dot h-2 w-2 rounded-full bg-[#4f46e5] dark:bg-indigo-400" />
                  <span className="omni-typing-dot omni-typing-dot-2 h-2 w-2 rounded-full bg-[#2563eb] dark:bg-sky-400" />
                  <span className="omni-typing-dot omni-typing-dot-3 h-2 w-2 rounded-full bg-[#6366f1] dark:bg-indigo-300" />
                </span>
                <span className={`font-medium ${STATUS_TONE_STYLES.processing.heading}`}>
                  Working on your reply…
                </span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>
      )}

      {/* Floating Jump to Latest button when user scrolls up */}
      {showJumpToLatest && messages.length > 0 && (
        <button
          type="button"
          data-testid="jump-to-latest-btn"
          onClick={() => scrollToLatest('smooth')}
          className="omni-notice-enter absolute bottom-4 right-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-[#cfd8ec] bg-white/95 px-3.5 py-2 text-xs font-semibold text-[#1e295b] shadow-lg backdrop-blur-sm transition-all hover:border-[#2563eb] hover:bg-[#eff6ff] dark:border-[#273f77] dark:bg-[#0d1936]/95 dark:text-sky-200 dark:hover:border-sky-400"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Jump to latest</span>
        </button>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          data-testid="image-lightbox-modal"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060d1f]/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#cfd8ec] bg-white text-[#141b3a] shadow-2xl dark:border-[#2a407a] dark:bg-[#081127] dark:text-slate-200"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1e7f5] bg-[#f8faff] px-4 py-3 text-xs dark:border-[#1c2e5b] dark:bg-[#0c1631]">
              <span className="min-w-0 flex-1 truncate font-semibold">
                {lightboxImage.image.prompt ||
                  lightboxImage.image.fileName ||
                  'Visual Preview'}
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onEditGeneratedImage && (
                  <button
                    type="button"
                    onClick={() => {
                      const img = lightboxImage.image;
                      setLightboxImage(null);
                      onEditGeneratedImage(img);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfd8ec] bg-white px-3 py-1.5 font-semibold text-[#3730a3] hover:bg-[#eef2ff] dark:border-indigo-400/40 dark:bg-indigo-950/70 dark:text-indigo-200 dark:hover:bg-indigo-900"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit Image</span>
                  </button>
                )}
                <select
                  aria-label="Export image format"
                  value={lightboxExportFormat}
                  onChange={(e) => setLightboxExportFormat(e.target.value as ImageExportFormat)}
                  className="rounded-lg border border-[#cfd8ec] bg-white px-2 py-1.5 font-mono text-[11px] font-semibold text-[#141b3a] focus:border-[#2563eb] focus:outline-none dark:border-[#24396b] dark:bg-[#081127] dark:text-slate-100"
                >
                  {IMAGE_EXPORT_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    void downloadAuthenticatedImage(
                      lightboxImage.image,
                      lightboxExportFormat
                    ).then((fileName) => {
                      onNotify?.('success', `Saved ${fileName}`);
                    })
                  }
                  className="omni-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .{lightboxExportFormat.toUpperCase()}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-[#52607a] hover:bg-[#e5ecfa] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#14234a] dark:hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#eff3fb] p-4 dark:bg-[#040917]">
              <img
                src={lightboxImage.objectUrl}
                alt={lightboxImage.image.prompt || lightboxImage.image.fileName || 'Preview'}
                className="max-h-[75vh] max-w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Touch Action Sheet for User Prompts */}
      {(() => {
        if (!touchSheetMsgId) return null;
        const targetMsg = messages.find((m) => m.id === touchSheetMsgId);
        if (!targetMsg || targetMsg.role !== 'user') return null;
        const isCopiedSheet = copiedMsgId === targetMsg.id;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Prompt touch actions"
            data-testid="user-msg-touch-sheet"
            onClick={() => setTouchSheetMsgId(null)}
            className="omni-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-[#060d1f]/55 backdrop-blur-xs sm:items-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="omni-sheet-enter w-full overflow-hidden rounded-t-3xl border border-[#d6e0f5] bg-white pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-[#141b3a] shadow-2xl sm:max-w-sm sm:rounded-3xl sm:pb-4 dark:border-[#24396b] dark:bg-[#0c1633] dark:text-slate-100"
            >
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
                <span className="h-1 w-10 rounded-full bg-[#cbd5e1] dark:bg-[#2a407a]" />
              </div>
              <div className="border-b border-[#e5ebf7] px-5 py-3.5 dark:border-[#1f3263]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#4338ca] dark:text-indigo-300">
                    Your prompt · {formatMessageTime(targetMsg.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTouchSheetMsgId(null)}
                    aria-label="Close actions menu"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[13.5px] leading-snug text-[#334155] dark:text-slate-300">
                  {targetMsg.text || 'Attached image prompt'}
                </p>
              </div>

              <div className="flex flex-col p-2">
                {targetMsg.text.trim() && (
                  <button
                    type="button"
                    data-testid="touch-sheet-copy-btn"
                    onClick={() => {
                      triggerHaptic(8);
                      void handleCopyMessage(targetMsg.id, targetMsg.text);
                      setTouchSheetMsgId(null);
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-2xl px-4 text-left text-[14.5px] font-medium text-[#141b3a] transition-colors active:bg-[#e5edff] hover:bg-[#f1f5ff] dark:text-slate-100 dark:active:bg-[#1b2e60] dark:hover:bg-[#14234a]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#2563eb] dark:bg-[#15244d] dark:text-sky-300">
                      {isCopiedSheet ? (
                        <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <span className="whitespace-nowrap">{isCopiedSheet ? 'Copied to clipboard' : 'Copy prompt'}</span>
                  </button>
                )}

                {onEditMessage && (
                  <button
                    type="button"
                    disabled={isLoading}
                    data-testid="touch-sheet-edit-btn"
                    onClick={() => {
                      triggerHaptic(8);
                      setTouchSheetMsgId(null);
                      startEditingMessage(targetMsg);
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-2xl px-4 text-left text-[14.5px] font-medium text-[#141b3a] transition-colors active:bg-[#e5edff] hover:bg-[#f1f5ff] disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-100 dark:active:bg-[#1b2e60] dark:hover:bg-[#14234a]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#3730a3] dark:bg-[#15244d] dark:text-indigo-300">
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="whitespace-nowrap">Edit &amp; update answer</span>
                  </button>
                )}

                {targetMsg.text.trim() && (
                  <button
                    type="button"
                    data-testid="touch-sheet-share-btn"
                    onClick={() => {
                      triggerHaptic(8);
                      setTouchSheetMsgId(null);
                      void handleShareMessage(targetMsg.id, {
                        response: targetMsg.text,
                      });
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-2xl px-4 text-left text-[14.5px] font-medium text-[#141b3a] transition-colors active:bg-[#e5edff] hover:bg-[#f1f5ff] dark:text-slate-100 dark:active:bg-[#1b2e60] dark:hover:bg-[#14234a]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#1d4ed8] dark:bg-[#15244d] dark:text-sky-300">
                      <Share2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="whitespace-nowrap">Share prompt</span>
                  </button>
                )}

                {targetMsg.text.trim() && (
                  <button
                    type="button"
                    data-testid="touch-sheet-select-btn"
                    onClick={() => {
                      triggerHaptic(6);
                      setTouchSheetMsgId(null);
                      handleSelectBubbleText(targetMsg.id);
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-2xl px-4 text-left text-[14.5px] font-medium text-[#141b3a] transition-colors active:bg-[#e5edff] hover:bg-[#f1f5ff] dark:text-slate-100 dark:active:bg-[#1b2e60] dark:hover:bg-[#14234a]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4338ca] dark:bg-[#15244d] dark:text-indigo-300">
                      <Type className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="whitespace-nowrap">Select text</span>
                  </button>
                )}

                {onDeleteMessage && (
                  <button
                    type="button"
                    disabled={isLoading}
                    data-testid="touch-sheet-delete-btn"
                    onClick={() => {
                      triggerHaptic(10);
                      setTouchSheetMsgId(null);
                      setEditingMsgId(null);
                      setConfirmDeleteId(targetMsg.id);
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3.5 rounded-2xl px-4 text-left text-[14.5px] font-medium text-[#be123c] transition-colors active:bg-rose-100 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-rose-300 dark:active:bg-rose-950/70 dark:hover:bg-rose-950/50"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-[#be123c] dark:bg-rose-950/60 dark:text-rose-300">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="whitespace-nowrap">Delete prompt</span>
                  </button>
                )}
              </div>

              <div className="px-3 pt-1">
                <button
                  type="button"
                  onClick={() => setTouchSheetMsgId(null)}
                  className="min-h-[46px] w-full rounded-2xl border border-[#dce3f2] bg-[#f4f7fc] text-[14px] font-semibold text-[#334155] transition-colors active:bg-[#e5ecfa] hover:bg-[#e8eefc] dark:border-[#24396b] dark:bg-[#09132c] dark:text-slate-200 dark:active:bg-[#15244d] dark:hover:bg-[#132248]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}


