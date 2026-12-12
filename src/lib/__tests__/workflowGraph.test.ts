import test from 'node:test';
import assert from 'node:assert/strict';
import type { AutonomousTask, ExecutionStep } from '../autonomous';
import {
  buildWorkflowFlowGraph,
  computeStepLayers,
  isWorkflowActiveTask,
  partitionWorkflowTasks,
  resolveEdgeState,
  summarizeWorkflowProgress,
} from '../workflowGraph';

function makeStep(overrides: Partial<ExecutionStep> & { id: string; order: number }): ExecutionStep {
  return {
    title: `Step ${overrides.order}`,
    description: `Description for ${overrides.id}`,
    agentId: 'research_analysis',
    toolName: 'knowledge_search',
    toolArgs: {},
    dependsOn: [],
    requiresApproval: false,
    status: 'pending',
    attempts: 0,
    maxRetries: 2,
    ...overrides,
  };
}

function makeTask(overrides: Partial<AutonomousTask> & { id: string; steps: ExecutionStep[] }): AutonomousTask {
  return {
    objective: `Objective ${overrides.id}`,
    status: 'running',
    createdAt: '2026-12-03T08:00:00.000Z',
    updatedAt: '2026-12-03T08:01:00.000Z',
    modelId: 'gemini-4-hydrogen',
    roleId: 'general',
    requiredResources: [],
    missingResources: [],
    planRationale: 'Test rationale',
    outputs: [],
    ...overrides,
  };
}

test('computeStepLayers resolves fan-out and diamond DAG depths and ignores cycles cleanly', () => {
  const steps: ExecutionStep[] = [
    makeStep({ id: 's1', order: 1 }),
    makeStep({ id: 's2', order: 2, dependsOn: ['s1'] }),
    makeStep({ id: 's3', order: 3, dependsOn: ['s1'] }),
    makeStep({ id: 's4', order: 4, dependsOn: ['s2', 's3'] }),
    makeStep({ id: 's5', order: 5, dependsOn: ['s4', 'missing_dep'] }),
  ];

  const layers = computeStepLayers(steps);
  assert.equal(layers.get('s1'), 0);
  assert.equal(layers.get('s2'), 1);
  assert.equal(layers.get('s3'), 1);
  assert.equal(layers.get('s4'), 2);
  assert.equal(layers.get('s5'), 3);

  // Cycle guard
  const cyclic: ExecutionStep[] = [
    makeStep({ id: 'a', order: 1, dependsOn: ['b'] }),
    makeStep({ id: 'b', order: 2, dependsOn: ['a'] }),
  ];
  const cyclicLayers = computeStepLayers(cyclic);
  assert.ok(typeof cyclicLayers.get('a') === 'number');
  assert.ok(typeof cyclicLayers.get('b') === 'number');
});

test('buildWorkflowFlowGraph positions parallel branches cleanly and routes dependency edges', () => {
  const task = makeTask({
    id: 'task_diamond',
    status: 'running',
    steps: [
      makeStep({ id: 's1', order: 1, status: 'completed', agentId: 'document_intelligence' }),
      makeStep({ id: 's2', order: 2, status: 'completed', dependsOn: ['s1'], agentId: 'data_analysis' }),
      makeStep({ id: 's3', order: 3, status: 'running', dependsOn: ['s1'], agentId: 'workday_intelligence' }),
      makeStep({
        id: 's4',
        order: 4,
        status: 'awaiting_approval',
        requiresApproval: true,
        dependsOn: ['s2', 's3'],
        agentId: 'workflow_execution',
        toolName: 'send_message_or_email',
      }),
    ],
  });

  const graph = buildWorkflowFlowGraph(task);
  assert.equal(graph.layerCount, 3);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 4);

  const n1 = graph.nodes.find((n) => n.id === 's1')!;
  const n2 = graph.nodes.find((n) => n.id === 's2')!;
  const n3 = graph.nodes.find((n) => n.id === 's3')!;
  const n4 = graph.nodes.find((n) => n.id === 's4')!;

  assert.equal(n1.layer, 0);
  assert.equal(n2.layer, 1);
  assert.equal(n3.layer, 1);
  assert.equal(n4.layer, 2);
  assert.ok(n2.x > n1.x);
  assert.ok(n4.x > n2.x);
  assert.notEqual(n2.y, n3.y);
  assert.deepEqual(n1.dependentIds, ['s2', 's3']);
  assert.equal(n4.dependencyCount, 2);

  const e12 = graph.edges.find((e) => e.id === 's1__s2')!;
  const e13 = graph.edges.find((e) => e.id === 's1__s3')!;
  const e34 = graph.edges.find((e) => e.id === 's3__s4')!;
  assert.equal(e12.state, 'completed');
  assert.equal(e13.state, 'active');
  assert.equal(e34.state, 'pending');
});

test('resolveEdgeState marks failed/rejected dependencies as blocked', () => {
  assert.equal(resolveEdgeState('failed', 'pending'), 'blocked');
  assert.equal(resolveEdgeState('completed', 'rejected'), 'blocked');
  assert.equal(resolveEdgeState('completed', 'completed'), 'completed');
  assert.equal(resolveEdgeState('completed', 'awaiting_approval'), 'active');
  assert.equal(resolveEdgeState('pending', 'pending'), 'pending');
});

test('partitionWorkflowTasks and summarizeWorkflowProgress separate active vs finished workflows', () => {
  const activeTask = makeTask({
    id: 'active_1',
    status: 'awaiting_approval',
    steps: [
      makeStep({ id: 's1', order: 1, status: 'completed' }),
      makeStep({ id: 's2', order: 2, status: 'awaiting_approval', requiresApproval: true }),
      makeStep({ id: 's3', order: 3, status: 'pending' }),
    ],
  });
  const completedTask = makeTask({
    id: 'done_1',
    status: 'completed',
    steps: [makeStep({ id: 's1', order: 1, status: 'completed' })],
  });

  assert.equal(isWorkflowActiveTask(activeTask), true);
  assert.equal(isWorkflowActiveTask(completedTask), false);

  const { activeTasks, inactiveTasks } = partitionWorkflowTasks([completedTask, activeTask]);
  assert.equal(activeTasks.length, 1);
  assert.equal(activeTasks[0].id, 'active_1');
  assert.equal(inactiveTasks.length, 1);
  assert.equal(inactiveTasks[0].id, 'done_1');

  const progress = summarizeWorkflowProgress(activeTask);
  assert.deepEqual(progress, {
    total: 3,
    completed: 1,
    running: 0,
    awaitingApproval: 1,
    failedOrRejected: 0,
    pending: 1,
    skipped: 0,
  });
});
