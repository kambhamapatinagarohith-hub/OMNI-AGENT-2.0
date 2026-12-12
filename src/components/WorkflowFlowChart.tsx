import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import * as d3 from 'd3';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitBranch,
  Maximize2,
  Play,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getAgentProfile,
  type AutonomousTask,
  type ExecutionStep,
  type StepStatus,
} from '../lib/autonomous';
import {
  buildWorkflowFlowGraph,
  partitionWorkflowTasks,
  summarizeWorkflowProgress,
  type WorkflowEdgeState,
  type WorkflowGraphEdge,
  type WorkflowGraphNode,
} from '../lib/workflowGraph';

interface WorkflowFlowChartProps {
  tasks: AutonomousTask[];
  preferredTaskId?: string | null;
  onSelectTask?: (taskId: string) => void;
  onApproveStep: (taskId: string, stepId: string, decision: 'approved' | 'rejected') => void;
  onResumeTask: (taskId: string) => void;
  onRunObjective?: (objective: string) => void;
  isBusy?: boolean;
}

type ScopeMode = 'active' | 'all';

interface StepStyleTokens {
  label: string;
  accent: string;
  border: string;
  fill: string;
  badgeFill: string;
  badgeText: string;
  textClass: string;
}

const STEP_STYLE: Record<StepStatus, StepStyleTokens> = {
  completed: {
    label: 'Completed',
    accent: '#059669',
    border: '#a7f3d0',
    fill: '#ffffff',
    badgeFill: '#ecfdf5',
    badgeText: '#047857',
    textClass: 'text-emerald-700',
  },
  running: {
    label: 'Running',
    accent: '#2563eb',
    border: '#93c5fd',
    fill: '#f8fbff',
    badgeFill: '#eff6ff',
    badgeText: '#1d4ed8',
    textClass: 'text-[#1d4ed8]',
  },
  awaiting_approval: {
    label: 'Waiting Approval',
    accent: '#d97706',
    border: '#fcd34d',
    fill: '#fffdf7',
    badgeFill: '#fef3c7',
    badgeText: '#b45309',
    textClass: 'text-amber-700',
  },
  failed: {
    label: 'Failed',
    accent: '#dc2626',
    border: '#fca5a5',
    fill: '#fff9f9',
    badgeFill: '#fef2f2',
    badgeText: '#b91c1c',
    textClass: 'text-red-700',
  },
  rejected: {
    label: 'Rejected',
    accent: '#dc2626',
    border: '#fca5a5',
    fill: '#fff9f9',
    badgeFill: '#fef2f2',
    badgeText: '#b91c1c',
    textClass: 'text-red-700',
  },
  skipped: {
    label: 'Skipped',
    accent: '#64748b',
    border: '#cbd5e1',
    fill: '#f8fafc',
    badgeFill: '#f1f5f9',
    badgeText: '#475569',
    textClass: 'text-slate-600',
  },
  pending: {
    label: 'Pending',
    accent: '#94a3b8',
    border: '#e2e8f0',
    fill: '#ffffff',
    badgeFill: '#f1f5f9',
    badgeText: '#475569',
    textClass: 'text-slate-600',
  },
};

const EDGE_COLOR: Record<WorkflowEdgeState, string> = {
  completed: '#059669',
  active: '#2563eb',
  blocked: '#dc2626',
  pending: '#94a3b8',
};

function wrapSvgText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return ['Untitled step'];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        break;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    } else {
      lines.push(`${word.slice(0, maxCharsPerLine - 1)}…`);
      if (lines.length === maxLines) {
        break;
      }
      current = '';
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Indicate truncation if remaining words could not fit
  const joinedLength = lines.join(' ').length;
  if (lines.length === maxLines && joinedLength < cleaned.length) {
    const last = lines[maxLines - 1];
    if (!last.endsWith('…')) {
      lines[maxLines - 1] =
        last.length >= maxCharsPerLine - 1
          ? `${last.slice(0, maxCharsPerLine - 2)}…`
          : `${last}…`;
    }
  }

  return lines;
}

function truncateLabel(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(1, maxLength - 1))}…`;
}

function formatTaskStatusLabel(status: AutonomousTask['status']): string {
  switch (status) {
    case 'awaiting_approval':
      return 'Waiting Approval';
    case 'paused':
      return 'Paused';
    case 'running':
      return 'Running';
    case 'planning':
      return 'Planning';
    case 'scheduled':
      return 'Scheduled';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Pending';
  }
}

function renderTaskStatusBadge(status: AutonomousTask['status']) {
  switch (status) {
    case 'completed':
      return <span className="font-medium text-emerald-700">Completed</span>;
    case 'running':
    case 'planning':
      return <span className="font-medium text-[#1d4ed8]">{formatTaskStatusLabel(status)}</span>;
    case 'awaiting_approval':
    case 'paused':
      return <span className="font-medium text-amber-700">{formatTaskStatusLabel(status)}</span>;
    case 'scheduled':
      return <span className="font-medium text-[#1d4ed8]">Scheduled</span>;
    case 'failed':
    case 'cancelled':
      return <span className="font-medium text-red-700">{formatTaskStatusLabel(status)}</span>;
    default:
      return <span className="font-medium text-slate-600">Pending</span>;
  }
}

export function WorkflowFlowChart({
  tasks,
  preferredTaskId,
  onSelectTask,
  onApproveStep,
  onResumeTask,
  onRunObjective,
  isBusy = false,
}: WorkflowFlowChartProps) {
  const { activeTasks, inactiveTasks } = useMemo(
    () => partitionWorkflowTasks(tasks),
    [tasks]
  );

  const [scopeMode, setScopeMode] = useState<ScopeMode>('active');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(preferredTaskId ?? null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [quickObjective, setQuickObjective] = useState('');

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const fittedTaskKeyRef = useRef<string>('');

  // Keep scope synced when jumping directly from a task in the Tasks tab
  useEffect(() => {
    if (!preferredTaskId) return;
    setSelectedTaskId(preferredTaskId);
    const isActive = activeTasks.some((t) => t.id === preferredTaskId);
    if (!isActive && tasks.some((t) => t.id === preferredTaskId)) {
      setScopeMode('all');
    }
  }, [preferredTaskId, activeTasks, tasks]);

  const visibleTasks = scopeMode === 'active' ? activeTasks : tasks;

  const selectedTask = useMemo(() => {
    if (visibleTasks.length === 0) return null;
    return visibleTasks.find((t) => t.id === selectedTaskId) ?? visibleTasks[0];
  }, [visibleTasks, selectedTaskId]);

  const graph = useMemo(
    () => (selectedTask ? buildWorkflowFlowGraph(selectedTask) : null),
    [selectedTask]
  );

  const progress = useMemo(
    () => (selectedTask ? summarizeWorkflowProgress(selectedTask) : null),
    [selectedTask]
  );

  // Pick a meaningful default step whenever the selected task changes or steps update
  useEffect(() => {
    if (!selectedTask || selectedTask.steps.length === 0) {
      setSelectedStepId(null);
      return;
    }
    const stillValid = selectedTask.steps.some((s) => s.id === selectedStepId);
    if (stillValid) return;

    const priorityStep =
      selectedTask.steps.find((s) => s.status === 'awaiting_approval') ??
      selectedTask.steps.find((s) => s.status === 'running') ??
      selectedTask.steps.find((s) => s.status === 'failed' || s.status === 'rejected') ??
      selectedTask.steps[0];
    setSelectedStepId(priorityStep?.id ?? null);
  }, [selectedTask, selectedStepId]);

  const selectedStep: ExecutionStep | null = useMemo(() => {
    if (!selectedTask || !selectedStepId) return null;
    return selectedTask.steps.find((s) => s.id === selectedStepId) ?? null;
  }, [selectedTask, selectedStepId]);

  const selectedNodeMeta: WorkflowGraphNode | null = useMemo(() => {
    if (!graph || !selectedStepId) return null;
    return graph.nodes.find((n) => n.id === selectedStepId) ?? null;
  }, [graph, selectedStepId]);

  const stepById = useMemo(() => {
    return new Map((selectedTask?.steps ?? []).map((s) => [s.id, s]));
  }, [selectedTask]);

  const fitGraphToContainer = useCallback(
    (animate = true) => {
      const svgEl = svgRef.current;
      const containerEl = canvasContainerRef.current;
      const zoom = zoomBehaviorRef.current;
      if (!svgEl || !containerEl || !zoom || !graph || graph.nodes.length === 0) return;

      const rect = containerEl.getBoundingClientRect();
      const availWidth = Math.max(320, rect.width || 680);
      const availHeight = Math.max(240, rect.height || 360);

      const scaleX = (availWidth - 24) / graph.width;
      const scaleY = (availHeight - 24) / graph.height;
      const scale = Math.max(0.2, Math.min(1.15, Math.min(scaleX, scaleY)));
      const tx = Math.round((availWidth - graph.width * scale) / 2);
      const ty = Math.round((availHeight - graph.height * scale) / 2);

      const transform = d3.zoomIdentity.translate(tx, ty).scale(scale);
      const selection = d3.select(svgEl);
      if (animate) {
        selection.transition().duration(220).call(zoom.transform, transform);
      } else {
        selection.call(zoom.transform, transform);
      }
      setZoomPercent(Math.round(scale * 100));
    },
    [graph]
  );

  useEffect(() => {
    const containerEl = canvasContainerRef.current;
    if (!containerEl || typeof ResizeObserver === 'undefined') return;
    let prevWidth = Math.round(containerEl.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const nextWidth = Math.round(entries[0]?.contentRect.width ?? 0);
      if (nextWidth > 0 && Math.abs(nextWidth - prevWidth) > 12) {
        prevWidth = nextWidth;
        fitGraphToContainer(false);
      }
    });
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [fitGraphToContainer]);

  const handleStepZoom = useCallback((factor: number) => {
    const svgEl = svgRef.current;
    const zoom = zoomBehaviorRef.current;
    if (!svgEl || !zoom) return;
    d3.select(svgEl).transition().duration(180).call(zoom.scaleBy, factor);
  }, []);

  // Render D3 DAG flow chart whenever graph or selectedStepId updates
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !graph || graph.nodes.length === 0) return;

    const svg = d3.select(svgEl);

    // Ensure structural layers exist once
    let defs = svg.select<SVGDefsElement>('defs.workflow-defs');
    if (defs.empty()) {
      defs = svg.append('defs').attr('class', 'workflow-defs');

      const pattern = defs
        .append('pattern')
        .attr('id', 'workflow-dot-grid')
        .attr('width', 20)
        .attr('height', 20)
        .attr('patternUnits', 'userSpaceOnUse');
      pattern
        .append('circle')
        .attr('cx', 1.5)
        .attr('cy', 1.5)
        .attr('r', 1)
        .attr('fill', '#cbd5e1')
        .attr('opacity', 0.65);

      const filter = defs
        .append('filter')
        .attr('id', 'workflow-node-shadow')
        .attr('x', '-8%')
        .attr('y', '-12%')
        .attr('width', '116%')
        .attr('height', '132%');
      filter
        .append('feDropShadow')
        .attr('dx', 0)
        .attr('dy', 2)
        .attr('stdDeviation', 3)
        .attr('flood-color', '#0f172a')
        .attr('flood-opacity', 0.06);

      (Object.entries(EDGE_COLOR) as Array<[WorkflowEdgeState, string]>).forEach(
        ([state, color]) => {
          const marker = defs
            .append('marker')
            .attr('id', `workflow-arrow-${state}`)
            .attr('viewBox', '0 0 10 10')
            .attr('refX', 8)
            .attr('refY', 5)
            .attr('markerWidth', 6)
            .attr('markerHeight', 6)
            .attr('orient', 'auto');
          marker.append('path').attr('d', 'M 0 1.5 L 8.5 5 L 0 8.5 z').attr('fill', color);
        }
      );
    }

    let bgRect = svg.select<SVGRectElement>('rect.workflow-grid-bg');
    if (bgRect.empty()) {
      bgRect = svg
        .append('rect')
        .attr('class', 'workflow-grid-bg')
        .attr('width', '100%')
        .attr('height', '100%')
        .attr('fill', 'url(#workflow-dot-grid)');
    }

    let viewport = svg.select<SVGGElement>('g.workflow-viewport');
    if (viewport.empty()) {
      viewport = svg.append('g').attr('class', 'workflow-viewport');
      viewport.append('g').attr('class', 'workflow-edges');
      viewport.append('g').attr('class', 'workflow-nodes');
    }

    // Bind D3 zoom & pan behavior
    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 2.2])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        viewport.attr('transform', event.transform.toString());
        setZoomPercent(Math.round(event.transform.k * 100));
      });

    zoomBehaviorRef.current = zoomBehavior;
    svg.call(zoomBehavior);

    // Draw dependency Bezier curves via D3 linkHorizontal
    const linkGenerator = d3
      .linkHorizontal<WorkflowGraphEdge, [number, number]>()
      .source((d) => [d.sourceX, d.sourceY])
      .target((d) => [d.targetX, d.targetY])
      .x((p) => p[0])
      .y((p) => p[1]);

    const edgesLayer = viewport.select<SVGGElement>('g.workflow-edges');
    const edgePaths = edgesLayer
      .selectAll<SVGPathElement, WorkflowGraphEdge>('path.workflow-edge')
      .data(graph.edges, (d) => d.id)
      .join('path')
      .attr('class', (d) =>
        `workflow-edge workflow-edge--${d.state}${
          d.state === 'active' ? ' workflow-edge-animated' : ''
        }`
      )
      .attr('d', (d) => linkGenerator(d) ?? '')
      .attr('fill', 'none')
      .attr('marker-end', (d) => `url(#workflow-arrow-${d.state})`)
      .attr('stroke', (d) => EDGE_COLOR[d.state])
      .attr('stroke-dasharray', (d) => {
        if (d.state === 'active') return '7 5';
        if (d.state === 'blocked') return '5 4';
        return null;
      })
      .attr('stroke-width', (d) => {
        const connectedToSelected =
          selectedStepId !== null &&
          (d.sourceId === selectedStepId || d.targetId === selectedStepId);
        if (connectedToSelected) return 3;
        return d.state === 'active' ? 2.4 : 2;
      })
      .attr('opacity', (d) => {
        if (!selectedStepId) return 0.92;
        return d.sourceId === selectedStepId || d.targetId === selectedStepId ? 1 : 0.4;
      });

    edgePaths.selectAll('title').remove();
    edgePaths
      .append('title')
      .text((d) => `${d.sourceId} → ${d.targetId} (${d.state})`);

    // Draw interactive step node cards
    const nodesLayer = viewport.select<SVGGElement>('g.workflow-nodes');
    const nodeGroups = nodesLayer
      .selectAll<SVGGElement, WorkflowGraphNode>('g.workflow-node')
      .data(graph.nodes, (d) => d.id)
      .join('g')
      .attr('class', 'workflow-node')
      .attr('data-step-id', (d) => d.id)
      .attr('data-step-status', (d) => d.step.status)
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr(
        'aria-label',
        (d) =>
          `Step ${d.step.order}: ${d.step.title} (${STEP_STYLE[d.step.status].label})`
      )
      .style('cursor', 'pointer')
      .on('click', (_event, d) => {
        setSelectedStepId(d.id);
      })
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setSelectedStepId(d.id);
        }
      });

    // Rebuild inner node contents deterministically so status transitions stay crisp
    nodeGroups.selectAll('*').remove();

    nodeGroups.each(function renderNodeCard(d) {
      const g = d3.select(this);
      const style = STEP_STYLE[d.step.status];
      const isSelected = d.id === selectedStepId;

      if (isSelected) {
        g.append('rect')
          .attr('x', -3)
          .attr('y', -3)
          .attr('width', d.width + 6)
          .attr('height', d.height + 6)
          .attr('rx', 14)
          .attr('fill', 'none')
          .attr('stroke', '#2563eb')
          .attr('stroke-width', 2)
          .attr('opacity', 0.35);
      }

      // Main card surface
      g.append('rect')
        .attr('x', 0)
        .attr('y', 0)
        .attr('width', d.width)
        .attr('height', d.height)
        .attr('rx', 11)
        .attr('fill', style.fill)
        .attr('stroke', isSelected ? '#2563eb' : style.border)
        .attr('stroke-width', isSelected ? 2 : 1.25)
        .attr('filter', 'url(#workflow-node-shadow)');

      // Left vertical status accent stripe
      g.append('rect')
        .attr('x', 0)
        .attr('y', 6)
        .attr('width', 5)
        .attr('height', d.height - 12)
        .attr('rx', 2.5)
        .attr('fill', style.accent);

      // Step order & status header row
      g.append('text')
        .attr('x', 14)
        .attr('y', 22)
        .attr('fill', '#0f172a')
        .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
        .attr('font-size', '11px')
        .attr('font-weight', '700')
        .text(`#${d.step.order}`);

      const badgeWidth = Math.min(112, style.label.length * 6.2 + 16);
      g.append('rect')
        .attr('x', 36)
        .attr('y', 10)
        .attr('width', badgeWidth)
        .attr('height', 18)
        .attr('rx', 4)
        .attr('fill', style.badgeFill);

      g.append('text')
        .attr('x', 42)
        .attr('y', 22)
        .attr('fill', style.badgeText)
        .attr('font-family', 'DM Sans, ui-sans-serif, sans-serif')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .text(style.label);

      // Optional Approval gate & dependency badges on top-right
      let rightCursor = d.width - 10;
      if (d.step.requiresApproval) {
        const gateLabel = 'GATE';
        const gateW = 34;
        g.append('rect')
          .attr('x', rightCursor - gateW)
          .attr('y', 10)
          .attr('width', gateW)
          .attr('height', 18)
          .attr('rx', 4)
          .attr('fill', '#fef3c7')
          .attr('stroke', '#fcd34d')
          .attr('stroke-width', 0.8);
        g.append('text')
          .attr('x', rightCursor - gateW / 2)
          .attr('y', 22)
          .attr('text-anchor', 'middle')
          .attr('fill', '#b45309')
          .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
          .attr('font-size', '9px')
          .attr('font-weight', '700')
          .text(gateLabel);
        rightCursor -= gateW + 4;
      }

      if (d.dependencyCount > 0) {
        const depLabel = `←${d.dependencyCount}`;
        const depW = 26;
        g.append('rect')
          .attr('x', rightCursor - depW)
          .attr('y', 10)
          .attr('width', depW)
          .attr('height', 18)
          .attr('rx', 4)
          .attr('fill', '#f1f5f9');
        g.append('text')
          .attr('x', rightCursor - depW / 2)
          .attr('y', 22)
          .attr('text-anchor', 'middle')
          .attr('fill', '#475569')
          .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
          .attr('font-size', '9px')
          .attr('font-weight', '600')
          .text(depLabel);
      }

      // Wrapped 2-line step title
      const titleLines = wrapSvgText(d.step.title, 28, 2);
      const titleEl = g
        .append('text')
        .attr('x', 14)
        .attr('y', 46)
        .attr('fill', '#0f172a')
        .attr('font-family', 'Plus Jakarta Sans, ui-sans-serif, sans-serif')
        .attr('font-size', '12.5px')
        .attr('font-weight', '600');

      titleLines.forEach((line, idx) => {
        titleEl
          .append('tspan')
          .attr('x', 14)
          .attr('dy', idx === 0 ? 0 : 16)
          .text(line);
      });

      // Bottom metadata: specialized agent + tool
      g.append('line')
        .attr('x1', 14)
        .attr('y1', d.height - 26)
        .attr('x2', d.width - 12)
        .attr('y2', d.height - 26)
        .attr('stroke', '#f1f5f9')
        .attr('stroke-width', 1);

      const compactAgentName = d.agentName.replace(/\s+Agent$/i, '');
      g.append('text')
        .attr('x', 14)
        .attr('y', d.height - 10)
        .attr('fill', '#475569')
        .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
        .attr('font-size', '9.5px')
        .text(truncateLabel(`${compactAgentName} · ${d.step.toolName}`, 36));

      // Connection port dots
      if (d.dependencyCount > 0) {
        g.append('circle')
          .attr('cx', 0)
          .attr('cy', d.height / 2)
          .attr('r', 3.5)
          .attr('fill', '#ffffff')
          .attr('stroke', style.accent)
          .attr('stroke-width', 1.6);
      }
      if (d.dependentIds.length > 0) {
        g.append('circle')
          .attr('cx', d.width)
          .attr('cy', d.height / 2)
          .attr('r', 3.5)
          .attr('fill', style.accent)
          .attr('stroke', '#ffffff')
          .attr('stroke-width', 1.2);
      }
    });

    // Auto-fit once when switching to a task or when steps first appear
    const fitKey = `${graph.taskId}:${graph.nodes.length}`;
    if (fittedTaskKeyRef.current !== fitKey) {
      fittedTaskKeyRef.current = fitKey;
      fitGraphToContainer(false);
    }
  }, [graph, selectedStepId, fitGraphToContainer]);

  const handleQuickLaunch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickObjective.trim();
    if (!trimmed || isBusy || !onRunObjective) return;
    setQuickObjective('');
    setScopeMode('active');
    onRunObjective(trimmed);
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Scope Switcher, Workflow Selector, Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/75 p-2.5 sm:px-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScopeMode('active')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                scopeMode === 'active'
                  ? 'bg-[#eef5fe] text-[#1d4ed8]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active Workflows ({activeTasks.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('all')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                scopeMode === 'all'
                  ? 'bg-[#eef5fe] text-[#1d4ed8]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Workflows ({tasks.length})
            </button>
          </div>

          {visibleTasks.length > 0 && (
            <select
              aria-label="Select workflow for flow chart"
              value={selectedTask?.id ?? ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTaskId(nextId);
                onSelectTask?.(nextId);
              }}
              className="max-w-xs rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#2563eb] focus:outline-none sm:max-w-md"
            >
              {visibleTasks.map((task) => (
                <option key={task.id} value={task.id}>
                  [{formatTaskStatusLabel(task.status)}] {truncateLabel(task.objective, 64)} ({task.steps.length} steps)
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Zoom Controls */}
        {graph && graph.nodes.length > 0 && (
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs">
            <button
              type="button"
              onClick={() => handleStepZoom(0.85)}
              aria-label="Zoom out workflow graph"
              className="rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="w-11 text-center font-mono text-[11px] text-slate-600 tabular-nums">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => handleStepZoom(1.18)}
              aria-label="Zoom in workflow graph"
              className="rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              onClick={() => fitGraphToContainer(true)}
              aria-label="Fit workflow graph to screen"
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>Fit</span>
            </button>
          </div>
        )}
      </div>

      {/* Empty State when no workflows match current scope */}
      {!selectedTask ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-6 text-center space-y-4">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#1d4ed8]">
            <GitBranch className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {scopeMode === 'active'
                ? 'No active autonomous workflows running right now'
                : 'No autonomous workflows recorded yet'}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {scopeMode === 'active' && inactiveTasks.length > 0
                ? `Launch a new objective below to watch live multi-step execution, or inspect your ${inactiveTasks.length} completed/past workflows.`
                : 'Launch an autonomous objective below to generate a multi-step DAG workflow and inspect dependencies in real time.'}
            </p>
          </div>

          {onRunObjective && (
            <form
              onSubmit={handleQuickLaunch}
              className="mx-auto flex max-w-xl flex-col gap-2 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={quickObjective}
                onChange={(e) => setQuickObjective(e.target.value)}
                disabled={isBusy}
                aria-label="Launch workflow objective from flow chart"
                placeholder="e.g. Analyze quarterly risks and email summary for approval..."
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isBusy || !quickObjective.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Launch Workflow</span>
              </button>
            </form>
          )}

          {scopeMode === 'active' && inactiveTasks.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <span>Show All Workflows ({tasks.length})</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Selected Workflow Summary & Legend */}
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {renderTaskStatusBadge(selectedTask.status)}
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {progress?.completed ?? 0}/{progress?.total ?? 0} completed
                  </span>
                  {progress && progress.awaitingApproval > 0 && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] font-medium text-amber-700">
                        {progress.awaitingApproval} awaiting approval
                      </span>
                    </>
                  )}
                  {progress && progress.running > 0 && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] font-medium text-[#1d4ed8]">
                        {progress.running} running
                      </span>
                    </>
                  )}
                  {graph && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {graph.layerCount} stages · {graph.edges.length} dependencies
                      </span>
                    </>
                  )}
                </div>
                <h3 className="mt-1 text-sm font-semibold text-slate-900">
                  {selectedTask.objective}
                </h3>
              </div>

              {(selectedTask.status === 'paused' ||
                selectedTask.status === 'failed' ||
                selectedTask.status === 'cancelled') && (
                <button
                  type="button"
                  onClick={() => onResumeTask(selectedTask.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#2563eb] bg-[#eef5fe] px-2.5 py-1 text-xs font-medium text-[#1d4ed8] hover:bg-[#dcebfb] shrink-0"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>Resume Workflow</span>
                </button>
              )}
            </div>

            {/* Crisp Color Legend */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
                <span>Completed</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#2563eb]" aria-hidden="true" />
                <span>Running</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-600" aria-hidden="true" />
                <span>Waiting Approval</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-red-600" aria-hidden="true" />
                <span>Failed / Blocked</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-400" aria-hidden="true" />
                <span>Pending</span>
              </span>
              <span className="ml-auto hidden font-mono text-[10px] text-slate-400 sm:inline">
                Drag canvas to pan · Scroll or toolbar to zoom · Click step node to inspect
              </span>
            </div>
          </div>

          {/* Main Graph Canvas + Step Inspector Split */}
          {selectedTask.steps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-8 text-center text-xs text-slate-600">
              {selectedTask.status === 'scheduled'
                ? 'Workflow steps will be planned automatically when this scheduled job triggers.'
                : 'Planning workflow steps and dependency graph...'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* D3 SVG Canvas */}
              <div className="space-y-2 lg:col-span-8">
                <div
                  ref={canvasContainerRef}
                  className="relative h-[320px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 sm:h-[380px]"
                >
                  <svg
                    ref={svgRef}
                    role="img"
                    aria-label={`D3 workflow dependency graph for ${selectedTask.objective}`}
                    className="h-full w-full select-none touch-none"
                  />
                </div>

                {/* Accessible Compact Step Index Strip */}
                <div
                  aria-label="Workflow steps index"
                  className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs"
                >
                  {selectedTask.steps.map((step) => {
                    const st = STEP_STYLE[step.status];
                    const isSelected = step.id === selectedStepId;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => setSelectedStepId(step.id)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                          isSelected
                            ? 'border-[#2563eb] bg-[#eef5fe] text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: st.accent }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-[11px] text-slate-500">
                          #{step.order}
                        </span>
                        <span>{truncateLabel(step.title, 22)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step Inspector Panel */}
              <div className="lg:col-span-4">
                {selectedStep ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-semibold text-slate-900">
                            Step #{selectedStep.order}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className={`font-semibold ${STEP_STYLE[selectedStep.status].textClass}`}>
                            {STEP_STYLE[selectedStep.status].label}
                          </span>
                        </div>
                        <h4 className="mt-1 text-sm font-semibold text-slate-900">
                          {selectedStep.title}
                        </h4>
                      </div>
                      {selectedStep.status === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
                      ) : selectedStep.status === 'awaiting_approval' ? (
                        <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
                      ) : selectedStep.status === 'failed' || selectedStep.status === 'rejected' ? (
                        <XCircle className="h-4 w-4 text-red-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-slate-700">
                      {selectedStep.description}
                    </p>

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-[11px]">
                      <div>
                        <div className="text-slate-500">Agent</div>
                        <div className="font-medium text-slate-900">
                          {getAgentProfile(selectedStep.agentId).name}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Tool</div>
                        <div className="font-mono text-slate-900 truncate" title={selectedStep.toolName}>
                          {selectedStep.toolName}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Attempts</div>
                        <div className="font-mono text-slate-900">
                          {selectedStep.attempts}/{selectedStep.maxRetries + 1}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Approval Gate</div>
                        <div className="font-medium text-slate-900">
                          {selectedStep.requiresApproval ? 'Required' : 'Automatic'}
                        </div>
                      </div>
                    </div>

                    {/* Dependencies */}
                    <div className="space-y-1.5 text-xs">
                      <div className="text-[11px] font-semibold text-slate-700">
                        Depends On ({selectedStep.dependsOn.length})
                      </div>
                      {selectedStep.dependsOn.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          Root step — starts immediately with no upstream prerequisites.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selectedStep.dependsOn.map((depId) => {
                            const dep = stepById.get(depId);
                            if (!dep) return null;
                            return (
                              <button
                                key={depId}
                                type="button"
                                onClick={() => setSelectedStepId(dep.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:border-[#2563eb] hover:bg-[#eef5fe]"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: STEP_STYLE[dep.status].accent }}
                                  aria-hidden="true"
                                />
                                <span className="font-mono">#{dep.order}</span>
                                <span>{truncateLabel(dep.title, 20)}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {selectedNodeMeta && selectedNodeMeta.dependentIds.length > 0 && (
                      <div className="space-y-1.5 text-xs">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Unlocks Downstream ({selectedNodeMeta.dependentIds.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedNodeMeta.dependentIds.map((childId) => {
                            const child = stepById.get(childId);
                            if (!child) return null;
                            return (
                              <button
                                key={childId}
                                type="button"
                                onClick={() => setSelectedStepId(child.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 hover:border-[#2563eb] hover:bg-[#eef5fe]"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: STEP_STYLE[child.status].accent }}
                                  aria-hidden="true"
                                />
                                <span className="font-mono">#{child.order}</span>
                                <span>{truncateLabel(child.title, 20)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Approval Action Box */}
                    {selectedStep.status === 'awaiting_approval' && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 space-y-2">
                        <div className="flex items-start gap-1.5 text-xs text-amber-900">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {selectedStep.approvalReason ??
                              'Human approval is required before executing this external or sensitive action.'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onApproveStep(selectedTask.id, selectedStep.id, 'approved')
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-[#2563eb] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1d4ed8]"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Approve & Execute</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onApproveStep(selectedTask.id, selectedStep.id, 'rejected')
                            }
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Output / Error Inspector */}
                    {selectedStep.error && (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-800">
                        <span className="font-semibold">Error: </span>
                        {selectedStep.error}
                      </div>
                    )}

                    {selectedStep.output && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Execution Output
                        </div>
                        <pre className="max-h-36 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[10.5px] leading-relaxed text-slate-700">
                          {JSON.stringify(selectedStep.output, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                    Click any step node in the flow chart to inspect its dependencies, agent assignment, and live output.
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
