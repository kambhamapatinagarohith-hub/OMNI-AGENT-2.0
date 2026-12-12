import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pause,
  Play,
  Presentation,
  Send,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  getAgentProfile,
  resolveTaskVerificationOutcome,
  type AutonomousTask,
  type GeneratedOutputArtifact,
  type StepStatus,
} from '../lib/autonomous';
import { resolveUnifiedAgentHeaderStatus } from '../lib/conversationExperience';
import { formatFileSize } from '../lib/documents';
import { estimateReadTime } from '../lib/readTime';
import { classifyErrorHeading, STATUS_TONE_STYLES } from '../lib/statusTone';
import { MarkdownRenderer } from './MarkdownRenderer';
import { UnifiedStatusBadge } from './UnifiedStatusBadge';

interface AutonomousTaskCardProps {
  task: AutonomousTask;
  savedCloudArtifactIds?: Set<string>;
  onApproveStep: (taskId: string, stepId: string, decision: 'approved' | 'rejected') => void;
  onPauseTask?: (taskId: string) => void;
  onResumeTask: (taskId: string) => void;
  onContinueTask?: (taskId: string, followUpObjective: string) => Promise<void> | void;
  onSaveOutputToCloud: (artifact: GeneratedOutputArtifact) => void;
  onDownloadOutput?: (artifact: GeneratedOutputArtifact) => void;
  onOpenDashboard: () => void;
}



function renderStepStatusIcon(status: StepStatus) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />;
    case 'running':
      return <Loader2 className="h-4 w-4 animate-spin text-[#1d4ed8] shrink-0" aria-hidden="true" />;
    case 'awaiting_approval':
      return <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />;
    case 'failed':
    case 'rejected':
      return <XCircle className="h-4 w-4 text-red-700 shrink-0" aria-hidden="true" />;
    default:
      return (
        <span
          className="inline-block h-3.5 w-3.5 rounded-full border border-slate-300 bg-white shrink-0"
          aria-hidden="true"
        />
      );
  }
}

function renderArtifactIcon(format: GeneratedOutputArtifact['format']) {
  switch (format) {
    case 'xlsx':
      return <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />;
    case 'pptx':
      return <Presentation className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />;
    default:
      return <FileText className="h-4 w-4 text-[#1d4ed8] shrink-0" aria-hidden="true" />;
  }
}

export function AutonomousTaskCard({
  task,
  savedCloudArtifactIds,
  onApproveStep,
  onPauseTask,
  onResumeTask,
  onContinueTask,
  onSaveOutputToCloud,
  onDownloadOutput,
  onOpenDashboard,
}: AutonomousTaskCardProps) {
  const completedCount = task.steps.filter((s) => s.status === 'completed').length;
  const awaitingSteps = task.steps.filter((s) => s.status === 'awaiting_approval');
  const verificationOutcome = resolveTaskVerificationOutcome(task);
  const [showCheckDetails, setShowCheckDetails] = useState(false);
  const [followUpText, setFollowUpText] = useState('');
  const [isContinuing, setIsContinuing] = useState(false);
  const summaryReadTime = task.finalSummary ? estimateReadTime(task.finalSummary) : null;
  const headerStatus = resolveUnifiedAgentHeaderStatus({
    surface: 'automation',
    taskStatus: task.status,
    readTimeLabel: summaryReadTime?.label || null,
    readyAtIso: task.completedAt ?? task.pausedAt ?? task.updatedAt ?? task.createdAt,
  });

  const canPause =
    Boolean(onPauseTask) &&
    (task.status === 'running' || task.status === 'planning' || task.status === 'pending');
  const canResume =
    task.status === 'paused' || task.status === 'failed' || task.status === 'cancelled';
  const canContinue =
    Boolean(onContinueTask) &&
    (task.status === 'completed' ||
      task.status === 'paused' ||
      task.status === 'failed' ||
      task.status === 'cancelled');

  const handleContinueSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = followUpText.trim();
    if (!trimmed || !onContinueTask || isContinuing) return;
    setIsContinuing(true);
    try {
      await onContinueTask(task.id, trimmed);
      setFollowUpText('');
    } finally {
      setIsContinuing(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#dce3f2] bg-[#fbfcff] p-4 dark:border-[#213362] dark:bg-[#0c1632]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5ebf7] pb-3 dark:border-[#1d2d57]">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <UnifiedStatusBadge status={headerStatus} />
          {task.steps.length > 0 && task.status !== 'completed' && (
            <span className="font-mono text-[11px] text-[#52607a] tabular-nums dark:text-slate-400">
              {completedCount}/{task.steps.length} steps
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canPause && (
            <button
              type="button"
              data-testid="task-pause-btn"
              onClick={() => onPauseTask?.(task.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-950/80"
            >
              <Pause className="h-3 w-3" aria-hidden="true" />
              <span>Pause</span>
            </button>
          )}
          {canResume && (
            <button
              type="button"
              data-testid="task-resume-btn"
              onClick={() => onResumeTask(task.id)}
              className="omni-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              <span>Resume</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenDashboard}
            className="rounded-lg border border-[#d4ddf2] bg-[#f4f6fc] px-2.5 py-1 text-xs font-medium text-[#2b364f] transition-colors hover:border-[#6366f1]/55 hover:bg-white hover:text-[#141b3a] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:border-[#24396b] dark:bg-[#101e42] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#172a59] dark:hover:text-white"
          >
            Open Dashboard
          </button>
        </div>
      </div>

      {task.missingResources.length > 0 && (
        <div className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs ${STATUS_TONE_STYLES.warning.card}`}>
          <div className={`flex items-center gap-2 font-semibold ${STATUS_TONE_STYLES.warning.heading}`}>
            <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.warning.iconTile}`}>
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span>Knowledge &amp; Resource Check</span>
          </div>
          <p className={`mt-1 pl-8 ${STATUS_TONE_STYLES.warning.body}`}>
            {task.missingResources.join(' ')}
          </p>
        </div>
      )}

      {task.steps.length > 0 && (
        <ol className="mt-3 divide-y divide-[#e5ebf7] rounded-xl border border-[#dce3f2] bg-[#f4f6fc]/65 dark:divide-[#1d2d57] dark:border-[#213362] dark:bg-[#081128]">
          {task.steps.map((step) => {
            const agent = getAgentProfile(step.agentId);
            return (
              <li key={step.id} className="px-3 py-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <div className="mt-0.5">{renderStepStatusIcon(step.status)}</div>
                    <div className="min-w-0">
                      <div className="font-medium text-[#141b3a] dark:text-slate-100">{step.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#52607a] dark:text-slate-400">
                        <span>{agent.name}</span>
                        {step.attempts > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              attempt {step.attempts}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#52607a] capitalize dark:text-slate-400">
                    {step.status.replace('_', ' ')}
                  </span>
                </div>

                {step.error && (
                  <p className="mt-1 pl-6 text-[11px] text-[#be123c] dark:text-rose-300">{step.error}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {awaitingSteps.map((step) => (
        <div
          key={`approval_${step.id}`}
          role="region"
          aria-label={`Human approval required for ${step.title}`}
          className={`mt-3 rounded-xl border p-3.5 text-xs ${STATUS_TONE_STYLES.warning.card}`}
        >
          <div className={`flex items-center gap-2 font-semibold ${STATUS_TONE_STYLES.warning.heading}`}>
            <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${STATUS_TONE_STYLES.warning.iconTile}`}>
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Human Approval Required: {step.title}</span>
          </div>
          <p className={`mt-1.5 ${STATUS_TONE_STYLES.warning.body}`}>
            {step.approvalReason ||
              'This workflow step performs a sensitive action and cannot run without explicit authorization.'}
          </p>
          <div className={`mt-2 rounded-lg bg-white/60 px-2.5 py-1.5 font-mono text-[11px] dark:bg-black/25 ${STATUS_TONE_STYLES.warning.body}`}>
            Tool: {step.toolName} · Params: {JSON.stringify(step.toolArgs)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onApproveStep(task.id, step.id, 'approved')}
              className="omni-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold active:scale-[0.98] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
            >
              Approve &amp; Execute
            </button>
            <button
              type="button"
              onClick={() => onApproveStep(task.id, step.id, 'rejected')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 ${STATUS_TONE_STYLES.warning.secondaryButton}`}
            >
              Reject Action
            </button>
          </div>
        </div>
      ))}

      {task.outputs.length > 0 && (
        <div className="mt-3">
          <h4 className="mb-1.5 text-xs font-semibold text-[#141b3a] dark:text-slate-100">
            Generated Deliverables ({task.outputs.length})
          </h4>
          <div className="divide-y divide-[#e5ebf7] rounded-xl border border-[#dce3f2] bg-white dark:divide-[#1d2d57] dark:border-[#213362] dark:bg-[#09132c]">
            {task.outputs.map((artifact) => (
              <div
                key={artifact.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {renderArtifactIcon(artifact.format)}
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#141b3a] dark:text-slate-100">
                      {artifact.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#52607a] font-mono tabular-nums dark:text-slate-400">
                      <span>{artifact.format.toUpperCase()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatFileSize(artifact.sizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          artifact.verified
                            ? 'text-[#047857] dark:text-emerald-400'
                            : 'text-[#be123c] dark:text-rose-400'
                        }
                      >
                        {artifact.verified ? 'Verified' : 'Unverified'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSaveOutputToCloud(artifact)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] ${
                      artifact.savedToCloud || savedCloudArtifactIds?.has(artifact.id)
                        ? 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857] dark:border-emerald-500/35 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-[#d4ddf2] bg-[#f4f6fc] text-[#2b364f] hover:border-[#6366f1]/55 hover:bg-[#eef2ff] hover:text-[#1e295b] dark:border-[#24396b] dark:bg-[#101e42] dark:text-slate-200 dark:hover:border-indigo-400/60 dark:hover:bg-[#172a59]'
                    }`}
                  >
                    <CloudUpload className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {artifact.savedToCloud || savedCloudArtifactIds?.has(artifact.id)
                        ? 'Saved to Cloud'
                        : 'Save to Cloud'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onDownloadOutput) {
                        onDownloadOutput(artifact);
                      } else {
                        const a = document.createElement('a');
                        a.href = artifact.downloadUrl;
                        a.download = artifact.fileName;
                        a.click();
                      }
                    }}
                    className="omni-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold active:scale-[0.98] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5]"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>Download</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {verificationOutcome && (() => {
        const isPassed = verificationOutcome.status === 'passed';
        const hasChecks = verificationOutcome.checks.length > 0;
        const primaryLabel = isPassed
          ? 'All checks passed'
          : verificationOutcome.failedCount > 0
            ? `${verificationOutcome.failedCount} ${
                verificationOutcome.failedCount === 1 ? 'check' : 'checks'
              } failed`
            : 'Checks failed';

        return (
          <div
            data-testid="automation-verification-status"
            data-status={verificationOutcome.status}
            role={isPassed ? 'status' : 'alert'}
            aria-label={
              verificationOutcome.summary
                ? `${primaryLabel}. ${verificationOutcome.summary}`
                : primaryLabel
            }
            className="mt-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
              <div className="flex min-w-0 items-center gap-2">
                {isPassed ? (
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-2xs ring-[3px] ring-emerald-500/15"
                    aria-hidden="true"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                ) : (
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-white shadow-2xs ring-[3px] ring-red-500/15"
                    aria-hidden="true"
                  >
                    <X className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
                <span
                  className={`text-xs font-semibold tracking-[-0.01em] ${
                    isPassed
                      ? 'text-[#047857] dark:text-emerald-300'
                      : 'text-[#be123c] dark:text-rose-300'
                  }`}
                >
                  {primaryLabel}
                </span>
                {verificationOutcome.totalCount > 0 && isPassed && (
                  <span className="font-mono text-[11px] text-[#64738e] tabular-nums dark:text-slate-400">
                    {verificationOutcome.passedCount}/{verificationOutcome.totalCount}
                  </span>
                )}
                {!isPassed && verificationOutcome.totalCount > 0 && (
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    {verificationOutcome.passedCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[#047857] dark:text-emerald-300">
                        <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                        {verificationOutcome.passedCount}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-0.5 text-[#be123c] dark:text-rose-300">
                      <X className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                      {verificationOutcome.failedCount}
                    </span>
                  </span>
                )}
              </div>

              {hasChecks && (
                <button
                  type="button"
                  onClick={() => setShowCheckDetails((prev) => !prev)}
                  aria-expanded={showCheckDetails}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#52607a] transition-colors hover:bg-[#eef2ff] hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4f46e5] dark:text-slate-400 dark:hover:bg-[#16254f] dark:hover:text-slate-100"
                >
                  <span>{showCheckDetails ? 'Hide' : 'Checks'}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform duration-150 ${
                      showCheckDetails ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>

            {hasChecks && showCheckDetails && (
              <ul className="mt-2 space-y-1.5 border-t border-[#e5ebf7] pt-2 text-[11.5px] dark:border-[#1d2d57]">
                {verificationOutcome.checks.map((check) => (
                  <li key={check.id} className="flex items-start gap-2">
                    {check.passed ? (
                      <span
                        className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-[#047857] dark:text-emerald-300"
                        aria-hidden="true"
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    ) : (
                      <span
                        className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-[#be123c] dark:text-rose-300"
                        aria-hidden="true"
                      >
                        <X className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                    <div className="min-w-0 leading-snug">
                      <span
                        className={`font-medium ${
                          check.passed
                            ? 'text-[#141b3a] dark:text-slate-100'
                            : 'text-[#be123c] dark:text-rose-300'
                        }`}
                      >
                        {check.label}
                      </span>
                      {check.detail && (
                        <span className="ml-1.5 text-[#52607a] dark:text-slate-400">{check.detail}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })()}

      {task.finalSummary && (
        <div className="mt-3 border-t border-[#e5ebf7] pt-3 dark:border-[#1d2d57]">
          <MarkdownRenderer content={task.finalSummary} />
        </div>
      )}

      {task.error && (task.status === 'failed' || task.status === 'paused') && (
        <div
          role={task.status === 'failed' ? 'alert' : 'status'}
          className={`mt-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            task.status === 'failed' ? STATUS_TONE_STYLES.error.card : STATUS_TONE_STYLES.warning.card
          }`}
        >
          <span
            className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
              task.status === 'failed'
                ? STATUS_TONE_STYLES.error.iconTile
                : STATUS_TONE_STYLES.warning.iconTile
            }`}
            aria-hidden="true"
          >
            <AlertCircle className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div
              className={`font-semibold ${
                task.status === 'failed'
                  ? STATUS_TONE_STYLES.error.heading
                  : STATUS_TONE_STYLES.warning.heading
              }`}
            >
              {task.status === 'paused' ? 'Workflow Paused' : classifyErrorHeading(task.error).heading}
            </div>
            <p
              className={`mt-0.5 leading-relaxed ${
                task.status === 'failed'
                  ? STATUS_TONE_STYLES.error.body
                  : STATUS_TONE_STYLES.warning.body
              }`}
            >
              {task.error}
            </p>
          </div>
        </div>
      )}

      {canContinue && (
        <form
          onSubmit={(e) => void handleContinueSubmit(e)}
          className="mt-3 flex flex-col gap-2 border-t border-[#e5ebf7] pt-3 sm:flex-row sm:items-center dark:border-[#1d2d57]"
        >
          <input
            type="text"
            value={followUpText}
            onChange={(e) => setFollowUpText(e.target.value)}
            disabled={isContinuing}
            aria-label="Continue this autonomous workflow"
            placeholder="Continue workflow with a follow-up step or refinement..."
            className="min-w-0 flex-1 rounded-lg border border-[#cfd8ec] bg-white px-3 py-1.5 text-xs text-[#141b3a] placeholder:text-[#7c89a3] focus:border-[#4f46e5] focus:outline-none disabled:opacity-60 dark:border-[#24396b] dark:bg-[#09132c] dark:text-slate-100 dark:placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={isContinuing || !followUpText.trim()}
            className="omni-btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isContinuing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Continue</span>
          </button>
        </form>
      )}
    </div>
  );
}
