import {
  getAgentProfile,
  type AutonomousTask,
  type ExecutionStep,
  type StepStatus,
} from './autonomous';

export type WorkflowEdgeState = 'completed' | 'active' | 'blocked' | 'pending';

export interface WorkflowGraphNode {
  id: string;
  step: ExecutionStep;
  agentName: string;
  layer: number;
  lane: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dependencyCount: number;
  dependentIds: string[];
}

export interface WorkflowGraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  state: WorkflowEdgeState;
}

export interface WorkflowFlowGraph {
  taskId: string;
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
  width: number;
  height: number;
  layerCount: number;
}

export interface WorkflowProgressSummary {
  total: number;
  completed: number;
  running: number;
  awaitingApproval: number;
  failedOrRejected: number;
  pending: number;
  skipped: number;
}

export const WORKFLOW_NODE_WIDTH = 240;
export const WORKFLOW_NODE_HEIGHT = 104;
const COLUMN_GAP = 86;
const ROW_GAP = 26;
const CANVAS_PAD_X = 36;
const CANVAS_PAD_Y = 32;

const ACTIVE_TASK_STATUSES = new Set<AutonomousTask['status']>([
  'planning',
  'running',
  'awaiting_approval',
  'pending',
  'scheduled',
]);

export function isWorkflowActiveTask(task: AutonomousTask): boolean {
  return (
    ACTIVE_TASK_STATUSES.has(task.status) ||
    task.steps.some(
      (s) => s.status === 'running' || s.status === 'awaiting_approval'
    )
  );
}

export function partitionWorkflowTasks(tasks: AutonomousTask[]): {
  activeTasks: AutonomousTask[];
  inactiveTasks: AutonomousTask[];
} {
  const activeTasks: AutonomousTask[] = [];
  const inactiveTasks: AutonomousTask[] = [];
  for (const task of tasks) {
    if (isWorkflowActiveTask(task)) {
      activeTasks.push(task);
    } else {
      inactiveTasks.push(task);
    }
  }
  return { activeTasks, inactiveTasks };
}

export function computeStepLayers(steps: ExecutionStep[]): Map<string, number> {
  const stepById = new Map(steps.map((s) => [s.id, s]));
  const layerCache = new Map<string, number>();

  const resolveLayer = (stepId: string, visiting: Set<string>): number => {
    const cached = layerCache.get(stepId);
    if (cached !== undefined) return cached;
    if (visiting.has(stepId)) return 0;

    visiting.add(stepId);
    const step = stepById.get(stepId);
    if (!step || step.dependsOn.length === 0) {
      visiting.delete(stepId);
      layerCache.set(stepId, 0);
      return 0;
    }

    let maxParentLayer = -1;
    for (const depId of step.dependsOn) {
      if (!stepById.has(depId) || depId === stepId) continue;
      const parentLayer = resolveLayer(depId, visiting);
      if (parentLayer > maxParentLayer) {
        maxParentLayer = parentLayer;
      }
    }

    visiting.delete(stepId);
    const computed = maxParentLayer + 1;
    layerCache.set(stepId, computed);
    return computed;
  };

  for (const step of steps) {
    resolveLayer(step.id, new Set<string>());
  }

  return layerCache;
}

export function resolveEdgeState(
  sourceStatus: StepStatus,
  targetStatus: StepStatus
): WorkflowEdgeState {
  if (
    sourceStatus === 'failed' ||
    sourceStatus === 'rejected' ||
    targetStatus === 'failed' ||
    targetStatus === 'rejected'
  ) {
    return 'blocked';
  }
  if (
    sourceStatus === 'completed' &&
    (targetStatus === 'running' || targetStatus === 'awaiting_approval')
  ) {
    return 'active';
  }
  if (sourceStatus === 'completed' && targetStatus === 'completed') {
    return 'completed';
  }
  if (sourceStatus === 'completed' || sourceStatus === 'skipped') {
    return targetStatus === 'skipped' ? 'completed' : 'active';
  }
  return 'pending';
}

export function buildWorkflowFlowGraph(task: AutonomousTask): WorkflowFlowGraph {
  const steps = [...task.steps].sort((a, b) => a.order - b.order);
  if (steps.length === 0) {
    return {
      taskId: task.id,
      nodes: [],
      edges: [],
      width: 480,
      height: 220,
      layerCount: 0,
    };
  }

  const layers = computeStepLayers(steps);
  const stepById = new Map(steps.map((s) => [s.id, s]));
  const dependentsById = new Map<string, string[]>();
  for (const step of steps) {
    dependentsById.set(step.id, []);
  }
  for (const step of steps) {
    for (const depId of step.dependsOn) {
      if (dependentsById.has(depId)) {
        dependentsById.get(depId)!.push(step.id);
      }
    }
  }

  const columns = new Map<number, ExecutionStep[]>();
  let maxLayer = 0;
  for (const step of steps) {
    const layer = layers.get(step.id) ?? 0;
    if (layer > maxLayer) maxLayer = layer;
    const list = columns.get(layer) ?? [];
    list.push(step);
    columns.set(layer, list);
  }

  // Order nodes within each column by average parent lane to minimize edge crossings
  const laneById = new Map<string, number>();
  let maxColumnSize = 1;
  for (let layer = 0; layer <= maxLayer; layer++) {
    const colSteps = columns.get(layer) ?? [];
    if (colSteps.length > maxColumnSize) {
      maxColumnSize = colSteps.length;
    }
    if (layer > 0) {
      colSteps.sort((a, b) => {
        const avgLane = (s: ExecutionStep) => {
          const validDeps = s.dependsOn.filter((id) => laneById.has(id));
          if (validDeps.length === 0) return s.order;
          const sum = validDeps.reduce((acc, id) => acc + (laneById.get(id) ?? 0), 0);
          return sum / validDeps.length;
        };
        const diff = avgLane(a) - avgLane(b);
        return Math.abs(diff) > 0.001 ? diff : a.order - b.order;
      });
    }
    colSteps.forEach((step, idx) => {
      laneById.set(step.id, idx);
    });
  }

  const layerCount = maxLayer + 1;
  const maxStackHeight =
    maxColumnSize * WORKFLOW_NODE_HEIGHT + Math.max(0, maxColumnSize - 1) * ROW_GAP;
  const totalHeight = Math.max(240, maxStackHeight + CANVAS_PAD_Y * 2);
  const totalWidth = Math.max(
    560,
    layerCount * WORKFLOW_NODE_WIDTH +
      Math.max(0, layerCount - 1) * COLUMN_GAP +
      CANVAS_PAD_X * 2
  );

  const nodes: WorkflowGraphNode[] = [];
  const nodeById = new Map<string, WorkflowGraphNode>();

  for (let layer = 0; layer <= maxLayer; layer++) {
    const colSteps = columns.get(layer) ?? [];
    const colStackHeight =
      colSteps.length * WORKFLOW_NODE_HEIGHT +
      Math.max(0, colSteps.length - 1) * ROW_GAP;
    const startY = Math.round((totalHeight - colStackHeight) / 2);
    const x = CANVAS_PAD_X + layer * (WORKFLOW_NODE_WIDTH + COLUMN_GAP);

    colSteps.forEach((step, lane) => {
      const y = startY + lane * (WORKFLOW_NODE_HEIGHT + ROW_GAP);
      const node: WorkflowGraphNode = {
        id: step.id,
        step,
        agentName: getAgentProfile(step.agentId).name,
        layer,
        lane,
        x,
        y,
        width: WORKFLOW_NODE_WIDTH,
        height: WORKFLOW_NODE_HEIGHT,
        dependencyCount: step.dependsOn.filter((d) => stepById.has(d)).length,
        dependentIds: dependentsById.get(step.id) ?? [],
      };
      nodes.push(node);
      nodeById.set(step.id, node);
    });
  }

  const edges: WorkflowGraphEdge[] = [];
  for (const targetNode of nodes) {
    for (const depId of targetNode.step.dependsOn) {
      const sourceNode = nodeById.get(depId);
      if (!sourceNode) continue;
      edges.push({
        id: `${sourceNode.id}__${targetNode.id}`,
        sourceId: sourceNode.id,
        targetId: targetNode.id,
        sourceX: sourceNode.x + sourceNode.width,
        sourceY: sourceNode.y + sourceNode.height / 2,
        targetX: targetNode.x,
        targetY: targetNode.y + targetNode.height / 2,
        state: resolveEdgeState(sourceNode.step.status, targetNode.step.status),
      });
    }
  }

  return {
    taskId: task.id,
    nodes,
    edges,
    width: totalWidth,
    height: totalHeight,
    layerCount,
  };
}

export function summarizeWorkflowProgress(task: AutonomousTask): WorkflowProgressSummary {
  const summary: WorkflowProgressSummary = {
    total: task.steps.length,
    completed: 0,
    running: 0,
    awaitingApproval: 0,
    failedOrRejected: 0,
    pending: 0,
    skipped: 0,
  };
  for (const step of task.steps) {
    if (step.status === 'completed') summary.completed++;
    else if (step.status === 'running') summary.running++;
    else if (step.status === 'awaiting_approval') summary.awaitingApproval++;
    else if (step.status === 'failed' || step.status === 'rejected') summary.failedOrRejected++;
    else if (step.status === 'skipped') summary.skipped++;
    else summary.pending++;
  }
  return summary;
}
