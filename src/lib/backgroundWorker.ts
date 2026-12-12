import crypto from 'node:crypto';
import { appendTaskExecutionLog } from './autonomous.ts';
import type { AutonomousOrchestrator } from './autonomousRunner.ts';
import { claimDueSchedules } from './scheduler.ts';
import type { ServerWorkspaceStore } from './serverStore.ts';
import { systemMonitor } from './systemTelemetry.ts';

export interface BackgroundWorkerStatus {
  running: boolean;
  workerId: string;
  lastTickAt?: string;
  activeTaskCount: number;
  recoveredOnBoot: number;
  pollIntervalMs: number;
}

/**
 * Persistent server-side background scheduler and task-queue worker.
 * Executes scheduled and queued autonomous workflows completely independently
 * of browser tabs, WebSockets, or active user sessions.
 */
export class BackgroundAutomationEngine {
  private readonly store: ServerWorkspaceStore;
  private readonly orchestrator: AutonomousOrchestrator;
  private readonly workerId: string;
  private readonly broadcastFn?: (event: Record<string, unknown>) => void;
  private readonly onRecoverPendingPrompts?: () => Promise<void>;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private pollIntervalMs = 2500;
  private isTicking = false;
  private lastTickAt: string | undefined;

  constructor(
    store: ServerWorkspaceStore,
    orchestrator: AutonomousOrchestrator,
    broadcastFn?: (event: Record<string, unknown>) => void,
    options?: {
      onRecoverPendingPrompts?: () => Promise<void>;
    }
  ) {
    this.store = store;
    this.orchestrator = orchestrator;
    this.broadcastFn = broadcastFn;
    this.onRecoverPendingPrompts = options?.onRecoverPendingPrompts;
    this.workerId = `worker_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;
  }

  start(pollIntervalMs = 2500): void {
    if (this.intervalTimer) return;
    this.pollIntervalMs = pollIntervalMs;
    this.intervalTimer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);
    // Run an immediate startup pass for crash recovery and due schedules
    void this.tick();
  }

  stop(): void {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  wakeUp(): void {
    void this.tick();
  }

  getStatus(): BackgroundWorkerStatus {
    return {
      running: this.intervalTimer !== null,
      workerId: this.workerId,
      lastTickAt: this.lastTickAt,
      activeTaskCount: this.orchestrator.getActiveTaskCount(),
      recoveredOnBoot: this.store.getRecoveredInterruptedCount(),
      pollIntervalMs: this.pollIntervalMs,
    };
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const nowIso = new Date().toISOString();
      this.lastTickAt = nowIso;

      // 1. Evaluate due ScheduledAutomations & claim atomically
      const schedules = this.store.listSchedules();
      if (schedules.length > 0) {
        const activeIds = this.orchestrator.getActiveTaskIdsSnapshot();
        const { updatedSchedules, claims } = claimDueSchedules(schedules, nowIso, activeIds);

        if (claims.length > 0) {
          this.store.replaceSchedules(updatedSchedules);

          for (const claim of claims) {
            const sched = claim.schedule;
            const existingPlaceholder = this.store
              .listTasks()
              .find(
                (t) =>
                  t.scheduleId === sched.id &&
                  t.status === 'scheduled' &&
                  (!t.idempotencyKey || t.idempotencyKey === claim.idempotencyKey)
              );

            let taskToQueueId: string | null = null;
            if (existingPlaceholder) {
              const promoted = {
                ...existingPlaceholder,
                status: 'pending' as const,
                triggerSource: 'scheduled' as const,
                idempotencyKey: claim.idempotencyKey,
                updatedAt: nowIso,
                planRationale: 'Scheduled time reached; queued for background multi-agent execution.',
                executionLogs: appendTaskExecutionLog(existingPlaceholder.executionLogs, {
                  level: 'info',
                  agentId: 'orchestrator',
                  message: `Scheduled execution window reached (${claim.scheduledForIso}); transitioning from scheduled to worker queue.`,
                  timestamp: nowIso,
                }),
              };
              this.store.upsertTask(promoted);
              taskToQueueId = promoted.id;
            } else {
              const enqueued = this.orchestrator.enqueueObjective(
                {
                  objective: sched.objective,
                  actor: `scheduler:${sched.createdBy}`,
                  tenantId: sched.tenantId,
                  scheduleId: sched.id,
                  triggerSource: 'scheduled',
                  idempotencyKey: claim.idempotencyKey,
                  scheduledFor: claim.scheduledForIso,
                  modelId: sched.modelId,
                  roleId: sched.roleId,
                  timeZone: sched.timeZone,
                  documents: sched.documentsSnapshot ?? [],
                  cloudLibrary: sched.cloudLibrarySnapshot ?? [],
                  notes: sched.notesSnapshot ?? [],
                },
                'pending'
              );
              taskToQueueId = enqueued.task.id;
            }

            if (taskToQueueId) {
              const currentSched = this.store.getSchedule(sched.id);
              if (currentSched) {
                this.store.upsertSchedule({
                  ...currentSched,
                  lastTaskId: taskToQueueId,
                  lastStatus: 'pending',
                  activeRunTaskId: taskToQueueId,
                });
              }

              this.store.recordAudit({
                actor: `scheduler:${sched.createdBy}`,
                action: 'schedule.triggered',
                category: 'execution',
                taskId: taskToQueueId,
                resource: sched.name,
                outcome: 'allowed',
                detail: `Background scheduler triggered "${sched.name}" (${sched.frequency}).`,
              });
            }
          }

          this.broadcastFn?.({ type: 'autonomous:schedule_updated' });
        }
      }

      // 2. Dispatch pending / recovered tasks from persistent queue
      const nowMs = Date.now();
      const candidates = this.store
        .listTasks()
        .filter((t) => {
          if (this.orchestrator.isTaskActive(t.id)) return false;
          if (t.status === 'pending') return true;
          if (
            (t.status === 'running' || t.status === 'planning') &&
            (!t.leaseExpiresAt || Date.parse(t.leaseExpiresAt) <= nowMs)
          ) {
            return true;
          }
          return false;
        })
        .slice(0, 3);

      for (const candidate of candidates) {
        void this.orchestrator.processTask(candidate.id, this.workerId);
      }

      // 3. Process preserved recoverable AI prompts when upstream/circuit breakers allow
      if (this.onRecoverPendingPrompts) {
        try {
          await this.onRecoverPendingPrompts();
        } catch (recErr) {
          systemMonitor.recordError({
            category: 'ai_model',
            component: 'AiRecoveryWorker',
            severity: 'medium',
            recoveryStatus: 'retrying',
            summary: 'Background AI prompt recovery batch encountered a transient error.',
            diagnostic: recErr,
            source: 'worker',
          });
        }
      }
    } catch (err) {
      // Never crash the background worker interval, but ALWAYS record sanitized telemetry
      systemMonitor.recordError({
        category: 'internal',
        component: 'BackgroundAutomationEngine',
        severity: 'high',
        recoveryStatus: 'retrying',
        summary: 'Background automation worker tick encountered a transient exception.',
        diagnostic: err,
        recoveryAttempt: `Worker ${this.workerId} remains active and will retry on next ${this.pollIntervalMs}ms poll cycle.`,
        executionContext: `workerId=${this.workerId}`,
        source: 'worker',
      });
    } finally {
      this.isTicking = false;
    }
  }
}
