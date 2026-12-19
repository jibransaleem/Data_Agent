import { useState } from 'react';
import { Code2, Download } from 'lucide-react';
import type { TableResult } from '../shared/types';

function exportTableCsv(table: TableResult, filename: string) {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    table.columns.map(esc).join(','),
    ...table.rows.map((r) => table.columns.map((c) => esc(r[c])).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface ResultTableProps {
  title?: string;
  table: TableResult;
  defaultShowSql?: boolean;
  maxPreviewRows?: number;
}

export function ResultTable({
  title,
  table,
  defaultShowSql = false,
  maxPreviewRows = 12,
}: ResultTableProps) {
  const [showSql, setShowSql] = useState(defaultShowSql);
  const [expanded, setExpanded] = useState(false);

  const numericCols = new Set(
    table.columns.filter((c) =>
      table.rows.slice(0, 10).some((r) => typeof r[c] === 'number')
    )
  );
  const visibleRows = expanded ? table.rows : table.rows.slice(0, maxPreviewRows);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50/70">
        <div className="flex items-center gap-2 min-w-0">
          {title && <span className="text-sm font-semibold text-slate-900 truncate">{title}</span>}
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {table.rowCount} rows · {table.executionMs}ms
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSql((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5" />
            {showSql ? 'Hide SQL' : 'View SQL'}
          </button>
          <button
            type="button"
            onClick={() => exportTableCsv(table, `${(title ?? 'query_result').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {showSql && (
        <pre className="bg-slate-950 text-slate-100 text-xs font-mono px-4 py-3 overflow-x-auto leading-relaxed border-b border-slate-800">
          {table.sql}
        </pre>
      )}

      {table.rows.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-slate-500">
          Query returned 0 rows.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-white">
                {table.columns.map((col) => (
                  <th
                    key={col}
                    className={`px-4 py-2.5 text-xs font-semibold text-slate-600 whitespace-nowrap ${
                      numericCols.has(col) ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                  {table.columns.map((col) => {
                    const val = row[col];
                    const isNum = numericCols.has(col);
                    return (
                      <td
                        key={col}
                        className={`px-4 py-2 whitespace-nowrap text-[13px] ${
                          isNum
                            ? 'text-right font-mono tabular-nums text-slate-900'
                            : 'text-left text-slate-700'
                        }`}
                      >
                        {val === null || val === undefined
                          ? '—'
                          : typeof val === 'number'
                          ? val.toLocaleString('en-US')
                          : val}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {table.rows.length > maxPreviewRows && (
        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50/50 text-center">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            {expanded ? 'Show fewer rows' : `Show all ${table.rows.length} rows`}
          </button>
        </div>
      )}
    </div>
  );
}
