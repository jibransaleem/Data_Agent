import { useRef, useState } from 'react';
import { Database, Download, FileSpreadsheet, Loader2, Play, Trash2, Upload } from 'lucide-react';
import type { FileRecord, SchemaTableInfo, TableResult } from '../shared/types';
import { DataChart } from './DataChart';
import { ResultTable } from './ResultTable';

interface DataFilesViewProps {
  tables: SchemaTableInfo[];
  files: FileRecord[];
  onFileUploaded: (file: FileRecord) => void;
  onFileDeleted: (id: string) => void;
}

const SAMPLE_QUERIES = [
  {
    label: 'Monthly revenue vs target',
    sql: `SELECT s.month, ROUND(SUM(s.revenue), 0) AS actual_rev, ROUND(t.target_rev, 0) AS target_rev\nFROM sales s\nJOIN (SELECT month, SUM(target_revenue) AS target_rev FROM monthly_targets GROUP BY month) t\n  ON t.month = s.month\nGROUP BY s.month\nORDER BY s.month ASC;`,
  },
  {
    label: 'Churned accounts in Sep',
    sql: `SELECT c.name, c.segment, r.name AS region, c.churn_month, c.churn_reason\nFROM customers c\nJOIN regions r ON r.region_id = c.region_id\nWHERE c.churn_month IS NOT NULL\nORDER BY c.churn_month DESC;`,
  },
  {
    label: 'Test SELECT-only guard (DROP)',
    sql: `DROP TABLE sales;`,
  },
];

export function DataFilesView({
  tables,
  files,
  onFileUploaded,
  onFileDeleted,
}: DataFilesViewProps) {
  const [tab, setTab] = useState<'sql' | 'files'>('sql');
  const [selectedTableName, setSelectedTableName] = useState<string>(tables[0]?.name ?? 'sales');
  const [sqlInput, setSqlInput] = useState<string>(SAMPLE_QUERIES[0].sql);
  const [sqlResult, setSqlResult] = useState<TableResult | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);
  const [sqlLoading, setSqlLoading] = useState(false);

  const [selectedFileId, setSelectedFileId] = useState<string | null>(files[0]?.id ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedTable = tables.find((t) => t.name === selectedTableName) ?? tables[0];
  const selectedFile = files.find((f) => f.id === selectedFileId) ?? files[0] ?? null;

  const runSql = async (queryOverride?: string) => {
    const query = (queryOverride ?? sqlInput).trim();
    if (!query) return;
    setSqlLoading(true);
    setSqlError(null);
    try {
      const res = await fetch('/api/sql/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: query }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'SQL execution failed');
      setSqlResult(data.result);
    } catch (err) {
      setSqlResult(null);
      setSqlError(err instanceof Error ? err.message : 'Query blocked');
    } finally {
      setSqlLoading(false);
    }
  };

  const handleUpload = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/files', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      onFileUploaded(data.file);
      setSelectedFileId(data.file.id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="p-6 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Data & files</h1>
          <p className="text-sm text-slate-600">
            Explore the read-only business database used by SQL Analyst (:8001) and manage spreadsheets in the File Store (:8002).
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => setTab('sql')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              tab === 'sql' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            SQL database ({tables.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              tab === 'files' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            File store ({files.length})
          </button>
        </div>
      </div>

      {tab === 'sql' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-5 items-start">
          {/* Schema list */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
              Tables (read-only role)
            </div>
            <div className="divide-y divide-slate-100">
              {tables.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => setSelectedTableName(t.name)}
                  className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                    selectedTable?.name === t.name ? 'bg-blue-50/70 text-blue-700' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span className="font-mono text-xs font-medium truncate">{t.name}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                    {t.rowCount.toLocaleString('en-US')}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Right column: SQL runner + selected table schema */}
          <div className="space-y-5 min-w-0">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Read-only SQL console</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SAMPLE_QUERIES.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => {
                        setSqlInput(q.sql);
                        runSql(q.sql);
                      }}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 px-2 py-1 border border-slate-200 rounded bg-slate-50 hover:bg-slate-100 transition-colors whitespace-nowrap"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                value={sqlInput}
                onChange={(e) => setSqlInput(e.target.value)}
                rows={5}
                spellCheck={false}
                className="w-full font-mono text-xs bg-slate-950 text-slate-100 rounded-md p-3.5 focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed"
              />

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  SELECT / WITH only. INSERT, UPDATE, DELETE, DROP, and stacked statements are blocked.
                </span>
                <button
                  type="button"
                  disabled={sqlLoading}
                  onClick={() => runSql()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {sqlLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Run query
                </button>
              </div>

              {sqlError && (
                <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5 font-mono">
                  {sqlError}
                </div>
              )}
            </div>

            {sqlResult && (
              <ResultTable title="Query output" table={sqlResult} maxPreviewRows={20} />
            )}

            {selectedTable && (
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 font-mono">{selectedTable.name}</h3>
                    <p className="text-xs text-slate-600 mt-0.5">{selectedTable.description}</p>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums shrink-0">
                    {selectedTable.rowCount.toLocaleString('en-US')} rows · {selectedTable.columns.length} columns
                  </span>
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold text-slate-600">Column</th>
                        <th className="text-left px-3 py-2 font-semibold text-slate-600">Type</th>
                        <th className="text-left px-3 py-2 font-semibold text-slate-600">Constraint</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedTable.columns.map((c) => (
                        <tr key={c.name}>
                          <td className="px-3 py-2 font-mono text-slate-900">{c.name}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">{c.type}</td>
                          <td className="px-3 py-2 text-slate-500">
                            {c.primaryKey ? 'Primary key' : c.nullable ? 'Nullable' : 'Not null'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Upload bar */}
          <div className="bg-white border border-dashed border-slate-300 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-slate-900">Upload spreadsheet to File Store</div>
              <p className="text-xs text-slate-600">
                Supports .csv and .xlsx up to 10 MB. The Excel agent (:8002) profiles columns, removes exact duplicates, and exposes a cleaned CSV URL.
              </p>
              {uploadError && <p className="text-xs text-red-700 pt-1">{uploadError}</p>}
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap"
              >
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Upload CSV / Excel
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-5 items-start">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                Stored files
              </div>
              {files.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No files uploaded yet.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {files.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFileId(f.id)}
                      className={`w-full text-left px-4 py-3 space-y-0.5 transition-colors ${
                        selectedFile?.id === f.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-medium text-slate-900 truncate">{f.originalName}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {f.cleanedRowCount} rows · {f.columnCount} cols · {f.duplicateRows} dupes removed
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedFile && (
              <div className="space-y-5 min-w-0">
                <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-slate-900">{selectedFile.originalName}</h2>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {selectedFile.rowCount} raw rows → {selectedFile.cleanedRowCount} cleaned rows ·{' '}
                      {selectedFile.duplicateRows} exact duplicate(s) removed · {(selectedFile.sizeBytes / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={selectedFile.cleanedUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download cleaned CSV
                    </a>
                    <button
                      type="button"
                      onClick={() => onFileDeleted(selectedFile.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>

                {/* Column Profiles */}
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    Column profile statistics
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="border-b border-slate-200 bg-white">
                        <tr>
                          <th className="text-left px-4 py-2 font-semibold text-slate-600">Column</th>
                          <th className="text-left px-4 py-2 font-semibold text-slate-600">Type</th>
                          <th className="text-right px-4 py-2 font-semibold text-slate-600">Null %</th>
                          <th className="text-right px-4 py-2 font-semibold text-slate-600">Unique</th>
                          <th className="text-right px-4 py-2 font-semibold text-slate-600">Min</th>
                          <th className="text-right px-4 py-2 font-semibold text-slate-600">Mean</th>
                          <th className="text-right px-4 py-2 font-semibold text-slate-600">Max</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedFile.profiles.map((p) => (
                          <tr key={p.name}>
                            <td className="px-4 py-2 font-mono text-slate-900">{p.name}</td>
                            <td className="px-4 py-2 text-slate-600">{p.type}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{p.nullPercent}%</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{p.uniqueCount}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{p.min ?? '—'}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{p.mean ?? '—'}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{p.max ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {selectedFile.autoCharts.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {selectedFile.autoCharts.map((chart) => (
                      <DataChart key={chart.id} spec={chart} height={220} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
