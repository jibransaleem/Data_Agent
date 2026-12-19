import { useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AgentId, TraceRecord } from '../shared/types';

const LABEL_MAP: Record<AgentId, string> = {
  gateway: 'Gateway',
  orchestrator: 'Orchestrator',
  sql_analyst: 'SQL :8001',
  excel_agent: 'Excel :8002',
  dashboard_agent: 'Dashboard :8003',
  insights_agent: 'Insights :8004',
  judge: 'Judge',
};

interface TracesViewProps {
  traces: TraceRecord[];
  onRefresh: () => void;
  onGoToWorkbench: () => void;
}

export function TracesView({ traces, onRefresh, onGoToWorkbench }: TracesViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(traces[0]?.traceId ?? null);
  const selected = traces.find((t) => t.traceId === selectedId) ?? traces[0] ?? null;

  return (
    <div className="p-6 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Traces & observability</h1>
          <p className="text-sm text-slate-600">
            Real A2A request traces recorded by the Gateway. Every hop carries the same trace ID, duration, payload, artifact, and Judge score.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {traces.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg p-12 text-center space-y-3">
          <div className="text-sm font-medium text-slate-900">No traces recorded yet</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Run a question in the Workbench to capture live multi-agent hops, SQL queries executed, and Judge audit verdicts.
          </p>
          <button
            type="button"
            onClick={onGoToWorkbench}
            className="inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
          >
            Open Workbench
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
          {/* Trace list */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              Recent traces ({traces.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
              {traces.map((t) => (
                <button
                  key={t.traceId}
                  type="button"
                  onClick={() => setSelectedId(t.traceId)}
                  className={`w-full text-left px-4 py-3 space-y-1 transition-colors ${
                    selected?.traceId === t.traceId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                    <span>{t.traceId}</span>
                    <span className="tabular-nums">{t.totalDurationMs ? `${t.totalDurationMs}ms` : t.status}</span>
                  </div>
                  <div className="text-xs font-medium text-slate-900 line-clamp-2">{t.prompt}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {t.hops.length} hops
                    {t.judge ? ` · Judge ${t.judge.overallScore}/100` : ''}
                    {t.status === 'failed' ? ' · Failed' : ''}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Trace detail */}
          {selected && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5 min-w-0">
              <div className="space-y-1 border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                  <span>{selected.traceId}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected.sessionId}</span>
                  {selected.totalDurationMs !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{selected.totalDurationMs}ms total</span>
                    </>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-slate-900">{selected.prompt}</h2>
                <div className="text-xs text-slate-600">
                  Route: {selected.route.map((r) => LABEL_MAP[r]).join(' → ') || 'Pending'}
                </div>
              </div>

              <div className="space-y-3">
                {selected.hops.map((hop) => (
                  <div key={hop.id} className="border border-slate-200 rounded-md p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span>
                        #{hop.seq} · {LABEL_MAP[hop.from]} → {LABEL_MAP[hop.to]}
                        {hop.nodeName ? ` (${hop.nodeName})` : ''}
                      </span>
                      <span className="tabular-nums">{hop.durationMs}ms</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 flex items-start gap-1.5">
                      {hop.status === 'error' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-red-600 mt-0.5 shrink-0" />
                      ) : hop.status === 'warning' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                      )}
                      <span>{hop.label}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{hop.detail}</p>
                    {(hop.payload !== undefined || hop.artifact !== undefined) && (
                      <pre className="bg-slate-950 text-slate-200 text-[11px] font-mono p-3 rounded overflow-x-auto max-h-56">
                        {JSON.stringify({ payload: hop.payload, artifact: hop.artifact }, null, 2)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
