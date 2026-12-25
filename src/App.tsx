import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  Compass,
  Info,
  Loader2,
  Lock,
  Menu,
  MessageSquare,
  Pin,
  Plug,
  Search,
  UserCheck,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { OmniAssistantWidget } from './components/OmniAssistantWidget';
import type { OmniAssistantContextId } from './lib/omniAssistant';
import { analyzeDocumentFile, saveDocAnalysisToSql } from './lib/studioClient';
import {
  AuthGateScreen,
  type GuestConversionContextProps,
} from './components/AuthGateScreen';
import { AutomationActivityHub } from './components/AutomationActivityHub';
import type {
  CreateScheduleFormPayload,
  DashboardTab,
} from './components/AutomationDashboardModal';
import {
  Composer,
  type ComposerMediaMode,
  type ExecutionMode,
} from './components/Composer';
import type { DeleteCreationTarget } from './components/DeleteConfirmationModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GuestLockedPanel } from './components/GuestLockedPanel';
import { MessageList } from './components/MessageList';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OmniAgentLogo } from './components/OmniAgentLogo';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RoleContextBanner } from './components/RoleContextBanner';
import { Sidebar } from './components/Sidebar';
import { UnifiedStatusBadge } from './components/UnifiedStatusBadge';
import { deleteCloudCreation } from './lib/creationsCloudSync';
import {
  DEFAULT_SOUND_PREFERENCES,
  loadSoundPreferences,
  playSoundEvent,
  setActiveSoundPreferences,
  subscribeSoundVisualPulse,
  unlockAudioEngine,
  type SoundPreferences,
} from './lib/soundEngine';
import {
  buildDefaultBuiltInPlugins,
  dispatchPluginEvent,
  isPluginEnabled,
  loadPlugins,
  savePlugins,
  type OmniPlugin,
} from './lib/pluginsRegistry';
import { resolveLaunchShortcut } from './lib/pwa';
import type { VoiceTranscriptTurn } from './components/VoiceConversationModal';

// Code-split heavy studios and on-demand modals so initial load stays ultra-fast.
const AudioStudioWorkspace = lazy(() =>
  import('./components/AudioStudioWorkspace').then((m) => ({ default: m.AudioStudioWorkspace }))
);
const ThreeStudioWorkspace = lazy(() =>
  import('./components/ThreeStudioWorkspace').then((m) => ({ default: m.ThreeStudioWorkspace }))
);
const DocumentStudioWorkspace = lazy(() =>
  import('./components/DocumentStudioWorkspace').then((m) => ({ default: m.DocumentStudioWorkspace }))
);
const ImageStudioWorkspace = lazy(() =>
  import('./components/ImageStudioWorkspace').then((m) => ({ default: m.ImageStudioWorkspace }))
);
const MyCreationsWorkspace = lazy(() =>
  import('./components/MyCreationsWorkspace').then((m) => ({ default: m.MyCreationsWorkspace }))
);
const OmniAstroWorkspace = lazy(() =>
  import('./components/OmniAstroWorkspace').then((m) => ({ default: m.OmniAstroWorkspace }))
);
const ProjectHistoryModal = lazy(() =>
  import('./components/ProjectHistoryModal').then((m) => ({ default: m.ProjectHistoryModal }))
);
const AboutOmniAgentModal = lazy(() =>
  import('./components/AboutOmniAgentModal').then((m) => ({ default: m.AboutOmniAgentModal }))
);
const AutomationDashboardModal = lazy(() =>
  import('./components/AutomationDashboardModal').then((m) => ({ default: m.AutomationDashboardModal }))
);
const DeleteConfirmationModal = lazy(() =>
  import('./components/DeleteConfirmationModal').then((m) => ({ default: m.DeleteConfirmationModal }))
);
const DocumentLibraryModal = lazy(() =>
  import('./components/DocumentLibraryModal').then((m) => ({ default: m.DocumentLibraryModal }))
);
const DocumentPreviewModal = lazy(() =>
  import('./components/DocumentPreviewModal').then((m) => ({ default: m.DocumentPreviewModal }))
);
const DocumentStudioModal = lazy(() =>
  import('./components/DocumentStudioModal').then((m) => ({ default: m.DocumentStudioModal }))
);
const GuestConversionModal = lazy(() =>
  import('./components/GuestConversionModal').then((m) => ({ default: m.GuestConversionModal }))
);
const OperatorAuthModal = lazy(() =>
  import('./components/OperatorAuthModal').then((m) => ({ default: m.OperatorAuthModal }))
);
const PluginsHubModal = lazy(() =>
  import('./components/PluginsHubModal').then((m) => ({ default: m.PluginsHubModal }))
);
const SoundControlPopover = lazy(() =>
  import('./components/SoundControlPopover').then((m) => ({ default: m.SoundControlPopover }))
);
const UserSettingsModal = lazy(() =>
  import('./components/UserSettingsModal').then((m) => ({ default: m.UserSettingsModal }))
);
const VoiceConversationModal = lazy(() =>
  import('./components/VoiceConversationModal').then((m) => ({ default: m.VoiceConversationModal }))
);

function StudioLoadingFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-slate-500 dark:text-slate-400"
    >
      <Loader2 className="h-5 w-5 animate-spin text-indigo-500 dark:text-sky-400" aria-hidden="true" />
      <span className="text-xs font-medium tracking-wide">{label}</span>
    </div>
  );
}
import type { GeneratedOutputArtifact, MemoryEntry } from './lib/autonomous';
import { STATUS_TONE_STYLES, type SemanticStatusTone } from './lib/statusTone';
import {
  artifactToCloudDocument,
  AuthRequiredError,
  bulkDeleteCreationsApi,
  cancelAutonomousTask,
  clearProtectedMediaCache,
  continueAutonomousTask,
  createScheduledAutomation,
  deleteAutonomousTask,
  deleteCreationApi,
  deleteNotificationItem,
  deleteOwnAccount,
  deletePersistedConversation,
  deletePersistedProject,
  deleteScheduledAutomation,
  deleteWorkspaceMemory,
  downloadGeneratedArtifact,
  editImageApi,
  exchangeFirebaseIdTokenForSession,
  fetchAuthStatus,
  fetchDashboardSnapshot,
  fetchPersistedConversationById,
  fetchPersistedConversations,
  fetchPersistedProjects,
  upsertPersistedProject,
  fetchSystemDiagnostics,
  fetchUserPreferences,
  generateImageApi,
  getInMemoryGuestUsage,
  getInMemorySessionInfo,
  getInMemorySessionPolicy,
  getInMemorySessionPreference,
  getInMemorySessionToken,
  getOptionalAuthHeaders,
  GuestLimitError,
  GuestRestrictedError,
  hasInMemoryAuthToken,
  ImageGenerationClientError,
  isMfaChallengeResponse,
  listImagesApi,
  listUniversalDocumentsApi,
  loginOperator,
  logoutOperator,
  markAllNotificationsRead,
  markNotificationRead,
  pauseAutonomousTask,
  persistCreationApi,
  refreshSessionToken,
  regenerateImageApi,
  registerOperatorAccount,
  renameCreationApi,
  reportClientError,
  resumeAutonomousTask,
  runAutonomousObjective,
  saveUserThemePreference,
  setInMemoryGuestUsage,
  setupInitialOperator,
  startAdaptiveSessionEngine,
  submitStepApproval,
  subscribeAuthChange,
  toggleScheduledAutomation,
  triggerScheduledAutomationNow,
  uploadMediaImageApi,
  upsertPersistedConversation,
  upsertWorkspaceMemory,
  type AuthStatusState,
  type DashboardSnapshot,
  type GuestConversionApiResult,
  type OperatorUser,
} from './lib/autonomousClient';
import {
  mergeClientAndServerConversations,
  type PersistedConversationRecord,
} from './lib/acprs';
import type { GeneratedDocumentRecord } from './lib/documentEngineShared';
import { assetPersistenceEngine } from './lib/assetPersistenceQueue';
import {
  canAccessCapability,
  type GuestConversionReason,
  type GuestUsageSummary,
  type OmniCapability,
} from './lib/guestAccess';
import type {
  ChatImageAttachment,
  ImageAspectRatio,
  ImageQualityTier,
} from './types/chat';
import { buildAutomationActivityRecords } from './lib/automationActivity';
import {
  fetchConversationChunksFromFirestore,
  fetchConversationsFromFirestore,
  fetchProjectsFromFirestore,
  isReservedSuperAdminEmailClient,
  reconcileFirebaseUserProfile,
  subscribeFirebaseAuthState,
} from './lib/firebaseIdentity';
import { applyAdaptiveContrastTokens } from './lib/contrastEngine';
import { resolveUnifiedAgentHeaderStatus } from './lib/conversationExperience';
import { OFFICIAL_BRANDING } from './lib/branding';
import { submitChatFeedbackApi } from './lib/phase2Client';
import { isAbortOrCancelError, toUserFriendlyError } from './lib/errors';
import {
  applyPromptEdit,
  buildPostDeleteSyncPlan,
  getRegeneratePrefixForAssistant,
  type DeleteMessageMode,
} from './lib/messageActions';
import type { SystemHealthSnapshot } from './lib/systemTelemetry';
import { MAX_PROMPT_CHARS } from './lib/validation';
import {
  loadCloudLibraryFromStorage,
  saveCloudLibraryToStorage,
  type AttachedDocument,
} from './lib/documents';
import {
  clearScopedNotesStorage,
  loadNotesFromBrowserStorage,
  saveNotesToBrowserStorage,
  type NoteItem,
} from './lib/notes';
import {
  QUICK_START_PROMPTS,
  resolveAllowedModel,
  resolveChatbotRole,
  type AllowedModelId,
  type ChatbotRoleId,
} from './lib/prompts';
import { resolveThinkingMode, type ThinkingMode } from './lib/intelligenceEngine';
import {
  addDocumentsToProject,
  addDocumentsToSession,
  addGeneratedDocumentsToSession,
  addGeneratedImagesToSession,
  assignSessionProject,
  buildConversationSyncFingerprint,
  buildProjectSyncFingerprint,
  clearScopedSessionsStorage,
  completeProject,
  createEmptySession,
  createProject,
  deleteProject,
  deleteSession,
  loadActiveSessionId,
  loadProjectsFromStorage,
  loadSessionsFromStorage,
  removeDocumentFromProject,
  removeDocumentFromSession,
  removeSessionAssetRef,
  reopenProject,
  saveActiveSessionId,
  saveProjectsToStorage,
  saveSessionsToStorage,
  searchSessions,
  snapshotProjectAssets,
  toggleSessionPin,
  updateProjectMeta,
  upsertSessionMessages,
  type ChatSession,
  type ProjectItem,
} from './lib/sessions';
import { mergeClientAndServerProjects } from './lib/projectPersistence';
import { parseSseBuffer } from './lib/sse';
import {
  createDefaultThemePreference,
  evaluateThemePreference,
  type UserThemePreference,
} from './lib/themeEngine';
import {
  applyResolvedThemeToDocument,
  clearScopedThemeStorage,
  loadScopedThemePreference,
  saveScopedThemePreference,
  writeThemeBootHint,
} from './lib/themeStorage';
import {
  resolveEffectiveFrameDimensions,
  type ScreenOrientationMode,
} from './lib/viewport';
import { OmniChatSocket, type StreamHandlers } from './lib/wsChat';
import type { ChatMessage } from './types/chat';

const PREFS_STORAGE_KEY = 'omniagent_prefs_v1';

function generateMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadScopedWorkspace(userScope?: string): {
  sessions: ChatSession[];
  activeSessionId: string;
} {
  if (userScope) {
    const loaded = loadSessionsFromStorage(userScope);
    const savedActiveId = loadActiveSessionId(userScope);
    if (loaded.length > 0) {
      const matched = savedActiveId ? loaded.find((s) => s.id === savedActiveId) : null;
      return {
        sessions: loaded,
        activeSessionId: matched ? matched.id : loaded[0].id,
      };
    }
  }
  const initial = createEmptySession();
  return {
    sessions: [initial],
    activeSessionId: initial.id,
  };
}

function loadPrefsFromStorage(): {
  roleId: ChatbotRoleId;
  modelId: AllowedModelId;
  thinkingMode: ThinkingMode;
} {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { roleId: 'general', modelId: 'gemini-4-hydrogen', thinkingMode: 'auto' };
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { roleId: 'general', modelId: 'gemini-4-hydrogen', thinkingMode: 'auto' };
    const parsed = JSON.parse(raw) as {
      roleId?: string;
      modelId?: string;
      thinkingMode?: string;
    };
    return {
      roleId: resolveChatbotRole(parsed.roleId).id,
      modelId: resolveAllowedModel(parsed.modelId),
      thinkingMode: resolveThinkingMode(parsed.thinkingMode),
    };
  } catch {
    return { roleId: 'general', modelId: 'gemini-4-hydrogen', thinkingMode: 'auto' };
  }
}

export default function App() {
  const [initialWorkspace] = useState(() => loadScopedWorkspace());
  const [sessions, setSessions] = useState<ChatSession[]>(initialWorkspace.sessions);
  const sessionsRef = useRef<ChatSession[]>(initialWorkspace.sessions);
  sessionsRef.current = sessions;
  const hasSyncableSessionData = (session: ChatSession | undefined): session is ChatSession =>
    Boolean(
      session &&
        (session.messages.length > 0 ||
          (session.generatedDocuments?.length ?? 0) > 0 ||
          (session.generatedImages?.length ?? 0) > 0 ||
          (session.attachedDocuments?.length ?? 0) > 0)
    );
  const [activeSessionId, setActiveSessionId] = useState<string>(
    initialWorkspace.activeSessionId
  );
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [cloudLibrary, setCloudLibrary] = useState<AttachedDocument[]>(() =>
    loadCloudLibraryFromStorage()
  );
  const [stagedProjectDocs, setStagedProjectDocs] = useState<AttachedDocument[]>([]);
  const [workspaceDocuments, setWorkspaceDocuments] = useState<AttachedDocument[]>([]);
  const [docModalState, setDocModalState] = useState<{
    isOpen: boolean;
    target: 'staged' | 'workspace' | string;
    tab: 'device' | 'cloud';
  }>({ isOpen: false, target: 'workspace', tab: 'device' });
  const [previewDoc, setPreviewDoc] = useState<AttachedDocument | null>(null);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [roleId] = useState<ChatbotRoleId>(() => loadPrefsFromStorage().roleId);
  const [modelId] = useState<AllowedModelId>(() => loadPrefsFromStorage().modelId);
  const [thinkingMode] = useState<ThinkingMode>(
    () => loadPrefsFromStorage().thinkingMode
  );
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('chat');
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [rotationMode] = useState<ScreenOrientationMode>('auto');
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [headerPanel, setHeaderPanel] = useState<
    'search' | 'activity' | 'notifications' | 'sound' | null
  >(null);
  const [isPluginsModalOpen, setIsPluginsModalOpen] = useState(false);
  const [pluginsInitialTab, setPluginsInitialTab] = useState<'all' | 'audio' | 'devices'>('all');
  const [soundPrefs, setSoundPrefs] = useState<SoundPreferences>(() => ({
    ...DEFAULT_SOUND_PREFERENCES,
    events: { ...DEFAULT_SOUND_PREFERENCES.events },
  }));
  const [plugins, setPlugins] = useState<OmniPlugin[]>(() => buildDefaultBuiltInPlugins());
  const pluginsRef = useRef<OmniPlugin[]>(plugins);
  const [soundPulseActive, setSoundPulseActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isDashboardOpen, setIsDashboardOpen] = useState(false);
  const [dashboardTabKey, setDashboardTabKey] = useState<DashboardTab>('tasks');
  const [dashboardSnapshot, setDashboardSnapshot] = useState<DashboardSnapshot | null>(null);
  const [isLoadingDashboard, setIsLoadingDashboard] = useState(false);
  const [activityLoadError, setActivityLoadError] = useState<string | null>(null);
  const [systemDiagnostics, setSystemDiagnostics] = useState<SystemHealthSnapshot | null>(null);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [lastReadyAtIso, setLastReadyAtIso] = useState<string>(() => new Date().toISOString());
  const prevBusyRef = useRef<boolean>(false);
  const activeAutomationCount = dashboardSnapshot?.metrics.counts.active ?? 0;
  const awaitingApprovalCount = dashboardSnapshot?.metrics.counts.awaitingApproval ?? 0;

  useEffect(() => {
    const busyNow = isLoading || activeAutomationCount > 0;
    if (prevBusyRef.current && !busyNow) {
      setLastReadyAtIso(new Date().toISOString());
    }
    prevBusyRef.current = busyNow;
  }, [isLoading, activeAutomationCount]);

  const unifiedHeaderStatus = useMemo(
    () =>
      resolveUnifiedAgentHeaderStatus({
        surface: executionMode === 'autonomous' ? 'automation' : 'chat',
        isOnline,
        isBusy: isLoading,
        activeTaskCount: activeAutomationCount,
        awaitingApprovalCount,
        readyAtIso: lastReadyAtIso,
      }),
    [
      executionMode,
      isOnline,
      isLoading,
      activeAutomationCount,
      awaitingApprovalCount,
      lastReadyAtIso,
    ]
  );
  const [noticeBanner, setNoticeBanner] = useState<{
    id: string;
    tone: SemanticStatusTone;
    message: string;
    refId?: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [gateNotice, setGateNotice] = useState<string | undefined>(undefined);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const detectedTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [themePreference, setThemePreference] = useState<UserThemePreference>(() =>
    createDefaultThemePreference(detectedTimeZone)
  );
  const [solarNowMs, setSolarNowMs] = useState<number>(() => Date.now());
  const [themeSaveState, setThemeSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'local' | 'error'
  >('idle');
  const [themeSaveError, setThemeSaveError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusState>({
    initialized: true,
    envPasscodeConfigured: false,
    authenticated: false,
    user: null,
  });
  const [authModalState, setAuthModalState] = useState<{
    isOpen: boolean;
    reason?: string;
    onAuthed?: () => void;
  }>({ isOpen: false });
  const headerPanelRef = useRef<HTMLDivElement | null>(null);
  const chatSocketRef = useRef<OmniChatSocket | null>(null);
  const inFlightSubmitRef = useRef(false);
  const activeStreamCancelRef = useRef<(() => void) | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedScopeRef = useRef<string | null>(null);
  const themeSaveSeqRef = useRef(0);
  const syncedConvFingerprintsRef = useRef<Map<string, string>>(new Map());
  const syncedProjFingerprintsRef = useRef<Map<string, string>>(new Map());
  const welcomeImageInputRef = useRef<HTMLInputElement | null>(null);

  const isGuestUser = Boolean(
    authStatus.authenticated &&
      (authStatus.user?.role === 'guest' || authStatus.user?.identityClass === 'guest')
  );
  const [guestUsage, setGuestUsage] = useState<GuestUsageSummary | null>(() =>
    getInMemoryGuestUsage()
  );
  const [guestConversionModal, setGuestConversionModal] = useState<{
    isOpen: boolean;
    reason: GuestConversionReason;
  }>({ isOpen: false, reason: 'general' });
  const [guestAuthIntent, setGuestAuthIntent] = useState<{
    activeGuestToken: string;
    reason: GuestConversionReason;
    initialMode: 'register' | 'login';
    guestConversations: Array<{
      id: string;
      title: string;
      messages: Array<{ role: 'user' | 'assistant'; text: string; createdAt?: string }>;
      updatedAt: string;
    }>;
  } | null>(null);

  // Workspace & Studio states (Chat | Document Studio | Image Studio | Audio & Live | 3D Studio | My Creations | OMNI ASTRO)
  const [workspaceView, setWorkspaceView] = useState<
    'chat' | 'documents' | 'images' | 'audio' | 'scenes3d' | 'creations' | 'astro'
  >('chat');
  const [projectHistoryId, setProjectHistoryId] = useState<string | null>(null);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isAnalyzingDoc, setIsAnalyzingDoc] = useState(false);
  const [inspectedDocument, setInspectedDocument] = useState<GeneratedDocumentRecord | null>(null);
  const [studioDocuments, setStudioDocuments] = useState<GeneratedDocumentRecord[]>([]);
  const [removedDocIds, setRemovedDocIds] = useState<string[]>([]);
  const [studioDocsRefreshSignal, setStudioDocsRefreshSignal] = useState(0);
  const [creationsRefreshSignal, setCreationsRefreshSignal] = useState(0);
  const [studioImages, setStudioImages] = useState<ChatImageAttachment[]>([]);
  const [deleteConfirmItems, setDeleteConfirmItems] = useState<DeleteCreationTarget[]>([]);
  const [isDeletingAssets, setIsDeletingAssets] = useState(false);
  const [deleteAssetError, setDeleteAssetError] = useState<string | null>(null);

  // Multimodal image & Image Studio states
  const [composerMediaMode, setComposerMediaMode] = useState<ComposerMediaMode>('text');
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [imageQuality, setImageQuality] = useState<ImageQualityTier>('standard');
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [editingSourceImage, setEditingSourceImage] = useState<ChatImageAttachment | null>(null);

  const allWorkspaceImages = useMemo(() => {
    const map = new Map<string, ChatImageAttachment>();
    for (const img of studioImages) {
      map.set(img.id, img);
    }
    for (const session of sessions) {
      for (const img of session.generatedImages ?? []) {
        if (!map.has(img.id)) {
          map.set(img.id, img);
        }
      }
      for (const msg of session.messages) {
        for (const img of msg.images ?? []) {
          if (!map.has(img.id)) {
            map.set(img.id, img);
          }
        }
      }
    }
    return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [studioImages, sessions]);

  const userScope = useMemo(() => {
    if (!authStatus.authenticated || !authStatus.user) return undefined;
    const key = authStatus.user.id || authStatus.user.email;
    return key ? key.trim().toLowerCase() : undefined;
  }, [authStatus.authenticated, authStatus.user]);

  // Keep pluginsRef current for async callbacks & hydrate per-user sound/plugin preferences
  useEffect(() => {
    pluginsRef.current = plugins;
  }, [plugins]);

  useEffect(() => {
    const scope = userScope ?? 'guest';
    const loadedPrefs = loadSoundPreferences(scope);
    const loadedPlugins = loadPlugins(scope);
    setSoundPrefs(loadedPrefs);
    setActiveSoundPreferences(loadedPrefs, scope);
    setPlugins(loadedPlugins);
    pluginsRef.current = loadedPlugins;
  }, [userScope]);

  // Unlock Web Audio cleanly on first pointer/keyboard gesture (zero autoplay errors)
  useEffect(() => {
    const unlockOnce = () => {
      void unlockAudioEngine();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  // Subtle visual note halo when sounds chime (respects the Visual Note Halo plugin toggle)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeSoundVisualPulse(() => {
      if (!isPluginEnabled(pluginsRef.current, 'builtin_chime_halo')) return;
      setSoundPulseActive(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setSoundPulseActive(false), 380);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const handleChangeSoundPrefs = useCallback(
    (next: SoundPreferences) => {
      const scope = userScope ?? 'guest';
      setSoundPrefs(next);
      setActiveSoundPreferences(next, scope);
    },
    [userScope]
  );

  const handleUpdatePlugins = useCallback(
    (next: OmniPlugin[]) => {
      const scope = userScope ?? 'guest';
      setPlugins(next);
      pluginsRef.current = next;
      savePlugins(next, scope);
    },
    [userScope]
  );

  const openPluginsHub = useCallback((initialTab: 'all' | 'audio' | 'devices' = 'all') => {
    setHeaderPanel(null);
    setPluginsInitialTab(initialTab);
    setIsPluginsModalOpen(true);
    playSoundEvent('nav');
  }, []);

  const isSuperAdminUser = Boolean(
    authStatus.authenticated && authStatus.user?.identityClass === 'super_admin'
  );
  const isAssumingRole = Boolean(
    authStatus.authenticated && authStatus.user?.isAssumingRole === true
  );
  const isAdminUser = Boolean(
    authStatus.authenticated && authStatus.user?.role === 'admin' && !isAssumingRole
  );

  const themeEvaluation = useMemo(
    () =>
      evaluateThemePreference({
        preference: themePreference,
        systemPrefersDark,
        nowMs: solarNowMs,
        detectedTimeZone,
      }),
    [themePreference, systemPrefersDark, solarNowMs, detectedTimeZone]
  );

  // Subscribe to OS prefers-color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    setSystemPrefersDark(media.matches);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);

  // Apply active theme + WCAG-validated adaptive contrast tokens to <html>
  useEffect(() => {
    applyResolvedThemeToDocument(themeEvaluation.resolvedTheme);
    applyAdaptiveContrastTokens(themeEvaluation.resolvedTheme);
    if (authChecked) {
      writeThemeBootHint(userScope ? themeEvaluation.resolvedTheme : null);
    }
  }, [authChecked, themeEvaluation.resolvedTheme, userScope]);

  // Schedule precise automatic sunrise/sunset transitions and daily recalculation
  useEffect(() => {
    if (themePreference.mode !== 'auto') return;
    const now = Date.now();
    const maxDelayMs = 6 * 60 * 60 * 1000;
    const rawDelay =
      typeof themeEvaluation.nextTransitionUtcMs === 'number'
        ? themeEvaluation.nextTransitionUtcMs - now + 1500
        : maxDelayMs;
    const delayMs = Math.max(1000, Math.min(maxDelayMs, rawDelay));

    const timer = setTimeout(() => {
      setSolarNowMs(Date.now());
    }, delayMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setSolarNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [themePreference.mode, themeEvaluation.nextTransitionUtcMs, solarNowMs]);

  // Hydrate per-user theme preferences on sign-in and reset on sign-out
  useEffect(() => {
    if (!userScope || isGuestUser) {
      themeSaveSeqRef.current += 1;
      setThemePreference(createDefaultThemePreference(detectedTimeZone));
      setThemeSaveState('idle');
      setThemeSaveError(null);
      setIsSettingsOpen(false);
      if (authChecked && !isGuestUser) {
        writeThemeBootHint(null);
      }
      return;
    }

    const embedded = authStatus.user?.themePreference ?? null;
    const cached = loadScopedThemePreference(userScope);
    const initial = embedded ?? cached ?? createDefaultThemePreference(detectedTimeZone);
    setThemePreference(initial);
    setSolarNowMs(Date.now());
    setThemeSaveState('idle');
    setThemeSaveError(null);
    if (embedded) {
      saveScopedThemePreference(userScope, embedded);
    }

    let cancelled = false;
    void fetchUserPreferences()
      .then((prefs) => {
        if (cancelled) return;
        if (prefs.themePreference) {
          setThemePreference(prefs.themePreference);
          saveScopedThemePreference(userScope, prefs.themePreference);
        }
      })
      .catch(() => {
        // Keep embedded/cached preference silently if offline
      });

    return () => {
      cancelled = true;
    };
  }, [userScope, isGuestUser, detectedTimeZone, authChecked]);

  const handleUpdateThemePreference = useCallback(
    (next: UserThemePreference) => {
      const normalized: UserThemePreference = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      setThemePreference(normalized);
      setSolarNowMs(Date.now());
      setThemeSaveError(null);
      if (userScope) {
        saveScopedThemePreference(userScope, normalized);
      }
      if (!authStatus.authenticated) {
        setThemeSaveState('local');
        return;
      }
      const seq = ++themeSaveSeqRef.current;
      setThemeSaveState('saving');
      void saveUserThemePreference(normalized)
        .then((saved) => {
          if (themeSaveSeqRef.current !== seq) return;
          setThemePreference(saved);
          if (userScope) {
            saveScopedThemePreference(userScope, saved);
          }
          setAuthStatus((prev) =>
            prev.user ? { ...prev, user: { ...prev.user, themePreference: saved } } : prev
          );
          setThemeSaveState('saved');
        })
        .catch((err) => {
          if (themeSaveSeqRef.current !== seq) return;
          setThemeSaveState('local');
          setThemeSaveError(
            err instanceof Error
              ? `Saved on this device (${err.message}).`
              : 'Saved on this device; server sync will retry on next update.'
          );
        });
    },
    [authStatus.authenticated, userScope]
  );

  const showNotice = useCallback(
    (
      tone: SemanticStatusTone,
      message: string,
      refId?: string,
      action?: { label: string; onClick: () => void; durationMs?: number }
    ) => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setNoticeBanner({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tone,
        message,
        refId,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      if (tone === 'success') {
        playSoundEvent('success');
      } else if (tone === 'error') {
        playSoundEvent('error');
        void dispatchPluginEvent('error', message, pluginsRef.current);
      } else if (tone === 'warning') {
        playSoundEvent('notification');
      }
      if (tone === 'success' || tone === 'warning' || tone === 'info' || action) {
        noticeTimerRef.current = setTimeout(() => {
          setNoticeBanner(null);
        }, action?.durationMs ?? (action ? 8000 : 5000));
      }
    },
    []
  );

  const refreshDiagnostics = useCallback(async () => {
    if (!hasInMemoryAuthToken() || !isAdminUser) return;
    setIsLoadingDiagnostics(true);
    setDiagnosticsError(null);
    try {
      const snap = await fetchSystemDiagnostics();
      setSystemDiagnostics(snap);
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        setSystemDiagnostics(null);
        setGateNotice('Your session has expired. Please sign in again.');
        setAuthStatus((prev) => ({ ...prev, authenticated: false, user: null }));
        return;
      }
      setDiagnosticsError('We could not load live diagnostics right now. Please try again.');
    } finally {
      setIsLoadingDiagnostics(false);
    }
  }, [isAdminUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      showNotice('success', 'Connection restored. You can continue sending messages.');
    };
    const handleOffline = () => {
      setIsOnline(false);
      reportClientError({
        component: 'NetworkMonitor',
        summary: 'Browser went offline',
        severity: 'low',
        recoveryStatus: 'retrying',
        category: 'network',
      });
    };
    const handleWindowError = (event: ErrorEvent) => {
      // Ignore noisy cross-origin resize observer warnings
      if (event.message && event.message.includes('ResizeObserver loop')) return;
      reportClientError({
        component: 'WindowError',
        summary: event.message || 'Unhandled browser script error',
        severity: 'medium',
        recoveryStatus: 'failed',
        category: 'frontend',
      });
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : typeof event.reason === 'string'
            ? event.reason
            : 'Unhandled promise rejection';
      // Ignore WebSocket HMR errors in preview environment
      if (/vite|hmr|websocket/i.test(reason)) return;
      reportClientError({
        component: 'UnhandledRejection',
        summary: reason,
        severity: 'medium',
        recoveryStatus: 'failed',
        category: 'frontend',
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [showNotice]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null,
    [sessions, activeSessionId]
  );
  const messages = activeSession?.messages ?? [];

  const activeProject = useMemo(
    () =>
      activeSession?.projectId
        ? projects.find((p) => p.id === activeSession.projectId) ?? null
        : null,
    [activeSession?.projectId, projects]
  );

  const activeDocuments = useMemo(
    () =>
      activeProject
        ? activeProject.documents ?? []
        : activeSession?.attachedDocuments && activeSession.attachedDocuments.length > 0
          ? activeSession.attachedDocuments
          : workspaceDocuments,
    [activeProject, activeSession?.attachedDocuments, workspaceDocuments]
  );

  const searchResults = useMemo(
    () => searchSessions(sessions, searchQuery),
    [sessions, searchQuery]
  );

  const automationActivityRecords = useMemo(
    () =>
      buildAutomationActivityRecords({
        tasks: dashboardSnapshot?.tasks ?? [],
        sessions,
      }),
    [dashboardSnapshot?.tasks, sessions]
  );

  const savedCloudArtifactIds = useMemo(() => {
    const ids = new Set<string>();
    for (const doc of cloudLibrary) {
      if (doc.id.startsWith('cloud_art_')) {
        ids.add(doc.id.slice('cloud_art_'.length));
      }
    }
    return ids;
  }, [cloudLibrary]);

  const screenFrame = useMemo(
    () =>
      resolveEffectiveFrameDimensions(
        viewportSize.width,
        viewportSize.height,
        rotationMode
      ),
    [viewportSize.width, viewportSize.height, rotationMode]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      const vv = window.visualViewport;
      const width = Math.round(vv?.width ?? window.innerWidth);
      const height = Math.round(vv?.height ?? window.innerHeight);
      setViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
    };

    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    const orientationTarget = window.screen?.orientation;
    orientationTarget?.addEventListener?.('change', syncViewport);

    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      orientationTarget?.removeEventListener?.('change', syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!headerPanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHeaderPanel(null);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        headerPanelRef.current &&
        !headerPanelRef.current.contains(e.target as Node)
      ) {
        setHeaderPanel(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [headerPanel]);

  // Load private conversations, projects, and notes isolated strictly by authenticated userScope
  useEffect(() => {
    if (!userScope) {
      loadedScopeRef.current = null;
      const fresh = createEmptySession();
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
      setProjects([]);
      setNotes([]);
      setWorkspaceDocuments([]);
      setStagedProjectDocs([]);
      setPendingImages([]);
      setEditingSourceImage(null);
      setComposerMediaMode('text');
      setWorkspaceView('chat');
      setInspectedDocument(null);
      setStudioDocuments([]);
      setRemovedDocIds([]);
      setStudioImages([]);
      setDeleteConfirmItems([]);
      setDeleteAssetError(null);
      setGuestUsage(null);
      setInput('');
      setDashboardSnapshot(null);
      setSystemDiagnostics(null);
      setIsDashboardOpen(false);
      setIsVoiceModalOpen(false);
      setHeaderPanel(null);
      setIsMobileSidebarOpen(false);
      return;
    }
    if (loadedScopeRef.current === userScope) return;
    loadedScopeRef.current = userScope;
    setWorkspaceDocuments([]);
    setStagedProjectDocs([]);
    setPendingImages([]);
    setEditingSourceImage(null);
    setWorkspaceView('chat');
    setInspectedDocument(null);
    setStudioDocuments([]);
    setRemovedDocIds([]);
    setStudioImages([]);
    setDeleteConfirmItems([]);
    setDeleteAssetError(null);

    if (isGuestUser) {
      // Guest sessions never read/persist from registered-user localStorage namespaces
      const freshGuest = createEmptySession();
      setSessions([freshGuest]);
      setActiveSessionId(freshGuest.id);
      setProjects([]);
      setNotes([]);
      return;
    }

    const scoped = loadScopedWorkspace(userScope);
    setSessions(scoped.sessions);
    setActiveSessionId(scoped.activeSessionId);
    setProjects(loadProjectsFromStorage(userScope));
    setNotes(loadNotesFromBrowserStorage(userScope));
  }, [userScope, isGuestUser]);

  // Configure background asset persistence queue executor once on mount
  useEffect(() => {
    assetPersistenceEngine.configureExecutor(persistCreationApi);
    if (typeof window === 'undefined') return;
    const onOnline = () => assetPersistenceEngine.handleOnline();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // Scope background asset persistence queue strictly to the active registered user
  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope || !hasInMemoryAuthToken()) {
      assetPersistenceEngine.setUserScope(null);
      return;
    }
    assetPersistenceEngine.setUserScope(userScope);
  }, [userScope, isGuestUser]);

  // Hydrate persisted Image Studio & Document Studio libraries when signed in (registered users only)
  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope || !hasInMemoryAuthToken()) return;
    let cancelled = false;
    void listImagesApi()
      .then((imgs) => {
        if (!cancelled && Array.isArray(imgs) && imgs.length > 0) {
          setStudioImages(imgs);
        }
      })
      .catch(() => {});
    void listUniversalDocumentsApi()
      .then((docs) => {
        if (!cancelled && Array.isArray(docs) && docs.length > 0) {
          setStudioDocuments(docs);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userScope, isGuestUser]);

  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope) return;
    saveNotesToBrowserStorage(notes, userScope);
  }, [notes, userScope, isGuestUser]);

  const syncServerConversations = useCallback(async () => {
    if (!hasInMemoryAuthToken() || isGuestUser) return;
    try {
      const { conversations } = await fetchPersistedConversations(150);
      if (conversations.length > 0) {
        for (const rec of conversations) {
          syncedConvFingerprintsRef.current.set(rec.id, buildConversationSyncFingerprint(rec));
        }
        setSessions((prev) => mergeClientAndServerConversations(prev, conversations));
      } else {
        // Post-redeploy auto-hydration: if local server store is empty for a Firebase user, restore from Cloud Firestore
        const cloudChats = await fetchConversationsFromFirestore(60).catch(() => []);
        if (cloudChats.length > 0) {
          setSessions((prev) => {
            const byId = new Map(prev.map((s) => [s.id, s]));
            for (const chat of cloudChats) {
              const existing = byId.get(chat.id);
              if (!existing || Date.parse(chat.updatedAt) > Date.parse(existing.updatedAt)) {
                byId.set(chat.id, chat);
              }
            }
            return [...byId.values()].sort(
              (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
            );
          });
        }
      }
    } catch {
      // Non-blocking best-effort ACPRS/Firestore hydration
    }
    try {
      const { projects: remoteProjects } = await fetchPersistedProjects(200);
      if (remoteProjects.length > 0) {
        for (const rec of remoteProjects) {
          syncedProjFingerprintsRef.current.set(
            rec.id,
            buildProjectSyncFingerprint({
              id: rec.id,
              name: rec.name,
              status: rec.status,
              summary: rec.summary,
              createdAt: rec.createdAt,
              updatedAt: rec.updatedAt,
              completedAt: rec.completedAt,
              documents: rec.documents,
              generatedDocuments: rec.generatedDocuments,
              images: rec.images,
              artifacts: rec.artifacts,
            })
          );
        }
        setProjects((prev) => mergeClientAndServerProjects(prev, remoteProjects));
        return;
      }
      const cloudProjects = await fetchProjectsFromFirestore(80).catch(() => []);
      if (cloudProjects.length > 0) {
        setProjects((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const cp of cloudProjects) {
            const existing = byId.get(cp.id);
            if (
              !existing ||
              (Date.parse(cp.updatedAt ?? cp.createdAt) || 0) >
                (Date.parse(existing.updatedAt ?? existing.createdAt) || 0)
            ) {
              byId.set(cp.id, cp);
            }
          }
          return [...byId.values()].sort(
            (a, b) =>
              (Date.parse(b.completedAt ?? b.updatedAt ?? b.createdAt) || 0) -
              (Date.parse(a.completedAt ?? a.updatedAt ?? a.createdAt) || 0)
          );
        });
      }
    } catch {
      // Non-blocking best-effort project history hydration
    }
  }, [isGuestUser]);

  // Hydrate server-persisted ACPRS conversations on registered sign-in
  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope) {
      syncedConvFingerprintsRef.current.clear();
      syncedProjFingerprintsRef.current.clear();
      return;
    }
    syncedConvFingerprintsRef.current.clear();
    void syncServerConversations();
  }, [userScope, isGuestUser, syncServerConversations]);

  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope) return;
    saveSessionsToStorage(sessions, userScope);
  }, [sessions, userScope, isGuestUser]);

  // Debounced ACPRS server persistence for active non-empty session (registered users only)
  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope || isLoading) return;
    if (!hasInMemoryAuthToken()) return;
    const current = sessions.find((s) => s.id === activeSessionId);
    if (!current || current.messages.length === 0) return;
    const fp = buildConversationSyncFingerprint(current);
    if (syncedConvFingerprintsRef.current.get(current.id) === fp) return;

    const timer = setTimeout(() => {
      if (!hasInMemoryAuthToken() || isGuestUserRef.current) return;
      void upsertPersistedConversation(current)
        .then(() => {
          syncedConvFingerprintsRef.current.set(current.id, fp);
        })
        .catch(() => {
          // Local storage remains intact; never mark fingerprint until server confirms.
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [sessions, activeSessionId, userScope, isGuestUser, isLoading]);

  // Flush any unconfirmed active conversation when reconnecting or hiding tab (registered users only)
  useEffect(() => {
    if (typeof window === 'undefined' || !userScope || isGuestUser) return;
    const flushUnsynced = () => {
      if (loadedScopeRef.current !== userScope || isGuestUserRef.current || !hasInMemoryAuthToken()) return;
      const current = sessions.find((s) => s.id === activeSessionId);
      if (!current || current.messages.length === 0) return;
      const fp = buildConversationSyncFingerprint(current);
      if (syncedConvFingerprintsRef.current.get(current.id) === fp) return;
      void upsertPersistedConversation(current)
        .then(() => {
          syncedConvFingerprintsRef.current.set(current.id, fp);
        })
        .catch(() => {
          // Retained locally for next online/save attempt
        });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushUnsynced();
    };
    const handleOnline = () => {
      flushUnsynced();
      void syncServerConversations();
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sessions, activeSessionId, userScope, isGuestUser, syncServerConversations]);

  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope || !activeSessionId) return;
    saveActiveSessionId(activeSessionId, userScope);
  }, [activeSessionId, userScope, isGuestUser]);

  useEffect(() => {
    if (!userScope || isGuestUser || loadedScopeRef.current !== userScope) return;
    saveProjectsToStorage(projects, userScope);
    if (!hasInMemoryAuthToken()) return;
    const timer = window.setTimeout(() => {
      for (const proj of projects) {
        const snapped = snapshotProjectAssets(proj, sessions);
        const fp = buildProjectSyncFingerprint(snapped);
        if (syncedProjFingerprintsRef.current.get(proj.id) === fp) continue;
        syncedProjFingerprintsRef.current.set(proj.id, fp);
        void upsertPersistedProject(snapped).catch(() => {
          syncedProjFingerprintsRef.current.delete(proj.id);
        });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [projects, sessions, userScope, isGuestUser]);

  useEffect(() => {
    saveCloudLibraryToStorage(cloudLibrary);
  }, [cloudLibrary]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ roleId, modelId, thinkingMode })
    );
  }, [roleId, modelId, thinkingMode]);

  const refreshAuthStatus = useCallback(async (opts?: { attemptRestore?: boolean }) => {
    try {
      const status = await fetchAuthStatus(opts);
      setAuthStatus(status);
      if (status.guestUsage) {
        setGuestUsage(status.guestUsage);
      }
      return status;
    } catch {
      return null;
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const isGuestUserRef = useRef(isGuestUser);
  isGuestUserRef.current = isGuestUser;

  const refreshDashboard = useCallback(async () => {
    if (!hasInMemoryAuthToken() || isGuestUserRef.current || isGuestUser) {
      setDashboardSnapshot(null);
      setActivityLoadError(null);
      return;
    }
    setIsLoadingDashboard(true);
    try {
      const snap = await fetchDashboardSnapshot();
      setDashboardSnapshot(snap);
      setActivityLoadError(null);
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        setDashboardSnapshot(null);
        setActivityLoadError(null);
        setGateNotice('Your session has expired. Please sign in again.');
      } else {
        setActivityLoadError(toUserFriendlyError(err, { context: 'general' }).message);
      }
    } finally {
      setIsLoadingDashboard(false);
    }
  }, [isGuestUser]);

  const openGuestConversion = useCallback((reason: GuestConversionReason) => {
    setGuestConversionModal({ isOpen: true, reason });
  }, []);

  const handleSelectWorkspaceView = useCallback(
    (nextView: 'chat' | 'documents' | 'images' | 'audio' | 'scenes3d' | 'creations' | 'astro') => {
      if (nextView === 'chat') {
        setWorkspaceView('chat');
        return;
      }
      if (nextView === 'audio' || nextView === 'scenes3d' || nextView === 'astro') {
        setWorkspaceView(nextView);
        playSoundEvent(nextView === 'astro' ? 'astro_chime' : 'nav');
        return;
      }
      const capMap: Record<
        'documents' | 'images' | 'creations',
        { capability: OmniCapability; reason: GuestConversionReason }
      > = {
        documents: { capability: 'document_studio', reason: 'document_studio' },
        images: { capability: 'image_studio', reason: 'image_studio' },
        creations: { capability: 'my_creations', reason: 'my_creations' },
      };
      const target = capMap[nextView];
      if (!canAccessCapability(authStatus.user, target.capability)) {
        setWorkspaceView('chat');
        openGuestConversion(target.reason);
        return;
      }
      setWorkspaceView(nextView);
      playSoundEvent('nav');
    },
    [authStatus.user, isGuestUser, openGuestConversion]
  );

  const handleQuickAnalyzeDocument = useCallback(
    async (file: File) => {
      setIsAnalyzingDoc(true);
      showNotice('info', `Analyzing ${file.name}…`);
      try {
        const result = await analyzeDocumentFile(file);
        void saveDocAnalysisToSql({
          fileName: result.fileName,
          mimeType: result.mimeType,
          prompt: result.prompt,
          summary: result.summary,
          keyPoints: result.keyPoints,
        }).catch(() => undefined);
        const messageText = `Analyzed **${result.fileName}** (${result.modelUsed}):\n\n${result.summary}\n\nWhat follow-up questions would you like to ask about this document?`;
        setWorkspaceView('chat');
        setInput(messageText);
        showNotice('success', `Analysis ready for ${file.name}.`);
      } catch (err) {
        const friendly = toUserFriendlyError(err, { context: 'upload' });
        showNotice('error', friendly.message);
      } finally {
        setIsAnalyzingDoc(false);
      }
    },
    [showNotice]
  );

  // Enforce public-overview-only isolation for guests (including direct URL / deep-link checks)
  useEffect(() => {
    if (!isGuestUser) return;
    setWorkspaceView((prev) => (prev === 'audio' || prev === 'scenes3d' || prev === 'astro' ? prev : 'chat'));
    setExecutionMode('chat');
    setComposerMediaMode('text');
    setIsDashboardOpen(false);
    setIsSettingsOpen(false);
    setIsVoiceModalOpen(false);
    setHeaderPanel(null);
    setDocModalState((prev) => (prev.isOpen ? { ...prev, isOpen: false } : prev));
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const deepView = (params.get('view') || params.get('studio') || window.location.hash.replace(/^#/, '')).toLowerCase();
      if (deepView === 'documents' || deepView === 'document_studio') {
        openGuestConversion('document_studio');
      } else if (deepView === 'images' || deepView === 'image_studio') {
        openGuestConversion('image_studio');
      } else if (deepView === 'creations' || deepView === 'my_creations') {
        openGuestConversion('my_creations');
      } else if (deepView === 'automation' || deepView === 'autonomous') {
        openGuestConversion('autonomous');
      } else if (deepView === 'chat' || deepView === 'ai_chat') {
        openGuestConversion('ai_chat');
      }
    }
  }, [isGuestUser, openGuestConversion]);

  // Honor PWA home-screen launch shortcuts (?shortcut=chat|astro|audio|scenes3d|documents|images)
  useEffect(() => {
    if (typeof window === 'undefined' || !authStatus.authenticated) return;
    const shortcutView = resolveLaunchShortcut(window.location.search);
    if (!shortcutView) return;
    handleSelectWorkspaceView(shortcutView);
    const url = new URL(window.location.href);
    url.searchParams.delete('shortcut');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [authStatus.authenticated, handleSelectWorkspaceView]);

  const openGuestUpgradeAuthScreen = useCallback(
    (reason: GuestConversionReason, initialMode: 'register' | 'login' = 'register') => {
      const activeGuestToken = getInMemorySessionToken() || '';
      const nonEmptyGuestChats = sessions
        .filter((s) => s.messages.some((m) => !m.isError && m.text.trim()))
        .map((s) => ({
          id: s.id,
          title: s.title,
          messages: s.messages
            .filter((m) => !m.isError)
            .map((m) => ({
              role: m.role,
              text: m.text,
              createdAt: m.createdAt,
            })),
          updatedAt: s.updatedAt,
        }));
      setGuestConversionModal((prev) => ({ ...prev, isOpen: false }));
      setAuthModalState({ isOpen: false });
      setIsSettingsOpen(false);
      setIsDashboardOpen(false);
      setHeaderPanel(null);
      setGuestAuthIntent({
        activeGuestToken,
        reason,
        initialMode,
        guestConversations: nonEmptyGuestChats,
      });
    },
    [sessions]
  );

  const requireAuthThen = useCallback(
    (action: () => void, reason?: string, guestReason: GuestConversionReason = 'general') => {
      if (isGuestUser) {
        openGuestConversion(guestReason);
        return;
      }
      if (hasInMemoryAuthToken() && authStatus.authenticated) {
        action();
        return;
      }
      void refreshAuthStatus();
      setAuthModalState({
        isOpen: true,
        reason,
        onAuthed: action,
      });
    },
    [authStatus.authenticated, isGuestUser, openGuestConversion, refreshAuthStatus]
  );

  useEffect(() => {
    const stopSessionEngine = startAdaptiveSessionEngine();
    void refreshAuthStatus();
    const unsub = subscribeAuthChange((kind) => {
      if (kind === 'refresh') {
        // Silent background access-token rotation: keep chats & automations uninterrupted
        chatSocketRef.current?.syncAuth();
        setAuthStatus((prev) =>
          prev.authenticated
            ? {
                ...prev,
                session: getInMemorySessionInfo() ?? prev.session,
                sessionPreference: getInMemorySessionPreference() ?? prev.sessionPreference,
                sessionPolicy: getInMemorySessionPolicy() ?? prev.sessionPolicy,
              }
            : prev
        );
        return;
      }
      if (kind === 'logout') {
        setDashboardSnapshot(null);
        setSystemDiagnostics(null);
        setAuthStatus((prev) => ({
          ...prev,
          authenticated: false,
          hasRefreshCookie: false,
          session: null,
          sessionPreference: null,
          user: null,
        }));
        return;
      }
      if (kind === 'updated') {
        setAuthStatus((prev) =>
          prev.authenticated
            ? {
                ...prev,
                session: getInMemorySessionInfo() ?? prev.session,
                sessionPreference: getInMemorySessionPreference() ?? prev.sessionPreference,
                sessionPolicy: getInMemorySessionPolicy() ?? prev.sessionPolicy,
              }
            : prev
        );
        return;
      }
      void refreshAuthStatus({ attemptRestore: false }).then((s) => {
        const guest =
          s?.user?.role === 'guest' || s?.user?.identityClass === 'guest';
        isGuestUserRef.current = guest;
        if (s?.authenticated) {
          chatSocketRef.current?.syncAuth();
          if (!guest) {
            void refreshDashboard();
          }
        } else {
          setDashboardSnapshot(null);
          setSystemDiagnostics(null);
        }
      });
    });

    // Seamless post-redeploy session restore when a verified Firebase Auth user is active
    let firebaseRestoreInFlight = false;
    const unsubFirebase = subscribeFirebaseAuthState((fbUser) => {
      if (!fbUser || !fbUser.emailVerified || hasInMemoryAuthToken() || firebaseRestoreInFlight) {
        return;
      }
      firebaseRestoreInFlight = true;
      void (async () => {
        try {
          const current = await fetchAuthStatus({ attemptRestore: true }).catch(() => null);
          if (current?.authenticated || hasInMemoryAuthToken()) return;
          const isOwner = isReservedSuperAdminEmailClient(fbUser.email);
          const intent = isOwner ? 'super_admin_login' : 'login';
          const reconciled = await reconcileFirebaseUserProfile(fbUser, {
            isNewSignIn: false,
            intent,
          });
          if (!reconciled.verifiedFromServer) return;
          const idToken = await fbUser.getIdToken();
          await exchangeFirebaseIdTokenForSession({
            idToken,
            firestoreUserId: reconciled.profile.userId,
            intent,
            channel: isOwner ? 'super_admin' : 'user',
          });
        } catch {
          // Non-fatal: user remains cleanly on AuthGateScreen to sign in manually
        } finally {
          firebaseRestoreInFlight = false;
        }
      })();
    });

    return () => {
      unsub();
      unsubFirebase();
      stopSessionEngine();
    };
  }, [refreshAuthStatus, refreshDashboard]);

  useEffect(() => {
    if (authStatus.authenticated && !isGuestUser) {
      void refreshDashboard();
    }
  }, [authStatus.authenticated, isGuestUser, refreshDashboard]);

  // Connect WebSocket strictly when user is authenticated
  useEffect(() => {
    if (!authStatus.authenticated) {
      if (chatSocketRef.current) {
        chatSocketRef.current.dispose();
        chatSocketRef.current = null;
      }
      return;
    }
    const socket = new OmniChatSocket();
    chatSocketRef.current = socket;
    let dashDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let convDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleDashboardRefresh = (delayMs = 1200) => {
      if (dashDebounceTimer || isGuestUserRef.current) return;
      dashDebounceTimer = setTimeout(() => {
        dashDebounceTimer = null;
        if (hasInMemoryAuthToken() && !isGuestUserRef.current) {
          void refreshDashboard();
        }
      }, delayMs);
    };

    const scheduleConversationSync = (delayMs = 1400) => {
      if (convDebounceTimer) return;
      convDebounceTimer = setTimeout(() => {
        convDebounceTimer = null;
        if (hasInMemoryAuthToken()) {
          void syncServerConversations();
        }
      }, delayMs);
    };

    const unsubscribe = socket.onAutonomousUpdate((event) => {
      if (event.type === 'autonomous:task_updated' && event.notesMutated && Array.isArray(event.updatedNotes)) {
        setNotes(event.updatedNotes);
      }
      if (hasInMemoryAuthToken()) {
        if (event.type === 'chat:recovered') {
          void syncServerConversations();
          return;
        }
        const isTerminalUpdate =
          event.type === 'autonomous:task_updated' &&
          (event.task.status === 'completed' ||
            event.task.status === 'failed' ||
            event.task.status === 'cancelled' ||
            event.task.status === 'paused');
        if (isTerminalUpdate) {
          if (dashDebounceTimer) {
            clearTimeout(dashDebounceTimer);
            dashDebounceTimer = null;
          }
          if (convDebounceTimer) {
            clearTimeout(convDebounceTimer);
            convDebounceTimer = null;
          }
          if (!isGuestUserRef.current) {
            void refreshDashboard();
          }
          void syncServerConversations();
          return;
        }
        if (!isGuestUserRef.current) {
          scheduleDashboardRefresh(1200);
        }
        if (event.type === 'autonomous:task_updated') {
          scheduleConversationSync(1400);
        }
      }
    });
    socket.connect();
    socket.syncAuth();
    return () => {
      if (dashDebounceTimer) clearTimeout(dashDebounceTimer);
      if (convDebounceTimer) clearTimeout(convDebounceTimer);
      unsubscribe();
      socket.dispose();
      chatSocketRef.current = null;
    };
  }, [authStatus.authenticated, refreshDashboard, syncServerConversations]);

  const hasActiveTasks = useMemo(
    () =>
      (dashboardSnapshot?.tasks ?? []).some(
        (t) =>
          t.status === 'running' ||
          t.status === 'planning' ||
          t.status === 'pending' ||
          t.status === 'scheduled' ||
          t.status === 'awaiting_approval'
      ),
    [dashboardSnapshot]
  );

  const unreadNotificationCount = useMemo(
    () => (dashboardSnapshot?.notifications ?? []).filter((n) => !n.read).length,
    [dashboardSnapshot]
  );

  useEffect(() => {
    if (!authStatus.authenticated || isGuestUser) return;
    if (!hasActiveTasks && !isDashboardOpen && headerPanel !== 'notifications') return;
    const timer = setInterval(() => {
      void refreshDashboard();
    }, 12_000);
    return () => clearInterval(timer);
  }, [authStatus.authenticated, isGuestUser, hasActiveTasks, isDashboardOpen, headerPanel, refreshDashboard]);

  const streamChatRequest = async (
    targetSessionId: string,
    targetProjectId: string | null,
    historyMessages: ChatMessage[],
    options?: { initialStatusMessage?: string }
  ): Promise<{ ok: boolean; assistantMessage: ChatMessage }> => {
    inFlightSubmitRef.current = true;
    const requestId = generateMessageId();
    const assistantMsgId = generateMessageId();
    const initialAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      createdAt: new Date().toISOString(),
      statusMessage: options?.initialStatusMessage,
      toolCalls: [],
      roleLabel: resolveChatbotRole(roleId).label,
      modelId,
    };
    let latestAssistantMsg: ChatMessage = initialAssistantMsg;

    let cancelledByUser = false;
    let streamedText = '';
    const sseAbortController = new AbortController();
    activeStreamCancelRef.current = () => {
      cancelledByUser = true;
      sseAbortController.abort();
      chatSocketRef.current?.cancelChat(requestId);
    };

    setSessions((prev) =>
      upsertSessionMessages(
        prev,
        targetSessionId,
        [...historyMessages, initialAssistantMsg],
        targetProjectId
      )
    );
    setIsLoading(true);

    const updateAssistantMessage = (updater: (msg: ChatMessage) => ChatMessage) => {
      latestAssistantMsg = updater(latestAssistantMsg);
      setSessions((prev) => {
        const current = prev.find((s) => s.id === targetSessionId);
        if (!current) return prev;
        const updatedMsgs = current.messages.map((m) =>
          m.id === assistantMsgId ? updater(m) : m
        );
        return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
      });
    };

    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const docsForTarget = targetProjectId
        ? projects.find((p) => p.id === targetProjectId)?.documents ?? []
        : sessions.find((s) => s.id === targetSessionId)?.attachedDocuments?.length
          ? sessions.find((s) => s.id === targetSessionId)?.attachedDocuments ?? []
          : workspaceDocuments;
      const nonErrorHistory = historyMessages.filter((m) => !m.isError);
      const latestTurnMediaIds: string[] = [];
      for (let i = nonErrorHistory.length - 1; i >= 0 && latestTurnMediaIds.length < 4; i -= 1) {
        const turn = nonErrorHistory[i];
        if (Array.isArray(turn.images) && turn.images.length > 0) {
          for (const img of turn.images) {
            if (img.id && !latestTurnMediaIds.includes(img.id) && latestTurnMediaIds.length < 4) {
              latestTurnMediaIds.push(img.id);
            }
          }
        }
      }
      const chatPayload = {
        messages: nonErrorHistory.map((m) => ({
          role: m.role,
          text: m.text || (m.images && m.images.length > 0 ? '[Image attached]' : ''),
        })),
        notes,
        documents: docsForTarget,
        ...(latestTurnMediaIds.length > 0 ? { mediaIds: latestTurnMediaIds } : {}),
        timeZone,
        roleId,
        model: modelId,
        thinkingMode,
        conversationId: targetSessionId,
      };

      let receivedDone = false;
      let hasToolCalls = false;

      const streamHandlers: StreamHandlers = {
        onMeta: (event) => {
          updateAssistantMessage((msg) => ({
            ...msg,
            modelId: event.model ?? msg.modelId,
            roleLabel: event.roleLabel ?? msg.roleLabel,
            domainLabel: event.domainLabel ?? msg.domainLabel,
            thinkingLabel: event.thinkingLabel ?? msg.thinkingLabel,
            searchGrounded: event.searchGrounded ?? msg.searchGrounded,
            specialistId: event.specialistId ?? msg.specialistId,
            specialistName: event.specialistName ?? msg.specialistName,
            collaboratingAgents: Array.isArray(event.collaboratingAgents)
              ? event.collaboratingAgents
              : msg.collaboratingAgents,
            executionLevel: event.executionLevel ?? msg.executionLevel,
            sourceCitations: Array.isArray(event.sourceCitations)
              ? event.sourceCitations
              : msg.sourceCitations,
            promptVersion: event.promptVersion ?? msg.promptVersion,
          }));
        },
        onStatus: (event) => {
          updateAssistantMessage((msg) => ({
            ...msg,
            statusMessage: event.message,
            modelId: event.model ?? msg.modelId,
          }));
        },
        onToolCall: (toolCall) => {
          hasToolCalls = true;
          updateAssistantMessage((msg) => {
            const existing = msg.toolCalls ?? [];
            if (existing.some((t) => t.id === toolCall.id)) return msg;
            return {
              ...msg,
              statusMessage: undefined,
              toolCalls: [...existing, toolCall],
            };
          });
        },
        onDelta: (text) => {
          streamedText += text;
          updateAssistantMessage((msg) => ({
            ...msg,
            statusMessage: undefined,
            text: `${msg.text}${text}`,
          }));
        },
        onDone: (event) => {
          receivedDone = true;
          const hasSavedAssets =
            (Array.isArray(event.generatedDocuments) && event.generatedDocuments.length > 0) ||
            (Array.isArray(event.generatedImages) && event.generatedImages.length > 0);
          playSoundEvent(hasSavedAssets ? 'saved' : 'message_receive');
          void dispatchPluginEvent(
            hasSavedAssets ? 'saved' : 'message_receive',
            hasSavedAssets ? 'AI response completed with saved assets.' : 'AI reply received.',
            pluginsRef.current
          );
          if (event.guestUsage) {
            setInMemoryGuestUsage(event.guestUsage);
            setGuestUsage(event.guestUsage);
          }
          if (event.notesMutated && Array.isArray(event.updatedNotes)) {
            setNotes(event.updatedNotes);
          }
          if (Array.isArray(event.generatedDocuments) && event.generatedDocuments.length > 0) {
            const newDocs = event.generatedDocuments;
            setRemovedDocIds((prev) =>
              prev.filter((id) => !newDocs.some((doc) => doc.id === id))
            );
            setStudioDocuments((prev) => {
              const map = new Map(prev.map((d) => [d.id, d]));
              if (event.replacedDocumentId) {
                map.delete(event.replacedDocumentId);
              }
              for (const d of newDocs) {
                map.set(d.id, d);
                if (!isGuestUserRef.current) {
                  void assetPersistenceEngine.registerGeneratedAsset({
                    kind: 'document',
                    assetId: d.id,
                    title: d.title,
                    fileName: d.fileName,
                    format: d.format,
                    sourceStudio: d.sourceStudio ?? 'ai_chat',
                    conversationId: d.conversationId ?? targetSessionId,
                    idempotencyKey: d.idempotencyKey || `chatdoc_${d.id}`,
                  });
                }
              }
              return [...map.values()];
            });
            setStudioDocsRefreshSignal((n) => n + 1);
            setCreationsRefreshSignal((n) => n + 1);
          }
          if (Array.isArray(event.generatedImages) && event.generatedImages.length > 0) {
            const newImgs = event.generatedImages;
            setStudioImages((prev) => {
              const map = new Map(newImgs.map((img) => [img.id, img]));
              for (const existing of prev) {
                if (!map.has(existing.id)) map.set(existing.id, existing);
              }
              return [...map.values()];
            });
            if (!isGuestUserRef.current) {
              for (const img of newImgs) {
                void assetPersistenceEngine.registerGeneratedAsset({
                  kind: 'image',
                  assetId: img.id,
                  title: img.title || img.fileName || img.prompt || 'Generated Visual',
                  fileName: img.fileName || `${img.id}.png`,
                  format: img.mimeType.split('/')[1]?.replace('+xml', '') || 'png',
                  sourceStudio: img.sourceStudio ?? 'ai_chat',
                  conversationId: img.conversationId ?? targetSessionId,
                  idempotencyKey: img.idempotencyKey || `chatimg_${img.id}`,
                });
              }
            }
            setCreationsRefreshSignal((n) => n + 1);
          }
          updateAssistantMessage((msg) => ({
            ...msg,
            statusMessage: undefined,
            text: event.text || msg.text || 'Done.',
            toolCalls: Array.isArray(event.toolCalls) ? event.toolCalls : msg.toolCalls,
            modelId: event.model ?? msg.modelId,
            roleLabel: event.roleLabel ?? msg.roleLabel,
            domainLabel: event.domainLabel ?? msg.domainLabel,
            thinkingLabel: event.thinkingLabel ?? msg.thinkingLabel,
            searchGrounded: event.searchGrounded ?? msg.searchGrounded,
            groundingSources: Array.isArray(event.groundingSources)
              ? event.groundingSources
              : msg.groundingSources,
            specialistId: event.specialistId ?? msg.specialistId,
            specialistName: event.specialistName ?? msg.specialistName,
            collaboratingAgents: Array.isArray(event.collaboratingAgents)
              ? event.collaboratingAgents
              : msg.collaboratingAgents,
            executionLevel: event.executionLevel ?? msg.executionLevel,
            executionTrace: Array.isArray(event.executionTrace)
              ? event.executionTrace
              : msg.executionTrace,
            orchestratorFallbackUsed:
              typeof event.orchestratorFallbackUsed === 'boolean'
                ? event.orchestratorFallbackUsed
                : msg.orchestratorFallbackUsed,
            partialExecution:
              typeof event.partialExecution === 'boolean'
                ? event.partialExecution
                : msg.partialExecution,
            sourceCitations: Array.isArray(event.sourceCitations)
              ? event.sourceCitations
              : msg.sourceCitations,
            promptVersion: event.promptVersion ?? msg.promptVersion,
            evaluationId: event.evaluationId ?? msg.evaluationId,
            latencyMs: typeof event.latencyMs === 'number' ? event.latencyMs : msg.latencyMs,
            generatedDocuments: Array.isArray(event.generatedDocuments)
              ? event.generatedDocuments
              : msg.generatedDocuments,
            images: Array.isArray(event.generatedImages)
              ? event.generatedImages
              : msg.images,
          }));
        },
      };

      let wsCompleted = false;
      if (chatSocketRef.current) {
        try {
          await chatSocketRef.current.sendChat(
            requestId,
            chatPayload,
            streamHandlers
          );
          wsCompleted = true;
        } catch (wsErr) {
          const isPreStreamHandoff =
            wsErr instanceof Error &&
            (wsErr.message === 'WS_NOT_READY' || wsErr.message === 'WS_PREFLIGHT_CLOSED') &&
            !streamedText &&
            !hasToolCalls;
          if (!isPreStreamHandoff) {
            throw wsErr;
          }
        }
      }

      if (!wsCompleted && !cancelledByUser) {
        let response: Response | null = null;
        let retriedAuth = false;
        for (let httpAttempt = 0; httpAttempt < 3; httpAttempt++) {
          if (cancelledByUser || sseAbortController.signal.aborted) {
            throw Object.assign(new Error('REQUEST_CANCELLED'), { name: 'AbortError' });
          }
          try {
            const candidate = await fetch('/api/chat/stream', {
              method: 'POST',
              credentials: 'include',
              signal: sseAbortController.signal,
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-Request-Id': requestId,
                'X-Idempotency-Key': `${requestId}_${httpAttempt}`,
                ...getOptionalAuthHeaders(),
              },
              body: JSON.stringify(chatPayload),
            });
            if (candidate.status === 401 && !retriedAuth) {
              retriedAuth = true;
              const renewed = await refreshSessionToken({
                activeInteraction: true,
                reason: 'reactive',
              });
              if (renewed) {
                chatSocketRef.current?.syncAuth();
                continue;
              }
            }
            if (!candidate.ok && [502, 503, 504].includes(candidate.status) && httpAttempt === 0) {
              updateAssistantMessage((msg) => ({
                ...msg,
                statusMessage: 'Reconnecting to resume your request…',
              }));
              await new Promise((r) => setTimeout(r, 900));
              continue;
            }
            response = candidate;
            break;
          } catch (fetchErr) {
            if (cancelledByUser || isAbortOrCancelError(fetchErr)) {
              throw fetchErr;
            }
            if (httpAttempt === 0) {
              updateAssistantMessage((msg) => ({
                ...msg,
                statusMessage: 'Network hiccup detected — retrying automatically…',
              }));
              await new Promise((r) => setTimeout(r, 900));
              continue;
            }
            throw fetchErr;
          }
        }

        if (!response || !response.ok) {
          if (response?.status === 401) {
            setGateNotice('Your session has expired. Please sign in again.');
            void logoutOperator();
            setAuthStatus((prev) => ({ ...prev, authenticated: false, user: null }));
            throw new AuthRequiredError('Your session has expired. Please sign in again.');
          }
          let errorMessage = `Request failed with status ${response?.status ?? 503}.`;
          let errorId: string | undefined;
          let retryable: boolean | undefined;
          let errorCode: string | undefined;
          let nextGuestUsage: GuestUsageSummary | undefined;
          if (response) {
            try {
              const payload = (await response.json()) as {
                error?: string;
                errorId?: string;
                retryable?: boolean;
                code?: string;
                guestUsage?: GuestUsageSummary;
              };
              if (payload.error) errorMessage = payload.error;
              if (payload.errorId) errorId = payload.errorId;
              if (typeof payload.retryable === 'boolean') retryable = payload.retryable;
              if (payload.code) errorCode = payload.code;
              if (payload.guestUsage) {
                nextGuestUsage = payload.guestUsage;
                setInMemoryGuestUsage(payload.guestUsage);
                setGuestUsage(payload.guestUsage);
              }
            } catch {
              // Keep status message if non-JSON error
            }
          }
          if (response?.status === 403 && errorCode === 'GUEST_LIMIT_REACHED') {
            throw new GuestLimitError(errorMessage, nextGuestUsage);
          }
          throw Object.assign(new Error(errorMessage), {
            status: response?.status ?? 503,
            errorId,
            retryable,
            code: errorCode,
          });
        }

        if (!response.body) {
          throw new Error('Streaming response body is unavailable.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';

        const handleSseEvent = (event: ReturnType<typeof parseSseBuffer>['events'][number]) => {
          switch (event.type) {
            case 'meta':
              streamHandlers.onMeta?.({
                model: event.model,
                roleId: event.roleId,
                roleLabel: event.roleLabel,
                domainLabel: event.domainLabel,
                thinkingLabel: event.thinkingLabel,
                searchGrounded: event.searchGrounded,
                specialistId: event.specialistId,
                specialistName: event.specialistName,
                collaboratingAgents: event.collaboratingAgents,
                executionLevel: event.executionLevel,
                sourceCitations: event.sourceCitations,
                promptVersion: event.promptVersion,
                requestId: event.requestId,
              });
              break;
            case 'status':
              streamHandlers.onStatus?.({
                message: event.message,
                model: event.model,
                attempt: event.attempt,
              });
              break;
            case 'tool_call':
              streamHandlers.onToolCall?.(event.toolCall);
              break;
            case 'delta':
              streamHandlers.onDelta?.(event.text);
              break;
            case 'done':
              streamHandlers.onDone?.({
                text: event.text,
                toolCalls: event.toolCalls,
                updatedNotes: event.updatedNotes,
                notesMutated: event.notesMutated,
                model: event.model,
                roleId: event.roleId,
                roleLabel: event.roleLabel,
                domainLabel: event.domainLabel,
                thinkingLabel: event.thinkingLabel,
                searchGrounded: event.searchGrounded,
                groundingSources: event.groundingSources,
                specialistId: event.specialistId,
                specialistName: event.specialistName,
                collaboratingAgents: event.collaboratingAgents,
                executionLevel: event.executionLevel,
                executionTrace: event.executionTrace,
                orchestratorFallbackUsed: event.orchestratorFallbackUsed,
                partialExecution: event.partialExecution,
                sourceCitations: event.sourceCitations,
                promptVersion: event.promptVersion,
                evaluationId: event.evaluationId,
                latencyMs: event.latencyMs,
                requestId: event.requestId,
                guestUsage: event.guestUsage,
                generatedDocuments: event.generatedDocuments,
                generatedImages: event.generatedImages,
                replacedDocumentId: event.replacedDocumentId,
              });
              break;
            case 'error':
              if (event.guestUsage) {
                setInMemoryGuestUsage(event.guestUsage);
                setGuestUsage(event.guestUsage);
              }
              if (event.code === 'GUEST_LIMIT_REACHED') {
                throw new GuestLimitError(
                  event.error || 'Guest message limit reached.',
                  event.guestUsage
                );
              }
              throw Object.assign(
                new Error(
                  event.error ||
                    'We encountered a temporary issue. Your request has not been completed. Please try again.'
                ),
                { errorId: event.errorId, retryable: event.retryable, code: event.code }
              );
          }
        };

        while (true) {
          let readTimedOut = false;
          const sseSilenceTimer = setTimeout(() => {
            readTimedOut = true;
            sseAbortController.abort();
          }, 65_000);
          let chunkResult: ReadableStreamReadResult<Uint8Array>;
          try {
            chunkResult = await reader.read();
          } finally {
            clearTimeout(sseSilenceTimer);
          }
          if (readTimedOut && !cancelledByUser) {
            throw Object.assign(
              new Error('Stream connection became unresponsive. Please retry.'),
              { status: 504, retryable: true }
            );
          }
          const { value, done } = chunkResult;
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const parsed = parseSseBuffer(sseBuffer);
          sseBuffer = parsed.remainder;
          for (const event of parsed.events) {
            handleSseEvent(event);
          }
        }

        const trailing = decoder.decode();
        if (trailing) {
          sseBuffer += trailing;
        }
        if (sseBuffer.trim()) {
          const finalParsed = parseSseBuffer(`${sseBuffer}\n\n`);
          for (const event of finalParsed.events) {
            handleSseEvent(event);
          }
        }
      }

      if (!receivedDone && !streamedText.trim() && !cancelledByUser) {
        throw new Error('Stream closed before returning a response.');
      }
    } catch (err) {
      if (cancelledByUser || isAbortOrCancelError(err)) {
        if (streamedText.trim().length > 0) {
          updateAssistantMessage((msg) => ({
            ...msg,
            statusMessage: undefined,
            isError: false,
          }));
        } else {
          updateAssistantMessage((msg) => ({
            ...msg,
            statusMessage: undefined,
            text: 'Response stopped before completion. You can retry anytime.',
            retryable: true,
            isError: true,
          }));
        }
      } else if (err instanceof GuestLimitError || err instanceof GuestRestrictedError) {
        if (err.guestUsage) setGuestUsage(err.guestUsage);
        openGuestConversion(err instanceof GuestRestrictedError ? err.conversionReason : 'limit_reached');
        updateAssistantMessage((msg) => ({
          ...msg,
          statusMessage: undefined,
          text: err.message,
          retryable: false,
          isError: true,
        }));
      } else {
        const serverErrorId =
          err && typeof err === 'object' && typeof (err as { errorId?: unknown }).errorId === 'string'
            ? (err as { errorId: string }).errorId
            : undefined;
        const serverRetryable =
          err && typeof err === 'object' && typeof (err as { retryable?: unknown }).retryable === 'boolean'
            ? (err as { retryable: boolean }).retryable
            : undefined;
        const offline = typeof navigator !== 'undefined' && !navigator.onLine;
        const friendly = toUserFriendlyError(err, {
          errorId: serverErrorId,
          context: 'chat',
          isOffline: offline,
        });

        if (!serverErrorId && !offline) {
          reportClientError({
            component: 'ChatStreamClient',
            summary: err instanceof Error ? err.message : 'Chat stream failed on client',
            severity: 'medium',
            recoveryStatus: 'failed',
            category: friendly.category === 'network' ? 'network' : 'ai_model',
          });
        }

        updateAssistantMessage((msg) => ({
          ...msg,
          statusMessage: undefined,
          text: friendly.message,
          errorId: friendly.errorId,
          retryable: serverRetryable ?? friendly.retryable,
          isError: true,
        }));
      }
    } finally {
      if (!latestAssistantMsg.isError && hasInMemoryAuthToken() && !isGuestUserRef.current) {
        const hasNewAssets =
          Boolean(latestAssistantMsg.generatedDocuments?.length) ||
          Boolean(latestAssistantMsg.images?.length);
        if (hasNewAssets) {
          const flushedSession = upsertSessionMessages(
            sessionsRef.current,
            targetSessionId,
            [...historyMessages, latestAssistantMsg],
            targetProjectId
          ).find((s) => s.id === targetSessionId);
          if (flushedSession) {
            const fp = buildConversationSyncFingerprint(flushedSession);
            void upsertPersistedConversation(flushedSession)
              .then(() => syncedConvFingerprintsRef.current.set(flushedSession.id, fp))
              .catch(() => {});
          }
        }
      }
      activeStreamCancelRef.current = null;
      inFlightSubmitRef.current = false;
      setIsLoading(false);
    }
    return {
      ok: !latestAssistantMsg.isError,
      assistantMessage: latestAssistantMsg,
    };
  };

  const handleCancelActiveChat = useCallback(() => {
    activeStreamCancelRef.current?.();
  }, []);

  const launchAutonomousFromChat = async (
    objective: string,
    targetSessionId: string,
    targetProjectId: string | null,
    priorMessages: ChatMessage[]
  ) => {
    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      text: objective,
      createdAt: new Date().toISOString(),
    };
    const assistantMsgId = generateMessageId();
    const pendingAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      createdAt: new Date().toISOString(),
      roleLabel: 'Autonomous Orchestrator',
      modelId,
    };

    const nextHistory = [...priorMessages, userMsg, pendingAssistantMsg];
    setSessions((prev) =>
      upsertSessionMessages(prev, targetSessionId, nextHistory, targetProjectId)
    );
    setIsLoading(true);

    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const docsForTarget = targetProjectId
        ? projects.find((p) => p.id === targetProjectId)?.documents ?? []
        : workspaceDocuments;

      const task = await runAutonomousObjective({
        objective,
        sessionId: targetSessionId,
        modelId,
        roleId,
        timeZone,
        documents: docsForTarget,
        cloudLibrary,
        notes,
      });

      setSessions((prev) => {
        const current = prev.find((s) => s.id === targetSessionId);
        if (!current) return prev;
        const updatedMsgs = current.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, autonomousTaskId: task.id } : m
        );
        return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
      });
      await refreshDashboard();
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Unable to start autonomous workflow.';
      setSessions((prev) => {
        const current = prev.find((s) => s.id === targetSessionId);
        if (!current) return prev;
        const updatedMsgs = current.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, text: errMsg, isError: true } : m
        );
        return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleUploadImages = async (files: FileList) => {
    if (!canAccessCapability(authStatus.user, 'file_operations')) {
      openGuestConversion('file_operations');
      return;
    }
    if (isUploadingImage) return;
    const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    const incoming = Array.from(files).slice(0, 4);
    if (incoming.length === 0) return;

    setIsUploadingImage(true);
    try {
      const uploaded: ChatImageAttachment[] = [];
      for (const file of incoming) {
        const mime = file.type.toLowerCase();
        if (!allowedMimes.has(mime)) {
          showNotice('warning', `Unsupported image format (${file.name}). Use PNG, JPEG, or WEBP.`);
          continue;
        }
        if (file.size > 8 * 1024 * 1024) {
          showNotice('warning', `Image "${file.name}" exceeds the 8 MB upload limit.`);
          continue;
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
          reader.readAsDataURL(file);
        });
        const saved = await uploadMediaImageApi({
          base64Data: dataUrl,
          mimeType: mime,
          fileName: file.name,
          conversationId: activeSession?.id ?? activeSessionId,
        });
        uploaded.push(saved);
      }
      if (uploaded.length > 0) {
        setStudioImages((prev) => {
          const map = new Map(uploaded.map((img) => [img.id, img]));
          for (const existing of prev) {
            if (!map.has(existing.id)) map.set(existing.id, existing);
          }
          return [...map.values()];
        });
        setCreationsRefreshSignal((n) => n + 1);
        if (composerMediaMode === 'image') {
          setEditingSourceImage(uploaded[0]);
        } else {
          setPendingImages((prev) => [...prev, ...uploaded].slice(0, 4));
        }
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not upload image.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleEditImageAction = (image: ChatImageAttachment) => {
    if (!canAccessCapability(authStatus.user, 'image_studio')) {
      openGuestConversion('image_studio');
      return;
    }
    setEditingSourceImage(image);
    setComposerMediaMode('image');
    setWorkspaceView('images');
  };

  const sendMessage = async (rawText: string) => {
    const requiredCap: OmniCapability =
      executionMode === 'autonomous'
        ? 'automation'
        : composerMediaMode === 'image'
          ? 'image_studio'
          : 'ai_chat';
    if (!canAccessCapability(authStatus.user, requiredCap)) {
      openGuestConversion(
        executionMode === 'autonomous'
          ? 'autonomous'
          : composerMediaMode === 'image'
            ? 'image_studio'
            : 'ai_chat'
      );
      return;
    }
    const trimmed = rawText.trim();
    const hasAttachedImages = composerMediaMode === 'text' && pendingImages.length > 0;
    if (!trimmed && !hasAttachedImages) return;
    if (isLoading || inFlightSubmitRef.current) {
      showNotice('warning', 'Your previous request is still processing. Please wait a moment.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotice('error', 'You appear to be offline. Please check your internet connection and try again.');
      return;
    }
    if (trimmed.length > MAX_PROMPT_CHARS) {
      showNotice(
        'warning',
        `Your message is too long (${trimmed.length.toLocaleString()} characters). Please keep prompts under ${MAX_PROMPT_CHARS.toLocaleString()} characters or attach a document.`
      );
      return;
    }

    setNoticeBanner(null);
    const targetSessionId = activeSession?.id ?? activeSessionId;
    const targetProjectId = activeSession?.projectId ?? null;

    if (executionMode === 'autonomous') {
      if (isGuestUser) {
        openGuestConversion('autonomous');
        return;
      }
      if (!hasInMemoryAuthToken() || !authStatus.authenticated) {
        requireAuthThen(
          () => {
            setInput('');
            void launchAutonomousFromChat(trimmed, targetSessionId, targetProjectId, messages);
          },
          'Sign in to run autonomous background workflows.'
        );
        return;
      }
      setInput('');
      await launchAutonomousFromChat(trimmed, targetSessionId, targetProjectId, messages);
      return;
    }

    // Native Image Generation / Editing Studio branch
    if (composerMediaMode === 'image') {
      if (trimmed.length < 3) {
        showNotice('warning', 'Please enter at least 3 characters describing the image.');
        return;
      }
      const sourceForEdit = editingSourceImage ?? pendingImages[0] ?? null;
      const userMsg: ChatMessage = {
        id: generateMessageId(),
        role: 'user',
        text: trimmed,
        createdAt: new Date().toISOString(),
        ...(sourceForEdit ? { images: [sourceForEdit] } : {}),
      };
      const assistantMsgId = generateMessageId();
      const pendingAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        createdAt: new Date().toISOString(),
        statusMessage: sourceForEdit ? 'Editing image…' : 'Generating visual…',
      };
      const nextHistory = [...messages, userMsg, pendingAssistant];
      setSessions((prev) =>
        upsertSessionMessages(prev, targetSessionId, nextHistory, targetProjectId)
      );
      setInput('');
      setEditingSourceImage(null);
      setPendingImages([]);
      setIsLoading(true);
      inFlightSubmitRef.current = true;

      try {
        const result = sourceForEdit
          ? await editImageApi({
              prompt: trimmed,
              sourceMediaId: sourceForEdit.id,
              aspectRatio: imageAspectRatio,
              quality: imageQuality,
              conversationId: targetSessionId,
            })
          : await generateImageApi({
              prompt: trimmed,
              aspectRatio: imageAspectRatio,
              quality: imageQuality,
              conversationId: targetSessionId,
            });
        if (result.guestUsage) {
          setGuestUsage(result.guestUsage);
        }
        setStudioImages((prev) => [
          result.image,
          ...prev.filter((i) => i.id !== result.image.id),
        ]);
        setCreationsRefreshSignal((n) => n + 1);
        setSessions((prev) => {
          const current = prev.find((s) => s.id === targetSessionId);
          if (!current) return prev;
          const updatedMsgs = current.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  statusMessage: undefined,
                  text:
                    result.caption ||
                    (sourceForEdit
                      ? 'Image edited cleanly based on your instruction.'
                      : 'Generated image ready below.'),
                  images: [result.image],
                  latencyMs: result.latencyMs,
                  specialistName: 'Visual Studio',
                }
              : m
          );
          return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
        });
      } catch (err) {
        if (err instanceof GuestRestrictedError) {
          if (err.guestUsage) setGuestUsage(err.guestUsage);
          openGuestConversion(err.conversionReason);
        }
        const errMessage =
          err instanceof Error ? err.message : 'Unable to complete image request.';
        const retryable = !(err instanceof ImageGenerationClientError && err.status === 400);
        setSessions((prev) => {
          const current = prev.find((s) => s.id === targetSessionId);
          if (!current) return prev;
          const updatedMsgs = current.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  statusMessage: undefined,
                  text: errMessage,
                  isError: true,
                  retryable,
                }
              : m
          );
          return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
        });
      } finally {
        inFlightSubmitRef.current = false;
        setIsLoading(false);
      }
      return;
    }

    const attachedImgs = [...pendingImages];
    const messageAttachedDocs: AttachedDocument[] = activeDocuments.map((doc) => ({
      id: doc.id,
      name: doc.name,
      mimeType: doc.mimeType,
      extension: doc.extension,
      sizeBytes: doc.sizeBytes,
      source: doc.source,
      ...(doc.cloudProvider ? { cloudProvider: doc.cloudProvider } : {}),
      ...(doc.cloudUrl ? { cloudUrl: doc.cloudUrl } : {}),
      formatLabel: doc.formatLabel,
      category: doc.category,
      addedAt: doc.addedAt,
    }));
    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      text: trimmed || (attachedImgs.length > 0 ? 'Analyze the attached image.' : 'Analyze the attached files.'),
      createdAt: new Date().toISOString(),
      ...(attachedImgs.length > 0 ? { images: attachedImgs } : {}),
      ...(messageAttachedDocs.length > 0 ? { attachedDocuments: messageAttachedDocs } : {}),
    };

    const nextMessages = [...messages, userMsg];
    setInput('');
    setPendingImages([]);
    playSoundEvent('message_send');
    await streamChatRequest(targetSessionId, targetProjectId, nextMessages);
  };

  const handleRetryLastError = async () => {
    if (isLoading || messages.length < 2) return;
    const targetSessionId = activeSession?.id ?? activeSessionId;
    const targetProjectId = activeSession?.projectId ?? null;
    const lastMsg = messages[messages.length - 1];
    const prevUserMsg = messages[messages.length - 2];
    if (!lastMsg?.isError || prevUserMsg?.role !== 'user') return;

    const historyWithoutError = messages.slice(0, -1);
    await streamChatRequest(targetSessionId, targetProjectId, historyWithoutError);
  };

  const handleEditMessage = async (messageId: string, newText: string) => {
    if (isLoading || inFlightSubmitRef.current) {
      showNotice('warning', 'Please wait for the current response to finish before editing.');
      return;
    }
    const trimmed = newText.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_PROMPT_CHARS) {
      showNotice(
        'warning',
        `Your message is too long (${trimmed.length.toLocaleString()} characters). Please keep prompts under ${MAX_PROMPT_CHARS.toLocaleString()} characters.`
      );
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotice('error', 'You appear to be offline. Reconnect to update this prompt and refresh the answer.');
      return;
    }

    const targetSessionId = activeSession?.id ?? activeSessionId;
    const targetProjectId = activeSession?.projectId ?? null;
    const snapshotMessages = [...messages];
    const snapshotTitle = activeSession?.title ?? 'New Chat';

    const edited = applyPromptEdit(messages, messageId, trimmed);
    if (!edited.ok) {
      showNotice('warning', edited.error ?? 'Unable to update that prompt.');
      return;
    }

    setNoticeBanner(null);
    const streamResult = await streamChatRequest(targetSessionId, targetProjectId, edited.messages, {
      initialStatusMessage: 'Updating answer for corrected prompt…',
    });

    if (streamResult.ok) {
      showNotice('success', 'Prompt updated and answer refreshed.', undefined, {
        label: 'Undo',
        durationMs: 8000,
        onClick: () => {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === targetSessionId
                ? {
                    ...s,
                    title: snapshotTitle,
                    messages: snapshotMessages,
                    updatedAt: new Date().toISOString(),
                  }
                : s
            )
          );
          setNoticeBanner(null);
        },
      });
    }
  };

  const handleDeleteMessage = async (messageId: string, mode: DeleteMessageMode) => {
    if (isLoading || inFlightSubmitRef.current) {
      showNotice('warning', 'Please wait for the current response to finish before deleting.');
      return;
    }
    const targetSessionId = activeSession?.id ?? activeSessionId;
    const targetProjectId = activeSession?.projectId ?? null;
    const snapshotMessages = [...messages];
    const snapshotTitle = activeSession?.title ?? 'New Chat';

    const plan = buildPostDeleteSyncPlan(messages, messageId, mode);
    if (plan.removedCount === 0) return;

    const restoreSnapshot = () => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                title: snapshotTitle,
                messages: snapshotMessages,
                updatedAt: new Date().toISOString(),
              }
            : s
        )
      );
      setNoticeBanner(null);
    };

    if (!plan.requiresRefresh) {
      setSessions((prev) =>
        upsertSessionMessages(prev, targetSessionId, plan.baseMessages, targetProjectId)
      );
      const summaryLabel =
        plan.removedCount === 1
          ? '1 entry deleted.'
          : mode === 'from_here'
            ? `Deleted ${plan.removedCount} messages from that point onward.`
            : `Deleted prompt and reply (${plan.removedCount} messages).`;

      showNotice('success', summaryLabel, undefined, {
        label: 'Undo',
        durationMs: 8000,
        onClick: restoreSnapshot,
      });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      // Offline fallback: apply deletion cleanly without failing downstream prompts
      const offlineMessages = [...plan.baseMessages, ...plan.promptsToRefresh];
      setSessions((prev) =>
        upsertSessionMessages(prev, targetSessionId, offlineMessages, targetProjectId)
      );
      showNotice(
        'warning',
        'Entry deleted. Reconnect to automatically refresh later answers.',
        undefined,
        {
          label: 'Undo',
          durationMs: 8000,
          onClick: restoreSnapshot,
        }
      );
      return;
    }

    // Automatically regenerate accurate answers for remaining downstream prompts using cleaned history
    setNoticeBanner(null);
    let workingHistory: ChatMessage[] = [...plan.baseMessages];
    const totalToRefresh = plan.promptsToRefresh.length;
    let refreshedCount = 0;

    for (let i = 0; i < totalToRefresh; i += 1) {
      const promptMsg = plan.promptsToRefresh[i];
      const historyForTurn = [...workingHistory, promptMsg];
      const statusMsg =
        totalToRefresh > 1
          ? `Refreshing accurate answer (${i + 1} of ${totalToRefresh}) after deletion…`
          : 'Refreshing accurate answer using updated conversation…';

      const res = await streamChatRequest(targetSessionId, targetProjectId, historyForTurn, {
        initialStatusMessage: statusMsg,
      });
      workingHistory = [...historyForTurn, res.assistantMessage];
      if (!res.ok) {
        // Stop auto-chaining if an error occurs; attach any remaining prompts so user never loses text
        const remainingPrompts = plan.promptsToRefresh.slice(i + 1);
        if (remainingPrompts.length > 0) {
          const finalWithRemaining = [...workingHistory, ...remainingPrompts];
          setSessions((prev) =>
            upsertSessionMessages(prev, targetSessionId, finalWithRemaining, targetProjectId)
          );
        }
        return;
      }
      refreshedCount += 1;
    }

    const doneLabel =
      refreshedCount === 1
        ? 'Entry deleted and remaining answer automatically refreshed for accuracy.'
        : `Entry deleted and ${refreshedCount} answers automatically refreshed for accuracy.`;

    showNotice('success', doneLabel, undefined, {
      label: 'Undo',
      durationMs: 8000,
      onClick: restoreSnapshot,
    });
  };

  const handleRegenerateMessage = async (assistantMessageId: string) => {
    if (isLoading || inFlightSubmitRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotice('error', 'You appear to be offline. Please check your internet connection and try again.');
      return;
    }
    const prefix = getRegeneratePrefixForAssistant(messages, assistantMessageId);
    if (!prefix) return;
    const targetSessionId = activeSession?.id ?? activeSessionId;
    const targetProjectId = activeSession?.projectId ?? null;
    setNoticeBanner(null);
    await streamChatRequest(targetSessionId, targetProjectId, prefix);
  };

  const handleNewChat = (projectId: string | null = null) => {
    setHeaderPanel(null);
    setIsMobileSidebarOpen(false);
    setWorkspaceView('chat');
    if (isLoading) return;
    if (isGuestUser) {
      setInput('');
      return;
    }
    const reusableEmpty = sessions.find(
      (s) => s.messages.length === 0 && !s.pinned && s.projectId === projectId
    );
    if (reusableEmpty) {
      setActiveSessionId(reusableEmpty.id);
      setInput('');
      return;
    }
    const fresh = createEmptySession(projectId);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setInput('');
  };

  const handleReturnHome = useCallback(() => {
    setHeaderPanel(null);
    setIsMobileSidebarOpen(false);
    setInspectedDocument(null);
    setWorkspaceView('chat');
    if (isGuestUser || isLoading) return;
    const reusableEmpty = sessions.find(
      (s) => s.messages.length === 0 && !s.pinned && s.projectId === null
    );
    if (reusableEmpty) {
      setActiveSessionId(reusableEmpty.id);
      setInput('');
      return;
    }
    const fresh = createEmptySession(null);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setInput('');
  }, [isGuestUser, isLoading, sessions]);

  const handleHydrateAutomationConversation = useCallback(
    async (sessionId: string): Promise<PersistedConversationRecord | null> => {
      const conv = await fetchPersistedConversationById(sessionId).catch(() => null);
      if (conv && conv.messages.length > 0) {
        setSessions((prev) => mergeClientAndServerConversations(prev, [conv]));
        return conv;
      }
      const chunkMessages = await fetchConversationChunksFromFirestore(sessionId).catch(() => []);
      if (chunkMessages.length > 0) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  messages: chunkMessages.map((m) => ({
                    ...m,
                    role: m.role,
                  })),
                  totalMessageCount: chunkMessages.length,
                  partiallyHydrated: false,
                }
              : s
          )
        );
      }
      return conv;
    },
    []
  );

  const handleSelectSession = (sessionId: string) => {
    if (isLoading) return;
    if (isGuestUser) {
      openGuestConversion('save_conversations');
      return;
    }
    setActiveSessionId(sessionId);
    setInput('');
    setWorkspaceView('chat');
    const target = sessions.find((s) => s.id === sessionId);
    if (
      target &&
      hasInMemoryAuthToken() &&
      (target.partiallyHydrated ||
        (typeof target.totalMessageCount === 'number' &&
          target.totalMessageCount > target.messages.length))
    ) {
      void handleHydrateAutomationConversation(sessionId).catch(() => {});
    }
  };

  const handleOpenAutomationConversation = useCallback(
    (sessionId: string) => {
      if (isLoading) return;
      if (isGuestUser) {
        openGuestConversion('autonomous');
        return;
      }
      const existing = sessions.find((s) => s.id === sessionId);
      if (existing) {
        setActiveSessionId(sessionId);
        setInput('');
        setWorkspaceView('chat');
        if (existing.messages.length === 0 && hasInMemoryAuthToken()) {
          void handleHydrateAutomationConversation(sessionId).catch(() => {});
        }
        return;
      }
      if (!hasInMemoryAuthToken()) return;
      void handleHydrateAutomationConversation(sessionId)
        .then((conv) => {
          if (conv) {
            setActiveSessionId(conv.id);
            setInput('');
          } else {
            showNotice('warning', 'The linked conversation could not be found.');
          }
        })
        .catch((err) => {
          const friendly = toUserFriendlyError(err, { context: 'general' });
          showNotice('error', friendly.message);
        });
    },
    [handleHydrateAutomationConversation, isGuestUser, isLoading, openGuestConversion, sessions, showNotice]
  );

  const syncSessionMutation = (updatedSession: ChatSession | undefined) => {
    if (!updatedSession || updatedSession.messages.length === 0 || !hasInMemoryAuthToken() || isGuestUser) return;
    const fp = buildConversationSyncFingerprint(updatedSession);
    syncedConvFingerprintsRef.current.delete(updatedSession.id);
    void upsertPersistedConversation(updatedSession)
      .then(() => {
        syncedConvFingerprintsRef.current.set(updatedSession.id, fp);
      })
      .catch(() => {
        // Retry automatically on next focus/online/edit
      });
  };

  const handleTogglePinSession = (sessionId: string) => {
    setSessions((prev) => {
      const next = toggleSessionPin(prev, sessionId);
      const changed = next.find((s) => s.id === sessionId);
      syncSessionMutation(changed);
      return next;
    });
  };

  const handleAssignSessionProject = (sessionId: string, projectId: string | null) => {
    setSessions((prev) => {
      const next = assignSessionProject(prev, sessionId, projectId);
      const changed = next.find((s) => s.id === sessionId);
      syncSessionMutation(changed);
      return next;
    });
  };

  const handleDeleteSession = (sessionId: string) => {
    if (isLoading) return;
    setSessions((prev) => {
      const remaining = deleteSession(prev, sessionId);
      if (remaining.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (sessionId === activeSessionId) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
    syncedConvFingerprintsRef.current.delete(sessionId);
    if (hasInMemoryAuthToken()) {
      void deletePersistedConversation(sessionId).catch(() => {});
    }
  };

  const handleCreateProject = (name: string, initialDocs: AttachedDocument[] = []) => {
    const result = createProject(projects, name, initialDocs);
    setProjects(result.projects);
    if (result.project && !isLoading) {
      const existingEmpty = sessions.find(
        (s) => s.messages.length === 0 && !s.pinned && s.projectId === result.project!.id
      );
      if (existingEmpty) {
        setActiveSessionId(existingEmpty.id);
      } else {
        const fresh = createEmptySession(result.project.id);
        setSessions((prev) => [fresh, ...prev]);
        setActiveSessionId(fresh.id);
      }
      setIsMobileSidebarOpen(false);
    }
  };

  const handleCompleteProject = useCallback(
    (projectId: string, summary?: string) => {
      setProjects((prev) => {
        const next = completeProject(prev, sessions, projectId, summary);
        const target = next.find((p) => p.id === projectId);
        if (target && !isGuestUser && hasInMemoryAuthToken()) {
          syncedProjFingerprintsRef.current.delete(projectId);
          void upsertPersistedProject(target).catch(() => {});
        }
        return next;
      });
      showNotice('success', 'Project completed and saved with all assets in Project history.');
    },
    [sessions, isGuestUser, showNotice]
  );

  const handleReopenProject = useCallback(
    (projectId: string) => {
      setProjects((prev) => {
        const next = reopenProject(prev, projectId);
        const target = next.find((p) => p.id === projectId);
        if (target && !isGuestUser && hasInMemoryAuthToken()) {
          syncedProjFingerprintsRef.current.delete(projectId);
          void upsertPersistedProject(target).catch(() => {});
        }
        return next;
      });
      showNotice('info', 'Project moved back to active projects.');
    },
    [isGuestUser, showNotice]
  );

  const handleUpdateProjectSummary = useCallback((projectId: string, summary: string) => {
    setProjects((prev) => updateProjectMeta(prev, projectId, { summary }));
  }, []);

  const handleDeleteProject = (projectId: string) => {
    const result = deleteProject(projects, sessions, projectId);
    setProjects(result.projects);
    setSessions(result.sessions);
    if (projectHistoryId === projectId) setProjectHistoryId(null);
    syncedProjFingerprintsRef.current.delete(projectId);
    if (!isGuestUser && hasInMemoryAuthToken()) {
      void deletePersistedProject(projectId).catch(() => {});
    }
  };

  const handleAttachDocsForTarget = (
    target: 'staged' | 'workspace' | string,
    docs: AttachedDocument[]
  ) => {
    if (docs.length === 0) return;
    if (target === 'staged') {
      setStagedProjectDocs((prev) => {
        const ids = new Set(prev.map((d) => d.id));
        return [...prev, ...docs.filter((d) => !ids.has(d.id))];
      });
      return;
    }
    if (target === 'workspace') {
      const targetId = activeSession?.id ?? activeSessionId;
      if (targetId && !isGuestUser) {
        setSessions((prev) => {
          const next = addDocumentsToSession(prev, targetId, docs);
          const changed = next.find((s) => s.id === targetId);
          if (hasSyncableSessionData(changed)) {
            syncSessionMutation(changed);
          }
          return next;
        });
      } else {
        setWorkspaceDocuments((prev) => {
          const ids = new Set(prev.map((d) => d.id));
          return [...prev, ...docs.filter((d) => !ids.has(d.id))];
        });
      }
      return;
    }
    setProjects((prev) => addDocumentsToProject(prev, target, docs));
  };

  const handleRemoveActiveDocument = (documentId: string) => {
    if (activeProject) {
      setProjects((prev) => removeDocumentFromProject(prev, activeProject.id, documentId));
    } else if (activeSession?.attachedDocuments?.some((d) => d.id === documentId)) {
      const targetId = activeSession.id;
      setSessions((prev) => {
        const next = removeDocumentFromSession(prev, targetId, documentId);
        const changed = next.find((s) => s.id === targetId);
        if (hasSyncableSessionData(changed)) {
          syncSessionMutation(changed);
        }
        return next;
      });
    } else {
      setWorkspaceDocuments((prev) => prev.filter((d) => d.id !== documentId));
    }
  };

  const handleRemoveChatAsset = useCallback(
    (target: { kind: 'uploaded' | 'artifact'; id: string; title: string }) => {
      const targetSessionId = activeSession?.id ?? activeSessionId;
      if (target.kind === 'uploaded' && activeProject) {
        setProjects((prev) => removeDocumentFromProject(prev, activeProject.id, target.id));
      }
      if (targetSessionId) {
        setSessions((prev) => {
          const next = removeSessionAssetRef(prev, targetSessionId, target);
          const changed = next.find((s) => s.id === targetSessionId);
          if (changed && hasSyncableSessionData(changed)) {
            syncSessionMutation(changed);
          }
          return next;
        });
      }
      if (target.kind === 'uploaded') {
        setWorkspaceDocuments((prev) => prev.filter((d) => d.id !== target.id));
      }
      showNotice('info', `Removed "${target.title}" from Chat Assets.`);
    },
    [activeProject, activeSession?.id, activeSessionId, showNotice]
  );

  const handleSaveToCloudLibrary = (docs: AttachedDocument[]) => {
    setCloudLibrary((prev) => {
      const existingIds = new Set(prev.map((d) => d.id));
      const fresh = docs.filter((d) => !existingIds.has(d.id));
      return [...fresh, ...prev];
    });
  };

  const modalAttachedIds = useMemo(() => {
    if (docModalState.target === 'staged') {
      return stagedProjectDocs.map((d) => d.id);
    }
    if (docModalState.target === 'workspace') {
      return activeDocuments.map((d) => d.id);
    }
    return (
      projects.find((p) => p.id === docModalState.target)?.documents?.map((d) => d.id) ?? []
    );
  }, [docModalState.target, stagedProjectDocs, activeDocuments, projects]);

  const modalProjectName = useMemo(() => {
    if (docModalState.target === 'staged') return 'New Project';
    if (docModalState.target === 'workspace') return 'Workspace';
    return projects.find((p) => p.id === docModalState.target)?.name;
  }, [docModalState.target, projects]);

  const applyLocalRenameResult = useCallback(
    (payload: {
      kind: 'document' | 'image';
      id: string;
      title: string;
      fileName: string;
      document?: GeneratedDocumentRecord;
      image?: ChatImageAttachment;
    }) => {
      if (payload.kind === 'document') {
        setStudioDocuments((prev) =>
          prev.map((d) =>
            d.id === payload.id
              ? {
                  ...d,
                  ...(payload.document ?? {}),
                  title: payload.title,
                  fileName: payload.fileName,
                }
              : d
          )
        );
        setInspectedDocument((prev) =>
          prev && prev.id === payload.id
            ? {
                ...prev,
                ...(payload.document ?? {}),
                title: payload.title,
                fileName: payload.fileName,
              }
            : prev
        );
      } else {
        setStudioImages((prev) =>
          prev.map((img) =>
            img.id === payload.id
              ? {
                  ...img,
                  ...(payload.image ?? {}),
                  title: payload.title,
                  fileName: payload.fileName,
                }
              : img
          )
        );
        setEditingSourceImage((prev) =>
          prev && prev.id === payload.id
            ? {
                ...prev,
                ...(payload.image ?? {}),
                title: payload.title,
                fileName: payload.fileName,
              }
            : prev
        );
      }

      setSessions((prev) =>
        prev.map((session) => {
          let touched = false;
          let nextSessionGenDocs = session.generatedDocuments;
          let nextSessionGenImgs = session.generatedImages;
          if (payload.kind === 'document' && session.generatedDocuments?.some((d) => d.id === payload.id)) {
            touched = true;
            nextSessionGenDocs = session.generatedDocuments.map((d) =>
              d.id === payload.id
                ? {
                    ...d,
                    ...(payload.document ?? {}),
                    title: payload.title,
                    fileName: payload.fileName,
                  }
                : d
            );
          }
          if (payload.kind === 'image' && session.generatedImages?.some((img) => img.id === payload.id)) {
            touched = true;
            nextSessionGenImgs = session.generatedImages.map((img) =>
              img.id === payload.id
                ? {
                    ...img,
                    ...(payload.image ?? {}),
                    title: payload.title,
                    fileName: payload.fileName,
                  }
                : img
            );
          }
          const nextMessages = session.messages.map((msg) => {
            if (payload.kind === 'document' && msg.generatedDocuments?.some((d) => d.id === payload.id)) {
              touched = true;
              return {
                ...msg,
                generatedDocuments: msg.generatedDocuments.map((d) =>
                  d.id === payload.id
                    ? {
                        ...d,
                        ...(payload.document ?? {}),
                        title: payload.title,
                        fileName: payload.fileName,
                      }
                    : d
                ),
              };
            }
            if (payload.kind === 'image' && msg.images?.some((img) => img.id === payload.id)) {
              touched = true;
              return {
                ...msg,
                images: msg.images.map((img) =>
                  img.id === payload.id
                    ? {
                        ...img,
                        ...(payload.image ?? {}),
                        title: payload.title,
                        fileName: payload.fileName,
                      }
                    : img
                ),
              };
            }
            return msg;
          });
          if (!touched) return session;
          const updatedSession: ChatSession = {
            ...session,
            messages: nextMessages,
            ...(nextSessionGenDocs ? { generatedDocuments: nextSessionGenDocs } : {}),
            ...(nextSessionGenImgs ? { generatedImages: nextSessionGenImgs } : {}),
            updatedAt: new Date().toISOString(),
          };
          syncSessionMutation(updatedSession);
          return updatedSession;
        })
      );
      setStudioDocsRefreshSignal((n) => n + 1);
      setCreationsRefreshSignal((n) => n + 1);
    },
    []
  );

  const handleRenameAsset = useCallback(
    async (kind: 'document' | 'image', id: string, newTitle: string) => {
      try {
        const res = await renameCreationApi({ kind, id, title: newTitle });
        applyLocalRenameResult({
          kind,
          id,
          title: res.title,
          fileName: res.fileName,
          document: res.documentRecord,
          image: res.imageAttachment,
        });
        showNotice('success', `Renamed to "${res.title}"`);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Unable to rename item.');
        throw err;
      }
    },
    [applyLocalRenameResult, showNotice]
  );

  const handleRegenerateImageAsset = useCallback(
    async (image: ChatImageAttachment) => {
      try {
        const res = await regenerateImageApi({
          sourceMediaId: image.id,
          conversationId: activeSession?.id ?? activeSessionId,
        });
        setStudioImages((prev) => [
          res.image,
          ...prev.filter((i) => i.id !== res.image.id),
        ]);
        setCreationsRefreshSignal((n) => n + 1);
        showNotice('success', `Regenerated "${res.image.title || res.image.fileName || 'visual'}"`);
      } catch (err) {
        if (err instanceof GuestRestrictedError) {
          openGuestConversion(err.conversionReason);
        }
        showNotice('error', err instanceof Error ? err.message : 'Unable to regenerate image.');
      }
    },
    [activeSession?.id, activeSessionId, openGuestConversion, showNotice]
  );

  const requestDeleteAssets = useCallback((targets: DeleteCreationTarget[]) => {
    if (targets.length === 0) return;
    setDeleteAssetError(null);
    setDeleteConfirmItems(targets);
  }, []);

  const confirmDeleteAssets = useCallback(async () => {
    if (deleteConfirmItems.length === 0 || isDeletingAssets) return;
    setIsDeletingAssets(true);
    setDeleteAssetError(null);
    try {
      const deletedDocIds = new Set<string>();
      const deletedImageIds = new Set<string>();

      if (deleteConfirmItems.length === 1) {
        const single = deleteConfirmItems[0];
        try {
          await deleteCreationApi({ kind: single.kind, id: single.id });
        } catch (err) {
          const status = (err as { status?: number })?.status;
          // If the record was never written to storage or already removed (404),
          // still clean up the stale reference so users are never stuck with broken entries.
          if (status !== 404) throw err;
        }
        if (single.kind === 'document') deletedDocIds.add(single.id);
        else deletedImageIds.add(single.id);
      } else {
        const bulk = await bulkDeleteCreationsApi(
          deleteConfirmItems.map((it) => ({ kind: it.kind, id: it.id }))
        );
        for (const d of bulk.deleted) {
          if (d.kind === 'document') deletedDocIds.add(d.id);
          else deletedImageIds.add(d.id);
        }
        for (const f of bulk.failed) {
          if (f.status === 404) {
            if (f.kind === 'document') deletedDocIds.add(f.id);
            else deletedImageIds.add(f.id);
          }
        }
        if (deletedDocIds.size === 0 && deletedImageIds.size === 0) {
          throw new Error('Selected creations could not be deleted.');
        }
      }

      if (deletedDocIds.size > 0) {
        setRemovedDocIds((prev) => [...new Set([...prev, ...deletedDocIds])]);
        setStudioDocuments((prev) => prev.filter((d) => !deletedDocIds.has(d.id)));
        setInspectedDocument((prev) => (prev && deletedDocIds.has(prev.id) ? null : prev));
      }
      if (deletedImageIds.size > 0) {
        setStudioImages((prev) => prev.filter((img) => !deletedImageIds.has(img.id)));
        setEditingSourceImage((prev) => (prev && deletedImageIds.has(prev.id) ? null : prev));
        setPendingImages((prev) => prev.filter((img) => !deletedImageIds.has(img.id)));
      }
      for (const deletedId of [...deletedDocIds, ...deletedImageIds]) {
        void deleteCloudCreation(deletedId).catch(() => {});
      }

      // IMPORTANT: Strip only deleted asset references from messages & session assets — NEVER delete any conversation.
      setSessions((prev) =>
        prev.map((session) => {
          let touched = false;
          let nextSessionGenDocs = session.generatedDocuments;
          let nextSessionGenImgs = session.generatedImages;
          let nextSessionArtifacts = session.artifacts;
          if (
            deletedDocIds.size > 0 &&
            session.generatedDocuments?.some((d) => deletedDocIds.has(d.id))
          ) {
            touched = true;
            const remaining = session.generatedDocuments.filter((d) => !deletedDocIds.has(d.id));
            nextSessionGenDocs = remaining.length > 0 ? remaining : [];
          }
          if (
            deletedDocIds.size > 0 &&
            session.artifacts?.some((a) => deletedDocIds.has(a.id))
          ) {
            touched = true;
            const remaining = session.artifacts.filter((a) => !deletedDocIds.has(a.id));
            nextSessionArtifacts = remaining.length > 0 ? remaining : [];
          }
          if (
            deletedImageIds.size > 0 &&
            session.generatedImages?.some((img) => deletedImageIds.has(img.id))
          ) {
            touched = true;
            const remaining = session.generatedImages.filter((img) => !deletedImageIds.has(img.id));
            nextSessionGenImgs = remaining.length > 0 ? remaining : [];
          }
          const nextMessages = session.messages.map((msg) => {
            const hadDoc =
              deletedDocIds.size > 0 &&
              Boolean(msg.generatedDocuments?.some((d) => deletedDocIds.has(d.id)));
            const hadImg =
              deletedImageIds.size > 0 &&
              Boolean(msg.images?.some((img) => deletedImageIds.has(img.id)));
            if (!hadDoc && !hadImg) return msg;

            touched = true;
            const remainingDocs = msg.generatedDocuments?.filter((d) => !deletedDocIds.has(d.id));
            const remainingImgs = msg.images?.filter((img) => !deletedImageIds.has(img.id));
            const noAttachmentsLeft =
              (!remainingDocs || remainingDocs.length === 0) &&
              (!remainingImgs || remainingImgs.length === 0);
            const fallbackText =
              !msg.text.trim() && noAttachmentsLeft
                ? hadDoc
                  ? '_Generated document deleted._'
                  : '_Generated image deleted._'
                : msg.text;
            return {
              ...msg,
              text: fallbackText,
              generatedDocuments: remainingDocs && remainingDocs.length > 0 ? remainingDocs : undefined,
              images: remainingImgs && remainingImgs.length > 0 ? remainingImgs : undefined,
            };
          });
          if (!touched) return session;
          const updatedSession: ChatSession = {
            ...session,
            messages: nextMessages,
            ...(nextSessionGenDocs !== undefined ? { generatedDocuments: nextSessionGenDocs } : {}),
            ...(nextSessionGenImgs !== undefined ? { generatedImages: nextSessionGenImgs } : {}),
            ...(nextSessionArtifacts !== undefined ? { artifacts: nextSessionArtifacts } : {}),
            updatedAt: new Date().toISOString(),
          };
          syncSessionMutation(updatedSession);
          return updatedSession;
        })
      );

      const totalDeleted = deletedDocIds.size + deletedImageIds.size;
      setDeleteConfirmItems([]);
      setStudioDocsRefreshSignal((n) => n + 1);
      setCreationsRefreshSignal((n) => n + 1);
      showNotice(
        'success',
        totalDeleted === 1
          ? `Deleted "${deleteConfirmItems[0].title}" permanently.`
          : `Deleted ${totalDeleted} creations permanently.`
      );
    } catch (err) {
      setDeleteAssetError(err instanceof Error ? err.message : 'Unable to delete selected item.');
    } finally {
      setIsDeletingAssets(false);
    }
  }, [deleteConfirmItems, isDeletingAssets, showNotice]);

  const appShell = (
    <div
      data-orientation={screenFrame.effectiveOrientation}
      data-device-class={screenFrame.deviceClass}
      data-compact-landscape={screenFrame.isCompactLandscape ? 'true' : 'false'}
      data-rotation-mode={screenFrame.mode}
      style={
        screenFrame.isFramedPreview
          ? {
              width: `${screenFrame.effectiveWidth}px`,
              height: `${screenFrame.effectiveHeight}px`,
              transform: 'translate3d(0, 0, 0)',
            }
          : undefined
      }
      className={
        screenFrame.isFramedPreview
          ? 'relative flex shrink-0 overflow-hidden rounded-2xl border border-[#4886d2]/55 bg-white text-slate-900 shadow-2xl dark:border-[#1e3a6d] dark:bg-[#040a18] dark:text-slate-100'
          : 'safe-app-shell flex h-dvh w-full overflow-hidden bg-white text-slate-900 dark:bg-[#040a18] dark:text-slate-100'
      }
    >
      <ErrorBoundary variant="section" sectionName="Navigation sidebar">
        <Sidebar
          sessions={sessions}
          activeSessionId={activeSession?.id ?? activeSessionId}
          projects={projects}
          stagedProjectDocs={stagedProjectDocs}
          isBusy={isLoading}
          isGuest={isGuestUser}
          isOpenMobile={isMobileSidebarOpen}
          useDrawerSidebar={screenFrame.useDrawerSidebar}
          workspaceView={workspaceView}
          onChangeWorkspaceView={handleSelectWorkspaceView}
          onRequestGuestConversion={openGuestConversion}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onGoHome={handleReturnHome}
          onNewChat={handleNewChat}
          onSelectSession={handleSelectSession}
          onTogglePinSession={handleTogglePinSession}
          onAssignSessionProject={handleAssignSessionProject}
          onDeleteSession={handleDeleteSession}
          onAddStagedProjectDocs={(docs) => handleAttachDocsForTarget('staged', docs)}
          onRemoveStagedProjectDoc={(docId) =>
            setStagedProjectDocs((prev) => prev.filter((d) => d.id !== docId))
          }
          onClearStagedProjectDocs={() => setStagedProjectDocs([])}
          onOpenProjectDocPicker={(mode, tab) => {
            if (isGuestUser) {
              openGuestConversion('file_operations');
              return;
            }
            setDocModalState({ isOpen: true, target: mode, tab });
          }}
          onCreateProject={handleCreateProject}
          onCompleteProject={handleCompleteProject}
          onReopenProject={handleReopenProject}
          onOpenProjectHistory={(projectId) => setProjectHistoryId(projectId)}
          onDeleteProject={handleDeleteProject}
          onOpenAbout={() => setIsAboutOpen(true)}
          onOpenSettings={() => {
            setHeaderPanel(null);
            if (isGuestUser) {
              openGuestConversion('account_settings');
              return;
            }
            setIsSettingsOpen(true);
          }}
        />
      </ErrorBoundary>

      <div
        ref={headerPanelRef}
        className="relative flex min-w-0 flex-1 flex-col bg-white dark:bg-[#040a18]"
      >
        <RoleContextBanner
          user={authStatus.user}
          onRestored={(restoredUser) => {
            setAuthStatus((prev) => ({
              ...prev,
              authenticated: true,
              user: restoredUser,
            }));
            void refreshAuthStatus();
            void refreshDashboard();
          }}
          onSessionExpired={(msg) => {
            setDashboardSnapshot(null);
            setSystemDiagnostics(null);
            setIsDashboardOpen(false);
            setGateNotice(msg);
            void refreshAuthStatus({ attemptRestore: false });
          }}
        />
        {/* Top Header */}
        <header
          className={`omni-surface-header flex items-center justify-between gap-1 border-b ${
            screenFrame.isCompactLandscape
              ? 'px-2.5 py-1.5 sm:px-4'
              : 'px-2 py-2 sm:gap-3 sm:px-6 sm:py-3'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden sm:gap-3">
            {screenFrame.useDrawerSidebar && (
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Open sidebar"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={handleReturnHome}
              aria-label="Return to home page"
              title={workspaceView !== 'chat' ? 'Return to home page' : 'OMNI 2.0 home'}
              data-testid="header-brand-logo"
              className={`omni-logo-badge omni-logo-sheen group inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl p-1 transition-all duration-150 hover:scale-[1.03] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-10 sm:w-10 ${
                workspaceView !== 'chat'
                  ? 'ring-2 ring-indigo-500/45 ring-offset-2 ring-offset-white dark:ring-sky-400/50 dark:ring-offset-[#040a18]'
                  : ''
              }`}
            >
              <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_8px_rgba(37,99,235,0.45)] transition-transform duration-200 group-hover:scale-105" />
            </button>

            <span
              aria-hidden="true"
              className="hidden h-4 w-px shrink-0 bg-[#cdd7ec] min-[430px]:inline-block dark:bg-[#233768]"
            />

            <UnifiedStatusBadge
              status={unifiedHeaderStatus}
              hideTimeOnXs
              className="hidden shrink-0 min-[430px]:inline-flex"
            />
          </div>

          <div
            data-testid="header-actions"
            className="flex shrink-0 items-center gap-0.5 sm:gap-1"
          >
            <PWAInstallButton variant="header" className="hidden sm:inline-flex" />
            {/* Quiet utility icons — borderless until hover/active */}
            <button
              type="button"
              onClick={() => {
                if (isGuestUser) {
                  openGuestConversion('save_conversations');
                  return;
                }
                setHeaderPanel((prev) => {
                  if (prev === 'search') return null;
                  setSearchQuery('');
                  return 'search';
                });
              }}
              aria-label="Search chats"
              aria-expanded={headerPanel === 'search'}
              title="Search chats"
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-9 sm:w-9 ${
                headerPanel === 'search'
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              <Search className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>

            {!isGuestUser && (
              <button
                type="button"
                onClick={() => {
                  requireAuthThen(
                    () => {
                      setHeaderPanel((prev) =>
                        prev === 'notifications' ? null : 'notifications'
                      );
                      void refreshDashboard();
                    },
                    'Sign in to view background task notifications.'
                  );
                }}
                aria-label="Notifications"
                aria-expanded={headerPanel === 'notifications'}
                title="Notifications"
                className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                  headerPanel === 'notifications'
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <Bell className="h-[17px] w-[17px]" aria-hidden="true" />
                {unreadNotificationCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-blue-600 ring-2 ring-white dark:bg-sky-400 dark:ring-[#080f22]"
                  />
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="open-omni-assistant-btn"
              onClick={() => {
                setHeaderPanel(null);
                setIsAssistantOpen((v) => !v);
              }}
              aria-label="Open OMNI AI"
              aria-expanded={isAssistantOpen}
              title="OMNI AI"
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-9 sm:w-9 ${
                isAssistantOpen
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              <Compass className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>

            {/* Sound & Musical Notes Control */}
            <button
              type="button"
              data-testid="sound-control-btn"
              onClick={() => {
                void unlockAudioEngine();
                setHeaderPanel((prev) => (prev === 'sound' ? null : 'sound'));
              }}
              aria-label={soundPrefs.enabled ? 'Sound & notes settings' : 'Sound muted — open settings'}
              aria-expanded={headerPanel === 'sound'}
              title={soundPrefs.enabled ? 'Sound & Notes' : 'Sound Muted'}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-9 sm:w-9 ${
                headerPanel === 'sound'
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : soundPrefs.enabled
                    ? 'text-slate-600 hover:bg-slate-200/60 hover:text-indigo-700 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-sky-300'
                    : 'text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-200'
              } ${soundPulseActive ? 'ring-2 ring-indigo-500/45 dark:ring-sky-400/55' : ''}`}
            >
              {soundPrefs.enabled ? (
                <Volume2 className="h-[17px] w-[17px]" aria-hidden="true" />
              ) : (
                <VolumeX className="h-[17px] w-[17px]" aria-hidden="true" />
              )}
            </button>

            {/* Plugins Hub Button */}
            <button
              type="button"
              data-testid="header-plugins-btn"
              onClick={() => openPluginsHub('all')}
              aria-label="Open Plugins Hub"
              title="Plugins & Audio Integrations"
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-slate-950 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-9 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white ${
                screenFrame.effectiveWidth >= 1024 ? 'px-2.5' : 'w-8 sm:w-9'
              }`}
            >
              <Plug className="h-[16px] w-[16px] shrink-0 text-indigo-600 dark:text-sky-300" aria-hidden="true" />
              {screenFrame.effectiveWidth >= 1024 && <span>Plugins</span>}
            </button>

            {/* Clean hairline divider separating utility icons from workspace controls */}
            <span
              aria-hidden="true"
              className="mx-0.5 hidden h-4 w-px shrink-0 bg-slate-200/90 sm:mx-1 sm:block dark:bg-sky-400/18"
            />

            <button
              type="button"
              onClick={() => {
                requireAuthThen(
                  () => {
                    setHeaderPanel(null);
                    setDashboardTabKey('tasks');
                    setIsDashboardOpen(true);
                    void refreshDashboard();
                    if (isAdminUser) void refreshDiagnostics();
                  },
                  'Sign in to manage automations, schedules, and approvals.'
                );
              }}
              aria-label="Open automation dashboard"
              title="Automation Dashboard"
              className={`relative inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-slate-950 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] sm:h-9 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white ${
                screenFrame.effectiveWidth >= 1024 ? 'px-2.5' : 'w-8 sm:w-9'
              }`}
            >
              <Bot className="h-[17px] w-[17px] shrink-0 text-indigo-600 dark:text-sky-300" aria-hidden="true" />
              {screenFrame.effectiveWidth >= 1024 && <span>Automation</span>}
              {hasActiveTasks && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-sky-400"
                />
              )}
              {(dashboardSnapshot?.metrics.counts.awaitingApproval ?? 0) > 0 && (
                <span className="font-mono text-[11px] font-semibold text-amber-600 tabular-nums dark:text-amber-300">
                  {dashboardSnapshot?.metrics.counts.awaitingApproval}
                </span>
              )}
            </button>

            {isAdminUser && (
              <button
                type="button"
                onClick={() => {
                  setHeaderPanel(null);
                  setDashboardTabKey('admin_analytics');
                  setIsDashboardOpen(true);
                  void refreshDashboard();
                  void refreshDiagnostics();
                }}
                aria-label="Open Admin Control Centre"
                title="Admin Control Centre & User Analytics"
                className={`omni-btn-primary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold whitespace-nowrap active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                  screenFrame.effectiveWidth >= 1024 ? 'px-3' : 'w-9'
                }`}
              >
                <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {screenFrame.effectiveWidth >= 1024 && <span>Admin</span>}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setHeaderPanel(null);
                setAuthModalState({ isOpen: true });
              }}
              aria-label={authStatus.authenticated ? 'Operator account' : 'Sign in'}
              title={
                authStatus.authenticated
                  ? isGuestUser
                    ? 'Guest Preview Account'
                    : `Signed in as ${authStatus.user?.email ?? 'Operator'}`
                  : 'Operator Sign In'
              }
              className={`ml-0.5 inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition-all active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                screenFrame.effectiveWidth >= 768 ? 'px-3' : 'w-9'
              } ${
                authStatus.authenticated && !isGuestUser
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300 dark:hover:bg-emerald-400/18'
                  : 'border-slate-200/90 bg-white/80 text-slate-800 hover:border-slate-300 hover:bg-white dark:border-sky-400/20 dark:bg-[#0d1836]/80 dark:text-slate-100 dark:hover:bg-[#14234a]'
              }`}
            >
              {authStatus.authenticated && !isGuestUser ? (
                <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-sky-300" aria-hidden="true" />
              )}
              {screenFrame.effectiveWidth >= 768 && (
                <span>
                  {isGuestUser ? 'Guest' : authStatus.authenticated ? 'Account' : 'Sign In'}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Header Popover: Search */}
        {headerPanel === 'search' && (
          <div
            role="dialog"
            aria-label="Search chats"
            className="omni-notice-enter absolute right-3 top-12 sm:right-6 sm:top-14 z-30 max-h-[calc(100%-3.75rem)] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl border border-[#d9e1f2] bg-white p-3.5 shadow-[0_18px_40px_-18px_rgba(20,27,58,0.28)] dark:border-[#213362] dark:bg-[#0b142e] dark:shadow-slate-950/75"
          >
            <div className="mb-2.5 flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search conversations and assets"
                  placeholder="Search chats, files, images..."
                  autoFocus
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-[#1e3a6d] dark:bg-[#0c1b36] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400 dark:focus:bg-[#0e2144]"
                />
              </div>
              <button
                type="button"
                onClick={() => setHeaderPanel(null)}
                aria-label="Close search"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {searchResults.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-[#1e3a6d] dark:text-slate-400">
                {searchQuery.trim()
                  ? `No chats matching "${searchQuery.trim()}".`
                  : 'No saved conversations to search yet.'}
              </p>
            ) : (
              <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label="Search results">
                {searchResults.map(({ session, snippet }) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => {
                        handleSelectSession(session.id);
                        setHeaderPanel(null);
                      }}
                      className="w-full rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-slate-200 hover:bg-slate-50 disabled:opacity-50 dark:hover:border-[#24467d] dark:hover:bg-[#0f2447]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <MessageSquare className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-sky-400" aria-hidden="true" />
                          <span className="truncate">{session.title}</span>
                        </span>
                        {session.pinned && (
                          <Pin className="h-3 w-3 shrink-0 text-blue-600 dark:text-sky-400" aria-hidden="true" />
                        )}
                      </div>
                      {snippet && (
                        <p className="mt-0.5 truncate pl-5 text-[11px] text-slate-500 dark:text-slate-400">
                          {snippet}
                        </p>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Header Popover: Automation Activity Hub */}
        {headerPanel === 'activity' && (
          <AutomationActivityHub
            records={automationActivityRecords}
            isAuthenticated={authStatus.authenticated}
            isLoading={isLoadingDashboard}
            isBusy={isLoading}
            loadError={activityLoadError}
            onRefresh={() => {
              void refreshDashboard();
            }}
            onClose={() => setHeaderPanel(null)}
            onOpenConsole={() => {
              requireAuthThen(
                () => {
                  setHeaderPanel(null);
                  setDashboardTabKey('tasks');
                  setIsDashboardOpen(true);
                  void refreshDashboard();
                  if (isAdminUser) void refreshDiagnostics();
                },
                'Sign in to manage automations, schedules, and approvals.'
              );
            }}
            onOpenAutomationMode={() => {
              setExecutionMode('autonomous');
            }}
            onOpenConversation={handleOpenAutomationConversation}
            onHydrateConversation={handleHydrateAutomationConversation}
            onResumeTask={(taskId) => {
              requireAuthThen(() => {
                void resumeAutonomousTask({
                  taskId,
                  documents: activeDocuments,
                  cloudLibrary,
                  notes,
                })
                  .then(() => refreshDashboard())
                  .catch((err) => {
                    const friendly = toUserFriendlyError(err, { context: 'general' });
                    showNotice('error', friendly.message);
                  });
              }, 'Sign in to resume this automation.');
            }}
            onSignIn={() => {
              setAuthModalState({ isOpen: true });
            }}
          />
        )}

        {/* Header Popover: Sound & Notes */}
        {headerPanel === 'sound' && (
          <Suspense fallback={null}>
            <SoundControlPopover
              prefs={soundPrefs}
              onChangePrefs={handleChangeSoundPrefs}
              onOpenPlugins={(tab) => openPluginsHub(tab ?? 'audio')}
              onClose={() => setHeaderPanel(null)}
            />
          </Suspense>
        )}

        {/* Header Popover: Persistent Notifications */}
        {headerPanel === 'notifications' && (
          <div
            role="dialog"
            aria-label="Notifications"
            className="omni-notice-enter absolute right-3 top-12 sm:right-6 sm:top-14 z-30 max-h-[calc(100%-3.75rem)] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl border border-[#d9e1f2] bg-white p-3.5 shadow-[0_18px_40px_-18px_rgba(20,27,58,0.28)] dark:border-[#213362] dark:bg-[#0b142e] dark:shadow-slate-950/75"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-blue-700 dark:text-sky-400" aria-hidden="true" />
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Notifications ({unreadNotificationCount} unread)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {unreadNotificationCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void markAllNotificationsRead().then(() => refreshDashboard())
                    }
                    className="text-[11px] font-medium text-[#1d4ed8] hover:underline dark:text-sky-400"
                  >
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHeaderPanel(null)}
                  aria-label="Close notifications"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {(dashboardSnapshot?.notifications ?? []).length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-[#1e3a6d] dark:text-slate-400">
                No notifications yet. Completed, failed, scheduled, and approval events will appear here.
              </p>
            ) : (
              <ul className="max-h-72 space-y-1.5 overflow-y-auto" aria-label="Notification list">
                {(dashboardSnapshot?.notifications ?? []).slice(0, 15).map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!item.read) {
                          void markNotificationRead(item.id).then(() => refreshDashboard());
                        }
                        setHeaderPanel(null);
                        setDashboardTabKey('notifications');
                        setIsDashboardOpen(true);
                      }}
                      className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        item.read
                          ? 'border-slate-100 bg-white hover:bg-slate-50 dark:border-[#1e3a6d] dark:bg-[#0c1b36] dark:hover:bg-[#10264c]'
                          : 'border-blue-200 bg-[#eef5fe]/60 hover:bg-[#eef5fe] dark:border-sky-500/40 dark:bg-[#102a56] dark:hover:bg-[#15356e]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                        <span className="font-mono text-slate-400 tabular-nums dark:text-slate-400">
                          {new Intl.DateTimeFormat('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                          }).format(new Date(item.createdAt))}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                        {item.message}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-2.5 border-t border-slate-100 pt-2 text-right dark:border-[#1e3a6d]">
              <button
                type="button"
                onClick={() => {
                  setHeaderPanel(null);
                  setDashboardTabKey('notifications');
                  setIsDashboardOpen(true);
                }}
                className="text-xs font-medium text-[#1d4ed8] hover:underline dark:text-sky-400"
              >
                Open Notification Center
              </button>
            </div>
          </div>
        )}

        {/* Main Chat Viewport */}
        <main className="omni-chat-canvas flex min-h-0 flex-1 flex-col">
          {!isOnline && (
            <div
              role="status"
              className={`omni-notice-enter flex items-center justify-center gap-2 border-b px-4 py-2 text-xs font-medium ${STATUS_TONE_STYLES.warning.banner}`}
            >
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${STATUS_TONE_STYLES.warning.iconTile}`}
                aria-hidden="true"
              >
                <WifiOff className="h-3 w-3" />
              </span>
              <span>
                You are currently offline. Your saved chats remain visible; sending will resume once reconnected.
              </span>
            </div>
          )}

          {noticeBanner && (() => {
            const toneStyle = STATUS_TONE_STYLES[noticeBanner.tone] ?? STATUS_TONE_STYLES.info;
            return (
              <div
                key={noticeBanner.id}
                role={toneStyle.ariaRole}
                data-testid="notice-banner"
                data-tone={noticeBanner.tone}
                className={`omni-notice-enter flex items-center justify-between gap-3 border-b px-4 py-2.5 text-xs font-medium shadow-[0_4px_14px_-10px_rgba(20,27,58,0.18)] ${toneStyle.banner}`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${toneStyle.iconTile}`}
                    aria-hidden="true"
                  >
                    {noticeBanner.tone === 'success' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : noticeBanner.tone === 'error' ? (
                      <AlertCircle className="h-3.5 w-3.5" />
                    ) : noticeBanner.tone === 'warning' ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : noticeBanner.tone === 'processing' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Info className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="truncate">{noticeBanner.message}</span>
                  {noticeBanner.refId && (
                    <span
                      className={`hidden font-mono text-[10.5px] tabular-nums sm:inline ${toneStyle.refText}`}
                    >
                      Ref: {noticeBanner.refId}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {noticeBanner.actionLabel && noticeBanner.onAction && (
                    <button
                      type="button"
                      onClick={noticeBanner.onAction}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-1 ${toneStyle.secondaryButton}`}
                    >
                      {noticeBanner.actionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNoticeBanner(null)}
                    aria-label="Dismiss notification"
                    className="rounded-md p-1 opacity-70 transition-all hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })()}

          <input
            ref={welcomeImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleUploadImages(e.target.files);
              }
              e.target.value = '';
            }}
            className="hidden"
          />

          {isGuestUser &&
          workspaceView !== 'chat' &&
          workspaceView !== 'audio' &&
          workspaceView !== 'scenes3d' &&
          workspaceView !== 'astro' ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="w-full max-w-lg">
                <GuestLockedPanel
                  featureName={
                    workspaceView === 'documents'
                      ? 'Document Studio'
                      : workspaceView === 'images'
                        ? 'Image Studio'
                        : 'My Creations'
                  }
                  onSelectRegister={() => openGuestUpgradeAuthScreen('studios', 'register')}
                  onSelectLogin={() => openGuestUpgradeAuthScreen('studios', 'login')}
                />
              </div>
            </div>
          ) : workspaceView === 'documents' ? (
            <ErrorBoundary variant="section" sectionName="Document Studio">
              <Suspense fallback={<StudioLoadingFallback label="Opening Document Studio…" />}>
                <DocumentStudioWorkspace
                  refreshSignal={studioDocsRefreshSignal}
                  externalCreatedDocs={studioDocuments}
                  removedDocIds={removedDocIds}
                  activeConversationId={isGuestUser ? undefined : activeSessionId}
                  onInspectDocument={(doc) => setInspectedDocument(doc)}
                  onDocumentsCreated={(docs) => {
                    setRemovedDocIds((prev) =>
                      prev.filter((id) => !docs.some((doc) => doc.id === id))
                    );
                    setStudioDocuments((prev) => {
                      const map = new Map(prev.map((d) => [d.id, d]));
                      for (const d of docs) map.set(d.id, d);
                      return [...map.values()];
                    });
                    if (!isGuestUser && activeSessionId && docs.length > 0) {
                      setSessions((prev) => {
                        const next = addGeneratedDocumentsToSession(prev, activeSessionId, docs);
                        const changed = next.find((s) => s.id === activeSessionId);
                        if (hasSyncableSessionData(changed)) {
                          syncSessionMutation(changed);
                        }
                        return next;
                      });
                    }
                    setStudioDocsRefreshSignal((n) => n + 1);
                    setCreationsRefreshSignal((n) => n + 1);
                    playSoundEvent('saved');
                    void dispatchPluginEvent('saved', `Saved ${docs.length} document(s).`, pluginsRef.current);
                  }}
                  onRenameDocument={(doc, newTitle) =>
                    handleRenameAsset('document', doc.id, newTitle)
                  }
                  onDeleteDocument={(doc) =>
                    requestDeleteAssets([{ kind: 'document', id: doc.id, title: doc.title }])
                  }
                  onNotify={(tone, message) => showNotice(tone, message)}
                  onRequestGuestConversion={(reason) => openGuestConversion(reason)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : workspaceView === 'images' ? (
            <ErrorBoundary variant="section" sectionName="Image Studio">
              <Suspense fallback={<StudioLoadingFallback label="Opening Image Studio…" />}>
                <ImageStudioWorkspace
                  images={allWorkspaceImages}
                  aspectRatio={imageAspectRatio}
                  onChangeAspectRatio={setImageAspectRatio}
                  quality={imageQuality}
                  onChangeQuality={setImageQuality}
                  initialEditImage={editingSourceImage}
                  activeConversationId={isGuestUser ? undefined : activeSessionId}
                  onClearInitialEditImage={() => setEditingSourceImage(null)}
                  onImageProduced={(img) => {
                    setStudioImages((prev) => [img, ...prev.filter((i) => i.id !== img.id)]);
                    if (!isGuestUser && activeSessionId) {
                      setSessions((prev) => {
                        const next = addGeneratedImagesToSession(prev, activeSessionId, [img]);
                        const changed = next.find((s) => s.id === activeSessionId);
                        if (hasSyncableSessionData(changed)) {
                          syncSessionMutation(changed);
                        }
                        return next;
                      });
                    }
                    setCreationsRefreshSignal((n) => n + 1);
                    playSoundEvent('saved');
                    void dispatchPluginEvent('saved', `Saved generated image: ${img.prompt?.slice(0, 60) || 'image'}.`, pluginsRef.current);
                  }}
                  onRenameImage={(img, newTitle) =>
                    handleRenameAsset('image', img.id, newTitle)
                  }
                  onRegenerateImage={(img) => handleRegenerateImageAsset(img)}
                  onDeleteImage={(img) =>
                    requestDeleteAssets([
                      {
                        kind: 'image',
                        id: img.id,
                        title: img.title || img.fileName || img.prompt || 'Generated Image',
                      },
                    ])
                  }
                  onNotify={(tone, message) => showNotice(tone, message)}
                  onRequestGuestConversion={(reason) => openGuestConversion(reason)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : workspaceView === 'audio' ? (
            <ErrorBoundary variant="section" sectionName="Audio & Live Studio">
              <Suspense fallback={<StudioLoadingFallback label="Opening Audio & Live Studio…" />}>
                <AudioStudioWorkspace
                  isGuest={isGuestUser}
                  onRequestSignIn={() => openGuestUpgradeAuthScreen('studios', 'register')}
                  onSendToChat={(promptText) => {
                    if (isGuestUser) {
                      openGuestConversion('ai_chat');
                      return;
                    }
                    setWorkspaceView('chat');
                    setInput(promptText);
                  }}
                  onNotify={(tone, message) => showNotice(tone, message)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : workspaceView === 'scenes3d' ? (
            <ErrorBoundary variant="section" sectionName="3D Studio">
              <Suspense fallback={<StudioLoadingFallback label="Loading 3D Studio…" />}>
                <ThreeStudioWorkspace
                  isGuest={isGuestUser}
                  onRequestSignIn={() => openGuestUpgradeAuthScreen('studios', 'register')}
                  onSendToChat={(promptText) => {
                    if (isGuestUser) {
                      openGuestConversion('ai_chat');
                      return;
                    }
                    setWorkspaceView('chat');
                    setInput(promptText);
                  }}
                  onNotify={(tone, message) => showNotice(tone, message)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : workspaceView === 'creations' ? (
            <ErrorBoundary variant="section" sectionName="My Creations">
              <Suspense fallback={<StudioLoadingFallback label="Opening My Creations…" />}>
                <MyCreationsWorkspace
                  refreshSignal={creationsRefreshSignal}
                  onInspectDocument={(doc) => setInspectedDocument(doc)}
                  onEditImage={handleEditImageAction}
                  onRequestDelete={requestDeleteAssets}
                  onRenamed={applyLocalRenameResult}
                  onImageRegenerated={(img) => {
                    setStudioImages((prev) => [img, ...prev.filter((i) => i.id !== img.id)]);
                    if (!isGuestUser && activeSessionId) {
                      setSessions((prev) => {
                        const next = addGeneratedImagesToSession(prev, activeSessionId, [img]);
                        const changed = next.find((s) => s.id === activeSessionId);
                        if (hasSyncableSessionData(changed)) {
                          syncSessionMutation(changed);
                        }
                        return next;
                      });
                    }
                    setCreationsRefreshSignal((n) => n + 1);
                  }}
                  onDocumentRegenerated={(doc) => {
                    setStudioDocuments((prev) => [
                      doc,
                      ...prev.filter((d) => d.id !== doc.id),
                    ]);
                    if (!isGuestUser && activeSessionId) {
                      setSessions((prev) => {
                        const next = addGeneratedDocumentsToSession(prev, activeSessionId, [doc]);
                        const changed = next.find((s) => s.id === activeSessionId);
                        if (hasSyncableSessionData(changed)) {
                          syncSessionMutation(changed);
                        }
                        return next;
                      });
                    }
                    setStudioDocsRefreshSignal((n) => n + 1);
                    setCreationsRefreshSignal((n) => n + 1);
                  }}
                  onNotify={(tone, message) => showNotice(tone, message)}
                  onRequestGuestConversion={(reason) => openGuestConversion(reason)}
                />
              </Suspense>
            </ErrorBoundary>
          ) : workspaceView === 'astro' ? (
            <ErrorBoundary variant="section" sectionName="OMNI ASTRO">
              <Suspense fallback={<StudioLoadingFallback label="Opening OMNI ASTRO…" />}>
                <OmniAstroWorkspace
                  isGuest={isGuestUser}
                  activeConversationId={isGuestUser ? undefined : activeSessionId}
                  onReturnHome={handleReturnHome}
                  onRequestSignIn={() => openGuestUpgradeAuthScreen('studios', 'register')}
                  onReportGenerated={(doc) => {
                    if (!isGuestUser) {
                      setRemovedDocIds((prev) => prev.filter((id) => id !== doc.id));
                      setStudioDocuments((prev) => [
                        doc,
                        ...prev.filter((d) => d.id !== doc.id),
                      ]);
                      if (activeSessionId) {
                        setSessions((prev) => {
                          const next = addGeneratedDocumentsToSession(prev, activeSessionId, [doc]);
                          const changed = next.find((s) => s.id === activeSessionId);
                          if (hasSyncableSessionData(changed)) {
                            syncSessionMutation(changed);
                          }
                          return next;
                        });
                      }
                      setStudioDocsRefreshSignal((n) => n + 1);
                      setCreationsRefreshSignal((n) => n + 1);
                    }
                    playSoundEvent('astro_chime');
                    void dispatchPluginEvent('astro_chime', `OMNI Astro report generated: ${doc.title}`, pluginsRef.current);
                  }}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <>
              <ErrorBoundary variant="section" sectionName="Conversation view">
                <MessageList
                  messages={messages}
                  isLoading={isLoading}
                  isCompactLandscape={screenFrame.isCompactLandscape}
                  isGuest={isGuestUser}
                  quickPrompts={QUICK_START_PROMPTS}
                  activeProject={activeProject}
                  onCompleteProject={handleCompleteProject}
                  onReopenProject={handleReopenProject}
                  onOpenProjectHistory={(projectId) => setProjectHistoryId(projectId)}
                  attachedDocuments={activeDocuments}
                  sessionGeneratedDocuments={activeSession?.generatedDocuments}
                  sessionGeneratedImages={activeSession?.generatedImages}
                  sessionArtifacts={activeSession?.artifacts}
                  autonomousTasks={dashboardSnapshot?.tasks ?? []}
                  savedCloudArtifactIds={savedCloudArtifactIds}
                  onInspectDocument={(doc) => setInspectedDocument(doc)}
                  onEditGeneratedImage={handleEditImageAction}
                  onRenameDocument={(doc, newTitle) =>
                    handleRenameAsset('document', doc.id, newTitle)
                  }
                  onDeleteDocument={(doc) =>
                    requestDeleteAssets([{ kind: 'document', id: doc.id, title: doc.title }])
                  }
                  onRenameImage={(img, newTitle) =>
                    handleRenameAsset('image', img.id, newTitle)
                  }
                  onRegenerateImage={(img) => handleRegenerateImageAsset(img)}
                  onDeleteImage={(img) =>
                    requestDeleteAssets([
                      {
                        kind: 'image',
                        id: img.id,
                        title: img.title || img.fileName || img.prompt || 'Generated Image',
                      },
                    ])
                  }
                  onTriggerWelcomeUploadImage={() => {
                    if (isGuestUser) {
                      openGuestConversion('image_studio');
                      return;
                    }
                    welcomeImageInputRef.current?.click();
                  }}
                  onTriggerWelcomeImageStudio={() => {
                    handleSelectWorkspaceView('images');
                  }}
                  onOpenAudioStudio={() => {
                    handleSelectWorkspaceView('audio');
                  }}
                  onOpen3dStudio={() => {
                    handleSelectWorkspaceView('scenes3d');
                  }}
                  onOpenAstroStudio={() => {
                    handleSelectWorkspaceView('astro');
                  }}
              onSelectQuickPrompt={(prompt) => {
                if (isGuestUser) {
                  openGuestConversion('ai_chat');
                  return;
                }
                void sendMessage(prompt);
              }}
              onRetryLastError={() => void handleRetryLastError()}
              onEditMessage={(messageId, newText) =>
                void handleEditMessage(messageId, newText)
              }
              onDeleteMessage={(messageId, mode) =>
                void handleDeleteMessage(messageId, mode)
              }
              onRegenerateMessage={(assistantMessageId) =>
                void handleRegenerateMessage(assistantMessageId)
              }
              onNotify={(tone, message) => showNotice(tone, message)}
              onRequestGuestConversion={openGuestConversion}
              onRequestRegister={() => openGuestUpgradeAuthScreen('general', 'register')}
              onRequestLogin={() => openGuestUpgradeAuthScreen('general', 'login')}
              onOpenDocumentPicker={(tab) => {
                if (isGuestUser) {
                  openGuestConversion('file_operations');
                  return;
                }
                setDocModalState({
                  isOpen: true,
                  target: activeProject ? activeProject.id : 'workspace',
                  tab,
                });
              }}
              onAttachDroppedDocuments={(docs) => {
                if (isGuestUser) {
                  openGuestConversion('file_operations');
                  return;
                }
                handleAttachDocsForTarget(
                  activeProject ? activeProject.id : 'workspace',
                  docs
                );
              }}
              onUploadError={(err) => {
                const friendly = toUserFriendlyError(err, { context: 'upload' });
                showNotice('error', friendly.message);
                reportClientError({
                  component: 'FileDropUpload',
                  summary: err instanceof Error ? err.message : 'File drop attachment failed',
                  severity: 'low',
                  recoveryStatus: 'failed',
                  category: 'document',
                });
              }}
              onRemoveDocument={handleRemoveActiveDocument}
              onRemoveChatAsset={handleRemoveChatAsset}
              onPreviewDocument={(doc) => setPreviewDoc(doc)}
              onApproveTaskStep={(taskId, stepId, decision) => {
                void submitStepApproval({
                  taskId,
                  stepId,
                  decision,
                  documents: activeDocuments,
                  cloudLibrary,
                  notes,
                })
                  .then((res) => {
                    if (res.notesMutated && res.updatedNotes) {
                      setNotes(res.updatedNotes);
                    }
                    void refreshDashboard();
                  })
                  .catch((err) => {
                    const friendly = toUserFriendlyError(err, { context: 'general' });
                    showNotice('error', friendly.message);
                  });
              }}
              onPauseAutonomousTask={(taskId) => {
                void pauseAutonomousTask(taskId)
                  .then(() => {
                    showNotice('info', 'Workflow paused cleanly. Resume or continue whenever ready.');
                    return refreshDashboard();
                  })
                  .catch((err) => {
                    const friendly = toUserFriendlyError(err, { context: 'general' });
                    showNotice('error', friendly.message);
                  });
              }}
              onResumeAutonomousTask={(taskId) => {
                void resumeAutonomousTask({
                  taskId,
                  documents: activeDocuments,
                  cloudLibrary,
                  notes,
                })
                  .then(() => refreshDashboard())
                  .catch((err) => {
                    const friendly = toUserFriendlyError(err, { context: 'general' });
                    showNotice('error', friendly.message);
                  });
              }}
              onContinueAutonomousTask={async (taskId, followUpObjective) => {
                try {
                  await continueAutonomousTask({
                    taskId,
                    followUpObjective,
                    documents: activeDocuments,
                    cloudLibrary,
                    notes,
                  });
                  await refreshDashboard();
                } catch (err) {
                  const friendly = toUserFriendlyError(err, { context: 'general' });
                  showNotice('error', friendly.message);
                }
              }}
              onSaveOutputToCloud={(artifact: GeneratedOutputArtifact) => {
                const cloudDoc = artifactToCloudDocument(artifact);
                handleSaveToCloudLibrary([cloudDoc]);
              }}
              onDownloadOutput={(artifact: GeneratedOutputArtifact) => {
                void downloadGeneratedArtifact(artifact).catch((err) => {
                  const friendly = toUserFriendlyError(err, { context: 'general' });
                  showNotice('error', friendly.message);
                });
              }}
              onOpenAutomationDashboard={() => {
                requireAuthThen(() => {
                  setDashboardTabKey('tasks');
                  setIsDashboardOpen(true);
                  void refreshDashboard();
                  if (isAdminUser) void refreshDiagnostics();
                });
              }}
              onSubmitFeedback={async (payload) => {
                const targetSessionId = activeSession?.id ?? activeSessionId;
                const targetProjectId = activeSession?.projectId ?? null;
                setSessions((prev) => {
                  const current = prev.find((s) => s.id === targetSessionId);
                  if (!current) return prev;
                  const updatedMsgs = current.messages.map((m) =>
                    m.id === payload.messageId ? { ...m, feedbackRating: payload.rating } : m
                  );
                  return upsertSessionMessages(prev, targetSessionId, updatedMsgs, targetProjectId);
                });
                try {
                  await submitChatFeedbackApi({
                    ...payload,
                    sessionId: targetSessionId,
                  });
                  showNotice('success', 'Feedback recorded for human review.');
                } catch (err) {
                  const friendly = toUserFriendlyError(err, { context: 'general' });
                  showNotice('error', friendly.message);
                }
              }}
            />
          </ErrorBoundary>
          <ErrorBoundary variant="section" sectionName="Message composer">
            <Composer
              value={input}
              onChange={setInput}
              onSubmit={() => void sendMessage(input)}
              onCancel={executionMode === 'chat' ? handleCancelActiveChat : undefined}
              onStartVoice={() => {
                if (isGuestUser) {
                  openGuestConversion('ai_chat');
                  return;
                }
                setIsVoiceModalOpen(true);
              }}
              isLoading={isLoading}
              isCompactLandscape={screenFrame.isCompactLandscape}
              executionMode={executionMode}
              onChangeExecutionMode={(nextMode) => {
                if (isGuestUser) {
                  openGuestConversion(nextMode === 'autonomous' ? 'autonomous' : 'ai_chat');
                  return;
                }
                setExecutionMode(nextMode);
              }}
              isGuest={isGuestUser}
              guestRemainingMessages={guestUsage?.remainingMessages ?? null}
              onRequestGuestConversion={openGuestConversion}
              composerMediaMode={composerMediaMode}
              onChangeComposerMediaMode={(nextMediaMode) => {
                if (isGuestUser) {
                  openGuestConversion('image_studio');
                  return;
                }
                setComposerMediaMode(nextMediaMode);
              }}
              imageAspectRatio={imageAspectRatio}
              onChangeImageAspectRatio={setImageAspectRatio}
              imageQuality={imageQuality}
              onChangeImageQuality={setImageQuality}
              pendingImages={pendingImages}
              isUploadingImage={isUploadingImage}
              onUploadImages={(files) => void handleUploadImages(files)}
              onRemovePendingImage={(mediaId) =>
                setPendingImages((prev) => prev.filter((img) => img.id !== mediaId))
              }
              editingSourceImage={editingSourceImage}
              onClearEditingSourceImage={() => setEditingSourceImage(null)}
              onOpenDocumentPicker={(tab) => {
                if (isGuestUser) {
                  openGuestConversion('file_operations');
                  return;
                }
                setDocModalState({
                  isOpen: true,
                  target: activeProject ? activeProject.id : 'workspace',
                  tab,
                });
              }}
              isAnalyzingDoc={isAnalyzingDoc}
              onAnalyzeDocumentFile={(file) => void handleQuickAnalyzeDocument(file)}
            />
          </ErrorBoundary>
            </>
          )}
          {screenFrame.useDrawerSidebar && (
            <footer className="flex shrink-0 items-center justify-center gap-2 border-t border-[#d9e1f2] bg-[#eef2fa] px-3 py-1 text-[10.5px] text-[#52607a] dark:border-[#1d2d57] dark:bg-[#070f24] dark:text-slate-400">
              <span className="truncate font-medium text-[#52607a] dark:text-slate-400">
                {OFFICIAL_BRANDING.footerAttribution}
              </span>
              <span className="text-[#b9c5df] dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => setIsAboutOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-[#52607a] transition-colors hover:text-[#2563eb] dark:text-slate-400 dark:hover:text-indigo-300"
              >
                <Info className="h-3 w-3" aria-hidden="true" />
                <span>About</span>
              </button>
            </footer>
          )}
        </main>
      </div>

      {isDashboardOpen && (
      <ErrorBoundary
        variant="modal"
        sectionName="Automation dashboard"
        onDismiss={() => setIsDashboardOpen(false)}
      >
        <Suspense fallback={null}>
        <AutomationDashboardModal
          key={`dash_${dashboardTabKey}_${isDashboardOpen ? 'open' : 'closed'}`}
          isOpen={isDashboardOpen}
          initialTab={dashboardTabKey}
          currentUserRole={authStatus.user?.role ?? 'operator'}
          currentUserEmail={authStatus.user?.email}
          isSuperAdmin={isSuperAdminUser}
          isAssumingRole={isAssumingRole}
          onRoleContextChanged={(nextUser) => {
            setAuthStatus((prev) => ({
              ...prev,
              authenticated: true,
              user: nextUser,
            }));
            if (nextUser.isAssumingRole) {
              setSystemDiagnostics(null);
              setIsDashboardOpen(false);
            }
            void refreshAuthStatus();
            void refreshDashboard();
          }}
          snapshot={dashboardSnapshot}
          isLoadingSnapshot={isLoadingDashboard}
          systemDiagnostics={systemDiagnostics}
          isLoadingDiagnostics={isLoadingDiagnostics}
          diagnosticsError={diagnosticsError}
          onRefreshDiagnostics={() => {
            if (isAdminUser) void refreshDiagnostics();
          }}
          isBusy={isLoading}
          isOnline={isOnline}
          readyAtIso={lastReadyAtIso}
          hasActiveProject={Boolean(activeProject)}
          activeProjectName={activeProject?.name}
          savedCloudArtifactIds={savedCloudArtifactIds}
          onClose={() => setIsDashboardOpen(false)}
          onRefresh={() => {
            void refreshDashboard();
            if (isAdminUser) void refreshDiagnostics();
          }}
          onRunObjective={(objective) => {
            void runAutonomousObjective({
              objective,
              sessionId: activeSession?.id ?? activeSessionId,
              modelId,
              roleId,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              documents: activeDocuments,
              cloudLibrary,
              notes,
            })
              .then(() => refreshDashboard())
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onApproveStep={(taskId, stepId, decision) => {
            void submitStepApproval({
              taskId,
              stepId,
              decision,
              documents: activeDocuments,
              cloudLibrary,
              notes,
            })
              .then((res) => {
                if (res.notesMutated && res.updatedNotes) {
                  setNotes(res.updatedNotes);
                }
                void refreshDashboard();
              })
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onPauseTask={(taskId) => {
            void pauseAutonomousTask(taskId)
              .then(() => {
                showNotice('info', 'Workflow paused cleanly.');
                return refreshDashboard();
              })
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onResumeTask={(taskId) => {
            void resumeAutonomousTask({
              taskId,
              documents: activeDocuments,
              cloudLibrary,
              notes,
            })
              .then(() => refreshDashboard())
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onContinueTask={async (taskId, followUpObjective) => {
            try {
              await continueAutonomousTask({
                taskId,
                followUpObjective,
                documents: activeDocuments,
                cloudLibrary,
                notes,
              });
              await refreshDashboard();
            } catch (err) {
              const friendly = toUserFriendlyError(err, { context: 'general' });
              showNotice('error', friendly.message);
            }
          }}
          onCancelTask={(taskId) => {
            void cancelAutonomousTask(taskId)
              .then(() => refreshDashboard())
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onDeleteTask={(taskId) => {
            void deleteAutonomousTask(taskId)
              .then(() => refreshDashboard())
              .catch((err) => {
                const friendly = toUserFriendlyError(err, { context: 'general' });
                showNotice('error', friendly.message);
              });
          }}
          onCreateSchedule={async (payload: CreateScheduleFormPayload) => {
            await createScheduledAutomation({
              ...payload,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              modelId,
              roleId,
              documents: activeDocuments,
              cloudLibrary,
              notes,
            });
            await refreshDashboard();
          }}
          onToggleSchedule={async (scheduleId, enabled) => {
            await toggleScheduledAutomation(scheduleId, enabled);
            await refreshDashboard();
          }}
          onTriggerScheduleNow={async (scheduleId) => {
            await triggerScheduledAutomationNow(scheduleId);
            await refreshDashboard();
          }}
          onDeleteSchedule={async (scheduleId) => {
            await deleteScheduledAutomation(scheduleId);
            await refreshDashboard();
          }}
          onMarkNotificationRead={async (notificationId) => {
            await markNotificationRead(notificationId);
            await refreshDashboard();
          }}
          onMarkAllNotificationsRead={async () => {
            await markAllNotificationsRead();
            await refreshDashboard();
          }}
          onDeleteNotification={async (notificationId) => {
            await deleteNotificationItem(notificationId);
            await refreshDashboard();
          }}
          onSaveOutputToCloud={(artifact) => {
            handleSaveToCloudLibrary([artifactToCloudDocument(artifact)]);
          }}
          onDownloadOutput={(artifact) => {
            void downloadGeneratedArtifact(artifact).catch((err) => {
              const friendly = toUserFriendlyError(err, { context: 'general' });
              showNotice('error', friendly.message);
            });
          }}
        onAttachOutputToProject={(artifact) => {
          if (activeProject) {
            handleAttachDocsForTarget(activeProject.id, [
              artifactToCloudDocument(artifact),
            ]);
          }
        }}
        onSaveMemory={async (entry: {
          key: string;
          value: string;
          category: MemoryEntry['category'];
        }) => {
          await upsertWorkspaceMemory(entry);
          await refreshDashboard();
        }}
          onDeleteMemory={async (memoryId: string) => {
            await deleteWorkspaceMemory(memoryId);
            await refreshDashboard();
          }}
        />
        </Suspense>
      </ErrorBoundary>
      )}

      {authModalState.isOpen && (
      <Suspense fallback={null}>
      <OperatorAuthModal
        isOpen={authModalState.isOpen}
        authStatus={authStatus}
        promptReason={authModalState.reason}
        onClose={() => setAuthModalState({ isOpen: false })}
        onSetupAdmin={async (creds) => {
          await setupInitialOperator(creds);
          await refreshAuthStatus();
          await refreshDashboard();
          const cb = authModalState.onAuthed;
          setAuthModalState({ isOpen: false });
          cb?.();
        }}
        onLogin={async (creds) => {
          const result = await loginOperator(creds);
          if (isMfaChallengeResponse(result)) {
            return result;
          }
          await refreshAuthStatus();
          await refreshDashboard();
          const cb = authModalState.onAuthed;
          setAuthModalState({ isOpen: false });
          cb?.();
          return undefined;
        }}
        onMfaComplete={async () => {
          await refreshAuthStatus();
          await refreshDashboard();
          const cb = authModalState.onAuthed;
          setAuthModalState({ isOpen: false });
          cb?.();
        }}
        onProfileUpdated={async () => {
          await refreshAuthStatus();
        }}
        onRoleContextChanged={async (nextUser) => {
          setAuthStatus((prev) => ({
            ...prev,
            authenticated: true,
            user: nextUser,
          }));
          if (nextUser.isAssumingRole) {
            setSystemDiagnostics(null);
            setIsDashboardOpen(false);
          }
          await refreshAuthStatus();
          await refreshDashboard();
        }}
        onRegisterOperator={async (creds) => {
          await registerOperatorAccount(creds);
        }}
        onLogout={async () => {
          setGateNotice(undefined);
          writeThemeBootHint(null);
          await logoutOperator();
          setDashboardSnapshot(null);
          setSystemDiagnostics(null);
          setIsDashboardOpen(false);
          setIsSettingsOpen(false);
          await refreshAuthStatus({ attemptRestore: false });
        }}
        onDeleteAccount={async (currentPassword) => {
          const scopeToClear = userScope;
          await deleteOwnAccount(currentPassword);
          if (scopeToClear) {
            clearScopedSessionsStorage(scopeToClear);
            clearScopedNotesStorage(scopeToClear);
            clearScopedThemeStorage(scopeToClear);
          }
          writeThemeBootHint(null);
          setDashboardSnapshot(null);
          setSystemDiagnostics(null);
          setIsDashboardOpen(false);
          setIsSettingsOpen(false);
          setGateNotice('Your account and local conversation data have been permanently deleted.');
          await refreshAuthStatus();
        }}
        onOpenAbout={() => setIsAboutOpen(true)}
        onOpenSettings={() => {
          if (isGuestUser) {
            setAuthModalState({ isOpen: false });
            openGuestConversion('account_settings');
            return;
          }
          setIsSettingsOpen(true);
        }}
        guestUsage={guestUsage}
        onRequestUpgrade={(mode) => openGuestUpgradeAuthScreen('general', mode)}
      />
      </Suspense>
      )}

      {guestConversionModal.isOpen && (
      <Suspense fallback={null}>
      <GuestConversionModal
        isOpen={guestConversionModal.isOpen}
        reason={guestConversionModal.reason}
        guestUsage={guestUsage}
        guestConversationCount={
          sessions.filter((s) => s.messages.some((m) => !m.isError && m.text.trim())).length
        }
        onClose={() => setGuestConversionModal((prev) => ({ ...prev, isOpen: false }))}
        onSelectRegister={() =>
          openGuestUpgradeAuthScreen(guestConversionModal.reason, 'register')
        }
        onSelectLogin={() =>
          openGuestUpgradeAuthScreen(guestConversionModal.reason, 'login')
        }
      />
      </Suspense>
      )}

      {Boolean(inspectedDocument) && (
      <Suspense fallback={null}>
      <DocumentStudioModal
        isOpen={Boolean(inspectedDocument)}
        documentRecord={inspectedDocument}
        onClose={() => setInspectedDocument(null)}
        onDocumentUpdated={(updatedDoc, mode) => {
          setInspectedDocument(updatedDoc);
          setStudioDocsRefreshSignal((n) => n + 1);
          setCreationsRefreshSignal((n) => n + 1);
          setStudioDocuments((prev) => {
            const exists = prev.some((d) => d.id === updatedDoc.id);
            if (exists) return prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
            return [updatedDoc, ...prev];
          });
          setSessions((prev) =>
            prev.map((s) => {
              let touched = false;
              let nextSessionGenDocs = s.generatedDocuments;
              if (s.generatedDocuments?.some((d) => d.id === updatedDoc.id || (updatedDoc.groupId && d.groupId === updatedDoc.groupId))) {
                touched = true;
                nextSessionGenDocs =
                  mode === 'append'
                    ? [...s.generatedDocuments.filter((d) => d.id !== updatedDoc.id), updatedDoc]
                    : s.generatedDocuments.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
              }
              const nextMessages = s.messages.map((m) => {
                if (!m.generatedDocuments || m.generatedDocuments.length === 0) return m;
                const hasMatch = m.generatedDocuments.some(
                  (d) =>
                    d.id === updatedDoc.id ||
                    (updatedDoc.groupId && d.groupId === updatedDoc.groupId)
                );
                if (!hasMatch) return m;
                touched = true;
                if (mode === 'append') {
                  const filtered = m.generatedDocuments.filter((d) => d.id !== updatedDoc.id);
                  return {
                    ...m,
                    generatedDocuments: [...filtered, updatedDoc],
                  };
                }
                return {
                  ...m,
                  generatedDocuments: m.generatedDocuments.map((d) =>
                    d.id === updatedDoc.id ? updatedDoc : d
                  ),
                };
              });
              if (!touched) return s;
              const updated: ChatSession = {
                ...s,
                messages: nextMessages,
                ...(nextSessionGenDocs ? { generatedDocuments: nextSessionGenDocs } : {}),
                updatedAt: new Date().toISOString(),
              };
              syncSessionMutation(updated);
              return updated;
            })
          );
        }}
        onNotify={(tone, msg) => showNotice(tone, msg)}
      />
      </Suspense>
      )}

      {deleteConfirmItems.length > 0 && (
      <Suspense fallback={null}>
      <DeleteConfirmationModal
        isOpen={deleteConfirmItems.length > 0}
        items={deleteConfirmItems}
        isDeleting={isDeletingAssets}
        error={deleteAssetError}
        onCancel={() => {
          if (!isDeletingAssets) {
            setDeleteConfirmItems([]);
            setDeleteAssetError(null);
          }
        }}
        onConfirm={() => void confirmDeleteAssets()}
      />
      </Suspense>
      )}

      {isSettingsOpen && (
      <Suspense fallback={null}>
      <UserSettingsModal
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        userEmail={authStatus.user?.email}
        userName={authStatus.user?.displayName}
        preference={themePreference}
        evaluation={themeEvaluation}
        nowMs={solarNowMs}
        detectedTimeZone={detectedTimeZone}
        saveState={themeSaveState}
        saveError={themeSaveError}
        onUpdatePreference={handleUpdateThemePreference}
      />
      </Suspense>
      )}

      {isAboutOpen && (
      <Suspense fallback={null}>
      <AboutOmniAgentModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
      </Suspense>
      )}

      {projectHistoryId && (
      <Suspense fallback={null}>
      <ProjectHistoryModal
        project={projects.find((p) => p.id === projectHistoryId) ?? null}
        sessions={sessions}
        isBusy={isLoading}
        onClose={() => setProjectHistoryId(null)}
        onNewChatInProject={(projId) => {
          setProjectHistoryId(null);
          handleNewChat(projId);
          setWorkspaceView('chat');
        }}
        onSelectSession={(sessionId) => {
          setProjectHistoryId(null);
          handleSelectSession(sessionId);
          setWorkspaceView('chat');
        }}
        onAddDocuments={(projId, tab) => {
          setDocModalState({ isOpen: true, target: projId, tab });
        }}
        onCompleteProject={handleCompleteProject}
        onReopenProject={handleReopenProject}
        onUpdateProjectSummary={handleUpdateProjectSummary}
        onDeleteProject={handleDeleteProject}
        onPreviewDocument={(doc) => {
          setDocModalState({ isOpen: true, target: projectHistoryId, tab: 'device' });
          showNotice('info', `Opened "${doc.name}" in Project files.`);
        }}
        onInspectDocument={(doc) => setInspectedDocument(doc)}
      />
      </Suspense>
      )}

      {docModalState.isOpen && (
      <Suspense fallback={null}>
      <DocumentLibraryModal
        key={`${docModalState.isOpen ? 'open' : 'closed'}_${docModalState.tab}_${docModalState.target}`}
        isOpen={docModalState.isOpen}
        initialTab={docModalState.tab}
        projectName={modalProjectName}
        cloudLibrary={cloudLibrary}
        notes={notes}
        attachedDocumentIds={modalAttachedIds}
        onClose={() => setDocModalState((prev) => ({ ...prev, isOpen: false }))}
        onAttachDocuments={(docs) => handleAttachDocsForTarget(docModalState.target, docs)}
        onSaveToCloudLibrary={handleSaveToCloudLibrary}
        onRemoveFromCloudLibrary={(docId) =>
          setCloudLibrary((prev) => prev.filter((d) => d.id !== docId))
        }
      />
      </Suspense>
      )}

      {Boolean(previewDoc) && (
      <Suspense fallback={null}>
      <DocumentPreviewModal
        document={previewDoc}
        onClose={() => setPreviewDoc(null)}
        onRemove={handleRemoveActiveDocument}
      />
      </Suspense>
      )}

      {isVoiceModalOpen && (
      <Suspense fallback={null}>
      <VoiceConversationModal
        isOpen={isVoiceModalOpen}
        roleId={roleId}
        notes={notes}
        onClose={() => setIsVoiceModalOpen(false)}
        onNotesUpdated={setNotes}
        onSaveTranscript={(turns: VoiceTranscriptTurn[]) => {
          const validTurns = turns.filter((t) => t.text.trim().length > 0);
          if (validTurns.length === 0) return;
          const targetSessionId = activeSession?.id ?? activeSessionId;
          const targetProjectId = activeSession?.projectId ?? null;
          const roleLabel = resolveChatbotRole(roleId).label;
          const voiceMessages: ChatMessage[] = validTurns.map((turn) => ({
            id: generateMessageId(),
            role: turn.role,
            text: turn.text.trim(),
            createdAt: new Date().toISOString(),
            toolCalls: turn.toolCalls,
            roleLabel: turn.role === 'assistant' ? `${roleLabel} · Voice` : undefined,
            modelId: turn.role === 'assistant' ? 'gemini-4-live' : undefined,
          }));
          setSessions((prev) => {
            const current = prev.find((s) => s.id === targetSessionId);
            const updated = [...(current?.messages ?? messages), ...voiceMessages];
            return upsertSessionMessages(prev, targetSessionId, updated, targetProjectId);
          });
        }}
      />
      </Suspense>
      )}
      {isPluginsModalOpen && (
        <Suspense fallback={null}>
          <PluginsHubModal
            isOpen={isPluginsModalOpen}
            initialTab={pluginsInitialTab}
            plugins={plugins}
            soundPrefs={soundPrefs}
            onUpdatePlugins={handleUpdatePlugins}
            onUpdateSoundPrefs={handleChangeSoundPrefs}
            onClose={() => setIsPluginsModalOpen(false)}
            onNotify={(tone, message) => showNotice(tone, message)}
          />
        </Suspense>
      )}
      <OmniAssistantWidget
        context={
          (isDashboardOpen
            ? 'dashboard'
            : isSettingsOpen
              ? 'settings'
              : workspaceView) as OmniAssistantContextId
        }
        isGuest={isGuestUser}
        isOpen={isAssistantOpen}
        onOpenChange={setIsAssistantOpen}
      />
      <OfflineIndicator />
    </div>
  );

  const handleGateAuthenticated = (
    user: OperatorUser,
    guestConversion?: GuestConversionApiResult
  ) => {
    setGateNotice(undefined);
    setGuestAuthIntent(null);
    setGuestConversionModal((prev) => ({ ...prev, isOpen: false }));
    clearProtectedMediaCache();
    setAuthStatus((prev) => ({
      ...prev,
      initialized: true,
      hasAdmin: prev.hasAdmin || user.role === 'admin',
      authenticated: true,
      user,
    }));
    if (
      guestConversion?.action === 'transferred' &&
      Array.isArray(guestConversion.transferredConversations) &&
      guestConversion.transferredConversations.length > 0
    ) {
      showNotice(
        'success',
        `Transferred ${guestConversion.transferredCount} guest ${guestConversion.transferredCount === 1 ? 'conversation' : 'conversations'} to your workspace.`
      );
    }
    void refreshAuthStatus();
  };

  if (!authChecked) {
    return (
      <div
        className={`safe-app-shell flex h-dvh w-full flex-col items-center justify-center gap-3.5 px-4 text-center ${
          themeEvaluation.resolvedTheme === 'dark'
            ? 'omni-launch-bg-fallback text-white'
            : 'omni-launch-bg-light text-slate-900'
        }`}
      >
        <span className="omni-logo-badge omni-logo-sheen inline-flex h-16 w-16 items-center justify-center rounded-2xl p-2 shadow-[0_0_32px_rgba(56,189,248,0.38)]">
          <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_12px_rgba(56,189,248,0.45)]" />
        </span>
        <div>
          <div className="font-cinema text-base font-bold tracking-[0.18em] text-slate-900 uppercase dark:text-slate-100">
            {OFFICIAL_BRANDING.productName}
          </div>
          <p className="mt-1 text-xs tracking-wide text-slate-600 dark:text-slate-400">
            {OFFICIAL_BRANDING.primaryTagline}
          </p>
        </div>
      </div>
    );
  }

  const gateConversionProps: GuestConversionContextProps | null = guestAuthIntent
    ? {
        ...guestAuthIntent,
        onCancelToGuest: () => setGuestAuthIntent(null),
      }
    : null;

  if (!authStatus.authenticated || !authStatus.user || gateConversionProps) {
    return (
      <>
        <AuthGateScreen
          authStatus={authStatus}
          sessionNotice={gateNotice}
          resolvedTheme={themeEvaluation.resolvedTheme}
          guestConversionContext={gateConversionProps}
          onAuthenticated={handleGateAuthenticated}
          onOpenAbout={() => setIsAboutOpen(true)}
        />
        {isAboutOpen && (
          <Suspense fallback={null}>
            <AboutOmniAgentModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
          </Suspense>
        )}
        <OmniAssistantWidget
          context="launch"
          isGuest
          isOpen={isAssistantOpen}
          onOpenChange={setIsAssistantOpen}
          showFloatingButton
        />
        <OfflineIndicator />
      </>
    );
  }

  if (screenFrame.isFramedPreview) {
    return (
      <div className="safe-app-shell flex h-dvh w-full items-center justify-center overflow-hidden bg-slate-900/90 p-2 sm:p-3">
        {appShell}
      </div>
    );
  }

  return appShell;
}
