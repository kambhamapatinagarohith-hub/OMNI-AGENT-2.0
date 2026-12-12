import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTaskExecutionLog,
  computeDashboardMetrics,
  evaluateApprovalRequirement,
  evaluateTaskVerification,
  resolveTaskVerificationOutcome,
  getNextRunnableSteps,
  normalizePlannedSteps,
  prepareTaskForResume,
  SPECIALIZED_AGENTS,
  type AutonomousTask,
  type SpecializedAgentId,
} from '../autonomous.ts';

test('evaluateApprovalRequirement gates destructive, messaging, modification, and external submission actions', () => {
  assert.equal(evaluateApprovalRequirement('knowledge_search', 'Search docs', '').requiresApproval, false);
  assert.equal(evaluateApprovalRequirement('create_word_doc', 'Write report', '').requiresApproval, false);

  const emailCheck = evaluateApprovalRequirement('send_message_or_email', 'Send status update', '');
  assert.equal(emailCheck.requiresApproval, true);
  assert.equal(emailCheck.category, 'send_email_or_message');

  const delCheck = evaluateApprovalRequirement('delete_note', 'Remove old note', '');
  assert.equal(delCheck.requiresApproval, true);
  assert.equal(delCheck.category, 'delete_file_or_record');

  const modCheck = evaluateApprovalRequirement('modify_important_record', 'Update ledger', '');
  assert.equal(modCheck.requiresApproval, true);
  assert.equal(modCheck.category, 'modify_important_record');

  const extCheck = evaluateApprovalRequirement('external_submission', 'Submit filing', '');
  assert.equal(extCheck.requiresApproval, true);
  assert.equal(extCheck.category, 'external_submission');
});

test('SPECIALIZED_AGENTS includes workday_intelligence and all required domain agents', () => {
  const ids = new Set(SPECIALIZED_AGENTS.map((a) => a.id));
  const requiredAgents: SpecializedAgentId[] = [
    'orchestrator',
    'research_analysis',
    'workday_intelligence',
    'document_intelligence',
    'data_analysis',
    'report_generation',
    'workflow_execution',
    'quality_verification',
  ];
  for (const required of requiredAgents) {
    assert.equal(ids.has(required), true, `Missing agent: ${required}`);
  }
});

test('normalizePlannedSteps enforces dependency ordering and getNextRunnableSteps resolves DAG dependencies', () => {
  const steps = normalizePlannedSteps([
    {
      id: 's1',
      title: 'Gather Knowledge',
      agentId: 'document_intelligence',
      toolName: 'knowledge_search',
      dependsOn: ['s2'], // forward dependency should be stripped safely
    },
    {
      id: 's2',
      title: 'Calculate Totals',
      agentId: 'data_analysis',
      toolName: 'calculate',
      dependsOn: ['s1'],
    },
    {
      id: 's3',
      title: 'Generate Excel Report',
      agentId: 'report_generation',
      toolName: 'create_excel_report',
      dependsOn: ['s2'],
    },
  ]);

  assert.deepEqual(steps[0].dependsOn, []);
  assert.deepEqual(steps[1].dependsOn, ['s1']);
  assert.equal(steps[0].requiresApproval, false);

  // Initially only s1 is runnable
  assert.deepEqual(
    getNextRunnableSteps(steps).map((s) => s.id),
    ['s1']
  );

  // After s1 completes, s2 becomes runnable
  steps[0].status = 'completed';
  assert.deepEqual(
    getNextRunnableSteps(steps).map((s) => s.id),
    ['s2']
  );
});

test('prepareTaskForResume preserves completed steps, clears locks, and supports pending recovery target', () => {
  const task: AutonomousTask = {
    id: 'task_1',
    objective: 'Build report',
    status: 'failed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:01:00.000Z',
    modelId: 'gemini-4-hydrogen',
    roleId: 'general',
    workerLockId: 'stale_worker',
    leaseExpiresAt: '2026-01-01T00:01:00.000Z',
    requiredResources: [],
    missingResources: [],
    planRationale: 'Test',
    outputs: [],
    error: 'Transient failure',
    steps: [
      {
        id: 's1',
        order: 1,
        title: 'Search',
        description: 'Search',
        agentId: 'research_analysis',
        toolName: 'knowledge_search',
        toolArgs: {},
        dependsOn: [],
        requiresApproval: false,
        status: 'completed',
        attempts: 1,
        maxRetries: 2,
        output: { count: 2 },
      },
      {
        id: 's2',
        order: 2,
        title: 'Report',
        description: 'Report',
        agentId: 'report_generation',
        toolName: 'create_word_doc',
        toolArgs: {},
        dependsOn: ['s1'],
        requiresApproval: false,
        status: 'failed',
        attempts: 2,
        maxRetries: 2,
        error: 'Network timeout',
      },
    ],
  };

  const resumed = prepareTaskForResume(task, undefined, 'pending');
  assert.equal(resumed.status, 'pending');
  assert.equal(resumed.workerLockId, undefined);
  assert.equal(resumed.steps[0].status, 'completed');
  assert.equal(resumed.steps[1].status, 'pending');
  assert.equal(resumed.steps[1].error, undefined);
});

test('evaluateTaskVerification requires concrete verified outputs and computes dashboard metrics including scheduled tasks', () => {
  const task: AutonomousTask = {
    id: 'task_2',
    objective: 'Analyze and create docx',
    status: 'completed',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:01:00.000Z',
    modelId: 'gemini-4-hydrogen',
    roleId: 'general',
    requiredResources: [],
    missingResources: [],
    planRationale: 'Test',
    executionLogs: appendTaskExecutionLog([], {
      level: 'info',
      agentId: 'workday_intelligence',
      message: 'Evaluated workday cadence.',
    }),
    steps: [
      {
        id: 's1',
        order: 1,
        title: 'Write DOCX',
        description: 'Write DOCX',
        agentId: 'report_generation',
        toolName: 'create_word_doc',
        toolArgs: {},
        dependsOn: [],
        requiresApproval: false,
        status: 'completed',
        attempts: 1,
        maxRetries: 2,
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:02.000Z',
      },
    ],
    outputs: [
      {
        id: 'art_1',
        taskId: 'task_2',
        fileName: 'summary.docx',
        format: 'docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: 1420,
        createdAt: '2026-01-01T00:00:01.000Z',
        verified: true,
        verificationSummary: 'Parsed successfully',
        extractedPreview: 'Summary report contents',
        downloadUrl: '/api/autonomous/outputs/art_1',
      },
    ],
  };

  assert.equal(task.executionLogs?.length, 1);
  const ver = evaluateTaskVerification(task);
  assert.equal(ver.passed, true);

  // If output is unverified, verification fails
  task.outputs[0].verified = false;
  const failedVer = evaluateTaskVerification(task);
  assert.equal(failedVer.passed, false);

  const scheduledTask: AutonomousTask = {
    ...task,
    id: 'task_sched',
    status: 'scheduled',
    scheduledFor: '2026-01-02T09:00:00.000Z',
    steps: [],
    outputs: [],
  };

  const metrics = computeDashboardMetrics([task, scheduledTask]);
  assert.equal(metrics.counts.completed, 1);
  assert.equal(metrics.counts.scheduled, 1);
  assert.equal(metrics.toolUsage[0].toolName, 'create_word_doc');
  assert.equal(metrics.toolUsage[0].succeeded, 1);
  const reportAgent = metrics.agentPerformance.find((a) => a.agentId === 'report_generation');
  assert.equal(reportAgent?.stepsCompleted, 1);
  assert.equal(reportAgent?.avgDurationMs, 2000);
});

test('resolveTaskVerificationOutcome hides while running and reports passed/failed after completion', () => {
  const baseTask: AutonomousTask = {
    id: 'task_ver_badge',
    objective: 'Run verification check suite',
    status: 'running',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:02.000Z',
    modelId: 'gemini-3-flash-preview',
    roleId: 'general',
    requiredResources: [],
    missingResources: [],
    planRationale: 'Verify post-automation indicator states',
    steps: [
      {
        id: 'step_1',
        order: 1,
        title: 'Run step',
        description: 'Execute workflow step',
        agentId: 'workflow_execution',
        toolName: 'analyze',
        toolArgs: {},
        dependsOn: [],
        requiresApproval: false,
        status: 'running',
        attempts: 1,
        maxRetries: 2,
      },
    ],
    outputs: [],
  };

  assert.equal(resolveTaskVerificationOutcome(baseTask), null);

  const passedTask: AutonomousTask = {
    ...baseTask,
    status: 'completed',
    steps: [{ ...baseTask.steps[0], status: 'completed' }],
    verification: {
      passed: true,
      checkedAt: '2026-01-01T00:00:03.000Z',
      summary: 'All checks passed',
      checks: [
        { id: 'c1', label: 'Step completion', passed: true, detail: '1/1 passed', checkedAt: '2026-01-01T00:00:03.000Z' },
        { id: 'c2', label: 'Output integrity', passed: true, detail: 'Valid output', checkedAt: '2026-01-01T00:00:03.000Z' },
      ],
    },
  };
  const passedOutcome = resolveTaskVerificationOutcome(passedTask);
  assert.equal(passedOutcome?.status, 'passed');
  assert.equal(passedOutcome?.passedCount, 2);
  assert.equal(passedOutcome?.failedCount, 0);

  const mixedFailedTask: AutonomousTask = {
    ...passedTask,
    status: 'failed',
    verification: {
      passed: false,
      checkedAt: '2026-01-01T00:00:04.000Z',
      summary: '1 check failed',
      checks: [
        { id: 'c1', label: 'Step completion', passed: true, detail: '1/1 passed', checkedAt: '2026-01-01T00:00:04.000Z' },
        { id: 'c2', label: 'Output integrity', passed: false, detail: 'Corrupt output', checkedAt: '2026-01-01T00:00:04.000Z' },
      ],
    },
  };
  const failedOutcome = resolveTaskVerificationOutcome(mixedFailedTask);
  assert.equal(failedOutcome?.status, 'failed');
  assert.equal(failedOutcome?.passedCount, 1);
  assert.equal(failedOutcome?.failedCount, 1);
  assert.equal(failedOutcome?.totalCount, 2);

  // Even without task.verification, a failed finished task surfaces red X status
  const failedNoSummary: AutonomousTask = {
    ...baseTask,
    status: 'failed',
    error: 'Step timed out',
    steps: [{ ...baseTask.steps[0], status: 'failed' }],
  };
  const noSummaryOutcome = resolveTaskVerificationOutcome(failedNoSummary);
  assert.equal(noSummaryOutcome?.status, 'failed');
  assert.equal(noSummaryOutcome?.failedCount, 1);
});
