import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  History,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  KnowledgeDocStatus,
  KnowledgeMetadata,
  KnowledgePlatform,
  RagQueryResult,
} from '../lib/ragEngine';
import type { EnterpriseRole } from '../lib/securityGuard';
import {
  createKnowledgeDocApi,
  deleteKnowledgeDocApi,
  fetchKnowledgeInventory,
  searchKnowledgeRagApi,
  updateKnowledgeDocApi,
  type KnowledgeDocListItem,
  type KnowledgeInventoryResponse,
} from '../lib/phase2Client';

interface KnowledgeRagPanelProps {
  userRole: EnterpriseRole;
}

const PLATFORM_OPTIONS: Array<{ value: KnowledgePlatform | 'all'; label: string }> = [
  { value: 'all', label: 'All Platforms' },
  { value: 'workday', label: 'Workday' },
  { value: 'sap', label: 'SAP' },
  { value: 'oracle', label: 'Oracle Fusion' },
  { value: 'dynamics365', label: 'Dynamics 365' },
  { value: 'salesforce', label: 'Salesforce' },
  { value: 'servicenow', label: 'ServiceNow' },
  { value: 'other_erp', label: 'Other ERP' },
  { value: 'integration', label: 'Enterprise Integration' },
  { value: 'ai_automation', label: 'AI & Automation' },
  { value: 'general', label: 'General' },
];

const STATUS_STYLE: Record<KnowledgeDocStatus, string> = {
  active: 'text-emerald-700',
  outdated: 'text-amber-700',
  draft: 'text-slate-600',
  archived: 'text-slate-400',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function KnowledgeRagPanel({ userRole }: KnowledgeRagPanelProps) {
  const canWrite = userRole === 'admin' || userRole === 'architect';
  const canDelete = userRole === 'admin';
  const canConfidential = userRole === 'admin' || userRole === 'architect';

  const [subView, setSubView] = useState<'inventory' | 'search' | 'issues' | 'ingest'>('inventory');
  const [data, setData] = useState<KnowledgeInventoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inventory filters
  const [filterPlatform, setFilterPlatform] = useState<KnowledgePlatform | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<KnowledgeDocStatus | 'all'>('all');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [versioningDoc, setVersioningDoc] = useState<KnowledgeDocListItem | null>(null);
  const [versionLabel, setVersionLabel] = useState('');
  const [versionChangeNote, setVersionChangeNote] = useState('');
  const [versionContent, setVersionContent] = useState('');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  // Ingest form
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<KnowledgePlatform>('workday');
  const [mod, setMod] = useState('Integrations');
  const [version, setVersion] = useState('2025R2');
  const [businessProcess, setBusinessProcess] = useState('Hire to Retire');
  const [owner, setOwner] = useState('');
  const [classification, setClassification] =
    useState<KnowledgeMetadata['classification']>('internal');
  const [reviewByDate, setReviewByDate] = useState('');
  const [content, setContent] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedMime, setUploadedMime] = useState('');
  const [uploadedBase64, setUploadedBase64] = useState('');
  const [changeNote, setChangeNote] = useState('Initial verified ingestion');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Hybrid RAG search tester
  const [ragQuery, setRagQuery] = useState('Workday Studio OAuth 2.0 integration failure retry');
  const [ragPlatform, setRagPlatform] = useState<KnowledgePlatform | 'all'>('all');
  const [ragModule, setRagModule] = useState('');
  const [ragVersion, setRagVersion] = useState('');
  const [ragIncludeOutdated, setRagIncludeOutdated] = useState(false);
  const [ragResult, setRagResult] = useState<RagQueryResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const inv = await fetchKnowledgeInventory();
      setData(inv);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load knowledge base.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      setUploadedFileName(file.name);
      setUploadedMime(file.type || 'application/octet-stream');
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      if (['txt', 'md', 'csv', 'json', 'xml', 'log', 'yaml', 'yml'].includes(ext)) {
        const text = await file.text();
        setContent(text.slice(0, 200_000));
        setUploadedBase64('');
      } else {
        const b64 = await readFileAsBase64(file);
        setUploadedBase64(b64);
        setContent('');
      }
    } catch {
      setError('Could not read the selected file.');
    }
  };

  const handleIngest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const created = await createKnowledgeDocApi({
        title: title.trim() || uploadedFileName || 'Enterprise Document',
        fileName: uploadedFileName || undefined,
        mimeType: uploadedMime || undefined,
        content: content.trim() || undefined,
        base64Data: uploadedBase64 || undefined,
        changeNote: changeNote.trim() || undefined,
        metadata: {
          platform,
          module: mod.trim() || 'General',
          version: version.trim() || 'v1.0',
          businessProcess: businessProcess.trim() || 'General Operations',
          owner: owner.trim() || undefined,
          classification,
          reviewByDate: reviewByDate.trim() || undefined,
        },
      });
      setNotice(
        `Ingested "${created.title}" (${created.chunks.length} indexed chunks). RAG cache refreshed.`
      );
      setTitle('');
      setContent('');
      setUploadedFileName('');
      setUploadedBase64('');
      setSubView('inventory');
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ingest document.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (doc: KnowledgeDocListItem, nextStatus: KnowledgeDocStatus) => {
    setBusyDocId(doc.id);
    setError(null);
    setNotice(null);
    try {
      await updateKnowledgeDocApi(doc.id, {
        status: nextStatus,
        changeNote: `Status changed to ${nextStatus}`,
      });
      setNotice(`Updated "${doc.title}" status to ${nextStatus}.`);
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handlePublishVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!versioningDoc) return;
    setBusyDocId(versioningDoc.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateKnowledgeDocApi(versioningDoc.id, {
        content: versionContent,
        status: 'active',
        metadata: { version: versionLabel.trim() || versioningDoc.metadata.version },
        changeNote: versionChangeNote.trim() || 'Published new document version',
      });
      setNotice(
        `Published rev ${updated.currentVersion} (${updated.metadata.version}) for "${updated.title}".`
      );
      setVersioningDoc(null);
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish new version.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (doc: KnowledgeDocListItem) => {
    setBusyDocId(doc.id);
    setError(null);
    setNotice(null);
    try {
      await deleteKnowledgeDocApi(doc.id);
      setNotice(`Removed "${doc.title}" from the knowledge repository.`);
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove document.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleRunRagSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ragQuery.trim()) return;
    setIsSearching(true);
    setError(null);
    try {
      const res = await searchKnowledgeRagApi({
        query: ragQuery.trim(),
        filters: {
          platform: ragPlatform,
          module: ragModule.trim() || undefined,
          version: ragVersion.trim() || undefined,
          includeOutdated: ragIncludeOutdated,
          limit: 6,
          minScore: 0.08,
        },
      });
      setRagResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid RAG search failed.');
    } finally {
      setIsSearching(false);
    }
  };

  const filteredDocs = (data?.documents ?? []).filter((d) => {
    if (filterPlatform !== 'all' && d.metadata.platform !== filterPlatform) return false;
    if (filterStatus !== 'all' && d.status !== filterStatus) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Documents
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data?.stats.totalDocs ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {data?.stats.activeDocs ?? 0} active · {data?.stats.outdatedDocs ?? 0} outdated
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Indexed Chunks
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data?.stats.totalChunks ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Structure-aware · hybrid vectors
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Quality Findings
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              (data?.stats.issueCount ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {data?.stats.issueCount ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Outdated, conflicts & incomplete
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Retrieval Mode
          </div>
          <div className="mt-1 text-sm font-bold text-[#1d4ed8]">Hybrid BM25 + Vector</div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            Role-scoped · LRU TTL cached
          </div>
        </div>
      </div>

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'inventory', label: `Repository (${data?.stats.totalDocs ?? 0})` },
              { id: 'search', label: 'Hybrid RAG Search' },
              { id: 'issues', label: `Quality Checks (${data?.stats.issueCount ?? 0})` },
              ...(canWrite ? [{ id: 'ingest', label: 'Upload / Add Document' }] : []),
            ] as Array<{ id: typeof subView; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                subView === item.id
                  ? 'bg-[#d8eafd] text-[#0f172a]'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadInventory()}
          disabled={loading}
          className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Repository Inventory */}
      {subView === 'inventory' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterPlatform}
              onChange={(e) => setFilterPlatform(e.target.value as KnowledgePlatform | 'all')}
              aria-label="Filter by platform"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
            >
              {PLATFORM_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as KnowledgeDocStatus | 'all')}
              aria-label="Filter by status"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="outdated">Outdated</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
            {!canWrite && (
              <span className="text-[11px] text-slate-500">
                Read-only view ({userRole}). Architects & Administrators can add or version documents.
              </span>
            )}
          </div>

          {versioningDoc && (
            <form
              onSubmit={(e) => void handlePublishVersion(e)}
              className="rounded-xl border border-[#2563eb]/40 bg-[#eef5fe]/60 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900">
                  Publish New Version — {versioningDoc.title} (currently rev {versioningDoc.currentVersion})
                </h4>
                <button
                  type="button"
                  onClick={() => setVersioningDoc(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="Version label (e.g. 2026R1)"
                  required
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
                <input
                  type="text"
                  value={versionChangeNote}
                  onChange={(e) => setVersionChangeNote(e.target.value)}
                  placeholder="Change note (what changed?)"
                  required
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
              <textarea
                value={versionContent}
                onChange={(e) => setVersionContent(e.target.value)}
                rows={6}
                required
                className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={busyDocId === versioningDoc.id}
                  className="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {busyDocId === versioningDoc.id ? 'Publishing…' : 'Publish Revision'}
                </button>
              </div>
            </form>
          )}

          {loading && !data ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
              Loading enterprise knowledge repository…
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              No knowledge documents match the selected filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {filteredDocs.map((doc) => {
                const isExpanded = expandedDocId === doc.id;
                return (
                  <div key={doc.id} className="p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                          <span className="text-sm font-semibold text-slate-900">{doc.title}</span>
                          <span className={`text-[11px] font-semibold uppercase tracking-[0.04em] ${STATUS_STYLE[doc.status]}`}>
                            {doc.status}
                          </span>
                          {doc.isIncomplete && (
                            <span className="text-[11px] font-medium text-amber-700">
                              · Incomplete draft
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          <span>{doc.metadata.platform.toUpperCase()}</span>
                          <span>·</span>
                          <span className="font-sans">{doc.metadata.module}</span>
                          <span>·</span>
                          <span>{doc.metadata.version} (rev {doc.currentVersion})</span>
                          <span>·</span>
                          <span>{doc.format}</span>
                          <span>·</span>
                          <span>{doc.chunks.length} chunks</span>
                          <span>·</span>
                          <span className="font-sans">{doc.metadata.classification}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedDocId(isExpanded ? null : doc.id)}
                          className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-3 w-3" /> Hide
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" /> Chunks & Versions
                            </>
                          )}
                        </button>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setVersioningDoc(doc);
                                setVersionLabel(doc.metadata.version);
                                setVersionChangeNote('');
                                setVersionContent(doc.content);
                              }}
                              className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-[#eef5fe]"
                              title="Publish new version"
                            >
                              <History className="h-3 w-3" /> New Rev
                            </button>
                            <button
                              type="button"
                              disabled={busyDocId === doc.id}
                              onClick={() =>
                                void handleStatusChange(
                                  doc,
                                  doc.status === 'outdated' ? 'active' : 'outdated'
                                )
                              }
                              className="inline-flex whitespace-nowrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                              title={doc.status === 'outdated' ? 'Restore active' : 'Mark outdated'}
                            >
                              <Archive className="h-3 w-3" />
                              {doc.status === 'outdated' ? 'Restore' : 'Outdate'}
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={busyDocId === doc.id}
                            onClick={() => void handleDelete(doc)}
                            aria-label={`Delete ${doc.title}`}
                            className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 lg:grid-cols-3">
                        <div className="lg:col-span-2 space-y-2">
                          <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500">
                            Indexed Chunks ({doc.chunks.length})
                          </div>
                          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                            {doc.chunks.map((c) => (
                              <div
                                key={c.id}
                                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
                                  <span className="font-semibold text-[#1d4ed8]">
                                    [{c.referenceCode}] {c.heading}
                                  </span>
                                  <span className="tabular-nums">{c.wordCount} words</span>
                                </div>
                                <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-700">
                                  {c.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500">
                            Version History ({doc.versions.length})
                          </div>
                          <ul className="space-y-1.5 text-[11px]">
                            {doc.versions.map((v) => (
                              <li
                                key={v.versionNumber}
                                className="rounded-lg border border-slate-200/80 bg-white p-2"
                              >
                                <div className="flex items-center justify-between font-mono text-[10px] text-slate-700">
                                  <span className="font-semibold">
                                    rev {v.versionNumber} · {v.versionLabel}
                                  </span>
                                  <span className="text-slate-400 tabular-nums">
                                    {v.chunkCount} ch
                                  </span>
                                </div>
                                <p className="mt-0.5 text-slate-600">{v.changeNote}</p>
                                <div className="mt-0.5 text-[10px] text-slate-400">
                                  {v.updatedBy} · {v.updatedAt.slice(0, 10)}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Hybrid RAG Search Tester */}
      {subView === 'search' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleRunRagSearch(e)}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={ragQuery}
                onChange={(e) => setRagQuery(e.target.value)}
                placeholder="Query enterprise knowledge base (semantic + BM25 keyword)…"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSearching || !ragQuery.trim()}
                className="inline-flex whitespace-nowrap shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {isSearching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Search Knowledge
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select
                value={ragPlatform}
                onChange={(e) => setRagPlatform(e.target.value as KnowledgePlatform | 'all')}
                aria-label="RAG platform filter"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
              >
                {PLATFORM_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={ragModule}
                onChange={(e) => setRagModule(e.target.value)}
                placeholder="Module filter (optional)"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
              />
              <input
                type="text"
                value={ragVersion}
                onChange={(e) => setRagVersion(e.target.value)}
                placeholder="Version (e.g. 2025R2)"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
              />
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ragIncludeOutdated}
                  onChange={(e) => setRagIncludeOutdated(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563eb]"
                />
                Include outdated
              </label>
            </div>
          </form>

          {ragResult && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums">
                <span>
                  {ragResult.results.length} matched chunk(s) · scanned{' '}
                  {ragResult.totalDocumentsScanned} docs / {ragResult.totalChunksScanned} chunks
                </span>
                <span>
                  {ragResult.durationMs}ms · {ragResult.cacheHit ? 'LRU Cache HIT' : 'Live Index'}
                </span>
              </div>

              {ragResult.outdatedWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  {ragResult.outdatedWarnings.join(' ')}
                </div>
              )}

              {ragResult.missingCoverageNotice && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                  {ragResult.missingCoverageNotice}
                </div>
              )}

              <div className="space-y-2.5">
                {ragResult.results.map((hit) => (
                  <div
                    key={hit.chunkId}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900">
                        <span className="font-mono text-[#1d4ed8]">[{hit.referenceCode}]</span>{' '}
                        {hit.documentTitle}{' '}
                        <span className="font-normal text-slate-500">· {hit.heading}</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                        Combined <strong className="text-slate-900">{Math.round(hit.combinedScore * 100)}%</strong> ·
                        KW {Math.round(hit.keywordScore * 100)}% ·
                        Vec {Math.round(hit.semanticScore * 100)}%
                      </div>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {hit.platform.toUpperCase()} · {hit.module} · {hit.versionLabel} ·{' '}
                      <span className={STATUS_STYLE[hit.status]}>{hit.status}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                      {hit.excerpt}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quality Findings (Outdated, Conflicts, Incomplete, Duplicates) */}
      {subView === 'issues' && (
        <div className="space-y-2.5">
          {(data?.qualityIssues ?? []).length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center text-xs text-emerald-800">
              No outdated, conflicting, incomplete, or duplicate documents detected.
            </div>
          ) : (
            (data?.qualityIssues ?? []).map((issue) => (
              <div
                key={issue.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <AlertTriangle
                      className={`h-3.5 w-3.5 shrink-0 ${
                        issue.severity === 'high' ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    />
                    <span>{issue.title}</span>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase ${
                      issue.severity === 'high' ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  >
                    {issue.type} · {issue.severity}
                  </span>
                </div>
                <p className="text-xs text-slate-700">{issue.detail}</p>
                <p className="text-[11px] text-slate-500">
                  <strong>Recommended:</strong> {issue.recommendedAction}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {/* Upload / Ingest New Knowledge Document */}
      {subView === 'ingest' && canWrite && (
        <form
          onSubmit={(e) => void handleIngest(e)}
          className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <FilePlus2 className="h-4 w-4 text-[#2563eb]" />
              Ingest Enterprise Document (PDF, DOCX, XLSX, CSV, PPTX, TXT, MD, JSON)
            </h4>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#eef5fe] hover:text-[#1d4ed8]">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadedFileName || 'Choose File'}</span>
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.csv,.pptx,.txt,.md,.json,.xml,.log"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document title *"
              required
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none sm:col-span-2"
            />
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as KnowledgePlatform)}
              aria-label="Platform"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            >
              {PLATFORM_OPTIONS.filter((p) => p.value !== 'all').map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={mod}
              onChange={(e) => setMod(e.target.value)}
              placeholder="Module (e.g. Core HCM, FICO)"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="Release / Version (e.g. 2025R2)"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
            <input
              type="text"
              value={businessProcess}
              onChange={(e) => setBusinessProcess(e.target.value)}
              placeholder="Business Process (e.g. Hire to Retire)"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
            <input
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Owner / Team"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
            <select
              value={classification}
              onChange={(e) =>
                setClassification(e.target.value as KnowledgeMetadata['classification'])
              }
              aria-label="Classification"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            >
              <option value="public">Public</option>
              <option value="internal">Internal</option>
              {canConfidential && <option value="confidential">Confidential</option>}
              {userRole === 'admin' && <option value="restricted">Restricted</option>}
            </select>
            <input
              type="date"
              value={reviewByDate}
              onChange={(e) => setReviewByDate(e.target.value)}
              aria-label="Review by date"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          {uploadedBase64 ? (
            <div className="rounded-lg border border-[#2563eb]/30 bg-[#eef5fe] px-3 py-2 text-xs text-slate-700">
              Binary file ready for server extraction: <strong>{uploadedFileName}</strong>.
              <button
                type="button"
                onClick={() => {
                  setUploadedBase64('');
                  setUploadedFileName('');
                }}
                className="ml-2 text-[#1d4ed8] underline"
              >
                Clear file
              </button>
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={7}
              placeholder="Paste structured Markdown, SOP, runbook, or policy text (supports headings #, ##, numbered sections)…"
              required={!uploadedBase64}
              className="w-full rounded-lg border border-slate-200 p-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={changeNote}
              onChange={(e) => setChangeNote(e.target.value)}
              placeholder="Change note"
              className="min-w-[200px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSubmitting}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#2563eb] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {isSubmitting ? 'Chunking & Indexing…' : 'Ingest & Index Document'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
