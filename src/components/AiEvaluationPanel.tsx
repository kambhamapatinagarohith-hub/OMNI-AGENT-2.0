import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  GitBranch,
  Loader2,
  Play,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import type { EnterpriseRole } from '../lib/securityGuard';
import {
  createProposalApi,
  fetchEvaluationSummaryApi,
  reviewProposalApi,
  runRegressionSuiteApi,
  type EvaluationSummaryResponse,
} from '../lib/phase2Client';

interface AiEvaluationPanelProps {
  userRole: EnterpriseRole;
}

const RUBRIC_LABELS: Array<{ key: keyof EvaluationSummaryResponse['averages']; label: string }> = [
  { key: 'accuracyProxy', label: 'Accuracy Proxy' },
  { key: 'contextRelevance', label: 'Context Relevance' },
  { key: 'completeness', label: 'Completeness' },
  { key: 'sourceReliability', label: 'Source Reliability' },
  { key: 'hallucinationSafety', label: 'Hallucination Safety' },
  { key: 'instructionCompliance', label: 'Instruction Compliance' },
  { key: 'responseConsistency', label: 'Consistency' },
  { key: 'latencyScore', label: 'Latency Score' },
];

export function AiEvaluationPanel({ userRole }: AiEvaluationPanelProps) {
  const canRun = userRole === 'admin' || userRole === 'architect';
  const canApprove = userRole === 'admin';

  const [subView, setSubView] = useState<'scores' | 'feedback' | 'regression' | 'proposals' | 'ledger'>('scores');
  const [data, setData] = useState<EvaluationSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningSuite, setRunningSuite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New proposal form
  const [targetArea, setTargetArea] = useState<'prompt' | 'knowledge' | 'routing' | 'security'>('prompt');
  const [title, setTitle] = useState('');
  const [rationale, setRationale] = useState('');
  const [proposedChange, setProposedChange] = useState('');
  const [savingProposal, setSavingProposal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchEvaluationSummaryApi();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI evaluation metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunRegression = async () => {
    setRunningSuite(true);
    setError(null);
    setNotice(null);
    try {
      const run = await runRegressionSuiteApi();
      setNotice(
        `Regression suite completed: ${run.passedCases}/${run.totalCases} passed (${run.passRatePct}%) in ${run.durationMs}ms.`
      );
      setSubView('regression');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Regression suite run failed.');
    } finally {
      setRunningSuite(false);
    }
  };

  const handleCreateProposal = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProposal(true);
    setError(null);
    setNotice(null);
    try {
      await createProposalApi({ targetArea, title, rationale, proposedChange });
      setTitle('');
      setRationale('');
      setProposedChange('');
      setNotice('Improvement proposal staged for Administrator review (production prompts unchanged).');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stage proposal.');
    } finally {
      setSavingProposal(false);
    }
  };

  const handleReviewProposal = async (id: string, status: 'approved' | 'rejected') => {
    setError(null);
    setNotice(null);
    try {
      await reviewProposalApi(id, { status });
      setNotice(
        `Proposal marked ${status}. Production system prompts are never mutated automatically — apply approved changes via controlled release.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not review proposal.');
    }
  };

  const latestRun = data?.regressionRuns[0];

  return (
    <div className="space-y-5">
      {/* Transparent disclaimer */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600">
        <strong className="text-slate-800">Evaluation Governance:</strong> Automated 8-dimension
        scores are deterministic heuristic proxy metrics (grounding citation checks, term overlap,
        structure, safety checks, latency) — not human ground-truth audits. User feedback never
        auto-modifies production prompts or knowledge without explicit Administrator review.
      </div>

      {/* Top KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Overall Quality Proxy
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data && data.averages.count > 0 ? `${data.averages.overall}/100` : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {data?.averages.count ?? 0} response(s) scored
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            User Feedback
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data && data.feedbackSummary.total > 0
              ? `${data.feedbackSummary.positiveRatePct}%`
              : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {data?.feedbackSummary.positive ?? 0} helpful · {data?.feedbackSummary.negative ?? 0}{' '}
            flagged
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Latest Regression
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              latestRun
                ? latestRun.failedCases === 0
                  ? 'text-emerald-700'
                  : 'text-amber-700'
                : 'text-slate-900'
            }`}
          >
            {latestRun ? `${latestRun.passedCases}/${latestRun.totalCases}` : 'Not run'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {latestRun ? `${latestRun.passRatePct}% pass · ${latestRun.durationMs}ms` : '14 deterministic tests'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Active Prompt
          </div>
          <div className="mt-1 truncate font-mono text-xs font-bold text-[#1d4ed8]">
            {data?.activePromptVersion ?? 'omniagent-prompt-v2.2.0'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {(data?.proposals ?? []).filter((p) => p.status === 'pending_review').length} pending
            proposal(s)
          </div>
        </div>
      </div>

      {/* Sub-navigation + Regression Run trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'scores', label: '8-Dimension Rubric' },
              { id: 'regression', label: 'Regression Suite (14)' },
              { id: 'feedback', label: `User Feedback (${data?.feedbackSummary.total ?? 0})` },
              { id: 'proposals', label: `Proposals (${data?.proposals.length ?? 0})` },
              { id: 'ledger', label: 'Prompt Ledger' },
            ] as Array<{ id: typeof subView; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubView(t.id)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                subView === t.id
                  ? 'bg-[#d8eafd] text-[#0f172a]'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canRun && (
            <button
              type="button"
              disabled={runningSuite}
              onClick={() => void handleRunRegression()}
              className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {runningSuite ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Run 14-Case Suite
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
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

      {/* 8-Dimension Rubric */}
      {subView === 'scores' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {RUBRIC_LABELS.map((dim) => {
              const val = data && data.averages.count > 0 ? Number(data.averages[dim.key]) : 0;
              return (
                <div key={dim.key} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-slate-600">{dim.label}</div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {data && data.averages.count > 0 ? val : '—'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">/100</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#2563eb]"
                      style={{ width: `${Math.min(100, Math.max(0, val))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-[0.05em] text-slate-500">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Specialist</th>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2 text-right">RAG Hits</th>
                  <th className="px-3 py-2 text-right">Latency</th>
                  <th className="px-3 py-2 text-right">Overall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.evaluations ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                      Send a chat message to record automated 8-dimension response quality scores.
                    </td>
                  </tr>
                ) : (
                  (data?.evaluations ?? []).map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-500 tabular-nums">
                        {ev.timestamp.slice(11, 19)}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">{ev.specialistName}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{ev.modelId}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {ev.ragChunksUsed}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {(ev.latencyMs / 1000).toFixed(1)}s
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#1d4ed8]">
                        {ev.scores.overall}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Regression Suite */}
      {subView === 'regression' && (
        <div className="space-y-3">
          {!latestRun ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              No regression runs recorded yet. Click <strong>Run 14-Case Suite</strong> to test
              specialist routing, RAG retrieval, prompt-injection blocking, PII masking, and Markdown
              normalization.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-900">
                  Run {latestRun.id} · {latestRun.promptVersion}
                </span>
                <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                  {latestRun.passedCases}/{latestRun.totalCases} passed ({latestRun.passRatePct}%) ·{' '}
                  {latestRun.durationMs}ms · by {latestRun.runBy}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {latestRun.results.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {r.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                      )}
                      <span className="font-medium text-slate-900">{r.name}</span>
                      <span className="font-mono text-[10px] uppercase text-slate-400">
                        · {r.category}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {r.actual}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* User Feedback */}
      {subView === 'feedback' && (
        <div className="space-y-2.5">
          {(data?.feedback ?? []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              No user feedback submitted yet. Use the Thumbs Up / Thumbs Down icons on any assistant
              message in the chat view.
            </div>
          ) : (
            (data?.feedback ?? []).map((fb) => (
              <div key={fb.id} className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 font-semibold">
                    {fb.rating === 'positive' ? (
                      <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <ThumbsDown className="h-3.5 w-3.5 text-amber-600" />
                    )}
                    <span className={fb.rating === 'positive' ? 'text-emerald-700' : 'text-amber-700'}>
                      {fb.rating === 'positive' ? 'Helpful' : 'Needs improvement'}
                    </span>
                    {fb.category && (
                      <span className="font-normal text-slate-500">· {fb.category}</span>
                    )}
                    {fb.specialistName && (
                      <span className="font-normal text-slate-500">· {fb.specialistName}</span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {fb.createdAt.slice(0, 16).replace('T', ' ')} · {fb.actor}
                  </span>
                </div>
                {fb.comment && <p className="text-slate-800">{fb.comment}</p>}
                {fb.promptSnippet && (
                  <p className="truncate text-[11px] text-slate-500">
                    Prompt: “{fb.promptSnippet}”
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Staged Improvement Proposals (Human-in-the-loop) */}
      {subView === 'proposals' && (
        <div className="space-y-4">
          {canRun && (
            <form
              onSubmit={(e) => void handleCreateProposal(e)}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
            >
              <h4 className="text-xs font-bold text-slate-900">
                Stage Improvement Proposal (Requires Admin Approval)
              </h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Proposal title *"
                  required
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs sm:col-span-2 focus:border-[#2563eb] focus:outline-none"
                />
                <select
                  value={targetArea}
                  onChange={(e) => setTargetArea(e.target.value as typeof targetArea)}
                  aria-label="Target area"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#2563eb] focus:outline-none"
                >
                  <option value="prompt">System Prompt</option>
                  <option value="knowledge">Knowledge Base</option>
                  <option value="routing">Agent Routing</option>
                  <option value="security">Security Policy</option>
                </select>
              </div>
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Evidence / rationale (e.g. feedback trends, regression test gap)"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#2563eb] focus:outline-none"
              />
              <textarea
                value={proposedChange}
                onChange={(e) => setProposedChange(e.target.value)}
                rows={3}
                placeholder="Describe exact proposed change *"
                required
                className="w-full rounded-lg border border-slate-200 p-2.5 text-xs focus:border-[#2563eb] focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingProposal}
                  className="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {savingProposal ? 'Staging…' : 'Stage for Review'}
                </button>
              </div>
            </form>
          )}

          {(data?.proposals ?? []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No improvement proposals staged yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {(data?.proposals ?? []).map((prp) => (
                <div key={prp.id} className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{prp.title}</span>{' '}
                      <span className="font-mono text-[10px] uppercase text-slate-400">
                        · {prp.targetArea}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[10px] font-bold uppercase ${
                        prp.status === 'approved'
                          ? 'text-emerald-700'
                          : prp.status === 'rejected'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {prp.status.replace('_', ' ')}
                    </span>
                  </div>
                  {prp.rationale && <p className="text-slate-600">{prp.rationale}</p>}
                  <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-slate-800 whitespace-pre-wrap">
                    {prp.proposedChange}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                    <span>
                      Proposed by {prp.createdBy} · {prp.createdAt.slice(0, 10)}
                      {prp.reviewedBy ? ` · Reviewed by ${prp.reviewedBy}` : ''}
                    </span>
                    {canApprove && prp.status === 'pending_review' && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleReviewProposal(prp.id, 'approved')}
                          className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewProposal(prp.id, 'rejected')}
                          className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prompt Version Ledger */}
      {subView === 'ledger' && (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {(data?.promptLedger ?? []).map((pv) => (
            <div key={pv.version} className="p-3.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900">
                  <GitBranch className="h-3.5 w-3.5 text-[#2563eb]" />
                  {pv.version}
                </div>
                <span
                  className={`font-mono text-[10px] font-bold uppercase ${
                    pv.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                >
                  {pv.status} · {pv.releasedAt}
                </span>
              </div>
              <p className="text-slate-700">{pv.summary}</p>
              {pv.rollbackTarget && (
                <div className="font-mono text-[10px] text-slate-400">
                  Rollback target: {pv.rollbackTarget}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
