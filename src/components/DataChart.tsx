import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Code2 } from 'lucide-react';
import type { ChartCardSpec } from '../shared/types';

const SERIES_COLORS = ['#2563EB', '#0F766E', '#D97706', '#64748B', '#4F46E5'];

function formatValue(val: unknown, unit?: ChartCardSpec['unit']): string {
  const num = Number(val);
  if (Number.isNaN(num)) return String(val ?? '');
  if (unit === 'currency') {
    if (Math.abs(num) >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
    if (Math.abs(num) >= 1_000) return `$${(num / 1_000).toFixed(1)}k`;
    return `$${num.toLocaleString('en-US')}`;
  }
  if (unit === 'percent') return `${num.toFixed(1)}%`;
  return num.toLocaleString('en-US');
}

function formatAxisValue(val: unknown, unit?: ChartCardSpec['unit']): string {
  const num = Number(val);
  if (Number.isNaN(num)) return String(val ?? '');
  if (unit === 'currency') {
    if (Math.abs(num) >= 1_000_000) return `$${(num / 1_000_000).toFixed(1)}M`;
    if (Math.abs(num) >= 1_000) return `$${Math.round(num / 1_000)}k`;
    return `$${num}`;
  }
  if (unit === 'percent') return `${num}%`;
  return num >= 1000 ? `${(num / 1000).toFixed(1)}k` : String(num);
}

interface DataChartProps {
  spec: ChartCardSpec;
  height?: number;
}

export function DataChart({ spec, height = 260 }: DataChartProps) {
  const [showSql, setShowSql] = useState(false);

  const labelFor = (key: string) => spec.yLabels?.[key] ?? key.replace(/_/g, ' ');

  return (
    <div className="surface-card rounded-xl p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-slate-900 leading-snug">{spec.title}</h3>
          {spec.subtitle && (
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{spec.subtitle}</p>
          )}
        </div>
        {spec.sql && (
          <button
            type="button"
            onClick={() => setShowSql((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="w-3.5 h-3.5" />
            {showSql ? 'Hide SQL' : 'SQL'}
          </button>
        )}
      </div>

      {showSql && spec.sql && (
        <pre className="bg-slate-950 text-slate-100 text-xs font-mono p-3 rounded-md overflow-x-auto leading-relaxed">
          {spec.sql}
        </pre>
      )}

      <div style={{ width: '100%', height }}>
        <ResponsiveContainer width="100%" height="100%">
          {spec.kind === 'bar' ? (
            <BarChart data={spec.data} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey={spec.xKey}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatAxisValue(v, spec.unit)}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                formatter={(value, name) => [formatValue(value, spec.unit), labelFor(String(name))]}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                }}
              />
              {spec.yKeys.length > 1 && (
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} formatter={(v) => labelFor(String(v))} />
              )}
              {spec.yKeys.map((key, idx) => (
                <Bar
                  key={key}
                  dataKey={key}
                  name={key}
                  fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
              ))}
            </BarChart>
          ) : spec.kind === 'line' ? (
            <LineChart data={spec.data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey={spec.xKey}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatAxisValue(v, spec.unit)}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                formatter={(value, name) => [formatValue(value, spec.unit), labelFor(String(name))]}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                }}
              />
              {spec.yKeys.length > 1 && (
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} formatter={(v) => labelFor(String(v))} />
              )}
              {spec.yKeys.map((key, idx) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={key}
                  stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                  strokeWidth={idx === 0 ? 2.5 : 2}
                  strokeDasharray={idx === 1 && key.toLowerCase().includes('target') ? '5 4' : undefined}
                  dot={{ r: 3, strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                />
              ))}
            </LineChart>
          ) : spec.kind === 'area' ? (
            <AreaChart data={spec.data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey={spec.xKey}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatAxisValue(v, spec.unit)}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                formatter={(value, name) => [formatValue(value, spec.unit), labelFor(String(name))]}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} formatter={(v) => labelFor(String(v))} />
              {spec.yKeys.map((key, idx) => (
                <Area
                  key={key}
                  type="monotone"
                  stackId="1"
                  dataKey={key}
                  name={key}
                  stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                  fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              ))}
            </AreaChart>
          ) : (
            <PieChart>
              <Tooltip
                formatter={(value, name) => [formatValue(value, spec.unit), String(name)]}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Pie
                data={spec.data}
                dataKey={spec.yKeys[0]}
                nameKey={spec.xKey}
                cx="50%"
                cy="50%"
                innerRadius={52}
                outerRadius={88}
                paddingAngle={2}
              >
                {spec.data.map((_entry, idx) => (
                  <Cell key={idx} fill={SERIES_COLORS[idx % SERIES_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
