import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  FilePlus2,
  FileText,
  FolderCheck,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatImageAttachment } from '../types/chat';
import type { GeneratedDocumentRecord } from '../lib/documentEngineShared';
import type { AttachedDocument } from '../lib/documents';
import {
  collectProjectAssets,
  type ChatSession,
  type ProjectItem,
} from '../lib/sessions';
import { AuthenticatedImage } from './AuthenticatedImage';

interface ProjectHistoryModalProps {
  project: ProjectItem | null;
  sessions: ChatSession[];
  isBusy: boolean;
  onClose: () => void;
  onNewChatInProject: (projectId: string) => void;
  onSelectSession: (sessionId: string) => void;
  onAddDocuments: (projectId: string, tab: 'device' | 'cloud') => void;
  onCompleteProject: (projectId: string, summary?: string) => void;
  onReopenProject: (projectId: string) => void;
  onUpdateProjectSummary: (projectId: string, summary: string) => void;
  onDeleteProject: (projectId: string) => void;
  onPreviewDocument: (doc: AttachedDocument) => void;
  onInspectDocument?: (doc: GeneratedDocumentRecord) => void;
}

type AssetTab = 'all' | 'uploads' | 'documents' | 'images' | 'artifacts' | 'chats';

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

export function ProjectHistoryModal({
  project,
  sessions,
  isBusy,
  onClose,
  onNewChatInProject,
  onSelectSession,
  onAddDocuments,
  onCompleteProject,
  onReopenProject,
  onUpdateProjectSummary,
  onDeleteProject,
  onPreviewDocument,
  onInspectDocument,
}: ProjectHistoryModalProps) {
  const [activeTab, setActiveTab] = useState<AssetTab>('all');
  const [summaryDraft, setSummaryDraft] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{
    image: ChatImageAttachment;
    objectUrl: string;
  } | null>(null);

  useEffect(() => {
    setSummaryDraft(project?.summary ?? '');
    setActiveTab('all');
  }, [project?.id, project?.summary]);

  const assets = useMemo(
    () => collectProjectAssets(project, sessions),
    [project, sessions]
  );

  if (!project) return null;

  const isCompleted = project.status === 'completed';

  const tabs: Array<{ id: AssetTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: assets.totalAssetCount + assets.chatCount },
    { id: 'uploads', label: 'Uploads', count: assets.uploadCount },
    { id: 'documents', label: 'Docs', count: assets.generatedDocCount },
    { id: 'images', label: 'Images', count: assets.imageCount },
    { id: 'artifacts', label: 'Artifacts', count: assets.artifactCount },
    { id: 'chats', label: 'Chats', count: assets.chatCount },
  ];

  const handleSaveSummary = () => {
    if (summaryDraft.trim() === (project.summary ?? '').trim()) return;
    onUpdateProjectSummary(project.id, summaryDraft.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#071126]/55 p-3 backdrop-blur-xs sm:p-6 dark:bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-history-modal-title"
      data-testid="project-history-modal"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#cfd8ec] bg-white shadow-2xl dark:border-[#1f3466] dark:bg-[#08122b]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f5] bg-[#f7f9fe] px-5 py-4 dark:border-[#1b2d59] dark:bg-[#0b1736]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {isCompleted ? (
                <FolderCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <FolderKanban className="h-5 w-5 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
              )}
              <h2
                id="project-history-modal-title"
                className="truncate text-base font-bold text-[#141b3a] dark:text-white"
              >
                {project.name}
              </h2>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                  isCompleted
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30'
                    : 'bg-indigo-50 text-[#3730a3] ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/30'
                }`}
              >
                {isCompleted ? 'Completed' : 'Active'}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#52607a] dark:text-slate-400">
              <span>Created {formatDate(project.createdAt)}</span>
              {isCompleted && project.completedAt && (
                <span>· Completed {formatDate(project.completedAt)}</span>
              )}
              <span>· {assets.chatCount} {assets.chatCount === 1 ? 'chat' : 'chats'}</span>
              <span>· {assets.totalAssetCount} saved {assets.totalAssetCount === 1 ? 'asset' : 'assets'}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close project history"
            className="rounded-lg p-1.5 text-[#52607a] transition-colors hover:bg-[#e6ecf8] hover:text-[#141b3a] dark:text-slate-400 dark:hover:bg-[#162752] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Action Toolbar + Summary */}
        <div className="space-y-3 border-b border-[#e2e8f5] px-5 py-3 dark:border-[#1b2d59]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                onNewChatInProject(project.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3730a3] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#312e81] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>

            <button
              type="button"
              onClick={() => onAddDocuments(project.id, 'device')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d1daf0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2b364f] transition-colors hover:border-[#6366f1]/60 hover:bg-[#eef2ff] dark:border-[#24396b] dark:bg-[#0d1836] dark:text-slate-200 dark:hover:border-indigo-400/70"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
              <span>Add Files</span>
            </button>

            {isCompleted ? (
              <button
                type="button"
                data-testid="project-modal-reopen-btn"
                onClick={() => onReopenProject(project.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-[#3730a3] transition-colors hover:bg-indigo-100 dark:border-indigo-400/35 dark:bg-indigo-500/15 dark:text-indigo-200"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reopen Project</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="project-modal-complete-btn"
                onClick={() => onCompleteProject(project.id, summaryDraft.trim() || undefined)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark Completed &amp; Save</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onDeleteProject(project.id);
                onClose();
              }}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 dark:border-rose-500/30 dark:bg-[#0d1836] dark:text-rose-300 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>

          <textarea
            rows={2}
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            onBlur={handleSaveSummary}
            placeholder="Project summary or completion notes (saved automatically with project history)..."
            aria-label="Project summary notes"
            className="w-full resize-none rounded-xl border border-[#dce3f2] bg-[#f8faff] px-3 py-2 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:bg-white focus:outline-none dark:border-[#213666] dark:bg-[#0b1736] dark:text-slate-100 dark:focus:border-indigo-400"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#e2e8f5] px-5 py-2 dark:border-[#1b2d59]">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#3730a3] text-white dark:bg-indigo-500 dark:text-white'
                  : 'text-[#52607a] hover:bg-[#eef2ff] hover:text-[#141b3a] dark:text-slate-300 dark:hover:bg-[#15244d]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {assets.totalAssetCount === 0 && assets.chatCount === 0 && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#cfd8ec] bg-[#f8faff] py-10 text-center dark:border-[#213666] dark:bg-[#0b1736]/60">
              <Layers className="mb-2 h-6 w-6 text-[#7c89a3]" aria-hidden="true" />
              <p className="text-xs font-semibold text-[#2b364f] dark:text-slate-200">
                No assets or chats saved in this project yet
              </p>
              <p className="mt-1 text-[11px] text-[#64738e] dark:text-slate-400">
                Upload files, generate documents or images, or start a chat linked to this project.
              </p>
            </div>
          )}

          {/* Images */}
          {(activeTab === 'all' || activeTab === 'images') && assets.images.length > 0 && (
            <section aria-label="Project images">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Images ({assets.images.length})
              </h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {assets.images.map((img) => (
                  <div key={img.id} className="min-w-0">
                    <AuthenticatedImage
                      image={img}
                      compact
                      onPreview={(previewImg, objectUrl) =>
                        setLightboxImage({ image: previewImg, objectUrl })
                      }
                      className="h-24 w-full"
                    />
                    <p className="mt-1 truncate text-[10.5px] text-[#52607a] dark:text-slate-400">
                      {img.title || img.fileName || 'Image'}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Generated Documents */}
          {(activeTab === 'all' || activeTab === 'documents') && assets.generatedDocuments.length > 0 && (
            <section aria-label="Project generated documents">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Generated Documents ({assets.generatedDocuments.length})
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {assets.generatedDocuments.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onInspectDocument?.(doc)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#dce3f2] bg-[#f8faff] px-3 py-2 text-left transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#213666] dark:bg-[#0d1836] dark:hover:border-indigo-400/70"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#141b3a] dark:text-slate-100">
                        {doc.title || doc.fileName}
                      </p>
                      <p className="truncate text-[10.5px] text-[#64738e] dark:text-slate-400">
                        {doc.fileName}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-[#eef2ff] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                      {doc.format}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Uploaded Documents */}
          {(activeTab === 'all' || activeTab === 'uploads') && assets.uploadedDocuments.length > 0 && (
            <section aria-label="Project uploaded files">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                Uploaded Files &amp; Docs ({assets.uploadedDocuments.length})
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {assets.uploadedDocuments.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onPreviewDocument(doc)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#dce3f2] bg-white px-3 py-2 text-left transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#213666] dark:bg-[#0d1836] dark:hover:border-indigo-400/70"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#141b3a] dark:text-slate-100">
                        {doc.name}
                      </p>
                      <p className="text-[10.5px] text-[#64738e] dark:text-slate-400">
                        {doc.source === 'cloud' ? 'Cloud Library' : 'Device Upload'}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-[#eef2ff] px-1.5 py-0.5 font-mono text-[10px] text-[#3730a3] dark:bg-indigo-500/20 dark:text-indigo-200">
                      {doc.formatLabel}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Workflow Artifacts */}
          {(activeTab === 'all' || activeTab === 'artifacts') && assets.artifacts.length > 0 && (
            <section aria-label="Project artifacts">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Artifacts ({assets.artifacts.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {assets.artifacts.map((art) => (
                  <a
                    key={art.id}
                    href={art.downloadUrl || '#'}
                    target={art.downloadUrl ? '_blank' : undefined}
                    rel={art.downloadUrl ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#dce3f2] bg-[#f8faff] px-3 py-1.5 text-xs font-medium text-[#141b3a] transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#213666] dark:bg-[#0d1836] dark:text-slate-100"
                  >
                    <Download className="h-3.5 w-3.5 text-[#2563eb] dark:text-sky-300" aria-hidden="true" />
                    <span className="max-w-[240px] truncate">{art.fileName}</span>
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* Linked Chats */}
          {(activeTab === 'all' || activeTab === 'chats') && assets.linkedSessions.length > 0 && (
            <section aria-label="Project chats">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52607a] dark:text-slate-400">
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Project Chats ({assets.linkedSessions.length})
              </h3>
              <ul className="space-y-1.5">
                {assets.linkedSessions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        onSelectSession(s.id);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#dce3f2] bg-white px-3 py-2 text-left transition-colors hover:border-[#4f46e5]/60 hover:bg-[#eef2ff] dark:border-[#213666] dark:bg-[#0d1836] dark:hover:border-indigo-400/70"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#3730a3] dark:text-indigo-300" aria-hidden="true" />
                        <span className="truncate text-xs font-medium text-[#141b3a] dark:text-slate-100">
                          {s.title}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-[#64738e] dark:text-slate-400">
                        {s.messages.length} msgs
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxImage(null);
          }}
        >
          <img
            src={lightboxImage.objectUrl}
            alt={lightboxImage.image.title || 'Project image preview'}
            className="max-h-[85dvh] max-w-[90vw] rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
