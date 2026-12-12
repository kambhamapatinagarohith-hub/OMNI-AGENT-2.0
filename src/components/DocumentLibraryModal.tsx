import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  Check,
  Cloud,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Image,
  Link2,
  Loader2,
  Plus,
  Presentation,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ACCEPTED_DEVICE_DOCUMENT_INPUT,
  CLOUD_FORMAT_PRESETS,
  formatFileSize,
  generateDocumentId,
  getCloudPreset,
  type AttachedDocument,
  type CloudProviderId,
} from '../lib/documents';
import { createCloudDocument, readDeviceFiles } from '../lib/documentClient';
import type { NoteItem } from '../lib/notes';

interface DocumentLibraryModalProps {
  isOpen: boolean;
  initialTab?: 'device' | 'cloud';
  projectName?: string;
  cloudLibrary: AttachedDocument[];
  notes: NoteItem[];
  attachedDocumentIds: string[];
  onClose: () => void;
  onAttachDocuments: (docs: AttachedDocument[]) => void;
  onSaveToCloudLibrary: (docs: AttachedDocument[]) => void;
  onRemoveFromCloudLibrary: (docId: string) => void;
}

export function renderCategoryIcon(category: AttachedDocument['category'], className = 'h-4 w-4') {
  switch (category) {
    case 'spreadsheet':
      return <FileSpreadsheet className={className} aria-hidden="true" />;
    case 'presentation':
      return <Presentation className={className} aria-hidden="true" />;
    case 'code':
      return <FileCode2 className={className} aria-hidden="true" />;
    case 'image':
      return <Image className={className} aria-hidden="true" />;
    default:
      return <FileText className={className} aria-hidden="true" />;
  }
}

export function DocumentLibraryModal({
  isOpen,
  initialTab = 'device',
  projectName,
  cloudLibrary,
  notes,
  attachedDocumentIds,
  onClose,
  onAttachDocuments,
  onSaveToCloudLibrary,
  onRemoveFromCloudLibrary,
}: DocumentLibraryModalProps) {
  const [activeTab, setActiveTab] = useState<'device' | 'cloud'>(initialTab);
  const [isDragging, setIsDragging] = useState(false);
  const [isReadingDevice, setIsReadingDevice] = useState(false);
  const [saveDeviceToCloud, setSaveDeviceToCloud] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<CloudProviderId>('google_docs');
  const [cloudTitle, setCloudTitle] = useState('');
  const [cloudUrl, setCloudUrl] = useState('');
  const [cloudContent, setCloudContent] = useState('');
  const [saveCloudDocToLibrary, setSaveCloudDocToLibrary] = useState(true);
  const [isImportingCloud, setIsImportingCloud] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const attachedSet = new Set(attachedDocumentIds);
  const currentPreset = getCloudPreset(selectedProvider);

  const processDeviceFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setIsReadingDevice(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsed = await readDeviceFiles(files);
      onAttachDocuments(parsed);
      if (saveDeviceToCloud) {
        onSaveToCloudLibrary(parsed);
      }
      setStatusMessage(
        `Added ${parsed.length} ${parsed.length === 1 ? 'document' : 'documents'} from device.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to read one or more selected files.'
      );
    } finally {
      setIsReadingDevice(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void processDeviceFiles(e.target.files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processDeviceFiles(e.dataTransfer.files);
    }
  };

  const handleCloudSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cloudTitle.trim() && !cloudUrl.trim() && !cloudContent.trim()) {
      setErrorMessage('Enter a document title, cloud link, or content to attach.');
      return;
    }

    setIsImportingCloud(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const { document, warning } = await createCloudDocument({
        name: cloudTitle,
        provider: selectedProvider,
        cloudUrl,
        pastedContent: cloudContent,
        presetMimeType: currentPreset.defaultMimeType,
        presetLabel: currentPreset.label,
      });

      onAttachDocuments([document]);
      if (saveCloudDocToLibrary) {
        onSaveToCloudLibrary([document]);
      }

      setCloudTitle('');
      setCloudUrl('');
      setCloudContent('');
      setStatusMessage(warning ?? `Added "${document.name}" (${document.formatLabel}).`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to import cloud document.'
      );
    } finally {
      setIsImportingCloud(false);
    }
  };

  const handleAttachSavedNote = (note: NoteItem) => {
    const doc: AttachedDocument = {
      id: generateDocumentId(),
      name: `${note.title}.md`,
      mimeType: 'text/markdown',
      extension: 'md',
      sizeBytes: new Blob([note.content]).size,
      source: 'workspace_note',
      cloudProvider: 'saved_note',
      formatLabel: 'Saved Note',
      category: 'text',
      textContent: note.content,
      addedAt: new Date().toISOString(),
    };
    onAttachDocuments([doc]);
    setStatusMessage(`Attached saved note "${note.title}".`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-2 sm:p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Add documents to project"
    >
      <div className="flex max-h-[calc(100%-0.5rem)] sm:max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#1e3a6d] dark:bg-[#08152d]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#4886d2]/40 bg-[#d8eafd] px-5 py-3.5 dark:border-[#1e3a6d] dark:bg-[#091834]">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add Documents{projectName ? ` · ${projectName}` : ''}
            </h2>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              Browse any file from your device or attach from cloud saved formats.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document picker"
            className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#122b57] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-2.5 gap-2 dark:border-[#1e3a6d] dark:bg-[#071126]">
          <button
            type="button"
            onClick={() => {
              setActiveTab('device');
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'device'
                ? 'border-[#2563eb] text-[#1d4ed8] dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Browse from Device</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('cloud');
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'cloud'
                ? 'border-[#2563eb] text-[#1d4ed8] dark:border-sky-400 dark:text-sky-300'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cloud Saved Formats</span>
          </button>
        </div>

        {/* Feedback Banners */}
        {(statusMessage || errorMessage) && (
          <div className="border-b border-slate-100 px-5 py-2 dark:border-[#1e3a6d]">
            {errorMessage && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700 dark:border-rose-500/40 dark:bg-rose-950/45 dark:text-rose-200">
                {errorMessage}
              </p>
            )}
            {statusMessage && !errorMessage && (
              <p className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-800 dark:border-sky-500/40 dark:bg-sky-950/45 dark:text-sky-200">
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{statusMessage}</span>
              </p>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'device' ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                  isDragging
                    ? 'border-[#2563eb] bg-blue-50/70 dark:border-sky-400 dark:bg-[#10264c]'
                    : 'border-slate-300 bg-slate-50/70 hover:border-[#4886d2] dark:border-[#24467d] dark:bg-[#0c1b36] dark:hover:border-sky-400/70'
                }`}
              >
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#d8eafd] text-[#1d5ca8] dark:bg-[#122b57] dark:text-sky-300">
                  {isReadingDevice ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {isReadingDevice
                    ? 'Reading & extracting document content...'
                    : 'Drop documents here or browse your device'}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Supports all document formats: PDF, Word (.doc/.docx), Excel/CSV (.xlsx/.csv),
                  PowerPoint (.pptx), Markdown, TXT, JSON, code files, images, and more.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_DEVICE_DOCUMENT_INPUT}
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isReadingDevice}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Choose Files from Device</span>
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={saveDeviceToCloud}
                  onChange={(e) => setSaveDeviceToCloud(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb] dark:border-[#24467d] dark:bg-[#071126]"
                />
                <span>Also save a copy to my reusable Cloud Formats library</span>
              </label>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Add New Cloud Format Form */}
              <form
                onSubmit={handleCloudSubmit}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#1e3a6d] dark:bg-[#0c1b36]"
              >
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Cloud Format / Provider
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {CLOUD_FORMAT_PRESETS.map((preset) => {
                      const active = preset.id === selectedProvider;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setSelectedProvider(preset.id)}
                          className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'border-[#2563eb] bg-[#eef5fe] text-[#1d4ed8] dark:border-sky-400 dark:bg-[#122b57] dark:text-sky-200'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-[#1e3a6d] dark:bg-[#08152d] dark:text-slate-200 dark:hover:border-[#2c5394]'
                          }`}
                        >
                          <div className="text-xs font-semibold truncate">{preset.label}</div>
                          <div className="text-[10px] text-slate-500 truncate dark:text-slate-400">
                            {preset.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="cloud-doc-title"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Document Title
                    </label>
                    <input
                      id="cloud-doc-title"
                      type="text"
                      value={cloudTitle}
                      onChange={(e) => setCloudTitle(e.target.value)}
                      placeholder={`e.g. Q4 Plan (${currentPreset.shortLabel})`}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="cloud-doc-url"
                      className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Cloud Link (Optional if pasting text)
                    </label>
                    <div className="relative">
                      <Link2
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                      <input
                        id="cloud-doc-url"
                        type="url"
                        value={cloudUrl}
                        onChange={(e) => setCloudUrl(e.target.value)}
                        placeholder={currentPreset.placeholderUrl}
                        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cloud-doc-content"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    Cloud Content / Notes (Optional — auto-fetched for public links)
                  </label>
                  <textarea
                    id="cloud-doc-content"
                    rows={3}
                    value={cloudContent}
                    onChange={(e) => setCloudContent(e.target.value)}
                    placeholder="Paste text, CSV rows, JSON, or summary from your cloud document..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none dark:border-[#24467d] dark:bg-[#071126] dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-sky-400"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={saveCloudDocToLibrary}
                      onChange={(e) => setSaveCloudDocToLibrary(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb] dark:border-[#24467d] dark:bg-[#071126]"
                    />
                    <span>Save to Cloud Formats library</span>
                  </label>

                  <button
                    type="submit"
                    disabled={isImportingCloud}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-50"
                  >
                    {isImportingCloud ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Add Cloud Document</span>
                  </button>
                </div>
              </form>

              {/* Saved Cloud Library */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Cloud className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                  <span>Saved Cloud Formats Library</span>
                  <span className="font-mono text-slate-400 dark:text-slate-500">
                    ({cloudLibrary.length})
                  </span>
                </h3>
                {cloudLibrary.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500 dark:border-[#1e3a6d] dark:text-slate-400">
                    No saved cloud documents yet. Add one above or save a device document to reuse it across projects.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {cloudLibrary.map((doc) => {
                      const alreadyAttached = attachedSet.has(doc.id);
                      return (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-[#1e3a6d] dark:bg-[#0c1b36]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="text-[#1d5ca8] dark:text-sky-400">
                              {renderCategoryIcon(doc.category)}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                                {doc.name}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono">{doc.formatLabel}</span>
                                <span>·</span>
                                <span>{formatFileSize(doc.sizeBytes)}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={alreadyAttached}
                              onClick={() => onAttachDocuments([doc])}
                              className="rounded-md border border-[#4886d2]/50 bg-[#eef5fe] px-2.5 py-1 text-[11px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#d8eafd] disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:border-sky-500/40 dark:bg-[#122b57] dark:text-sky-200 dark:hover:bg-[#17366d] dark:disabled:border-[#1e3a6d] dark:disabled:bg-[#071126] dark:disabled:text-slate-500"
                            >
                              {alreadyAttached ? 'Added' : 'Add'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveFromCloudLibrary(doc.id)}
                              aria-label={`Remove '${doc.name}' from cloud library`}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Saved Workspace Notes */}
              {notes.length > 0 && (
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <StickyNote className="h-3.5 w-3.5 text-[#1d5ca8] dark:text-sky-400" aria-hidden="true" />
                    <span>Saved Workspace Notes</span>
                    <span className="font-mono text-slate-400 dark:text-slate-500">
                      ({notes.length})
                    </span>
                  </h3>
                  <ul className="space-y-1.5">
                    {notes.map((note) => (
                      <li
                        key={note.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-[#1e3a6d] dark:bg-[#0c1b36]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {note.title}
                          </div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {note.content.slice(0, 80)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAttachSavedNote(note)}
                          className="shrink-0 rounded-md border border-[#4886d2]/50 bg-[#eef5fe] px-2.5 py-1 text-[11px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#d8eafd] dark:border-sky-500/40 dark:bg-[#122b57] dark:text-sky-200 dark:hover:bg-[#17366d]"
                        >
                          Add
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-[#1e3a6d] dark:bg-[#071126]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-[#24467d] dark:bg-[#0c1b36] dark:text-slate-100 dark:hover:bg-[#122b57]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
