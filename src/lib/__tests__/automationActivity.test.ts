import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildAutomationActivityRecords,
  countAutomationByFilter,
  filterAutomationActivity,
  formatAutomationDuration,
  formatAutomationTimestamp,
  mergeHydratedConversationIntoRecord,
  stripMarkdownToPlainText,
} from '../automationActivity';
import type { AutonomousTask, ExecutionStep } from '../autonomous';
import type { PersistedConversationRecord } from '../acprs';
import type { ChatSession } from '../sessions';

function makeStep(overrides: Partial<ExecutionStep> & Pick<ExecutionStep, 'id' | 'order' | 'title' | 'agentId' | 'toolName' | 'status'>): ExecutionStep {
  return {
    description: overrides.title,
    toolArgs: {},
    dependsOn: [],
    requiresApproval: false,
    attempts: 1,
    maxRetries: 1,
    ...overrides,
  };
}

function makeTask(overrides: Partial<AutonomousTask> = {}): AutonomousTask {
  return {
    id: 'task_1',
    objective: 'Compile Q4 financial highlights & verify metrics',
    planRationale: 'Break down synthesis across research and finance steps.',
    status: 'completed',
    createdAt: '2026-12-09T09:00:00.000Z',
    startedAt: '2026-12-09T09:00:02.000Z',
    completedAt: '2026-12-09T09:01:20.000Z',
    updatedAt: '2026-12-09T09:01:20.000Z',
    sessionId: 'conv_auto_task_1',
    modelId: 'standard',
    roleId: 'assistant',
    triggerSource: 'manual',
    requiredResources: [],
    missingResources: [],
    outputs: [
      {
        id: 'out_1',
        taskId: 'task_1',
        fileName: 'q4-summary.md',
        format: 'md',
        mimeType: 'text/markdown',
        sizeBytes: 256,
        createdAt: '2026-12-09T09:01:18.000Z',
        verified: true,
        verificationSummary: 'Verified 3 sections.',
        extractedPreview: 'Revenue rose 18% YoY.',
        downloadUrl: '/api/autonomous/outputs/out_1',
      },
    ],
    finalSummary:
      '## Q4 Financial Summary\nRevenue increased **18% YoY** with operating margin reaching `24.5%`.',
    steps: [
      makeStep({
        id: 'step_2',
        order: 2,
        title: 'Draft executive brief',
        description: 'Compose final markdown summary.',
        agentId: 'report_generation',
        toolName: 'generate_document',
        status: 'completed',
        startedAt: '2026-12-09T09:00:40.000Z',
        finishedAt: '2026-12-09T09:01:18.000Z',
        output: { summary: 'Generated **q4-summary.md** with 3 key findings.' },
      }),
      makeStep({
        id: 'step_1',
        order: 1,
        title: 'Analyze quarterly data',
        description: 'Inspect Q4 filings.',
        agentId: 'data_analysis',
        toolName: 'analyze_dataset',
        status: 'completed',
        startedAt: '2026-12-09T09:00:02.000Z',
        finishedAt: '2026-12-09T09:00:38.000Z',
        output: { message: 'Verified revenue growth across 4 regions.' },
      }),
    ],
    ...overrides,
  };
}

function makeAutoSession(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'conv_auto_task_1',
    title: 'Compile Q4 financial highlights & verify metrics',
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Compile Q4 financial highlights & verify metrics',
        createdAt: '2026-12-09T09:00:00.000Z',
        autonomousTaskId: 'task_1',
      },
      {
        id: 'm2',
        role: 'assistant',
        text: 'Q4 Financial Summary: Revenue increased 18% YoY.\n\nAgent Execution Log\n1. Analyze quarterly data',
        createdAt: '2026-12-09T09:01:20.000Z',
        autonomousTaskId: 'task_1',
      },
    ],
    pinned: false,
    projectId: null,
    createdAt: '2026-12-09T09:00:00.000Z',
    updatedAt: '2026-12-09T09:01:20.000Z',
    conversationType: 'autonomous',
    linkedTaskId: 'task_1',
    executionState: 'completed',
    completedAt: '2026-12-09T09:01:20.000Z',
    agentActivities: [
      {
        stepId: 'step_1',
        order: 1,
        title: 'Analyze quarterly data',
        agentId: 'data_analysis',
        toolName: 'analyze_dataset',
        status: 'completed',
        summary: 'Verified revenue growth across 4 regions.',
      },
    ],
    ...overrides,
  };
}

test('stripMarkdownToPlainText cleans markdown headings, emphasis, links, and code cleanly', () => {
  const clean = stripMarkdownToPlainText(
    '## Report **Ready**\nCheck [Q4 Deck](https://example.com) and run `sync_now`.'
  );
  assert.equal(clean, 'Report Ready\nCheck Q4 Deck and run sync_now.');
});

test('formatAutomationDuration formats sub-second, seconds, minutes, hours, and active elapsed runs', () => {
  assert.equal(formatAutomationDuration(420, 'completed'), '420ms');
  assert.equal(formatAutomationDuration(4500, 'completed'), '4.5s');
  assert.equal(formatAutomationDuration(42000, 'completed'), '42s');
  assert.equal(formatAutomationDuration(78000, 'completed'), '1m 18s');
  assert.equal(formatAutomationDuration(3900000, 'completed'), '1h 5m');
  assert.equal(formatAutomationDuration(15000, 'running'), '15s elapsed');
  assert.equal(formatAutomationDuration(null, 'running'), 'In progress');
  assert.equal(formatAutomationDuration(null, 'completed'), '—');
});

test('formatAutomationTimestamp omits current year and retains prior year cleanly', () => {
  const nowMs = Date.parse('2026-12-09T12:00:00.000Z');
  const currentYear = formatAutomationTimestamp('2026-12-09T09:01:20.000Z', nowMs);
  assert.ok(!currentYear.dateLabel.includes('2026'));
  assert.ok(currentYear.timestampLabel.includes('·'));

  const priorYear = formatAutomationTimestamp('2025-11-15T09:01:20.000Z', nowMs);
  assert.ok(priorYear.dateLabel.includes('2025'));
});

test('buildAutomationActivityRecords deduplicates matching task and linked ACPRS session into one completed record', () => {
  const task = makeTask();
  const session = makeAutoSession();

  const records = buildAutomationActivityRecords({
    tasks: [task],
    sessions: [session],
    nowMs: Date.parse('2026-12-09T10:00:00.000Z'),
  });

  assert.equal(records.length, 1);
  const rec = records[0];
  assert.equal(rec.status, 'completed');
  assert.equal(rec.statusLabel, 'Completed');
  assert.equal(rec.durationLabel, '1m 18s');
  assert.equal(rec.sessionId, 'conv_auto_task_1');
  assert.equal(rec.taskId, 'task_1');
  assert.equal(rec.outputsCount, 1);
  assert.equal(rec.needsDetailHydration, false);
  assert.equal(rec.steps.length, 2);
  assert.equal(rec.steps[0].order, 1);
  assert.equal(rec.steps[0].title, 'Analyze quarterly data');
  assert.equal(rec.steps[1].order, 2);
  assert.ok(!rec.fullSummary.includes('**'));
  assert.ok(rec.oneLineSummary.includes('Q4 Financial Summary'));
});

test('buildAutomationActivityRecords normalizes running, failed with skipped warnings, and interrupted recovery runs', () => {
  const nowMs = Date.parse('2026-12-09T09:05:00.000Z');

  const runningTask = makeTask({
    id: 'task_running',
    objective: 'Sync live inventory feed',
    status: 'running',
    completedAt: undefined,
    finalSummary: undefined,
    startedAt: '2026-12-09T09:04:30.000Z',
    updatedAt: '2026-12-09T09:04:55.000Z',
    sessionId: undefined,
    steps: [
      makeStep({
        id: 's1',
        order: 1,
        title: 'Fetch warehouse stock',
        description: 'Pull stock feed.',
        agentId: 'workflow_execution',
        toolName: 'http_fetch',
        status: 'running',
      }),
    ],
  });

  const failedTask = makeTask({
    id: 'task_failed',
    objective: 'Publish daily KPI report',
    status: 'failed',
    error: 'SMTP gateway timed out after 3 retries.',
    missingResources: ['Configured SMTP relay credentials'],
    finalSummary: undefined,
    updatedAt: '2026-12-09T09:02:00.000Z',
    completedAt: '2026-12-09T09:02:00.000Z',
    sessionId: undefined,
    steps: [
      makeStep({
        id: 'fs1',
        order: 1,
        title: 'Send briefing email',
        description: 'Send email.',
        agentId: 'workflow_execution',
        toolName: 'send_email',
        status: 'failed',
        error: 'SMTP gateway timed out after 3 retries.',
      }),
      makeStep({
        id: 'fs2',
        order: 2,
        title: 'Log delivery receipt',
        description: 'Record receipt.',
        agentId: 'data_analysis',
        toolName: 'append_log',
        status: 'skipped',
      }),
    ],
  });

  const interruptedSession = makeAutoSession({
    id: 'conv_auto_task_recovered',
    title: 'Multi-region backup audit',
    linkedTaskId: 'task_recovered',
    executionState: 'interrupted',
    recoveredFromRestart: true,
    diagnosticError: 'Server restarted mid-step; step 1 results were saved safely.',
    updatedAt: '2026-12-09T09:03:00.000Z',
    completedAt: undefined,
    messages: [
      {
        id: 'rm1',
        role: 'user',
        text: 'Multi-region backup audit',
        createdAt: '2026-12-09T09:02:00.000Z',
        autonomousTaskId: 'task_recovered',
      },
    ],
    agentActivities: [
      {
        stepId: 'rs1',
        order: 1,
        title: 'Verify US-East snapshots',
        agentId: 'workflow_execution',
        toolName: 'check_backups',
        status: 'completed',
        summary: 'All 12 snapshots verified.',
      },
    ],
  });

  const interruptedTask = makeTask({
    id: 'task_recovered',
    objective: 'Multi-region backup audit',
    status: 'failed',
    triggerSource: 'recovery',
    sessionId: 'conv_auto_task_recovered',
    updatedAt: '2026-12-09T09:03:00.000Z',
    completedAt: '2026-12-09T09:03:00.000Z',
  });

  const records = buildAutomationActivityRecords({
    tasks: [runningTask, failedTask, interruptedTask],
    sessions: [interruptedSession],
    nowMs,
  });

  assert.equal(records.length, 3);
  // Sorted newest first: running (09:04:55), interrupted (09:03:00), failed (09:02:00)
  assert.equal(records[0].taskId, 'task_running');
  assert.equal(records[0].status, 'running');
  assert.equal(records[0].durationLabel, '30s elapsed');
  assert.ok(records[0].oneLineSummary.includes('Fetch warehouse stock'));

  assert.equal(records[1].taskId, 'task_recovered');
  assert.equal(records[1].status, 'interrupted');
  assert.equal(records[1].triggerLabel, 'Recovered');
  assert.equal(records[1].canResume, true);
  assert.ok(records[1].recoveryNote?.includes('saved safely'));

  assert.equal(records[2].taskId, 'task_failed');
  assert.equal(records[2].status, 'failed');
  assert.equal(records[2].canResume, true);
  // Deduplicated exact error text across task.error and step.error
  assert.equal(records[2].errors.length, 1);
  assert.equal(records[2].warnings.length, 2);

  const counts = countAutomationByFilter(records);
  assert.deepEqual(counts, { all: 3, active: 1, completed: 0, attention: 2 });
  assert.equal(filterAutomationActivity(records, 'active').length, 1);
  assert.equal(filterAutomationActivity(records, 'attention').length, 2);
});

test('historical lightweight session flags needsDetailHydration and mergeHydratedConversationIntoRecord enriches it cleanly', () => {
  const sparseSession: ChatSession = {
    id: 'conv_auto_hist_99',
    title: 'Weekly security posture digest',
    messages: [],
    pinned: false,
    projectId: null,
    createdAt: '2026-12-08T14:00:00.000Z',
    updatedAt: '2026-12-08T14:02:30.000Z',
    conversationType: 'autonomous',
    linkedTaskId: 'hist_99',
    executionState: 'completed',
    completedAt: '2026-12-08T14:02:30.000Z',
  };

  // Non-automation standard chat session must be excluded
  const standardChat: ChatSession = {
    id: 'session_chat_1',
    title: 'Casual Q&A',
    messages: [
      { id: 'c1', role: 'user', text: 'Hi', createdAt: '2026-12-08T15:00:00.000Z' },
    ],
    pinned: false,
    projectId: null,
    createdAt: '2026-12-08T15:00:00.000Z',
    updatedAt: '2026-12-08T15:00:05.000Z',
    conversationType: 'standard',
  };

  const records = buildAutomationActivityRecords({
    tasks: [],
    sessions: [sparseSession, standardChat],
    nowMs: Date.parse('2026-12-09T10:00:00.000Z'),
  });

  assert.equal(records.length, 1);
  const sparse = records[0];
  assert.equal(sparse.needsDetailHydration, true);
  assert.equal(sparse.durationLabel, '2m 30s');
  assert.equal(sparse.steps.length, 0);

  const hydratedRecordPayload: PersistedConversationRecord = {
    id: 'conv_auto_hist_99',
    ownerEmail: 'operator@omniagent.dev',
    ownerId: 'usr_1',
    title: 'Weekly security posture digest',
    messages: [
      {
        id: 'hm1',
        role: 'assistant',
        text: 'All 14 cloud endpoints passed TLS and IAM checks.\n\nAgent Execution Log\n1. Audit IAM policies',
        createdAt: '2026-12-08T14:02:30.000Z',
      },
    ],
    pinned: false,
    projectId: null,
    createdAt: '2026-12-08T14:00:00.000Z',
    updatedAt: '2026-12-08T14:02:30.000Z',
    conversationType: 'autonomous',
    linkedTaskId: 'hist_99',
    executionState: 'completed',
    completedAt: '2026-12-08T14:02:30.000Z',
    agentActivities: [
      {
        stepId: 'hs1',
        order: 1,
        title: 'Audit IAM policies',
        agentId: 'workflow_execution',
        toolName: 'audit_iam',
        status: 'completed',
        summary: 'Zero overly permissive roles detected.',
        updatedAt: '2026-12-08T14:02:20.000Z',
      },
    ],
    artifacts: [
      {
        id: 'art_1',
        fileName: 'security-digest.md',
        format: 'md',
        mimeType: 'text/markdown',
        sizeBytes: 180,
        createdAt: '2026-12-08T14:02:25.000Z',
        downloadUrl: '/api/autonomous/outputs/art_1',
      },
    ],
  };

  const hydrated = mergeHydratedConversationIntoRecord(sparse, hydratedRecordPayload);
  assert.equal(hydrated.needsDetailHydration, false);
  assert.equal(hydrated.steps.length, 1);
  assert.equal(hydrated.steps[0].title, 'Audit IAM policies');
  assert.equal(hydrated.outputsCount, 1);
  assert.ok(hydrated.fullSummary.includes('All 14 cloud endpoints passed TLS and IAM checks.'));
});
