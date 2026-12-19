import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  Loader2,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AgentId,
  ChartCardSpec,
  DashboardSpec,
  ExecutiveAnswer,
  FileRecord,
  JudgeVerdict,
  TableResult,
  TraceHop,
  WorkbenchMessage,
} from '../shared/types';
import { DataChart } from './DataChart';
import { ResultTable } from './ResultTable';
import { RichText } from './RichText';

const AGENT_SHORT: Record<AgentId, string> = {
  gateway: 'Gateway',
  orchestrator: 'Orchestrator',
  sql_analyst: 'SQL Analyst',
  excel_agent: 'Excel Agent',
  dashboard_agent: 'Dashboard Agent',
  insights_agent: 'Insights Agent',
  judge: 'Judge',
};

const STARTERS = [
  {
    icon: TrendingDown,
    title: 'Explain the September drop',
    prompt: 'Why did sales drop in September? Build a dashboard',
    subtitle: 'Root cause, key numbers, chart, and saved dashboard',
  },
  {
    icon: BarChart3,
    title: 'Regional revenue summary',
    prompt: 'Compare revenue and order volume by region across 2026',
    subtitle: 'Clean breakdown across all four operating regions',
  },
  {
    icon: FileSpreadsheet,
    title: 'Analyze sample spreadsheet',
    prompt: 'Summarize this CSV, explain what changed in September, and recommend next steps',
    subtitle: 'Uses the preloaded Q3 Paid Search export file',
    useSampleFile: true,
  },
];

interface WorkbenchViewProps {
  messages: WorkbenchMessage[];
  setMessages: React.Dispatch<React.SetStateAction<WorkbenchMessage[]>>;
  files: FileRecord[];
  onFileUploaded: (file: FileRecord) => void;
  onDashboardCreated: (dash: DashboardSpec) => void;
  onOpenDashboard: (id: string) => void;
  onTraceUpdated: (traceId?: string) => void;
  activeHops: TraceHop[];
  setActiveHops: React.Dispatch<React.SetStateAction<TraceHop[]>>;
  activeTraceId: string | null;
  setActiveTraceId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function WorkbenchView({
  messages,
  setMessages,
  files,
  onFileUploaded,
  onDashboardCreated,
  onOpenDashboard,
  onTraceUpdated,
  activeHops,
  setActiveHops,
  activeTraceId,
  setActiveTraceId,
}: WorkbenchViewProps) {
  const [input, setInput] = useState('');
  const [attachedFileId, setAttachedFileId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [progressLabel, setProgressLabel] = useState('Working on your question...');
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Record<string, boolean>>({});
  const [traceDrawerOpen, setTraceDrawerOpen] = useState(false);
  const [expandedHopId, setExpandedHopId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isRunning]);

  const attachedFile = files.find((f) => f.id === attachedFileId) ?? null;

  const toggleDetails = (msgId: string) => {
    setExpandedDetailsIds((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleUploadFile = async (file: File) => {
    setErrorBanner(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/files', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      onFileUploaded(data.file);
      setAttachedFileId(data.file.id);
      if (!input.trim()) {
        setInput(`Summarize ${data.file.originalName}, highlight key findings and anomalies, and recommend next steps`);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleRun = async (promptOverride?: string, fileIdOverride?: string | null) => {
    const prompt = (promptOverride ?? input).trim();
    if (!prompt || isRunning) return;

    const effectiveFileId = fileIdOverride !== undefined ? fileIdOverride : attachedFileId;
    const effectiveFile = effectiveFileId ? files.find((f) => f.id === effectiveFileId) : null;

    setErrorBanner(null);
    setInput('');
    setIsRunning(true);
    setProgressLabel(effectiveFile ? `Analyzing ${effectiveFile.originalName}...` : 'Gathering data and preparing answer...');
    setActiveHops([]);
    setActiveTraceId(null);

    const userMsg: WorkbenchMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
      fileName: effectiveFile?.originalName,
    };
    setMessages((prev) => [...prev, userMsg]);

    const collectedHops: TraceHop[] = [];
    let currentTraceId: string | undefined;

    try {
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          fileId: effectiveFileId ?? undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(errBody.error || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedComplete = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const chunk of events) {
          const eventMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataLines = chunk
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('');
          if (!eventMatch || !dataLines) continue;
          const evtType = eventMatch[1].trim();
          const payload = JSON.parse(dataLines);

          if (evtType === 'trace_start') {
            currentTraceId = payload.traceId;
            setActiveTraceId(payload.traceId);
          } else if (evtType === 'hop') {
            const hop = payload as TraceHop;
            collectedHops.push(hop);
            setActiveHops([...collectedHops]);
            setProgressLabel(hop.label);
          } else if (evtType === 'complete') {
            receivedComplete = true;
            const donePayload = payload as {
              trace: { traceId: string; route: AgentId[] };
              answer: string;
              structuredAnswer?: ExecutiveAnswer;
              sqlTables: TableResult[];
              charts: ChartCardSpec[];
              dashboard?: DashboardSpec;
              excelProfile?: FileRecord;
              judge: JudgeVerdict;
            };
            if (donePayload.dashboard) {
              onDashboardCreated(donePayload.dashboard);
            }
            const assistantMsg: WorkbenchMessage = {
              id: `a-${Date.now()}`,
              role: 'assistant',
              content: donePayload.answer,
              structuredAnswer: donePayload.structuredAnswer,
              timestamp: new Date().toISOString(),
              traceId: donePayload.trace.traceId,
              route: donePayload.trace.route,
              sqlTables: donePayload.sqlTables,
              charts: donePayload.charts,
              dashboard: donePayload.dashboard,
              excelProfile: donePayload.excelProfile,
              judge: donePayload.judge,
              hops: [...collectedHops],
            };
            setMessages((prev) => [...prev, assistantMsg]);
            onTraceUpdated(donePayload.trace.traceId);
          } else if (evtType === 'error') {
            throw new Error(payload.error || 'Analysis failed');
          }
        }
      }

      if (!receivedComplete) {
        throw new Error('The response stream ended early before returning a final answer. Please try again.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong.';
      setErrorBanner(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: '',
          error: msg,
          timestamp: new Date().toISOString(),
          traceId: currentTraceId,
          hops: [...collectedHops],
        },
      ]);
      onTraceUpdated(currentTraceId);
    } finally {
      setIsRunning(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) handleUploadFile(f);
  };

  return (
    <div className="relative flex flex-col h-[calc(100vh-60px)]">
      {/* Main Scrollable Area */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-8">
        <div className="max-w-4xl mx-auto space-y-8">
          {messages.length === 0 ? (
            <div className="pt-6 sm:pt-12 pb-6 space-y-10">
              <div className="space-y-3 text-center max-w-2xl mx-auto">
                <h1 className="text-3xl sm:text-[38px] font-semibold tracking-tight text-slate-900 text-balance leading-[1.15]">
                  Clear answers from your business data and spreadsheets
                </h1>
                <p className="text-[15px] text-slate-600 leading-relaxed">
                  Ask a question or drop in a CSV/Excel file to get an executive summary, key metrics, charts, and recommended actions — with full SQL and trace details tucked neatly out of the way.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {STARTERS.map((s) => {
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => {
                        if (s.useSampleFile && files[0]) {
                          setAttachedFileId(files[0].id);
                          handleRun(s.prompt, files[0].id);
                        } else {
                          handleRun(s.prompt, null);
                        }
                      }}
                      className="surface-card rounded-xl p-5 text-left hover:border-blue-300 hover:-translate-y-0.5 transition-all flex flex-col gap-3 group"
                    >
                      <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="space-y-1">
                        <div className="text-[14px] font-semibold text-slate-900">{s.title}</div>
                        <div className="text-[12.5px] text-slate-500 leading-relaxed">{s.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setActiveHops([]);
                    setActiveTraceId(null);
                    setErrorBanner(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  New conversation
                </button>
                {activeHops.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTraceDrawerOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    <Activity className="w-3.5 h-3.5 text-blue-600" />
                    Trace details ({activeHops.length})
                  </button>
                )}
              </div>

              {messages.map((msg) => {
                const detailsOpen = Boolean(expandedDetailsIds[msg.id]);

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex flex-col items-end gap-1.5">
                      <div className="bg-slate-900 text-white px-5 py-3 rounded-2xl rounded-br-sm max-w-2xl text-[14.5px] leading-relaxed shadow-xs">
                        {msg.content}
                      </div>
                      {msg.fileName && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 pr-1">
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>{msg.fileName}</span>
                        </div>
                      )}
                    </div>
                  );
                }

                if (msg.error) {
                  return (
                    <div key={msg.id} className="surface-card border-red-200 bg-red-50/70 rounded-xl p-5 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
                        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                        Could not complete this request
                      </div>
                      <p className="text-sm text-red-800 leading-relaxed">{msg.error}</p>
                    </div>
                  );
                }

                const sa = msg.structuredAnswer;

                return (
                  <article key={msg.id} className="surface-card rounded-2xl p-6 sm:p-8 space-y-6">
                    {/* Executive Headline & Direct Final Answer */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-medium text-blue-700">
                          Final answer
                        </span>
                        {msg.judge && (
                          <span className={`inline-flex items-center gap-1 font-medium ${msg.judge.passed ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {msg.judge.passed ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                            Verified · {msg.judge.overallScore}/100
                          </span>
                        )}
                      </div>

                      {sa ? (
                        <>
                          <h2 className="text-xl sm:text-[23px] font-semibold tracking-tight text-slate-900 leading-snug text-balance">
                            {sa.headline}
                          </h2>
                          <p className="text-[15px] text-slate-600 leading-relaxed max-w-3xl">
                            {sa.summary}
                          </p>
                        </>
                      ) : (
                        <RichText content={msg.content} />
                      )}
                    </div>

                    {/* KPI Metrics Strip */}
                    {sa && sa.kpis.length > 0 && (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                        {sa.kpis.map((kpi) => (
                          <div
                            key={kpi.id}
                            className="bg-slate-50/90 border border-slate-200/80 rounded-xl p-4 space-y-1"
                          >
                            <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                            <div className="text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
                              {kpi.value}
                            </div>
                            <div
                              className={`text-xs font-medium tabular-nums ${
                                kpi.deltaTone === 'negative'
                                  ? 'text-red-700'
                                  : kpi.deltaTone === 'positive'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {kpi.delta}
                            </div>
                            {kpi.context && (
                              <div className="text-[11px] text-slate-500 leading-snug">{kpi.context}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Clean Key Findings & Recommended Actions */}
                    {sa && (sa.keyFindings.length > 0 || sa.recommendations.length > 0) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
                        {sa.keyFindings.length > 0 && (
                          <div className="space-y-2.5">
                            <h3 className="text-sm font-semibold text-slate-900">Key findings</h3>
                            <ul className="space-y-2 text-[14px] text-slate-700 leading-relaxed">
                              {sa.keyFindings.map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2.5">
                                  <CheckCircle2 className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {sa.recommendations.length > 0 && (
                          <div className="space-y-2.5">
                            <h3 className="text-sm font-semibold text-slate-900">Recommended actions</h3>
                            <ol className="space-y-2 text-[14px] text-slate-700 leading-relaxed">
                              {sa.recommendations.map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2.5">
                                  <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                                    {idx + 1}
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Live Charts */}
                    {msg.charts && msg.charts.length > 0 && (
                      <div className={`grid grid-cols-1 ${msg.charts.length > 1 ? 'lg:grid-cols-2' : ''} gap-4 pt-1`}>
                        {msg.charts.slice(0, 2).map((chart) => (
                          <DataChart key={chart.id} spec={chart} height={240} />
                        ))}
                      </div>
                    )}

                    {/* Action Artifacts (Dashboard Link / Cleaned CSV) */}
                    {(msg.dashboard || msg.excelProfile) && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {msg.dashboard && (
                          <button
                            type="button"
                            onClick={() => onOpenDashboard(msg.dashboard!.id)}
                            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs"
                          >
                            <LayoutDashboard className="w-4 h-4" />
                            Open saved dashboard
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}
                        {msg.excelProfile && (
                          <a
                            href={msg.excelProfile.cleanedUrl}
                            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
                          >
                            <Download className="w-4 h-4" />
                            Download cleaned CSV ({msg.excelProfile.cleanedRowCount} rows)
                          </a>
                        )}
                      </div>
                    )}

                    {/* Collapsed Technical Details (SQL, Judge Audit & Trace) */}
                    <div className="pt-4 border-t border-slate-200/80 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => toggleDetails(msg.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
                        >
                          {detailsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          {detailsOpen ? 'Hide supporting data & SQL' : 'Show supporting data, SQL & verification'}
                        </button>
                        {msg.hops && msg.hops.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTraceId(msg.traceId ?? null);
                              setActiveHops(msg.hops ?? []);
                              setTraceDrawerOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            Inspect agent trace ({msg.hops.length} steps)
                          </button>
                        )}
                      </div>

                      {detailsOpen && (
                        <div className="space-y-4 pt-1">
                          {msg.judge && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                                <span>Quality & grounding check</span>
                                <span className="font-mono tabular-nums text-slate-600">
                                  Correctness {msg.judge.correctness} · Safety {msg.judge.safety} · Grounding {msg.judge.grounding}
                                </span>
                              </div>
                              <p className="text-slate-600 leading-relaxed">{msg.judge.feedback}</p>
                            </div>
                          )}

                          {msg.excelProfile && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-600">
                              Analyzed <strong className="font-medium text-slate-900">{msg.excelProfile.originalName}</strong> ·{' '}
                              {msg.excelProfile.rowCount} raw rows → {msg.excelProfile.cleanedRowCount} cleaned rows ·{' '}
                              {msg.excelProfile.duplicateRows} duplicate(s) removed · {msg.excelProfile.columnCount} columns
                            </div>
                          )}

                          {msg.sqlTables && msg.sqlTables.length > 0 && (
                            <div className="space-y-3">
                              {msg.sqlTables.map((tbl, idx) => (
                                <ResultTable
                                  key={idx}
                                  title={`Supporting table ${idx + 1}`}
                                  table={tbl}
                                  maxPreviewRows={8}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {isRunning && (
            <div className="surface-card rounded-2xl p-6 flex items-center gap-4">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600 shrink-0" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-sm font-semibold text-slate-900">Preparing your final answer</div>
                <div className="text-xs text-slate-500 truncate">{progressLabel}</div>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Bottom Floating Composer */}
      <div className="border-t border-slate-200/80 bg-white/95 backdrop-blur-sm px-5 sm:px-8 py-4">
        <div
          className={`max-w-4xl mx-auto space-y-2.5 transition-colors rounded-2xl ${
            dragging ? 'ring-2 ring-blue-500 bg-blue-50/40 p-2 -m-2' : ''
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          {errorBanner && (
            <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2 flex items-center justify-between gap-2">
              <span>{errorBanner}</span>
              <button type="button" onClick={() => setErrorBanner(null)} className="text-red-500 hover:text-red-700">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* File bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5" />
                )}
                {dragging ? 'Drop file here' : 'Attach CSV / Excel'}
              </button>

              {attachedFile ? (
                <span className="inline-flex items-center gap-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                  <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[200px]">{attachedFile.originalName}</span>
                  <span className="text-blue-600 font-normal tabular-nums hidden sm:inline">
                    {attachedFile.cleanedRowCount} rows
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attached file"
                    onClick={() => setAttachedFileId(null)}
                    className="text-blue-500 hover:text-blue-800"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ) : (
                files.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setAttachedFileId(e.target.value);
                    }}
                    className="text-xs text-slate-600 bg-transparent border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-400"
                  >
                    <option value="">Use uploaded file...</option>
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.originalName} ({f.cleanedRowCount} rows)
                      </option>
                    ))}
                  </select>
                )
              )}
            </div>

            {dragging && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                <UploadCloud className="w-4 h-4" />
                Release to upload
              </span>
            )}
          </div>

          {/* Prompt input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRun();
            }}
            className="flex items-center gap-3 border border-slate-300 rounded-xl bg-white px-4 py-2.5 shadow-xs focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-500/10 transition-all"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                attachedFile
                  ? `Ask anything about ${attachedFile.originalName}...`
                  : 'Ask a business question, request a dashboard, or attach a CSV/Excel file...'
              }
              className="flex-1 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent min-w-0"
            />
            <button
              type="submit"
              disabled={isRunning || !input.trim()}
              aria-label="Send question"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-medium transition-colors shrink-0"
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
              <span className="hidden sm:inline">Ask</span>
            </button>
          </form>
        </div>
      </div>

      {/* Optional Slide-Over Trace Drawer (Hidden by Default) */}
      {traceDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-slate-900/25 backdrop-blur-[1px]"
            onClick={() => setTraceDrawerOpen(false)}
          />
          <aside className="relative w-full max-w-md bg-white border-l border-slate-200 shadow-2xl flex flex-col h-full">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">Agent execution trace</h2>
                <p className="text-[11px] font-mono text-slate-500 truncate">
                  {activeTraceId ?? 'No active trace'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close trace drawer"
                onClick={() => setTraceDrawerOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50">
              {activeHops.map((hop) => {
                const open = expandedHopId === hop.id;
                return (
                  <button
                    key={hop.id}
                    type="button"
                    onClick={() => setExpandedHopId(open ? null : hop.id)}
                    className="w-full text-left bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-3.5 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span className="truncate">
                        {AGENT_SHORT[hop.from]} → {AGENT_SHORT[hop.to]}
                      </span>
                      <span className="tabular-nums shrink-0">{hop.durationMs}ms</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 flex items-start gap-2">
                      {hop.status === 'error' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-red-600 mt-0.5 shrink-0" />
                      ) : hop.status === 'warning' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                      )}
                      <span>{hop.label}</span>
                    </div>
                    <div className="text-xs text-slate-500 leading-relaxed">{hop.detail}</div>
                    {open && (hop.payload !== undefined || hop.artifact !== undefined) && (
                      <pre className="mt-2 bg-slate-950 text-slate-200 text-[10px] font-mono p-3 rounded-md overflow-x-auto max-h-48">
                        {JSON.stringify({ payload: hop.payload, artifact: hop.artifact }, null, 2)}
                      </pre>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
