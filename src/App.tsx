import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  FolderKanban,
  Info,
  Loader2,
  Lock,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  RotateCw,
  Search,
  Settings,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { AboutOmniAgentModal } from './components/AboutOmniAgentModal';
import { AuthGateScreen } from './components/AuthGateScreen';
import { AutomationActivityHub } from './components/AutomationActivityHub';
import {
  AutomationDashboardModal,
  type CreateScheduleFormPayload,
  type DashboardTab,
} from './components/AutomationDashboardModal';
import { Composer, type ExecutionMode } from './components/Composer';
import { DocumentLibraryModal } from './components/DocumentLibraryModal';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MessageList } from './components/MessageList';
import { OmniAgentLogo } from './components/OmniAgentLogo';
import { OperatorAuthModal } from './components/OperatorAuthModal';
import { RoleContextBanner } from './components/RoleContextBanner';
import { Sidebar } from './components/Sidebar';
import { UnifiedStatusBadge } from './components/UnifiedStatusBadge';
import { UserSettingsModal } from './components/UserSettingsModal';
import {
  VoiceConversationModal,
  type VoiceTranscriptTurn,
} from './components/VoiceConversationModal';
import type { GeneratedOutputArtifact, MemoryEntry } from './lib/autonomous';
import { STATUS_TONE_STYLES, type SemanticStatusTone } from './lib/statusTone';
import {
  artifactToCloudDocument,
  AuthRequiredError,
  cancelAutonomousTask,
  continueAutonomousTask,
  createScheduledAutomation,
  deleteAutonomousTask,
  deleteNotificationItem,
  deleteOwnAccount,
  deletePersistedConversation,
  deleteScheduledAutomation,
  deleteWorkspaceMemory,
  downloadGeneratedArtifact,
  exchangeFirebaseIdTokenForSession,
  fetchAuthStatus,
  fetchDashboardSnapshot,
  fetchPersistedConversationById,
  fetchPersistedConversations,
  fetchSystemDiagnostics,
  fetchUserPreferences,
  getInMemorySessionInfo,
  getInMemorySessionPolicy,
  getInMemorySessionPreference,
  getOptionalAuthHeaders,
  hasInMemoryAuthToken,
  isMfaChallengeResponse,
  loginOperator,
  logoutOperator,
  markAllNotificationsRead,
  markNotificationRead,
  pauseAutonomousTask,
  refreshSessionToken,
  registerOperatorAccount,
  reportClientError,
  resumeAutonomousTask,
  runAutonomousObjective,
  saveUserPersonalityPreference,
  saveUserThemePreference,
  setupInitialOperator,
  startAdaptiveSessionEngine,
  submitStepApproval,
  subscribeAuthChange,
  toggleScheduledAutomation,
  triggerScheduledAutomationNow,
  upsertPersistedConversation,
  upsertWorkspaceMemory,
  type AuthStatusState,
  type DashboardSnapshot,
  type OperatorUser,
} from './lib/autonomousClient';
import {
  mergeClientAndServerConversations,
  type PersistedConversationRecord,
} from './lib/acprs';
import { buildAutomationActivityRecords } from './lib/automationActivity';
import {
  fetchConversationChunksFromFirestore,
  fetchConversationsFromFirestore,
  reconcileFirebaseUserProfile,
  subscribeFirebaseAuthState,
} from './lib/firebaseIdentity';
import { applyAdaptiveContrastTokens } from './lib/contrastEngine';
import {
  DEFAULT_PERSONALITY_PREFERENCE,
  type UserPersonalityPreference,
} from './lib/opmie';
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
  assignSessionProject,
  clearScopedSessionsStorage,
  createEmptySession,
  createProject,
  deleteProject,
  deleteSession,
  loadActiveSessionId,
  loadProjectsFromStorage,
  loadSessionsFromStorage,
  partitionSessions,
  removeDocumentFromProject,
  saveActiveSessionId,
  saveProjectsToStorage,
  saveSessionsToStorage,
  searchSessions,
  toggleSessionPin,
  upsertSessionMessages,
  type ChatSession,
  type ProjectItem,
} from './lib/sessions';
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
  classifyViewport,
  getNextRotationMode,
  resolveEffectiveFrameDimensions,
  trySyncNativeOrientation,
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
  const [roleId, setRoleId] = useState<ChatbotRoleId>(() => loadPrefsFromStorage().roleId);
  const [modelId, setModelId] = useState<AllowedModelId>(() => loadPrefsFromStorage().modelId);
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(
    () => loadPrefsFromStorage().thinkingMode
  );
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('chat');
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [rotationMode, setRotationMode] = useState<ScreenOrientationMode>('auto');
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [headerPanel, setHeaderPanel] = useState<
    'search' | 'activity' | 'notifications' | null
  >(null);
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
  const [personalityPreference, setPersonalityPreference] = useState<UserPersonalityPreference>(
    DEFAULT_PERSONALITY_PREFERENCE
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

  const userScope = useMemo(() => {
    if (!authStatus.authenticated || !authStatus.user) return undefined;
    const key = authStatus.user.id || authStatus.user.email;
    return key ? key.trim().toLowerCase() : undefined;
  }, [authStatus.authenticated, authStatus.user]);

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

  // Hydrate per-user theme & OPMIE communication preferences on sign-in and reset on sign-out
  useEffect(() => {
    if (!userScope) {
      themeSaveSeqRef.current += 1;
      setThemePreference(createDefaultThemePreference(detectedTimeZone));
      setPersonalityPreference(DEFAULT_PERSONALITY_PREFERENCE);
      setThemeSaveState('idle');
      setThemeSaveError(null);
      setIsSettingsOpen(false);
      if (authChecked) {
        writeThemeBootHint(null);
      }
      return;
    }

    const embedded = authStatus.user?.themePreference ?? null;
    const embeddedPersonality = authStatus.user?.personalityPreference ?? null;
    const cached = loadScopedThemePreference(userScope);
    const initial = embedded ?? cached ?? createDefaultThemePreference(detectedTimeZone);
    setThemePreference(initial);
    setPersonalityPreference(embeddedPersonality ?? DEFAULT_PERSONALITY_PREFERENCE);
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
        if (prefs.personalityPreference) {
          setPersonalityPreference(prefs.personalityPreference);
        }
      })
      .catch(() => {
        // Keep embedded/cached preference silently if offline
      });

    return () => {
      cancelled = true;
    };
  }, [userScope, detectedTimeZone, authChecked]);

  const handleUpdatePersonalityPreference = useCallback(
    (next: UserPersonalityPreference) => {
      const normalized: UserPersonalityPreference = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      setPersonalityPreference(normalized);
      setThemeSaveError(null);
      if (!authStatus.authenticated) {
        setThemeSaveState('local');
        return;
      }
      const seq = ++themeSaveSeqRef.current;
      setThemeSaveState('saving');
      void saveUserPersonalityPreference(normalized)
        .then((saved) => {
          if (themeSaveSeqRef.current !== seq) return;
          setPersonalityPreference(saved);
          setAuthStatus((prev) =>
            prev.user ? { ...prev, user: { ...prev.user, personalityPreference: saved } } : prev
          );
          setThemeSaveState('saved');
        })
        .catch((err) => {
          if (themeSaveSeqRef.current !== seq) return;
          setThemeSaveState('error');
          setThemeSaveError(
            err instanceof Error ? err.message : 'Could not save communication style.'
          );
        });
    },
    [authStatus.authenticated]
  );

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
    () => (activeProject ? activeProject.documents ?? [] : workspaceDocuments),
    [activeProject, workspaceDocuments]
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

  const { pinnedChats, recentChats } = useMemo(
    () => partitionSessions(sessions),
    [sessions]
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

  const physicalViewport = useMemo(
    () => classifyViewport(viewportSize.width, viewportSize.height),
    [viewportSize.height, viewportSize.width]
  );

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

  const handleToggleScreenRotation = useCallback(() => {
    const nextMode = getNextRotationMode(rotationMode, physicalViewport.orientation);
    setRotationMode(nextMode);
    setIsMobileSidebarOpen(false);
    setHeaderPanel(null);
    void trySyncNativeOrientation(nextMode);
  }, [physicalViewport.orientation, rotationMode]);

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
    const scoped = loadScopedWorkspace(userScope);
    loadedScopeRef.current = userScope;
    setSessions(scoped.sessions);
    setActiveSessionId(scoped.activeSessionId);
    setProjects(loadProjectsFromStorage(userScope));
    setNotes(loadNotesFromBrowserStorage(userScope));
    setWorkspaceDocuments([]);
    setStagedProjectDocs([]);
  }, [userScope]);

  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope) return;
    saveNotesToBrowserStorage(notes, userScope);
  }, [notes, userScope]);

  const syncServerConversations = useCallback(async () => {
    if (!hasInMemoryAuthToken()) return;
    try {
      const { conversations } = await fetchPersistedConversations(150);
      if (conversations.length > 0) {
        for (const rec of conversations) {
          const lastMsg = rec.messages[rec.messages.length - 1];
          const fp = `${rec.updatedAt}|${rec.messages.length}|${lastMsg?.text.length ?? 0}|${rec.title}|${rec.pinned}|${rec.projectId ?? ''}`;
          syncedConvFingerprintsRef.current.set(rec.id, fp);
        }
        setSessions((prev) => mergeClientAndServerConversations(prev, conversations));
        return;
      }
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
    } catch {
      // Non-blocking best-effort ACPRS/Firestore hydration
    }
  }, []);

  // Hydrate server-persisted ACPRS conversations on sign-in
  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope) {
      syncedConvFingerprintsRef.current.clear();
      return;
    }
    syncedConvFingerprintsRef.current.clear();
    void syncServerConversations();
  }, [userScope, syncServerConversations]);

  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope) return;
    saveSessionsToStorage(sessions, userScope);
  }, [sessions, userScope]);

  // Debounced ACPRS server persistence for active non-empty session
  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope || isLoading) return;
    if (!hasInMemoryAuthToken()) return;
    const current = sessions.find((s) => s.id === activeSessionId);
    if (!current || current.messages.length === 0) return;
    const lastMsg = current.messages[current.messages.length - 1];
    const fp = `${current.updatedAt}|${current.messages.length}|${lastMsg?.text.length ?? 0}|${current.title}|${current.pinned}|${current.projectId ?? ''}`;
    if (syncedConvFingerprintsRef.current.get(current.id) === fp) return;

    const timer = setTimeout(() => {
      if (!hasInMemoryAuthToken()) return;
      void upsertPersistedConversation(current)
        .then(() => {
          syncedConvFingerprintsRef.current.set(current.id, fp);
        })
        .catch(() => {
          // Local storage remains intact; never mark fingerprint until server confirms.
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [sessions, activeSessionId, userScope, isLoading]);

  // Flush any unconfirmed active conversation when reconnecting or hiding tab
  useEffect(() => {
    if (typeof window === 'undefined' || !userScope) return;
    const flushUnsynced = () => {
      if (loadedScopeRef.current !== userScope || !hasInMemoryAuthToken()) return;
      const current = sessions.find((s) => s.id === activeSessionId);
      if (!current || current.messages.length === 0) return;
      const lastMsg = current.messages[current.messages.length - 1];
      const fp = `${current.updatedAt}|${current.messages.length}|${lastMsg?.text.length ?? 0}|${current.title}|${current.pinned}|${current.projectId ?? ''}`;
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
  }, [sessions, activeSessionId, userScope, syncServerConversations]);

  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope || !activeSessionId) return;
    saveActiveSessionId(activeSessionId, userScope);
  }, [activeSessionId, userScope]);

  useEffect(() => {
    if (!userScope || loadedScopeRef.current !== userScope) return;
    saveProjectsToStorage(projects, userScope);
  }, [projects, userScope]);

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
      return status;
    } catch {
      return null;
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const refreshDashboard = useCallback(async () => {
    if (!hasInMemoryAuthToken()) {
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
  }, []);

  const requireAuthThen = useCallback(
    (action: () => void, reason?: string) => {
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
    [authStatus.authenticated, refreshAuthStatus]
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
        if (s?.authenticated) {
          chatSocketRef.current?.syncAuth();
          void refreshDashboard();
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
          const reconciled = await reconcileFirebaseUserProfile(fbUser, { isNewSignIn: false });
          if (!reconciled.verifiedFromServer) return;
          const idToken = await fbUser.getIdToken();
          await exchangeFirebaseIdTokenForSession({
            idToken,
            firestoreUserId: reconciled.profile.userId,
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
    if (authStatus.authenticated) {
      void refreshDashboard();
    }
  }, [authStatus.authenticated, refreshDashboard]);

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
      if (dashDebounceTimer) return;
      dashDebounceTimer = setTimeout(() => {
        dashDebounceTimer = null;
        if (hasInMemoryAuthToken()) {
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
          void refreshDashboard();
          void syncServerConversations();
          return;
        }
        scheduleDashboardRefresh(1200);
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
    if (!authStatus.authenticated) return;
    if (!hasActiveTasks && !isDashboardOpen && headerPanel !== 'notifications') return;
    const timer = setInterval(() => {
      void refreshDashboard();
    }, 12_000);
    return () => clearInterval(timer);
  }, [authStatus.authenticated, hasActiveTasks, isDashboardOpen, headerPanel, refreshDashboard]);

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
        : workspaceDocuments;
      const chatPayload = {
        messages: historyMessages
          .filter((m) => !m.isError)
          .map((m) => ({ role: m.role, text: m.text })),
        notes,
        documents: docsForTarget,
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
          if (event.notesMutated && Array.isArray(event.updatedNotes)) {
            setNotes(event.updatedNotes);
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
          if (response) {
            try {
              const payload = (await response.json()) as {
                error?: string;
                errorId?: string;
                retryable?: boolean;
              };
              if (payload.error) errorMessage = payload.error;
              if (payload.errorId) errorId = payload.errorId;
              if (typeof payload.retryable === 'boolean') retryable = payload.retryable;
            } catch {
              // Keep status message if non-JSON error
            }
          }
          throw Object.assign(new Error(errorMessage), {
            status: response?.status ?? 503,
            errorId,
            retryable,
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
              });
              break;
            case 'error':
              throw Object.assign(
                new Error(
                  event.error ||
                    'We encountered a temporary issue. Your request has not been completed. Please try again.'
                ),
                { errorId: event.errorId, retryable: event.retryable }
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

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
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

    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMsg];
    setInput('');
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
    if (isLoading) return;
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
    setActiveSessionId(sessionId);
    setInput('');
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
      const existing = sessions.find((s) => s.id === sessionId);
      if (existing) {
        setActiveSessionId(sessionId);
        setInput('');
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
    [handleHydrateAutomationConversation, isLoading, sessions, showNotice]
  );

  const syncSessionMutation = (updatedSession: ChatSession | undefined) => {
    if (!updatedSession || updatedSession.messages.length === 0 || !hasInMemoryAuthToken()) return;
    const lastMsg = updatedSession.messages[updatedSession.messages.length - 1];
    const fp = `${updatedSession.updatedAt}|${updatedSession.messages.length}|${lastMsg?.text.length ?? 0}|${updatedSession.title}|${updatedSession.pinned}|${updatedSession.projectId ?? ''}`;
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

  const handleDeleteProject = (projectId: string) => {
    const result = deleteProject(projects, sessions, projectId);
    setProjects(result.projects);
    setSessions(result.sessions);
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
      setWorkspaceDocuments((prev) => {
        const ids = new Set(prev.map((d) => d.id));
        return [...prev, ...docs.filter((d) => !ids.has(d.id))];
      });
      return;
    }
    setProjects((prev) => addDocumentsToProject(prev, target, docs));
  };

  const handleRemoveActiveDocument = (documentId: string) => {
    if (activeProject) {
      setProjects((prev) => removeDocumentFromProject(prev, activeProject.id, documentId));
    } else {
      setWorkspaceDocuments((prev) => prev.filter((d) => d.id !== documentId));
    }
  };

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
      return workspaceDocuments.map((d) => d.id);
    }
    return (
      projects.find((p) => p.id === docModalState.target)?.documents?.map((d) => d.id) ?? []
    );
  }, [docModalState.target, stagedProjectDocs, workspaceDocuments, projects]);

  const modalProjectName = useMemo(() => {
    if (docModalState.target === 'staged') return 'New Project';
    if (docModalState.target === 'workspace') return 'Workspace';
    return projects.find((p) => p.id === docModalState.target)?.name;
  }, [docModalState.target, projects]);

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
          isOpenMobile={isMobileSidebarOpen}
          useDrawerSidebar={screenFrame.useDrawerSidebar}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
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
            setDocModalState({ isOpen: true, target: mode, tab });
          }}
          onCreateProject={handleCreateProject}
          onDeleteProject={handleDeleteProject}
          onOpenAbout={() => setIsAboutOpen(true)}
          onOpenSettings={() => {
            setHeaderPanel(null);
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
                className="rounded-lg border border-[#d5def0] bg-white/90 p-1.5 sm:p-2 text-[#2b364f] transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              disabled={isLoading}
              onClick={() => handleNewChat()}
              aria-label="OMNI AGENT home"
              className="group flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-0.5 py-1 transition-colors hover:bg-[#eef2ff]/80 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] sm:px-1.5 dark:hover:bg-[#15244d]"
            >
              <OmniAgentLogo className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
              {screenFrame.effectiveWidth >= 480 && (
                <span className="truncate font-display text-[13px] font-extrabold uppercase tracking-[0.1em] text-[#141b3a] transition-colors group-hover:text-[#2563eb] whitespace-nowrap sm:text-sm dark:text-slate-100 dark:group-hover:text-indigo-200">
                  OMNI AGENT
                </span>
              )}
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-[#cdd7ec] dark:bg-[#233768]"
            />

            <UnifiedStatusBadge status={unifiedHeaderStatus} hideTimeOnXs className="shrink-0" />
          </div>

          <div
            data-testid="header-actions"
            className="flex items-center gap-1 sm:gap-1.5 shrink-0"
          >
            {screenFrame.effectiveWidth >= 768 && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() =>
                  setDocModalState({
                    isOpen: true,
                    target: activeProject ? activeProject.id : 'workspace',
                    tab: 'device',
                  })
                }
                aria-label={
                  activeProject
                    ? `Manage documents in ${activeProject.name}`
                    : 'Manage workspace documents'
                }
                title={
                  activeProject
                    ? `Documents · ${activeProject.name}`
                    : 'Workspace documents'
                }
                className={`inline-flex max-w-[140px] items-center gap-1.5 truncate rounded-lg border border-[#d5def0] bg-white/90 py-1.5 text-xs font-medium text-[#2b364f] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200 ${
                  screenFrame.effectiveWidth >= 1180 ? 'px-2.5' : 'px-2'
                }`}
              >
                <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                {screenFrame.effectiveWidth >= 1180 && (
                  <span className="truncate">{activeProject?.name ?? 'Docs'}</span>
                )}
              </button>
            )}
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
                className={`omni-btn-primary inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] whitespace-nowrap shrink-0 ${
                  screenFrame.effectiveWidth >= 1120 ? 'px-2.5 py-1.5' : 'p-1.5 sm:p-2'
                }`}
              >
                <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {screenFrame.effectiveWidth >= 1120 && <span>Admin</span>}
              </button>
            )}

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
              className={`inline-flex items-center gap-1.5 rounded-lg border border-[#d5def0] bg-white/95 text-xs font-medium text-[#141b3a] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] whitespace-nowrap shrink-0 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200 ${
                screenFrame.effectiveWidth >= 1120 ? 'px-2.5 py-1.5' : 'p-1.5 sm:p-2'
              }`}
            >
              <Bot className="h-4 w-4 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
              {screenFrame.effectiveWidth >= 1120 && <span>Automation</span>}
              {(dashboardSnapshot?.metrics.counts.awaitingApproval ?? 0) > 0 && (
                <span className="font-mono text-[11px] font-semibold text-[#b45309] tabular-nums dark:text-amber-300">
                  ({dashboardSnapshot?.metrics.counts.awaitingApproval})
                </span>
              )}
            </button>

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
              className={`relative inline-flex items-center gap-1 rounded-lg border p-1.5 sm:p-2 transition-all duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                headerPanel === 'notifications'
                  ? 'border-[#6366f1]/60 bg-[#eef2ff] text-[#3730a3] dark:border-indigo-400/70 dark:bg-[#172754] dark:text-indigo-200'
                  : 'border-[#d5def0] bg-white/90 text-[#2b364f] hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotificationCount > 0 && (
                <span className="font-mono text-[11px] font-semibold text-[#2563eb] tabular-nums dark:text-sky-300">
                  {unreadNotificationCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setHeaderPanel((prev) => {
                  const opening = prev !== 'activity';
                  if (opening && authStatus.authenticated && !dashboardSnapshot && !isLoadingDashboard) {
                    void refreshDashboard();
                  }
                  return opening ? 'activity' : null;
                });
              }}
              aria-label="Automation Activity Hub"
              aria-expanded={headerPanel === 'activity'}
              title="Automation Activity Hub"
              className={`relative inline-flex items-center justify-center rounded-lg border p-1.5 sm:p-2 transition-all duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 ${
                headerPanel === 'activity'
                  ? 'border-[#6366f1]/60 bg-[#eef2ff] text-[#3730a3] dark:border-indigo-400/70 dark:bg-[#172754] dark:text-indigo-200'
                  : 'border-[#d5def0] bg-white/90 text-[#2b364f] hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              {hasActiveTasks && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#2563eb] dark:bg-sky-400"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setHeaderPanel((prev) => {
                  if (prev === 'search') return null;
                  setSearchQuery('');
                  return 'search';
                })
              }
              aria-label="Search chats"
              aria-expanded={headerPanel === 'search'}
              title="Search chats"
              className={`rounded-lg border p-1.5 sm:p-2 transition-all duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                headerPanel === 'search'
                  ? 'border-[#6366f1]/60 bg-[#eef2ff] text-[#3730a3] dark:border-indigo-400/70 dark:bg-[#172754] dark:text-indigo-200'
                  : 'border-[#d5def0] bg-white/90 text-[#2b364f] hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white'
              }`}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {(screenFrame.effectiveWidth >= 640 || screenFrame.isFramedPreview) && (
              <button
                type="button"
                onClick={handleToggleScreenRotation}
                aria-label="Rotate screen orientation"
                aria-pressed={screenFrame.isFramedPreview}
                title={
                  screenFrame.isFramedPreview
                    ? `Screen rotated to ${screenFrame.effectiveOrientation} — click to restore auto rotation`
                    : `Rotate screen (${screenFrame.effectiveOrientation} · auto adapts to device orientation)`
                }
                className={`inline-flex items-center gap-1 rounded-lg border p-1.5 sm:p-2 transition-all duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] shrink-0 ${
                  screenFrame.isFramedPreview
                    ? 'border-[#6366f1]/70 bg-[#eef2ff] text-[#3730a3] shadow-2xs dark:border-indigo-400 dark:bg-[#172754] dark:text-indigo-200'
                    : 'border-[#d5def0] bg-white/90 text-[#2b364f] hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white'
                }`}
              >
                <RotateCw className="h-4 w-4" aria-hidden="true" />
                {screenFrame.isFramedPreview && screenFrame.effectiveWidth >= 640 && (
                  <span className="text-[11px] font-semibold capitalize">
                    {screenFrame.effectiveOrientation}
                  </span>
                )}
              </button>
            )}

            {screenFrame.effectiveWidth >= 640 && (
              <button
                type="button"
                data-testid="open-settings-btn"
                onClick={() => {
                  setHeaderPanel(null);
                  setIsSettingsOpen(true);
                }}
                aria-label="Open user settings"
                aria-haspopup="dialog"
                title={`Settings · Appearance (${themeEvaluation.statusLabel})`}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-[#d5def0] bg-white/90 p-1.5 sm:p-2 text-xs font-medium text-[#2b364f] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] whitespace-nowrap shrink-0 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200 ${
                  screenFrame.effectiveWidth >= 1180 ? 'sm:px-2.5 sm:py-1.5' : ''
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                {screenFrame.effectiveWidth >= 1180 && <span>Settings</span>}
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
                  ? `Signed in as ${authStatus.user?.email ?? 'Operator'}`
                  : 'Operator Sign In'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium shadow-2xs transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
                screenFrame.effectiveWidth >= 1120 ? 'px-2.5 py-1.5' : 'p-1.5 sm:p-2'
              } ${
                authStatus.authenticated
                  ? 'border-[#a7f3d0] bg-[#f4fdf8] text-[#065f46] hover:border-[#6ee7b7] hover:bg-[#ecfdf5] dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                  : 'border-[#d5def0] bg-white/95 text-[#141b3a] hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:bg-[#15244d]'
              }`}
            >
              {authStatus.authenticated ? (
                <UserCheck className="h-4 w-4 text-[#047857] shrink-0 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4 text-[#3730a3] shrink-0 dark:text-indigo-300" aria-hidden="true" />
              )}
              {screenFrame.effectiveWidth >= 1120 && (
                <span>{authStatus.authenticated ? 'Account' : 'Sign In'}</span>
              )}
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleNewChat(null)}
                aria-label="Clear Chat"
                title="Clear Chat"
                className={`inline-flex items-center gap-1.5 rounded-lg border border-[#d5def0] bg-white/90 text-xs font-medium text-[#2b364f] shadow-2xs transition-all duration-150 hover:border-[#6366f1]/50 hover:bg-[#f2f5ff] hover:text-[#1e295b] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] whitespace-nowrap shrink-0 dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-white ${
                  screenFrame.effectiveWidth >= 1180 ? 'px-2.5 py-1.5' : 'p-1.5 sm:p-2'
                }`}
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                {screenFrame.effectiveWidth >= 1180 && <span>Clear Chat</span>}
              </button>
            )}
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
                  aria-label="Search conversations"
                  placeholder="Search chats by title or message..."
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

          <ErrorBoundary variant="section" sectionName="Conversation view">
            <MessageList
              messages={messages}
              isLoading={isLoading}
              isCompactLandscape={screenFrame.isCompactLandscape}
              quickPrompts={QUICK_START_PROMPTS}
              activeProject={activeProject}
              attachedDocuments={activeDocuments}
              autonomousTasks={dashboardSnapshot?.tasks ?? []}
              savedCloudArtifactIds={savedCloudArtifactIds}
              onSelectQuickPrompt={(prompt) => void sendMessage(prompt)}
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
              onOpenDocumentPicker={(tab) => {
                setDocModalState({
                  isOpen: true,
                  target: activeProject ? activeProject.id : 'workspace',
                  tab,
                });
              }}
              onAttachDroppedDocuments={(docs) => {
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
              onStartVoice={() => setIsVoiceModalOpen(true)}
              isLoading={isLoading}
              isCompactLandscape={screenFrame.isCompactLandscape}
              executionMode={executionMode}
              onChangeExecutionMode={setExecutionMode}
            />
          </ErrorBoundary>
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

      <ErrorBoundary
        variant="modal"
        sectionName="Automation dashboard"
        onDismiss={() => setIsDashboardOpen(false)}
      >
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
      </ErrorBoundary>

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
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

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
        personalityPreference={personalityPreference}
        onUpdatePersonality={handleUpdatePersonalityPreference}
      />

      <AboutOmniAgentModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />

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

      <DocumentPreviewModal
        document={previewDoc}
        onClose={() => setPreviewDoc(null)}
        onRemove={handleRemoveActiveDocument}
      />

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
    </div>
  );

  const handleGateAuthenticated = (user: OperatorUser) => {
    setGateNotice(undefined);
    setAuthStatus((prev) => ({
      ...prev,
      initialized: true,
      hasAdmin: prev.hasAdmin || user.role === 'admin',
      authenticated: true,
      user,
    }));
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
        <OmniAgentLogo className="h-11 w-11 drop-shadow-[0_0_20px_rgba(56,189,248,0.4)]" />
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

  if (!authStatus.authenticated || !authStatus.user) {
    return (
      <>
        <AuthGateScreen
          authStatus={authStatus}
          sessionNotice={gateNotice}
          resolvedTheme={themeEvaluation.resolvedTheme}
          onAuthenticated={handleGateAuthenticated}
          onOpenAbout={() => setIsAboutOpen(true)}
        />
        <AboutOmniAgentModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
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
