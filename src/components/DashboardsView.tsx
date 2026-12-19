import { useState } from 'react';
import { ArrowLeft, Check, Copy, Plus, Trash2 } from 'lucide-react';
import type { DashboardSpec } from '../shared/types';
import { DataChart } from './DataChart';
import { ResultTable } from './ResultTable';

interface DashboardsViewProps {
  dashboards: DashboardSpec[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onAskNewDashboard: () => void;
}

export function DashboardsView({
  dashboards,
  selectedId,
  onSelect,
  onDelete,
  onAskNewDashboard,
}: DashboardsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const selected = dashboards.find((d) => d.id === selectedId) ?? null;

  const handleCopyShareLink = async (dash: DashboardSpec) => {
    const shareUrl = `${window.location.origin}#${dash.sharePath}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(dash.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard API unavailable in restricted iframe
      setCopiedId(dash.id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  if (selected) {
    return (
      <div className="p-6 max-w-[1320px] mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="space-y-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelect(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All dashboards
            </button>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{selected.title}</h1>
            <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">{selected.description}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1 tabular-nums">
              <span>{selected.kpis.length} KPIs</span>
              <span aria-hidden="true">·</span>
              <span>{selected.charts.length} charts</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{selected.sharePath}</span>
              {selected.traceId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{selected.traceId}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopyShareLink(selected)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              {copiedId === selected.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Link copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy share link
                </>
              )}
            </button>
            {selected.id !== 'dash-sep-revenue' && (
              <button
                type="button"
                onClick={() => onDelete(selected.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>

        {/* KPI Row */}
        {selected.kpis.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {selected.kpis.map((kpi) => (
              <div key={kpi.id} className="surface-card rounded-xl p-5 space-y-1.5">
                <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                    {kpi.value}
                  </span>
                  {kpi.delta && (
                    <span
                      className={`text-xs font-medium tabular-nums ${
                        kpi.deltaTone === 'negative'
                          ? 'text-red-700'
                          : kpi.deltaTone === 'positive'
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {kpi.delta}
                    </span>
                  )}
                </div>
                {kpi.context && <div className="text-xs text-slate-500">{kpi.context}</div>}
              </div>
            ))}
          </div>
        )}

        {/* Chart Grid */}
        {selected.charts.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {selected.charts.map((chart) => (
              <DataChart key={chart.id} spec={chart} height={270} />
            ))}
          </div>
        )}

        {/* Backing SQL Tables */}
        {selected.tables.length > 0 && (
          <div className="space-y-4 pt-2">
            <h2 className="text-base font-semibold text-slate-900">Underlying SQL evidence</h2>
            <div className="space-y-4">
              {selected.tables.map((t, idx) => (
                <ResultTable key={idx} title={t.title} table={t.result} maxPreviewRows={10} />
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1320px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Dashboards</h1>
          <p className="text-sm text-slate-600">
            Validated KPI and chart specs generated by the Dashboard agent (:8003) and backed directly by read-only SQL queries.
          </p>
        </div>
        <button
          type="button"
          onClick={onAskNewDashboard}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Generate via agent
        </button>
      </div>

      {dashboards.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-lg p-12 text-center bg-white space-y-3">
          <div className="text-sm font-medium text-slate-900">No dashboards yet</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Ask the Workbench to build a dashboard from any sales, churn, or spreadsheet question.
          </p>
          <button
            type="button"
            onClick={onAskNewDashboard}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
          >
            Go to Workbench
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {dashboards.map((dash) => (
            <button
              key={dash.id}
              type="button"
              onClick={() => onSelect(dash.id)}
              className="surface-card text-left hover:border-blue-300 hover:-translate-y-0.5 rounded-xl p-5 transition-all flex flex-col gap-3"
            >
              <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span>{dash.charts.length} charts</span>
                <span aria-hidden="true">·</span>
                <span>{dash.kpis.length} KPIs</span>
                <span aria-hidden="true">·</span>
                <span>{new Date(dash.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              </div>
              <h2 className="text-[16px] font-semibold text-slate-900 leading-snug">{dash.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed line-clamp-2 flex-1">
                {dash.description}
              </p>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-500 truncate">{dash.sharePath}</span>
                <span className="font-medium text-blue-600 shrink-0">Open</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
