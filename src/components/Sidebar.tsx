import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  FilePlus2,
  FileText,
  FolderCheck,
  FolderKanban,
  FolderPlus,
  HardDrive,
  History,
  Home,
  Image as ImageIcon,
  Info,
  Languages,
  Layers,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Orbit,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { OFFICIAL_BRANDING } from '../lib/branding';
import {
  ACCEPTED_DEVICE_DOCUMENT_INPUT,
  type AttachedDocument,
} from '../lib/documents';
import { readDeviceFiles } from '../lib/documentClient';
import type { GuestConversionReason } from '../lib/guestAccess';
import { PWAInstallButton } from './PWAInstallButton';
import {
  collectProjectAssets,
  collectSessionAssets,
  partitionProjects,
  partitionSessions,
  type ChatSession,
  type ProjectItem,
} from '../lib/sessions';
import { OmniAgentLogo } from './OmniAgentLogo';

interface SidebarProps {
  sessions: ChatSession[];
  activeSessionId: string;
  projects: ProjectItem[];
  stagedProjectDocs: AttachedDocument[];
  isBusy: boolean;
  isGuest?: boolean;
  isOpenMobile: boolean;
  useDrawerSidebar?: boolean;
  workspaceView?: 'chat' | 'documents' | 'images' | 'audio' | 'scenes3d' | 'creations' | 'astro';
  onChangeWorkspaceView?: (view: 'chat' | 'documents' | 'images' | 'audio' | 'scenes3d' | 'creations' | 'astro') => void;
  onRequestGuestConversion?: (reason: GuestConversionReason) => void;
  onCloseMobile: () => void;
  onGoHome?: () => void;
  onNewChat: (projectId?: string | null) => void;
  onSelectSession: (sessionId: string) => void;
  onTogglePinSession: (sessionId: string) => void;
  onAssignSessionProject: (sessionId: string, projectId: string | null) => void;
  onDeleteSession: (sessionId: string) => void;
  onAddStagedProjectDocs: (docs: AttachedDocument[]) => void;
  onRemoveStagedProjectDoc: (docId: string) => void;
  onClearStagedProjectDocs: () => void;
  onOpenProjectDocPicker: (mode: 'staged' | string, tab: 'device' | 'cloud') => void;
  onCreateProject: (name: string, documents?: AttachedDocument[]) => void;
  onCompleteProject?: (projectId: string) => void;
  onReopenProject?: (projectId: string) => void;
  onOpenProjectHistory?: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onOpenAbout?: () => void;
  onOpenSettings?: () => void;
}

function formatShortDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function Sidebar({
  sessions,
  activeSessionId,
  projects,
  stagedProjectDocs,
  isBusy,
  isGuest = false,
  isOpenMobile,
  useDrawerSidebar,
  workspaceView = 'chat',
  onChangeWorkspaceView,
  onRequestGuestConversion,
  onCloseMobile,
  onGoHome,
  onNewChat,
  onSelectSession,
  onTogglePinSession,
  onAssignSessionProject,
  onDeleteSession,
  onAddStagedProjectDocs,
  onRemoveStagedProjectDoc,
  onClearStagedProjectDocs,
  onOpenProjectDocPicker,
  onCreateProject,
  onCompleteProject,
  onReopenProject,
  onOpenProjectHistory,
  onDeleteProject,
  onOpenAbout,
  onOpenSettings,
}: SidebarProps) {
  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const deviceInputRef = useRef<HTMLInputElement | null>(null);

  const { pinnedChats, recentChats } = partitionSessions(sessions);
  const { activeProjects, recentProjects } = partitionProjects(projects);

  const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

  const handleProjectSubmit = (e: FormEvent) => {
    e.preventDefault();
    const fallbackFromDoc =
      stagedProjectDocs[0]?.name.replace(/\.[^.]+$/, '') ?? '';
    const trimmed = newProjectName.trim() || fallbackFromDoc;
    if (!trimmed) return;
    onCreateProject(trimmed, stagedProjectDocs);
    setNewProjectName('');
    onClearStagedProjectDocs();
    setIsAddingProject(false);
  };

  const handleSidebarDeviceFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsReadingFiles(true);
    try {
      const docs = await readDeviceFiles(files);
      onAddStagedProjectDocs(docs);
    } finally {
      setIsReadingFiles(false);
      e.target.value = '';
    }
  };

  const toggleProjectExpanded = (projectId: string) => {
    setExpandedProjectIds((prev) => ({
      ...prev,
      [projectId]: !prev[projectId],
    }));
  };

  const renderChatRow = (session: ChatSession) => {
    const isActive = session.id === activeSessionId;
    const assignedProjectName = session.projectId
      ? projectNameById.get(session.projectId) ?? null
      : null;
    const assetSummary = collectSessionAssets(session);
    const totalFilesAndDocs = assetSummary.uploadCount + assetSummary.docCount;
    const assetTooltipParts: string[] = [];
    if (assetSummary.uploadCount > 0) {
      assetTooltipParts.push(`${assetSummary.uploadCount} uploaded ${assetSummary.uploadCount === 1 ? 'file' : 'files'}`);
    }
    if (assetSummary.docCount > 0) {
      assetTooltipParts.push(`${assetSummary.docCount} ${assetSummary.docCount === 1 ? 'document' : 'documents'}`);
    }
    if (assetSummary.imageCount > 0) {
      assetTooltipParts.push(`${assetSummary.imageCount} ${assetSummary.imageCount === 1 ? 'image' : 'images'}`);
    }
    const assetTooltip = assetTooltipParts.length > 0 ? `Saved assets: ${assetTooltipParts.join(', ')}` : undefined;

    return (
      <li
        key={session.id}
        className={`group rounded-xl px-2.5 py-2 transition-all duration-150 ${
          isActive
            ? 'bg-gradient-to-r from-[#e6ecff]/90 to-[#eaf2ff]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_1px_2px_rgba(30,41,91,0.06)] dark:from-[#162756]/90 dark:to-[#11224b]/80 dark:shadow-[inset_0_1px_0_rgba(148,163,255,0.14)]'
            : 'hover:bg-[#e5ebf7]/70 dark:hover:bg-[#111f42]/70'
        }`}
      >
        <div className="flex items-start justify-between gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              onSelectSession(session.id);
              onCloseMobile();
            }}
            className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <div className="flex items-center gap-1.5">
              {session.executionState === 'interrupted' || session.executionState === 'failed' ? (
                <AlertTriangle
                  className={`h-3.5 w-3.5 shrink-0 ${
                    session.executionState === 'failed'
                      ? 'text-[#be123c] dark:text-rose-400'
                      : 'text-[#b45309] dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
              ) : session.conversationType === 'autonomous' ? (
                <Bot
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-[#3730a3] dark:text-indigo-300' : 'text-[#4f46e5]/80 dark:text-indigo-400/80'
                  }`}
                  aria-hidden="true"
                />
              ) : (
                <MessageSquare
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-[#2563eb] dark:text-sky-300' : 'text-[#7c89a3] dark:text-slate-400'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span
                title={
                  session.executionState === 'interrupted'
                    ? `${session.title} — Interrupted on restart (recovered)`
                    : session.conversationType === 'autonomous'
                      ? `${session.title} — Autonomous workflow chat`
                      : session.title
                }
                className={`truncate text-xs font-medium ${
                  isActive
                    ? 'text-[#141b3a] dark:text-white'
                    : 'text-[#2b364f] group-hover:text-[#141b3a] dark:text-slate-200 dark:group-hover:text-white'
                }`}
              >
                {session.title}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 pl-5 text-[11px] text-[#64738e] font-mono tabular-nums dark:text-slate-400">
              <span>{formatShortDate(session.updatedAt)}</span>
              {session.conversationType === 'autonomous' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans text-[10px] font-medium text-[#3730a3] dark:text-indigo-300">
                    Auto
                  </span>
                </>
              )}
              {session.executionState === 'interrupted' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans text-[10px] font-medium text-amber-700 dark:text-amber-300">
                    Recovered
                  </span>
                </>
              )}
              {session.executionState === 'failed' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans text-[10px] font-medium text-rose-700 dark:text-rose-300">
                    Failed
                  </span>
                </>
              )}
              {assignedProjectName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate font-sans text-slate-500 dark:text-slate-300">
                    {assignedProjectName}
                  </span>
                </>
              )}
              {assetSummary.totalCount > 0 && (
                <span
                  title={assetTooltip}
                  data-testid={`chat-row-assets-${session.id}`}
                  className="ml-auto inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-[#3730a3] dark:text-indigo-300"
                >
                  {totalFilesAndDocs > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Paperclip className="h-2.5 w-2.5" aria-hidden="true" />
                      {totalFilesAndDocs}
                    </span>
                  )}
                  {assetSummary.imageCount > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <ImageIcon className="h-2.5 w-2.5" aria-hidden="true" />
                      {assetSummary.imageCount}
                    </span>
                  )}
                </span>
              )}
            </div>
          </button>

          <div className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${isActive || session.pinned ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100'}`}>
            <button
              type="button"
              onClick={() => onTogglePinSession(session.id)}
              aria-label={
                session.pinned
                  ? `Unpin chat '${session.title}'`
                  : `Pin chat '${session.title}'`
              }
              title={session.pinned ? 'Unpin chat' : 'Pin chat'}
              className={`rounded p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                session.pinned
                  ? 'text-blue-700 hover:bg-blue-100 dark:text-sky-300 dark:hover:bg-[#143163]'
                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-[#132952] dark:hover:text-slate-100'
              }`}
            >
              {session.pinned ? (
                <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Pin className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDeleteSession(session.id)}
              aria-label={`Delete chat '${session.title}'`}
              title="Delete chat"
              className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {projects.length > 0 && (
          <div className="mt-1.5 flex items-center justify-end border-t border-slate-100 pt-1 dark:border-[#1e3a6d]/60">
            <select
              aria-label={`Assign project for '${session.title}'`}
              value={session.projectId ?? ''}
              onChange={(e) =>
                onAssignSessionProject(
                  session.id,
                  e.target.value ? e.target.value : null
                )
              }
              className="max-w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600 focus:border-blue-600 focus:outline-none dark:border-[#24437a] dark:bg-[#071126] dark:text-slate-200 dark:focus:border-sky-400"
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </li>
    );
  };

  const sidebarContent = (
    <div className="omni-surface-sidebar flex h-full flex-col text-[#141b3a] dark:text-slate-100">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between border-b border-slate-200/70 px-3.5 py-3 dark:border-sky-400/12">
        <button
          type="button"
          data-testid="sidebar-home-btn"
          onClick={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onChangeWorkspaceView?.('chat');
            }
            onCloseMobile();
          }}
          title="Return to home page"
          aria-label="Return to home page"
          className={`group flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1.5 py-1 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] ${
            workspaceView !== 'chat'
              ? 'bg-indigo-50/90 text-[#1d4ed8] ring-1 ring-indigo-200/80 hover:bg-indigo-100/80 dark:bg-[#132554]/85 dark:text-sky-200 dark:ring-sky-400/30 dark:hover:bg-[#18306b]'
              : 'hover:bg-[#e5ecfb]/70 dark:hover:bg-[#14224a]/70'
          }`}
        >
          <span className="omni-logo-badge omni-logo-sheen inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl p-1">
            <OmniAgentLogo className="h-full w-full drop-shadow-[0_2px_8px_rgba(37,99,235,0.42)] transition-transform duration-150 ease-out group-hover:scale-105" />
          </span>
          <span className="font-display text-[15px] font-extrabold uppercase tracking-[0.22em] text-[#141b3a] transition-colors duration-150 group-hover:text-[#1d4ed8] whitespace-nowrap shrink-0 dark:text-white dark:group-hover:text-sky-200">
            OMNI
          </span>
          <span
            className={`ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-150 ${
              workspaceView !== 'chat'
                ? 'bg-white text-[#1d4ed8] shadow-xs dark:bg-[#1e3a7a] dark:text-sky-200'
                : 'text-slate-400 opacity-0 group-hover:opacity-100 dark:text-slate-400'
            }`}
            aria-hidden="true"
          >
            <Home className="h-3.5 w-3.5" />
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className={`rounded-lg p-1.5 text-[#52607a] transition-colors hover:bg-[#dfe7f7] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d] dark:hover:text-white ${
            useDrawerSidebar === undefined ? 'lg:hidden' : useDrawerSidebar ? '' : 'hidden'
          }`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Primary Action: New Chats + Workspace Switcher */}
      <div className="space-y-2 border-b border-slate-200/70 px-3 py-3 dark:border-sky-400/12">
        <button
          type="button"
          disabled={isBusy}
          data-testid="sidebar-new-chat-btn"
          onClick={() => {
            if (isGuest) {
              onRequestGuestConversion?.('ai_chat');
              onCloseMobile();
              return;
            }
            onNewChat(null);
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#cfd8ec] bg-white px-3 py-2.5 text-xs font-bold tracking-[0.02em] text-[#141b3a] shadow-[0_2px_8px_-5px_rgba(20,27,58,0.18)] transition-all duration-150 ease-out hover:border-[#6366f1]/60 hover:bg-gradient-to-r hover:from-[#eef2ff] hover:to-[#eff6ff] hover:text-[#1e295b] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-100 dark:hover:border-indigo-400/60 dark:hover:from-[#16244f] dark:hover:to-[#132656] dark:hover:text-white"
        >
          <MessageSquarePlus className="h-4 w-4 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
          <span>New Chats</span>
          {isGuest && <Lock className="h-3 w-3 opacity-65 shrink-0" aria-hidden="true" />}
        </button>

        {onChangeWorkspaceView && (
          <div className="space-y-1.5" aria-label="Studios">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/45 p-1 dark:bg-[#0d1938]/80">
              <button
                type="button"
                data-testid="sidebar-docs-studio-btn"
                onClick={() => {
                  if (isGuest) {
                    onRequestGuestConversion?.('document_studio');
                    onCloseMobile();
                    return;
                  }
                  onChangeWorkspaceView('documents');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'documents' && !isGuest
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.1)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-white/60 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#13224a]/80 dark:hover:text-white'
                }`}
              >
                <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Docs Studio</span>
                {isGuest && <Lock className="h-2.5 w-2.5 shrink-0 opacity-65" aria-hidden="true" />}
              </button>
              <button
                type="button"
                data-testid="sidebar-image-studio-btn"
                onClick={() => {
                  if (isGuest) {
                    onRequestGuestConversion?.('image_studio');
                    onCloseMobile();
                    return;
                  }
                  onChangeWorkspaceView('images');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'images' && !isGuest
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.1)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-white/60 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#13224a]/80 dark:hover:text-white'
                }`}
              >
                <ImageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Image Studio</span>
                {isGuest && <Lock className="h-2.5 w-2.5 shrink-0 opacity-65" aria-hidden="true" />}
              </button>
              <button
                type="button"
                data-testid="sidebar-audio-studio-btn"
                onClick={() => {
                  onChangeWorkspaceView('audio');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'audio'
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.1)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-white/60 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#13224a]/80 dark:hover:text-white'
                }`}
              >
                <Languages className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Audio &amp; Live</span>
              </button>
              <button
                type="button"
                data-testid="sidebar-3d-studio-btn"
                onClick={() => {
                  onChangeWorkspaceView('scenes3d');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'scenes3d'
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.1)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-white/60 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#13224a]/80 dark:hover:text-white'
                }`}
              >
                <Box className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">3D Studio</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                data-testid="sidebar-astro-studio-btn"
                onClick={() => {
                  onChangeWorkspaceView('astro');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'astro'
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.08)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-[#e5ebf7]/75 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#122046]/80 dark:hover:text-white'
                }`}
              >
                <Orbit className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">OMNI Astro</span>
              </button>
              <button
                type="button"
                data-testid="sidebar-creations-btn"
                onClick={() => {
                  if (isGuest) {
                    onRequestGuestConversion?.('my_creations');
                    onCloseMobile();
                    return;
                  }
                  onChangeWorkspaceView('creations');
                  onCloseMobile();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[10.5px] font-semibold transition-all ${
                  workspaceView === 'creations' && !isGuest
                    ? 'bg-white text-[#1d4ed8] shadow-[0_1px_3px_rgba(15,23,42,0.08)] dark:bg-[#172b5f] dark:text-sky-200'
                    : 'text-[#3f4c66] hover:bg-[#e5ebf7]/75 hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#122046]/80 dark:hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">My Creations</span>
                {isGuest && <Lock className="h-2.5 w-2.5 shrink-0 opacity-65" aria-hidden="true" />}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Sections */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {isGuest ? (
          <section aria-label="Workspace tools locked in guest mode" className="space-y-3">
            <div className="rounded-xl border border-blue-200/80 bg-white/90 p-3.5 text-left dark:border-sky-400/25 dark:bg-[#091834]">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Lock className="h-3.5 w-3.5 text-[#1d4ed8] dark:text-sky-300" aria-hidden="true" />
                <span>Personal Workspace Locked</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                Register for free or log in to unlock saved chats, pinned conversations, projects, and history.
              </p>
              <button
                type="button"
                data-testid="sidebar-unlock-workspace-btn"
                onClick={() => {
                  onRequestGuestConversion?.('save_conversations');
                  onCloseMobile();
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#1d4ed8] uppercase transition-colors hover:bg-blue-100 dark:border-sky-400/35 dark:bg-[#0f2750] dark:text-sky-200 dark:hover:bg-[#15346b]"
              >
                <span>Unlock Workspace</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Pinned */}
            <section aria-labelledby="sidebar-pinned-heading">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="sidebar-pinned-heading"
                    className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400"
                  >
                    Pinned
                  </h2>
                  {pinnedChats.length > 0 && (
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      · {pinnedChats.length}
                    </span>
                  )}
                </div>
              </div>
              {pinnedChats.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-slate-500/85 dark:text-slate-400/80">
                  Pin important chats to keep them handy.
                </p>
              ) : (
                <ul className="space-y-0.5" aria-label="Pinned chats list">
                  {pinnedChats.map(renderChatRow)}
                </ul>
              )}
            </section>

            {/* Projects */}
            <section aria-labelledby="sidebar-projects-heading">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="sidebar-projects-heading"
                    className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400"
                  >
                    Projects
                  </h2>
                  {activeProjects.length > 0 && (
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      · {activeProjects.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddingProject((prev) => !prev)}
                  aria-label="Create new project"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 dark:text-sky-300 dark:hover:bg-[#10264c]"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New</span>
                </button>
              </div>

              {isAddingProject && (
                <form onSubmit={handleProjectSubmit} className="mb-2.5 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-[#1e3a6d] dark:bg-[#091834]">
                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    aria-label="Project name"
                    placeholder="Project name..."
                    autoFocus
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-[#24437a] dark:bg-[#071126] dark:text-slate-100 dark:focus:border-sky-400"
                  />

                  {/* Inline Document Picker: Browse Device or Cloud Saved Formats */}
                  <section aria-label="Attach documents to new project" className="space-y-1.5 rounded-md border border-slate-100 bg-slate-50/80 p-2 dark:border-[#1e3a6d]/70 dark:bg-[#071126]/80">
                    <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Add documents (all formats)
                    </span>
                    <input
                      ref={deviceInputRef}
                      type="file"
                      multiple
                      accept={ACCEPTED_DEVICE_DOCUMENT_INPUT}
                      onChange={(e) => void handleSidebarDeviceFiles(e)}
                      className="hidden"
                    />
                    <span className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isReadingFiles}
                        onClick={() => deviceInputRef.current?.click()}
                        aria-label="Browse documents from device"
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#4886d2] hover:bg-[#eef5fe] hover:text-[#1d4ed8] disabled:opacity-50 whitespace-nowrap dark:border-[#24437a] dark:bg-[#091834] dark:text-slate-200 dark:hover:border-sky-400 dark:hover:bg-[#10264c] dark:hover:text-sky-200"
                      >
                        <HardDrive className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{isReadingFiles ? 'Reading...' : 'From device'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProjectDocPicker('staged', 'cloud')}
                        aria-label="Add from cloud saved formats"
                        className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#4886d2] hover:bg-[#eef5fe] hover:text-[#1d4ed8] whitespace-nowrap dark:border-[#24437a] dark:bg-[#091834] dark:text-slate-200 dark:hover:border-sky-400 dark:hover:bg-[#10264c] dark:hover:text-sky-200"
                      >
                        <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Cloud docs</span>
                      </button>
                    </span>

                    {stagedProjectDocs.length > 0 && (
                      <ul className="max-h-28 space-y-1 overflow-y-auto pt-1" aria-label="Staged project documents">
                        {stagedProjectDocs.map((doc) => (
                          <li
                            key={doc.id}
                            className="flex items-center justify-between gap-1.5 rounded-md border border-[#dce3f2] bg-white px-2 py-1 text-[11px] dark:border-[#24396b] dark:bg-[#0d1836]"
                          >
                            <span className="flex min-w-0 items-center gap-1 text-[#2b364f] dark:text-slate-200">
                              {doc.source === 'cloud' ? (
                                <Cloud className="h-3 w-3 shrink-0 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                              ) : (
                                <FileText className="h-3 w-3 shrink-0 text-[#52607a] dark:text-slate-400" aria-hidden="true" />
                              )}
                              <span className="truncate">{doc.name}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onRemoveStagedProjectDoc(doc.id)}
                              aria-label={`Remove ${doc.name}`}
                              className="shrink-0 text-[#64738e] transition-colors hover:text-[#be123c] dark:text-slate-400 dark:hover:text-rose-300"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingProject(false);
                        setNewProjectName('');
                        onClearStagedProjectDocs();
                      }}
                      className="rounded-md px-2 py-1 text-[11px] font-medium text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newProjectName.trim() && stagedProjectDocs.length === 0}
                      className="omni-btn-primary inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-tight active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#e4e9f5] disabled:text-[#8b98b2] disabled:shadow-none dark:disabled:bg-[#142246] dark:disabled:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Create</span>
                    </button>
                  </div>
                </form>
              )}

              {activeProjects.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-slate-500/85 dark:text-slate-400/80">
                  {projects.length > 0
                    ? 'All projects are saved in Project history below.'
                    : 'Group related chats into projects.'}
                </p>
              ) : (
                <ul className="space-y-1" aria-label="Projects list">
                  {activeProjects.map((project) => {
                    const projectAssets = collectProjectAssets(project, sessions);
                    const projectSessions = projectAssets.linkedSessions;
                    const docCount = projectAssets.uploadCount + projectAssets.docCount;
                    const isExpanded = Boolean(expandedProjectIds[project.id]);

                    return (
                      <li
                        key={project.id}
                        className="rounded-xl bg-white/55 transition-colors hover:bg-white/85 dark:bg-[#0c1631]/65 dark:hover:bg-[#101f44]/80"
                      >
                        <div className="flex items-center justify-between gap-1 px-2 py-2">
                          <button
                            type="button"
                            onClick={() => toggleProjectExpanded(project.id)}
                            aria-expanded={isExpanded}
                            className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64738e] dark:text-slate-400" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#64738e] dark:text-slate-400" aria-hidden="true" />
                            )}
                            <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                            <span className="truncate text-xs font-medium text-[#141b3a] dark:text-slate-100">
                              {project.name}
                            </span>
                            <span className="shrink-0 whitespace-nowrap text-[11px] text-[#64738e] font-mono tabular-nums dark:text-slate-400">
                              ({projectSessions.length}{docCount > 0 ? ` · ${docCount}f` : ''})
                            </span>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {onOpenProjectHistory && (
                              <button
                                type="button"
                                onClick={() => onOpenProjectHistory(project.id)}
                                aria-label={`View assets and history for project '${project.name}'`}
                                title="Project assets & history"
                                className="rounded p-1 text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#3730a3] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-indigo-200"
                              >
                                <History className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {onCompleteProject && (
                              <button
                                type="button"
                                data-testid={`complete-project-btn-${project.id}`}
                                onClick={() => onCompleteProject(project.id)}
                                aria-label={`Mark project '${project.name}' completed and save to history`}
                                title="Complete & save to history"
                                className="rounded p-1 text-[#52607a] transition-colors hover:bg-emerald-50 hover:text-emerald-700 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenProjectDocPicker(project.id, 'device')}
                              aria-label={`Add documents to project '${project.name}'`}
                              title="Add documents (Device or Cloud)"
                              className="rounded p-1 text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#3730a3] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-indigo-200"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                onNewChat(project.id);
                                onCloseMobile();
                              }}
                              aria-label={`New chat in project '${project.name}'`}
                              title="New chat in project"
                              className="rounded p-1 text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#3730a3] disabled:opacity-50 dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-indigo-200"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProject(project.id)}
                              aria-label={`Delete project '${project.name}'`}
                              title="Delete project"
                              className="rounded p-1 text-[#64738e] transition-colors hover:bg-[#fff1f2] hover:text-[#be123c] dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="space-y-1.5 border-t border-[#e5ebf7] px-2 py-1.5 dark:border-[#1d2d57]">
                            {projectAssets.totalAssetCount > 0 && (
                              <button
                                type="button"
                                onClick={() => onOpenProjectHistory?.(project.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-md bg-[#f2f5fc] px-2 py-1 text-[10.5px] font-medium text-[#3730a3] transition-colors hover:bg-[#e7edff] dark:bg-[#13224a] dark:text-indigo-200 dark:hover:bg-[#1a2e61]"
                              >
                                <span className="inline-flex items-center gap-1">
                                  <Layers className="h-3 w-3" aria-hidden="true" />
                                  Saved assets ({projectAssets.totalAssetCount})
                                </span>
                                <span className="inline-flex items-center gap-1.5 font-mono text-[10px]">
                                  {docCount > 0 && <span>{docCount} doc</span>}
                                  {projectAssets.imageCount > 0 && <span>{projectAssets.imageCount} img</span>}
                                </span>
                              </button>
                            )}
                            {projectSessions.length === 0 ? (
                              <p className="px-1 py-1 text-[11px] text-[#64738e] dark:text-slate-400">
                                No chats in this project yet.
                              </p>
                            ) : (
                              <ul className="space-y-1">
                                {projectSessions.map((s) => (
                                  <li key={s.id}>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        onSelectSession(s.id);
                                        onCloseMobile();
                                      }}
                                      className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors ${
                                        s.id === activeSessionId
                                          ? 'bg-[#eef2ff] font-medium text-[#141b3a] dark:bg-[#16254f] dark:text-white'
                                          : 'text-[#2b364f] hover:bg-[#f2f5fc] dark:text-slate-300 dark:hover:bg-[#132044] dark:hover:text-white'
                                      }`}
                                    >
                                      <MessageSquare className="h-3 w-3 shrink-0 text-[#64738e] dark:text-slate-400" aria-hidden="true" />
                                      <span className="truncate">{s.title}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Project history (mirrors Recent chats with status & full asset counts) */}
            <section aria-labelledby="sidebar-project-history-heading" data-testid="sidebar-project-history-section">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="sidebar-project-history-heading"
                    className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400"
                  >
                    Project history
                  </h2>
                  {recentProjects.length > 0 && (
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      · {recentProjects.length}
                    </span>
                  )}
                </div>
              </div>

              {recentProjects.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-slate-500/85 dark:text-slate-400/80">
                  Completed and previous projects with all saved assets appear here.
                </p>
              ) : (
                <ul className="space-y-0.5" aria-label="Project history list">
                  {recentProjects.map((project) => {
                    const summary = collectProjectAssets(project, sessions);
                    const totalFilesAndDocs = summary.uploadCount + summary.docCount;
                    const isCompleted = project.status === 'completed';
                    const dateStr = formatShortDate(
                      project.completedAt ?? project.updatedAt ?? project.createdAt
                    );
                    const tooltipParts: string[] = [];
                    if (summary.uploadCount > 0) tooltipParts.push(`${summary.uploadCount} uploads`);
                    if (summary.docCount > 0) tooltipParts.push(`${summary.docCount} docs`);
                    if (summary.imageCount > 0) tooltipParts.push(`${summary.imageCount} images`);
                    const assetTooltip =
                      tooltipParts.length > 0 ? `Saved assets: ${tooltipParts.join(', ')}` : undefined;

                    return (
                      <li
                        key={`hist-${project.id}`}
                        data-testid={`project-history-row-${project.id}`}
                        className="group rounded-xl px-2.5 py-2 transition-all duration-150 hover:bg-[#e5ebf7]/70 dark:hover:bg-[#111f42]/70"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onOpenProjectHistory?.(project.id);
                              onCloseMobile();
                            }}
                            className="min-w-0 flex-1 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
                          >
                            <div className="flex items-center gap-1.5">
                              {isCompleted ? (
                                <FolderCheck
                                  className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                  aria-hidden="true"
                                />
                              ) : (
                                <FolderKanban
                                  className="h-3.5 w-3.5 shrink-0 text-[#4f46e5]/85 dark:text-indigo-400/85"
                                  aria-hidden="true"
                                />
                              )}
                              <span
                                title={project.name}
                                className="truncate text-xs font-medium text-[#2b364f] group-hover:text-[#141b3a] dark:text-slate-200 dark:group-hover:text-white"
                              >
                                {project.name}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 pl-5 text-[11px] text-[#64738e] font-mono tabular-nums dark:text-slate-400">
                              <span>{dateStr}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-sans text-[10px] font-semibold ${
                                  isCompleted
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : 'text-[#3730a3] dark:text-indigo-300'
                                }`}
                              >
                                {isCompleted ? 'Completed' : 'Active'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{summary.chatCount}c</span>
                              {summary.totalAssetCount > 0 && (
                                <span
                                  title={assetTooltip}
                                  data-testid={`project-history-assets-${project.id}`}
                                  className="ml-auto inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-[#3730a3] dark:text-indigo-300"
                                >
                                  {totalFilesAndDocs > 0 && (
                                    <span className="inline-flex items-center gap-0.5">
                                      <Paperclip className="h-2.5 w-2.5" aria-hidden="true" />
                                      {totalFilesAndDocs}
                                    </span>
                                  )}
                                  {summary.imageCount > 0 && (
                                    <span className="inline-flex items-center gap-0.5">
                                      <ImageIcon className="h-2.5 w-2.5" aria-hidden="true" />
                                      {summary.imageCount}
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                            {isCompleted ? (
                              onReopenProject && (
                                <button
                                  type="button"
                                  onClick={() => onReopenProject(project.id)}
                                  aria-label={`Reopen project '${project.name}'`}
                                  title="Reopen project"
                                  className="rounded p-1 text-slate-400 transition-colors hover:bg-indigo-50 hover:text-[#3730a3] dark:hover:bg-[#132952] dark:hover:text-indigo-200"
                                >
                                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                </button>
                              )
                            ) : (
                              onCompleteProject && (
                                <button
                                  type="button"
                                  onClick={() => onCompleteProject(project.id)}
                                  aria-label={`Complete project '${project.name}'`}
                                  title="Mark completed"
                                  className="rounded p-1 text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
                                >
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteProject(project.id)}
                              aria-label={`Delete project '${project.name}'`}
                              title="Delete project"
                              className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Recent chats */}
            <section aria-labelledby="sidebar-recent-chats-heading">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="sidebar-recent-chats-heading"
                    className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400"
                  >
                    Recent chats
                  </h2>
                  {recentChats.length > 0 && (
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                      · {recentChats.length}
                    </span>
                  )}
                </div>
              </div>

              {recentChats.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-slate-500/85 dark:text-slate-400/80">
                  Your recent conversations will appear here.
                </p>
              ) : (
                <ul className="space-y-0.5" aria-label="Recent chats list">
                  {recentChats.map(renderChatRow)}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      {/* Official Developer Attribution & Quick Settings Footer */}
      <div className="shrink-0 space-y-1.5 border-t border-slate-200/70 bg-white/60 px-3.5 py-2.5 backdrop-blur-md dark:border-sky-400/12 dark:bg-[#071026]/80">
        {(onOpenSettings || onOpenAbout) && (
          <div className="flex items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  onCloseMobile();
                }}
                aria-label="Open appearance settings"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#d4ddf2] bg-[#f4f6fc] px-2.5 py-1.5 text-[11px] font-semibold text-[#2b364f] transition-colors hover:border-[#6366f1]/55 hover:bg-white hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#213362] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200"
              >
                <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Settings</span>
                {isGuest && <Lock className="h-2.5 w-2.5 shrink-0 opacity-65" aria-hidden="true" />}
              </button>
            )}
            {onOpenAbout && (
              <button
                type="button"
                onClick={() => {
                  onOpenAbout();
                  onCloseMobile();
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#d4ddf2] bg-[#f4f6fc] px-2.5 py-1.5 text-[11px] font-semibold text-[#2b364f] transition-colors hover:border-[#6366f1]/55 hover:bg-white hover:text-[#1e295b] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#213362] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#15244d] dark:hover:text-indigo-200"
              >
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>About</span>
              </button>
            )}
          </div>
        )}
        <PWAInstallButton variant="sidebar" />
        <p
          className="text-center text-[10.5px] font-medium leading-tight text-[#52607a] dark:text-slate-400"
          title={OFFICIAL_BRANDING.footerAttribution}
        >
          {OFFICIAL_BRANDING.footerAttribution}
        </p>
      </div>
    </div>
  );

  const drawerMode = useDrawerSidebar ?? false;

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className={`h-full w-[280px] shrink-0 border-r border-slate-200/75 dark:border-sky-400/12 ${
          useDrawerSidebar === undefined
            ? 'hidden lg:block'
            : drawerMode
              ? 'hidden'
              : 'block'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile / rotated slide-over sidebar */}
      {isOpenMobile && (
        <div
          className={`fixed inset-0 z-40 flex ${
            useDrawerSidebar === undefined ? 'lg:hidden' : drawerMode ? '' : 'hidden'
          }`}
        >
          <div
            className="fixed inset-0 bg-[#0b1229]/45 backdrop-blur-[2px] dark:bg-black/65"
            aria-hidden="true"
            onClick={onCloseMobile}
          />
          <aside
            aria-label="Workspace sidebar"
            className="safe-sidebar-drawer relative z-10 h-full w-[285px] max-w-[85%] border-r border-[#d9e1f2] shadow-xl dark:border-[#1d2d57]"
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
