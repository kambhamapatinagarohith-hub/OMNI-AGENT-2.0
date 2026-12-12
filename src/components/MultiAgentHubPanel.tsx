import { useState, type FormEvent } from 'react';
import { AlertTriangle, Compass, Loader2, ShieldCheck } from 'lucide-react';
import {
  ENTERPRISE_SPECIALIST_AGENTS,
  type AgentRoutingDecision,
} from '../lib/multiAgentRouter';
import type {
  AgentPerformanceStat,
  SpecializedAgentProfile,
  ToolUsageStat,
} from '../lib/autonomous';
import { testAgentRoutingApi } from '../lib/phase2Client';

interface MultiAgentHubPanelProps {
  executionAgents: SpecializedAgentProfile[];
  agentPerformance: AgentPerformanceStat[];
  toolUsage: ToolUsageStat[];
  routingCounts?: Array<{ agentId: string; agentName: string; count: number }>;
}

const SAMPLE_PROMPTS = [
  'Analyze why our Workday Studio integration failed with HTTP 401 OAuth error and recommend fix',
  'Compare Workday HCM Hire BP vs ServiceNow HRSD Lifecycle Events onboarding without mixing configs',
  'Troubleshoot SAP S/4HANA FICO document posting error via SAP BTP Integration Suite',
  'Draft a Functional Design Document (FDD) for Oracle Fusion Procurement approval workflow',
];

export function MultiAgentHubPanel({
  executionAgents,
  agentPerformance,
  toolUsage,
  routingCounts = [],
}: MultiAgentHubPanelProps) {
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0]);
  const [decision, setDecision] = useState<AgentRoutingDecision | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const countMap = new Map(routingCounts.map((r) => [r.agentId, r.count]));
  const groups = Array.from(new Set(ENTERPRISE_SPECIALIST_AGENTS.map((a) => a.domainGroup)));

  const handleTest = async (e?: FormEvent, customPrompt?: string) => {
    e?.preventDefault();
    const target = (customPrompt ?? prompt).trim();
    if (!target) return;
    setTesting(true);
    setError(null);
    try {
      const res = await testAgentRoutingApi({ prompt: target });
      setDecision(res.decision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Routing test failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Central Orchestrator Router Tester */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Compass className="h-4 w-4 text-[#2563eb]" />
            Central Multi-Agent Orchestrator Tester
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            Test how incoming prompts route across all {ENTERPRISE_SPECIALIST_AGENTS.length} specialist
            agents while preserving strict vendor configuration isolation.
          </p>
        </div>

        <form onSubmit={(e) => void handleTest(e)} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter any enterprise ERP, CRM, HCM, or integration prompt…"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
          />
          <button
            type="submit"
            disabled={testing || !prompt.trim()}
            className="inline-flex whitespace-nowrap shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Route Prompt
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_PROMPTS.map((sample, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setPrompt(sample);
                void handleTest(undefined, sample);
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 transition-colors hover:border-[#2563eb] hover:bg-[#eef5fe] hover:text-[#1d4ed8]"
            >
              Sample {idx + 1}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        {decision && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  Primary Specialist:
                </span>{' '}
                <strong className="text-slate-900">{decision.primaryAgent.name}</strong>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#1d4ed8] tabular-nums">
                Confidence {Math.round(decision.confidence * 100)}%
              </span>
            </div>
            {decision.collaboratingAgents.length > 0 && (
              <div className="text-slate-700">
                <span className="font-semibold">Collaborating:</span>{' '}
                {decision.collaboratingAgents.map((a) => a.name).join(' · ')}
              </div>
            )}
            <div className="text-slate-600">
              <span className="font-semibold text-slate-700">Isolation rule:</span>{' '}
              {decision.primaryAgent.isolationRule}
            </div>
            {decision.platformIsolationWarning && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>{decision.platformIsolationWarning}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 13 Enterprise Specialist Agents Directory */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-500">
            Enterprise Domain Specialists ({ENTERPRISE_SPECIALIST_AGENTS.length})
          </h4>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
            <ShieldCheck className="h-3.5 w-3.5" /> Strict vendor isolation enforced
          </span>
        </div>

        {groups.map((group) => (
          <div key={group} className="space-y-2">
            <div className="text-xs font-semibold text-slate-800">{group}</div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {ENTERPRISE_SPECIALIST_AGENTS.filter((a) => a.domainGroup === group).map((agent) => {
                const routed = countMap.get(agent.id) ?? 0;
                return (
                  <div
                    key={agent.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{agent.name}</span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                        {routed} routed
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">{agent.mission}</p>
                    <div className="text-[10px] text-slate-500">
                      {agent.keyModules.join(' · ')}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Autonomous Execution Pipeline Agents (Preserved 8 Agents) */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-500">
          Autonomous Workflow Execution Agents ({executionAgents.length})
        </h4>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-[0.05em] text-slate-500">
              <tr>
                <th className="px-3.5 py-2">Agent</th>
                <th className="px-3.5 py-2">Role</th>
                <th className="px-3.5 py-2 text-right">Runs</th>
                <th className="px-3.5 py-2 text-right">Success</th>
                <th className="px-3.5 py-2 text-right">Avg Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {executionAgents.map((ag) => {
                const stat = agentPerformance.find((s) => s.agentId === ag.id);
                const total = stat ? stat.stepsCompleted + stat.stepsFailed : 0;
                const pct = stat && total > 0 ? stat.successRate : null;
                return (
                  <tr key={ag.id} className="hover:bg-slate-50/70">
                    <td className="px-3.5 py-2 font-semibold text-slate-900">{ag.name}</td>
                    <td className="px-3.5 py-2 text-slate-600">{ag.specialty}</td>
                    <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-700">
                      {total}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-700">
                      {pct !== null ? `${pct}%` : '—'}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-500">
                      {stat && stat.avgDurationMs > 0 ? `${(stat.avgDurationMs / 1000).toFixed(1)}s` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {toolUsage.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500">
              Tool Execution Breakdown
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
              {toolUsage.map((t) => (
                <div key={t.toolName} className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2">
                  <div className="truncate font-mono text-[11px] font-semibold text-slate-800">
                    {t.toolName}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {t.totalCalls} calls · {t.failed} failed
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
