import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  PlugZap,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import type { EnterpriseRole } from '../lib/securityGuard';
import {
  fetchConnectorsApi,
  fetchDocsManifestApi,
  testConnectorApi,
  type ConnectorTestResult,
  type DocsManifestResponse,
  type EvaluatedConnector,
} from '../lib/phase2Client';

interface IntegrationsDocsPanelProps {
  userRole: EnterpriseRole;
}

export function IntegrationsDocsPanel({ userRole }: IntegrationsDocsPanelProps) {
  const canTest = userRole === 'admin' || userRole === 'architect';

  const [subView, setSubView] = useState<'connectors' | 'architecture' | 'api' | 'releases' | 'ops'>(
    'connectors'
  );
  const [connectors, setConnectors] = useState<EvaluatedConnector[]>([]);
  const [docs, setDocs] = useState<DocsManifestResponse | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ConnectorTestResult>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, d] = await Promise.all([fetchConnectorsApi(), fetchDocsManifestApi()]);
      setConnectors(c);
      setDocs(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ecosystem information.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleTest = async (id: string) => {
    setTestingId(id);
    setError(null);
    try {
      const res = await testConnectorApi(id);
      setTestResults((prev) => ({ ...prev, [id]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connector configuration check failed.');
    } finally {
      setTestingId(null);
    }
  };

  const configuredCount = connectors.filter((c) => c.configured).length;

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'connectors', label: `Connectors (${configuredCount}/${connectors.length})` },
              { id: 'architecture', label: 'Architecture' },
              { id: 'api', label: 'API Reference' },
              { id: 'releases', label: 'Releases & Rollback' },
              { id: 'ops', label: 'Runbooks & Checklist' },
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
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAll()}
          className="inline-flex whitespace-nowrap items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* 10 Modular Connectors */}
      {subView === 'connectors' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600">
            <strong className="text-slate-800">Isolated Server Credentials:</strong> Each connector
            reads its own dedicated server environment variables (see <span className="font-mono">.env.example</span>).
            Secrets are never entered or displayed in the browser. Config tests validate HTTPS and
            private-network safeguards without fabricating live vendor sync data.
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {connectors.map((c) => {
              const test = testResults[c.id];
              return (
                <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <PlugZap className="h-3.5 w-3.5 text-[#2563eb]" />
                        {c.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.category} · {c.protocol} · {c.authMethod}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[10px] font-bold uppercase shrink-0 ${
                        c.status === 'configured'
                          ? 'text-emerald-700'
                          : c.status === 'partial'
                            ? 'text-amber-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {c.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="font-mono text-[10px] text-slate-500">
                    Env: {c.endpointEnvVar} · creds {c.credentialsConfiguredCount}/{c.credentialsRequiredCount}
                    {c.endpointHost ? ` · host ${c.endpointHost}` : ''}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    <span className="font-mono text-[10px] text-slate-500">{c.isolatedScope}</span>
                    {c.approvalRequiredForWrites ? ' · Writes require approval gate' : ''}
                  </p>
                  {c.notes && <p className="text-[11px] text-slate-500">{c.notes}</p>}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="truncate text-[10px] text-slate-400">
                      {(c.supportedCapabilities ?? []).slice(0, 3).join(' · ')}
                    </span>
                    {canTest && (
                      <button
                        type="button"
                        disabled={testingId === c.id}
                        onClick={() => void handleTest(c.id)}
                        className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-[#eef5fe] disabled:opacity-50"
                      >
                        {testingId === c.id && <Loader2 className="h-3 w-3 animate-spin" />}
                        Test Config
                      </button>
                    )}
                  </div>

                  {test && (
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px]">
                      {test.checks.map((chk, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          {chk.passed ? (
                            <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                          ) : (
                            <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                          )}
                          <span className="text-slate-700">
                            <strong>{chk.label}:</strong> {chk.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Architecture */}
      {subView === 'architecture' && docs && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Version</div>
              <div className="mt-1 font-mono text-xs font-bold text-slate-900">
                {docs.manifest.version}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                {docs.manifest.releaseDate}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Specialists</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {docs.specialistsCount} domain + {docs.executionAgentsCount} worker
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Deliverables</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {docs.deliverableTemplatesCount} templates
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Knowledge Docs</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {docs.knowledgeDocsCount} indexed
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {docs.manifest.architectureSummary.map((line, idx) => {
              const colonIdx = line.indexOf(':');
              const label = colonIdx > 0 ? line.slice(0, colonIdx) : `Layer ${idx + 1}`;
              const detail = colonIdx > 0 ? line.slice(colonIdx + 1).trim() : line;
              return (
                <div
                  key={label}
                  className="flex flex-col gap-1 p-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <div className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-slate-900">
                    <Server className="h-3.5 w-3.5 text-[#2563eb]" />
                    {label}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 sm:flex-1 sm:text-right">
                    {detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* API Reference */}
      {subView === 'api' && docs && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
          {docs.manifest.apiGroups.map((grp) => (
            <div key={grp.group} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold text-slate-900">{grp.group}</span>
                <span className="font-mono text-[10px] text-slate-500">{grp.auth}</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-slate-700">
                {grp.endpoints.map((ep) => (
                  <li key={`${ep.method}_${ep.path}`} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <div className="font-mono font-semibold text-slate-900">
                      <span className="mr-1.5 text-[#1d4ed8]">{ep.method}</span>
                      {ep.path}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">{ep.purpose}</div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Release Notes & Rollback */}
      {subView === 'releases' && docs && (
        <div className="space-y-3 text-xs">
          {docs.manifest.releaseNotes.map((rel) => (
            <div key={rel.version} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold text-slate-900">{rel.version}</span>
                <span className="font-mono text-[10px] text-slate-400">{rel.date}</span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-slate-700">
                {rel.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <strong>Rollback strategy:</strong> {rel.rollbackStrategy}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Known Issues, Recovery Procedures & Deployment Checklist */}
      {subView === 'ops' && docs && (
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h4 className="font-bold text-slate-900">Known Limitations & Transparent Notes</h4>
            <div className="divide-y divide-slate-100">
              {docs.manifest.knownIssues.map((ki) => (
                <div key={ki.id} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2 font-semibold text-slate-800">
                    <span className="font-mono text-[10px] text-[#1d4ed8]">{ki.id}</span>
                    <span className="font-mono text-[10px] uppercase text-slate-400">
                      · {ki.severity}
                    </span>
                  </div>
                  <div className="mt-0.5 text-slate-700">{ki.summary}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    <strong>Guidance:</strong> {ki.workaround}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h4 className="font-bold text-slate-900">Recovery Procedures</h4>
            {docs.manifest.recoveryProcedures.map((rp) => (
              <div key={rp.scenario} className="space-y-1">
                <div className="font-semibold text-slate-800">{rp.scenario}</div>
                <ol className="list-decimal pl-5 space-y-0.5 text-slate-600">
                  {rp.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h4 className="font-bold text-slate-900">Production Deployment Checklist</h4>
            <ul className="space-y-1 text-slate-700">
              {docs.manifest.deploymentChecklist.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
