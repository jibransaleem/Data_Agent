import { useState } from 'react';
import { Check, CheckCircle2, Copy, Loader2, Play, XCircle } from 'lucide-react';
import type { EvalTestResult, RoadmapPhase, ServiceCatalogItem } from '../shared/types';

interface DeployTestingViewProps {
  dockerCompose: string;
  cicdStages: { step: string; title: string; subtitle: string }[];
  serviceCatalog: ServiceCatalogItem[];
  roadmap: RoadmapPhase[];
}

export function DeployTestingView({
  dockerCompose,
  cicdStages,
  serviceCatalog,
  roadmap,
}: DeployTestingViewProps) {
  const [subTab, setSubTab] = useState<'deploy' | 'testing' | 'catalog' | 'roadmap'>('testing');
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [evalOutput, setEvalOutput] = useState<{
    summary: { total: number; passed: number; failed: number; durationMs: number };
    results: EvalTestResult[];
  } | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const handleCopyCompose = async () => {
    try {
      await navigator.clipboard.writeText(dockerCompose);
    } catch {
      // Ignore clipboard restrictions
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRunTests = async () => {
    setRunning(true);
    setEvalError(null);
    try {
      const res = await fetch('/api/evals/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test run failed');
      setEvalOutput(data);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Test run failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="p-6 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Deploy, testing & catalog
          </h1>
          <p className="text-sm text-slate-600">
            Mirrors frames 4–7 of the Miro architecture board: CI/CD pipeline, Docker Compose topology, live contract tests, service ownership, and build roadmap.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['testing', 'Testing & evals'],
              ['deploy', 'Deployment'],
              ['catalog', 'Service catalog'],
              ['roadmap', 'Roadmap'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'testing' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">Live contract, security & smoke test suite</h2>
              <p className="text-xs text-slate-600">
                Cheap tests run on every pull request. Evals and load tests gate a release. Run this suite live against the current backend right now.
              </p>
            </div>
            <button
              type="button"
              disabled={running}
              onClick={handleRunTests}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run test suite
            </button>
          </div>

          {evalError && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md p-4">
              {evalError}
            </div>
          )}

          {evalOutput ? (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900">
                  {evalOutput.summary.passed} of {evalOutput.summary.total} checks passed
                </span>
                <span className="font-mono text-slate-500 tabular-nums">
                  {evalOutput.summary.failed} failed · {evalOutput.summary.durationMs}ms total
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {evalOutput.results.map((r) => (
                  <div key={r.id} className="px-4 py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {r.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-medium text-slate-900">{r.name}</div>
                        <div className="text-xs text-slate-500">{r.description}</div>
                        <div className="text-xs font-mono text-slate-700 pt-1">{r.evidence}</div>
                      </div>
                    </div>
                    <div className="text-xs font-mono text-slate-500 shrink-0 tabular-nums text-right">
                      <div>{r.suite}</div>
                      <div>{r.durationMs}ms</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              Click <strong className="font-medium text-slate-700">Run test suite</strong> to verify A2A Agent Cards, SQL injection blocking, the September 2026 anomaly query, File Store URLs, and Dashboard Studio integrity.
            </div>
          )}
        </div>
      )}

      {subTab === 'deploy' && (
        <div className="space-y-6">
          {/* 6-Stage CI/CD Pipeline */}
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">CI/CD pipeline</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {cicdStages.map((s) => (
                <div key={s.step} className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
                  <div className="text-xs font-mono text-blue-600 font-medium">Stage {s.step}</div>
                  <div className="text-sm font-semibold text-slate-900 leading-snug">{s.title}</div>
                  <div className="text-xs text-slate-500 leading-relaxed">{s.subtitle}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Docker Compose */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">docker-compose.yml (simplified)</div>
                <div className="text-xs text-slate-500">
                  One container per agent. Only nginx exposes port 443.
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCompose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy YAML'}
              </button>
            </div>
            <pre className="bg-slate-950 text-slate-100 text-xs font-mono p-5 overflow-x-auto leading-relaxed">
              {dockerCompose}
            </pre>
          </div>
        </div>
      )}

      {subTab === 'catalog' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
            Each service has its own Dockerfile, health endpoint, tests, and only the secrets it needs.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 bg-white">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Service</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Port</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Exposure</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Owner</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Credentials</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Health check</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-slate-600">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {serviceCatalog.map((item) => (
                  <tr key={item.service} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 whitespace-nowrap">{item.service}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">{item.port}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{item.public ? 'Public' : 'Internal'}</td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{item.owner}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">{item.credentials}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-blue-600 whitespace-nowrap">{item.health}</td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{item.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'roadmap' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {roadmap.map((phase) => (
            <div key={phase.phase} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-slate-500">{phase.phase}</span>
                <span
                  className={`font-medium ${
                    phase.status === 'completed'
                      ? 'text-emerald-700'
                      : phase.status === 'active'
                      ? 'text-blue-700'
                      : 'text-slate-500'
                  }`}
                >
                  {phase.status === 'completed' ? 'Completed' : phase.status === 'active' ? 'In progress' : 'Planned'}
                </span>
              </div>
              <h2 className="text-base font-semibold text-slate-900">{phase.title}</h2>
              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4 leading-relaxed">
                {phase.deliverables.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <div className="pt-2.5 border-t border-slate-100 text-xs text-slate-500">
                <strong className="font-medium text-slate-700">Exit criteria:</strong> {phase.exitCriteria}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
