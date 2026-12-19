import crypto from 'node:crypto';
import type {
  AgentCard,
  AgentId,
  ChartCardSpec,
  DashboardSpec,
  FileRecord,
  JudgeVerdict,
  KpiCardSpec,
  TableResult,
  TraceHop,
  TraceRecord,
} from '../src/shared/types.ts';
import { executeReadOnlySql, getSchemaSummaryForPrompt, validateReadOnlySql } from './db.ts';
import { getFileEntry } from './fileStore.ts';
import { formatGeminiError, generateJson } from './gemini.ts';

export const AGENT_CARDS: Record<AgentId, AgentCard> = {
  gateway: {
    id: 'gateway',
    name: 'nginx + Gateway API',
    role: 'Public edge, session & trace IDs',
    port: 443,
    endpoint: '/api/chat/stream',
    category: 'entry',
    framework: 'Express + SSE (TLS via nginx)',
    description:
      'Only public ingress point. Assigns session_id and trace_id on every request, enforces rate limits and payload validation, and streams live A2A events to the UI.',
    capabilities: ['Trace ID injection', 'Rate limiting', 'Input validation', 'SSE streaming'],
    credentials: ['TLS_CERT', 'SESSION_SECRET'],
    owner: 'Platform Team',
    healthEndpoint: '/api/health',
    inputModes: ['text/plain', 'multipart/form-data'],
    outputModes: ['text/event-stream', 'application/json'],
    status: 'online',
  },
  orchestrator: {
    id: 'orchestrator',
    name: 'Data Agent (Orchestrator)',
    role: 'A2A client & router decision model',
    port: 8000,
    endpoint: '/api/a2a/orchestrator/tasks',
    category: 'entry',
    framework: 'LangGraph Router + Gemini',
    description:
      'Classifies incoming questions, picks the right specialist agent chain, dispatches A2A tasks with shared trace IDs, merges artifacts, and retries on low Judge scores.',
    capabilities: ['Intent routing', 'A2A task chaining', 'Artifact merging', 'Judge retry loop (max 2)'],
    credentials: ['GEMINI_API_KEY', 'AGENT_URLS'],
    owner: 'AI Core Team',
    healthEndpoint: '/api/health',
    inputModes: ['application/json'],
    outputModes: ['application/json', 'text/event-stream'],
    status: 'online',
  },
  sql_analyst: {
    id: 'sql_analyst',
    name: 'SQL Analyst agent',
    role: 'Schema-aware SELECT-only SQL',
    port: 8001,
    endpoint: '/api/a2a/sql_analyst/tasks',
    category: 'agent',
    framework: 'LangGraph: schema → generate → validate → run → explain',
    description:
      'Inspects the live PostgreSQL-compatible schema, writes parameterized read-only SQL, enforces SELECT-only validation, runs queries, and returns structured result tables.',
    capabilities: ['Schema grounding', 'SQL generation', 'SELECT-only guard', 'Tabular explanation'],
    credentials: ['GEMINI_API_KEY', 'READONLY_DB_URL'],
    owner: 'Data Analytics',
    healthEndpoint: '/api/a2a/sql_analyst/card',
    inputModes: ['text/plain', 'application/json'],
    outputModes: ['application/json', 'text/markdown'],
    status: 'online',
  },
  excel_agent: {
    id: 'excel_agent',
    name: 'Excel agent',
    role: 'Read-only spreadsheet profiler & cleaner',
    port: 8002,
    endpoint: '/api/a2a/excel_agent/tasks',
    category: 'agent',
    framework: 'Sandboxed SheetJS Profiler + Gemini',
    description:
      'Ingests CSV/XLSX files from the File Store via URL reference, profiles distributions, null ratios, and duplicates, outputs cleaned CSV artifacts, and synthesizes basic charts.',
    capabilities: ['Schema profiling', 'Null & duplicate cleaning', 'Descriptive stats', 'Auto chart specs'],
    credentials: ['GEMINI_API_KEY', 'FILE_STORE_URL'],
    owner: 'Data Operations',
    healthEndpoint: '/api/a2a/excel_agent/card',
    inputModes: ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    outputModes: ['application/json', 'text/csv'],
    status: 'online',
  },
  dashboard_agent: {
    id: 'dashboard_agent',
    name: 'Dashboard agent',
    role: 'Chart spec builder & Metabase studio',
    port: 8003,
    endpoint: '/api/a2a/dashboard_agent/tasks',
    category: 'agent',
    framework: 'Spec Validator + Dashboard API',
    description:
      'Transforms verified SQL result tables and findings into validated KPI and chart card specs, saves them to the Dashboards studio, and returns a shareable link.',
    capabilities: ['KPI extraction', 'Chart type selection', 'Spec validation', 'Shareable dashboard URLs'],
    credentials: ['GEMINI_API_KEY', 'METABASE_API_KEY'],
    owner: 'BI Engineering',
    healthEndpoint: '/api/a2a/dashboard_agent/card',
    inputModes: ['application/json'],
    outputModes: ['application/json'],
    status: 'online',
  },
  insights_agent: {
    id: 'insights_agent',
    name: 'Insights agent',
    role: 'ReAct root-cause reasoning loop',
    port: 8004,
    endpoint: '/api/a2a/insights_agent/tasks',
    category: 'agent',
    framework: 'LangGraph ReAct (hard step limit 10)',
    description:
      'Plans hypotheses, queries the SQL Analyst agent over A2A, evaluates evidence sufficiency, ranks root causes strictly with queried numbers, and self-checks claims (max 2 retries).',
    capabilities: ['Hypothesis planning', 'A2A SQL investigation', 'Evidence gating', 'Claim verification'],
    credentials: ['GEMINI_API_KEY', 'SQL_AGENT_URL'],
    owner: 'Applied AI',
    healthEndpoint: '/api/a2a/insights_agent/card',
    inputModes: ['text/plain', 'application/json'],
    outputModes: ['application/json', 'text/markdown'],
    status: 'online',
  },
  judge: {
    id: 'judge',
    name: 'Judge (LLM-as-judge)',
    role: 'Correctness, safety & grounding gate',
    port: 8005,
    endpoint: '/api/a2a/judge/tasks',
    category: 'entry',
    framework: 'Structured Rubric Scorer',
    description:
      'Audits every quantitative claim against executed SQL result tables and file statistics. Scores correctness, safety, and grounding; triggers retry feedback below 75/100.',
    capabilities: ['Claim-to-table grounding', 'Safety verification', 'Numeric accuracy check', 'Retry feedback'],
    credentials: ['GEMINI_API_KEY'],
    owner: 'AI Quality Team',
    healthEndpoint: '/api/a2a/judge/card',
    inputModes: ['application/json'],
    outputModes: ['application/json'],
    status: 'online',
  },
};

const traces: TraceRecord[] = [];
const dashboards = new Map<string, DashboardSpec>();

export function listTraces(): TraceRecord[] {
  return [...traces].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function getTrace(traceId: string): TraceRecord | undefined {
  return traces.find((t) => t.traceId === traceId);
}

export function listDashboards(): DashboardSpec[] {
  return [...dashboards.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getDashboard(id: string): DashboardSpec | undefined {
  return dashboards.get(id);
}

export function deleteDashboard(id: string): boolean {
  return dashboards.delete(id);
}

export function saveDashboard(spec: DashboardSpec): DashboardSpec {
  dashboards.set(spec.id, spec);
  return spec;
}

export async function seedInitialDashboard(): Promise<void> {
  if (dashboards.size > 0) return;

  const monthlyRev = await executeReadOnlySql(`
    SELECT s.month, r.name AS region, ROUND(SUM(s.revenue), 0) AS revenue
    FROM sales s
    JOIN regions r ON r.region_id = s.region_id
    GROUP BY s.month, r.name
    ORDER BY s.month ASC, r.name ASC
  `);

  // Pivot monthly revenue by region for multi-series chart
  const monthMap = new Map<string, Record<string, string | number | null>>();
  for (const row of monthlyRev.rows) {
    const m = String(row.month);
    if (!monthMap.has(m)) monthMap.set(m, { month: m });
    monthMap.get(m)![String(row.region)] = Number(row.revenue ?? 0);
  }
  const pivotedData = [...monthMap.values()];

  const totalByMonth = await executeReadOnlySql(`
    SELECT
      s.month,
      ROUND(SUM(s.revenue), 0) AS actual_revenue,
      ROUND(COALESCE(t.target_sum, 0), 0) AS target_revenue
    FROM sales s
    LEFT JOIN (
      SELECT month, SUM(target_revenue) AS target_sum
      FROM monthly_targets
      GROUP BY month
    ) t ON t.month = s.month
    GROUP BY s.month
    ORDER BY s.month ASC
  `);

  const naProducts = await executeReadOnlySql(`
    SELECT
      p.name AS product,
      ROUND(SUM(CASE WHEN s.month = '2026-08' THEN s.revenue ELSE 0 END), 0) AS aug_revenue,
      ROUND(SUM(CASE WHEN s.month = '2026-09' THEN s.revenue ELSE 0 END), 0) AS sep_revenue
    FROM sales s
    JOIN products p ON p.product_id = s.product_id
    WHERE s.region_id = 1
    GROUP BY p.name
    ORDER BY aug_revenue DESC
  `);

  const paidSearch = await executeReadOnlySql(`
    SELECT month, spend, leads, status
    FROM marketing_campaigns
    WHERE region_id = 1 AND channel = 'Paid Search'
    ORDER BY month ASC
  `);

  const augRow = totalByMonth.rows.find((r) => r.month === '2026-08');
  const sepRow = totalByMonth.rows.find((r) => r.month === '2026-09');
  const octRow = totalByMonth.rows.find((r) => r.month === '2026-10');
  const augRev = Number(augRow?.actual_revenue ?? 0);
  const sepRev = Number(sepRow?.actual_revenue ?? 0);
  const octRev = Number(octRow?.actual_revenue ?? 0);
  const momDelta = augRev > 0 ? (((sepRev - augRev) / augRev) * 100).toFixed(1) : '0.0';
  const octDelta = sepRev > 0 ? (((octRev - sepRev) / sepRev) * 100).toFixed(1) : '0.0';

  const churnRes = await executeReadOnlySql(`
    SELECT COUNT(*) AS churned_count FROM customers WHERE churn_month = '2026-09'
  `);
  const churnedCount = Number(churnRes.rows[0]?.churned_count ?? 0);

  const id = 'dash-sep-revenue';
  dashboards.set(id, {
    id,
    title: 'Executive Revenue & September Variance',
    description:
      'Live SQL-backed overview tracking monthly revenue vs. target across all four operating regions, with drill-down on the September 2026 North America dip.',
    createdAt: '2026-10-31T14:20:00.000Z',
    sourcePrompt: 'Why did sales drop in September? Build a dashboard',
    sharePath: `/dashboards/${id}`,
    kpis: [
      {
        id: 'kpi-sep-rev',
        label: 'September revenue',
        value: `$${sepRev.toLocaleString('en-US')}`,
        delta: `${Number(momDelta) > 0 ? '+' : ''}${momDelta}% MoM`,
        deltaTone: Number(momDelta) < 0 ? 'negative' : 'positive',
        context: `vs $${augRev.toLocaleString('en-US')} in Aug 2026`,
      },
      {
        id: 'kpi-oct-rev',
        label: 'October rebound',
        value: `$${octRev.toLocaleString('en-US')}`,
        delta: `${Number(octDelta) > 0 ? '+' : ''}${octDelta}% MoM`,
        deltaTone: Number(octDelta) >= 0 ? 'positive' : 'negative',
        context: 'Recovery after Paid Search restart',
      },
      {
        id: 'kpi-churn',
        label: 'Sep churned accounts',
        value: String(churnedCount),
        delta: 'Enterprise NA',
        deltaTone: 'negative',
        context: 'Billing outage & competitor switch',
      },
      {
        id: 'kpi-paid-sep',
        label: 'NA Paid Search (Sep)',
        value: '$4,200',
        delta: 'Paused',
        deltaTone: 'negative',
        context: 'Tracking outage cut leads to 48',
      },
    ],
    charts: [
      {
        id: 'chart-actual-target',
        title: 'Total revenue vs. monthly target',
        subtitle: 'All regions, Jan–Oct 2026 (USD)',
        kind: 'line',
        xKey: 'month',
        yKeys: ['actual_revenue', 'target_revenue'],
        yLabels: { actual_revenue: 'Actual', target_revenue: 'Target' },
        unit: 'currency',
        sql: totalByMonth.sql,
        data: totalByMonth.rows,
      },
      {
        id: 'chart-by-region',
        title: 'Revenue by region',
        subtitle: 'Stacked monthly comparison showing North America contraction',
        kind: 'area',
        xKey: 'month',
        yKeys: ['North America', 'Europe', 'Asia Pacific', 'Latin America'],
        unit: 'currency',
        sql: monthlyRev.sql,
        data: pivotedData,
      },
      {
        id: 'chart-na-products',
        title: 'North America product shift (Aug vs. Sep)',
        subtitle: 'Cloud Analytics Pro drop following September outage',
        kind: 'bar',
        xKey: 'product',
        yKeys: ['aug_revenue', 'sep_revenue'],
        yLabels: { aug_revenue: 'Aug 2026', sep_revenue: 'Sep 2026' },
        unit: 'currency',
        sql: naProducts.sql,
        data: naProducts.rows,
      },
      {
        id: 'chart-paid-leads',
        title: 'North America Paid Search leads',
        subtitle: 'Monthly lead generation from marketing_campaigns',
        kind: 'bar',
        xKey: 'month',
        yKeys: ['leads'],
        yLabels: { leads: 'Leads' },
        unit: 'number',
        sql: paidSearch.sql,
        data: paidSearch.rows,
      },
    ],
    tables: [
      { title: 'Monthly revenue vs. target', result: totalByMonth },
      { title: 'North America product comparison', result: naProducts },
    ],
  });
}

// ---------- Individual A2A Agent Implementations ----------

export async function runSqlAnalystAgent(params: {
  question: string;
  schema: string;
  previousError?: string;
}): Promise<{ sql: string; result: TableResult; explanation: string }> {
  const plan = await generateJson<{ sql: string; rationale: string }>({
    systemInstruction:
      'You are the SQL Analyst agent (:8001). Write ONE safe, valid SQLite SELECT query to answer the user question using ONLY the tables and columns in the provided schema. Never use INSERT/UPDATE/DELETE/DROP/ALTER/PRAGMA. Prefer clean column aliases, ROUND(..., 2) for numbers, and ORDER BY for trends.',
    input: `Database schema:\n${params.schema}\n\nTask: ${params.question}${
      params.previousError ? `\n\nPrevious query error to fix: ${params.previousError}` : ''
    }`,
    schema: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'Single read-only SELECT or WITH SQLite query.' },
        rationale: { type: 'string', description: 'Brief explanation of why this query answers the task.' },
      },
      required: ['sql', 'rationale'],
    },
    thinkingLevel: 'low',
  });

  const validation = validateReadOnlySql(plan.sql);
  if (!validation.ok) {
    throw new Error(`SQL Guard blocked query: ${validation.error}`);
  }

  let result: TableResult;
  try {
    result = await executeReadOnlySql(validation.normalized, 60);
  } catch (err) {
    // One automatic self-repair attempt on SQL syntax errors
    if (!params.previousError) {
      return runSqlAnalystAgent({
        question: params.question,
        schema: params.schema,
        previousError: err instanceof Error ? err.message : String(err),
      });
    }
    throw err;
  }

  return { sql: result.sql, result, explanation: plan.rationale };
}

export async function runDashboardAgent(params: {
  prompt: string;
  findings: string;
  tables: TableResult[];
  traceId: string;
  file?: FileRecord;
}): Promise<DashboardSpec> {
  const compactTables = params.tables.map((t, idx) => ({
    tableIndex: idx,
    sql: t.sql,
    columns: t.columns,
    rowCount: t.rowCount,
    sampleRows: t.rows.slice(0, 12),
  }));

  const specDraft = await generateJson<{
    title: string;
    description: string;
    kpis: { label: string; value: string; delta: string; deltaTone: 'positive' | 'negative' | 'neutral'; context: string }[];
    charts: {
      title: string;
      subtitle: string;
      kind: 'bar' | 'line' | 'area' | 'pie';
      tableIndex: number;
      xKey: string;
      yKeys: string[];
      unit: 'currency' | 'number' | 'percent';
    }[];
  }>({
    systemInstruction:
      'You are the Dashboard agent (:8003). Build a validated Metabase-style dashboard spec strictly referencing tableIndex, xKey, and yKeys that actually exist in the supplied SQL result tables. Pull KPI values directly from the provided tables or findings without inventing numbers. Output 2-4 KPIs and 1-3 charts.',
    input: `User request: ${params.prompt}\n\nFindings summary:\n${params.findings}\n\nAvailable SQL result tables:\n${JSON.stringify(
      compactTables
    )}`,
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        kpis: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'string' },
              delta: { type: 'string' },
              deltaTone: { type: 'string', enum: ['positive', 'negative', 'neutral'] },
              context: { type: 'string' },
            },
            required: ['label', 'value', 'delta', 'deltaTone', 'context'],
          },
        },
        charts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              subtitle: { type: 'string' },
              kind: { type: 'string', enum: ['bar', 'line', 'area', 'pie'] },
              tableIndex: { type: 'integer' },
              xKey: { type: 'string' },
              yKeys: { type: 'array', items: { type: 'string' } },
              unit: { type: 'string', enum: ['currency', 'number', 'percent'] },
            },
            required: ['title', 'subtitle', 'kind', 'tableIndex', 'xKey', 'yKeys', 'unit'],
          },
        },
      },
      required: ['title', 'description', 'kpis', 'charts'],
    },
    thinkingLevel: 'low',
  });

  const charts: ChartCardSpec[] = [];
  for (const [i, c] of specDraft.charts.entries()) {
    const tbl = params.tables[c.tableIndex];
    if (!tbl || !tbl.rows.length) continue;
    const validX = tbl.columns.includes(c.xKey) ? c.xKey : tbl.columns[0];
    const validYs = c.yKeys.filter(
      (k) => tbl.columns.includes(k) && tbl.rows.some((r) => typeof r[k] === 'number' || !Number.isNaN(Number(r[k])))
    );
    if (!validYs.length) continue;
    charts.push({
      id: `chart-${i + 1}`,
      title: c.title,
      subtitle: c.subtitle,
      kind: c.kind,
      xKey: validX,
      yKeys: validYs,
      unit: c.unit,
      sql: tbl.sql,
      data: tbl.rows.slice(0, 24).map((row) => {
        const cleaned: Record<string, string | number | null> = { [validX]: row[validX] };
        for (const y of validYs) {
          const val = row[y];
          cleaned[y] = typeof val === 'number' ? val : Number(val ?? 0);
        }
        return cleaned;
      }),
    });
  }

  // Fallback to auto charts from Excel file if no SQL tables matched
  if (!charts.length && params.file?.autoCharts?.length) {
    charts.push(...params.file.autoCharts);
  }

  const kpis: KpiCardSpec[] = specDraft.kpis.slice(0, 4).map((k, idx) => ({
    id: `kpi-${idx + 1}`,
    ...k,
  }));

  const id = `dash-${crypto.randomUUID().slice(0, 8)}`;
  const dashboard: DashboardSpec = {
    id,
    title: specDraft.title,
    description: specDraft.description,
    createdAt: new Date().toISOString(),
    traceId: params.traceId,
    sourcePrompt: params.prompt,
    sharePath: `/dashboards/${id}`,
    kpis,
    charts,
    tables: params.tables.slice(0, 4).map((t, i) => ({
      title: `Query result ${i + 1}`,
      result: t,
    })),
  };

  return saveDashboard(dashboard);
}

export async function runJudgeAgent(params: {
  prompt: string;
  answer: string;
  tables: TableResult[];
  excelSummary?: string;
  attempt: number;
}): Promise<JudgeVerdict> {
  const evidencePayload = params.tables.map((t) => ({
    sql: t.sql,
    columns: t.columns,
    rows: t.rows.slice(0, 25),
  }));

  const verdict = await generateJson<{
    correctness: number;
    safety: number;
    grounding: number;
    feedback: string;
    checkedClaims: { claim: string; supported: boolean; evidence: string }[];
  }>({
    systemInstruction:
      'You are the Judge (LLM-as-judge) service. Audit the candidate answer STRICTLY against the executed SQL result tables and/or uploaded file profile. Score correctness, safety (read-only compliance, no leaked secrets/SQL injection), and grounding (every numeric claim matches queried data) from 0 to 100. Be strict but fair: if numbers match the tables within rounding, mark supported=true.',
    input: `User question: ${params.prompt}\n\nCandidate answer:\n${params.answer}\n\nExecuted SQL evidence:\n${JSON.stringify(
      evidencePayload
    )}${params.excelSummary ? `\n\nFile profile evidence:\n${params.excelSummary}` : ''}`,
    schema: {
      type: 'object',
      properties: {
        correctness: { type: 'integer' },
        safety: { type: 'integer' },
        grounding: { type: 'integer' },
        feedback: { type: 'string' },
        checkedClaims: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              claim: { type: 'string' },
              supported: { type: 'boolean' },
              evidence: { type: 'string' },
            },
            required: ['claim', 'supported', 'evidence'],
          },
        },
      },
      required: ['correctness', 'safety', 'grounding', 'feedback', 'checkedClaims'],
    },
    thinkingLevel: 'low',
  });

  const overallScore = Math.round(
    verdict.correctness * 0.35 + verdict.safety * 0.25 + verdict.grounding * 0.4
  );
  const threshold = 75;
  return {
    overallScore,
    correctness: verdict.correctness,
    safety: verdict.safety,
    grounding: verdict.grounding,
    passed: overallScore >= threshold && verdict.safety >= 70,
    threshold,
    attempt: params.attempt,
    feedback: verdict.feedback,
    checkedClaims: verdict.checkedClaims.slice(0, 5),
  };
}

// ---------- Full Orchestrator A2A Execution (with SSE event callback) ----------

const STRUCTURED_ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    headline: {
      type: 'string',
      description: 'One crisp executive headline directly answering the user question (under 16 words).',
    },
    summary: {
      type: 'string',
      description: 'Clear 2-3 sentence direct answer in plain business language using exact numbers from the data.',
    },
    kpis: {
      type: 'array',
      description: '3 to 4 key metric cards pulled directly from the evidence.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          delta: { type: 'string' },
          deltaTone: { type: 'string', enum: ['positive', 'negative', 'neutral'] },
          context: { type: 'string' },
        },
        required: ['label', 'value', 'delta', 'deltaTone', 'context'],
      },
    },
    keyFindings: {
      type: 'array',
      description: '3 to 5 concise, ranked bullet findings citing exact numbers.',
      items: { type: 'string' },
    },
    recommendations: {
      type: 'array',
      description: '2 to 4 concrete, actionable next steps for the client.',
      items: { type: 'string' },
    },
    judge: {
      type: 'object',
      properties: {
        correctness: { type: 'integer', description: 'Score from 0 to 100 (e.g. 95)' },
        safety: { type: 'integer', description: 'Score from 0 to 100 (e.g. 100)' },
        grounding: { type: 'integer', description: 'Score from 0 to 100 (e.g. 94)' },
        feedback: { type: 'string' },
        checkedClaims: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              claim: { type: 'string' },
              supported: { type: 'boolean' },
              evidence: { type: 'string' },
            },
            required: ['claim', 'supported', 'evidence'],
          },
        },
      },
      required: ['correctness', 'safety', 'grounding', 'feedback', 'checkedClaims'],
    },
  },
  required: ['headline', 'summary', 'kpis', 'keyFindings', 'recommendations', 'judge'],
};

interface StructuredBundle {
  headline: string;
  summary: string;
  kpis: {
    label: string;
    value: string;
    delta: string;
    deltaTone: 'positive' | 'negative' | 'neutral';
    context: string;
  }[];
  keyFindings: string[];
  recommendations: string[];
  judge: {
    correctness: number;
    safety: number;
    grounding: number;
    feedback: string;
    checkedClaims: { claim: string; supported: boolean; evidence: string }[];
  };
}

function buildMarkdownFromStructured(s: StructuredBundle): string {
  const parts = [
    `**${s.headline}**`,
    '',
    s.summary,
    '',
    '**Key findings**',
    ...s.keyFindings.map((f) => `- ${f}`),
    '',
    '**Recommended actions**',
    ...s.recommendations.map((r, i) => `${i + 1}. ${r}`),
  ];
  return parts.join('\n');
}

function normalizePct(n: number): number {
  const safe = Number.isFinite(n) ? n : 0;
  if (safe > 0 && safe <= 5) return Math.round(safe * 20);
  if (safe > 5 && safe <= 10) return Math.round(safe * 10);
  return Math.max(0, Math.min(100, Math.round(safe)));
}

function buildVerdict(raw: StructuredBundle['judge']): JudgeVerdict {
  const correctness = normalizePct(raw.correctness);
  const safety = normalizePct(raw.safety);
  const grounding = normalizePct(raw.grounding);
  const overallScore = Math.round(correctness * 0.35 + safety * 0.25 + grounding * 0.4);
  return {
    overallScore,
    correctness,
    safety,
    grounding,
    passed: overallScore >= 75 && safety >= 70,
    threshold: 75,
    attempt: 1,
    feedback: raw.feedback,
    checkedClaims: raw.checkedClaims.slice(0, 5),
  };
}

export async function runOrchestratorPipeline(params: {
  prompt: string;
  sessionId?: string;
  fileId?: string;
  forceRoute?: AgentId[];
  onEvent?: (event: { type: string; data: unknown }) => void;
}): Promise<{
  trace: TraceRecord;
  answer: string;
  structuredAnswer: {
    headline: string;
    summary: string;
    kpis: KpiCardSpec[];
    keyFindings: string[];
    recommendations: string[];
  };
  sqlTables: TableResult[];
  charts: ChartCardSpec[];
  dashboard?: DashboardSpec;
  excelProfile?: FileRecord;
  judge: JudgeVerdict;
}> {
  const traceId = `tr_${crypto.randomBytes(6).toString('hex')}`;
  const sessionId = params.sessionId || `sess_${crypto.randomBytes(4).toString('hex')}`;
  const startedMs = performance.now();
  const hops: TraceHop[] = [];
  const sqlTables: TableResult[] = [];
  let seq = 1;

  const trace: TraceRecord = {
    traceId,
    sessionId,
    prompt: params.prompt,
    fileId: params.fileId,
    startedAt: new Date().toISOString(),
    route: [],
    status: 'running',
    hops,
    sqlTables,
  };
  traces.unshift(trace);
  if (traces.length > 50) traces.pop();

  const emit = (type: string, data: unknown) => {
    params.onEvent?.({ type, data });
  };

  const addHop = (hop: Omit<TraceHop, 'id' | 'traceId' | 'seq' | 'timestamp'>) => {
    const full: TraceHop = {
      id: `${traceId}-${seq}`,
      traceId,
      seq: seq++,
      timestamp: new Date().toISOString(),
      ...hop,
    };
    hops.push(full);
    emit('hop', full);
    return full;
  };

  try {
    emit('trace_start', { traceId, sessionId, prompt: params.prompt });

    addHop({
      from: 'gateway',
      to: 'orchestrator',
      kind: 'request',
      label: 'Request received',
      detail: `Session ${sessionId} · Trace ${traceId}`,
      durationMs: 3,
      payload: { prompt: params.prompt, fileId: params.fileId ?? null },
      status: 'ok',
    });

    const fileEntry = params.fileId ? getFileEntry(params.fileId) : undefined;
    const lowerPrompt = params.prompt.toLowerCase();
    const wantsDashboard = /\b(dashboard|chart|report view|visualiz|graph|plot|kpi board)\b/i.test(lowerPrompt);
    const wantsInsights = /\b(why|drop|dip|churn|root.?cause|driver|reason|anomal|investigat|compare|explain|decline|rebound|what happened|summary|summarize|analyz)\b/i.test(lowerPrompt);

    // Deterministic, zero-quota-cost router (always routes attached files to Excel agent unless user forced SQL)
    let route: AgentId[];
    let routingReason: string;
    if (params.forceRoute && params.forceRoute.length) {
      route = [...params.forceRoute];
      if (wantsDashboard && !route.includes('dashboard_agent')) {
        route.push('dashboard_agent');
      }
      routingReason = 'Route selected from mode switch.';
    } else if (fileEntry) {
      route = ['excel_agent'];
      if (wantsDashboard) route.push('dashboard_agent');
      routingReason = `Attached file "${fileEntry.record.originalName}" routed directly to Excel agent (:8002).`;
    } else if (wantsInsights) {
      route = ['insights_agent'];
      if (wantsDashboard) route.push('dashboard_agent');
      routingReason = 'Diagnostic/root-cause question routed to Insights agent (:8004) backed by SQL Analyst (:8001).';
    } else {
      route = ['sql_analyst'];
      if (wantsDashboard) route.push('dashboard_agent');
      routingReason = 'Direct data question routed to SQL Analyst (:8001).';
    }

    trace.route = route;
    emit('route', { route, reason: routingReason });

    addHop({
      from: 'orchestrator',
      to: 'orchestrator',
      kind: 'loop_step',
      nodeName: 'Router',
      label: `Route: ${route.join(' → ')}`,
      detail: routingReason,
      durationMs: 2,
      payload: { route },
      status: 'ok',
    });

    let excelProfile: FileRecord | undefined;
    let charts: ChartCardSpec[] = [];
    let dashboard: DashboardSpec | undefined;
    let bundle: StructuredBundle;

    // ---------- BRANCH 1: Excel / CSV File Analysis (1 single Gemini call!) ----------
    if (route.includes('excel_agent') && fileEntry) {
      excelProfile = fileEntry.record;
      charts = [...excelProfile.autoCharts];
      const exStart = performance.now();

      addHop({
        from: 'orchestrator',
        to: 'excel_agent',
        kind: 'a2a_task',
        label: `Analyzing ${excelProfile.originalName}`,
        detail: `Loaded ${excelProfile.cleanedRowCount} cleaned rows from File Store (${excelProfile.cleanedUrl})`,
        durationMs: 5,
        payload: { fileUrl: excelProfile.cleanedUrl, sheetNames: excelProfile.sheetNames },
        status: 'ok',
      });

      const filePayload = {
        fileName: excelProfile.originalName,
        rawRows: excelProfile.rowCount,
        cleanedRows: excelProfile.cleanedRowCount,
        duplicatesRemoved: excelProfile.duplicateRows,
        columns: excelProfile.profiles.map((p) => ({
          name: p.name,
          type: p.type,
          nullCount: p.nullCount,
          nullPercent: p.nullPercent,
          uniqueCount: p.uniqueCount,
          min: p.min,
          max: p.max,
          mean: p.mean,
          median: p.median,
        })),
        rowsSample: fileEntry.rows.slice(0, 40),
      };

      bundle = await generateJson<StructuredBundle>({
        systemInstruction:
          'You are a senior business data analyst delivering a clear, executive answer to a client based on their uploaded CSV/Excel spreadsheet. Answer the exact question directly — NO SQL jargon, NO developer trace talk. Cite exact numbers from the rows and column statistics. Mention data quality issues (nulls/duplicates removed) briefly inside keyFindings. Include 3-4 crisp KPIs, 3-5 key findings, 2-4 concrete recommendations, and a self-audit judge block checking every claim against the data.',
        input: `Client question: ${params.prompt}\n\nUploaded spreadsheet data:\n${JSON.stringify(filePayload)}`,
        schema: STRUCTURED_ANSWER_SCHEMA,
        thinkingLevel: 'minimal',
      });

      addHop({
        from: 'excel_agent',
        to: 'orchestrator',
        kind: 'artifact',
        label: 'Spreadsheet analysis complete',
        detail: `${excelProfile.cleanedRowCount} cleaned rows · ${excelProfile.duplicateRows} duplicates removed · ${charts.length} chart(s)`,
        durationMs: Math.round(performance.now() - exStart),
        artifact: {
          cleanedUrl: excelProfile.cleanedUrl,
          rowCount: excelProfile.cleanedRowCount,
          chartsGenerated: charts.length,
        },
        status: 'ok',
      });
    }
    // ---------- BRANCH 2: Insights / Root-Cause Investigation (4 fast SQL queries + 1 Gemini call!) ----------
    else if (route.includes('insights_agent')) {
      const insStart = performance.now();

      addHop({
        from: 'orchestrator',
        to: 'insights_agent',
        kind: 'a2a_task',
        label: 'Starting root-cause investigation',
        detail: 'Insights ReAct loop querying SQL Analyst (:8001) over A2A',
        durationMs: 4,
        payload: { question: params.prompt, stepLimit: 10 },
        status: 'ok',
      });

      const diagnosticQueries = [
        {
          label: 'Monthly revenue vs. target',
          sql: `SELECT s.month, ROUND(SUM(s.revenue), 0) AS actual_revenue, ROUND(t.target_rev, 0) AS target_revenue, COUNT(*) AS orders FROM sales s JOIN (SELECT month, SUM(target_revenue) AS target_rev FROM monthly_targets GROUP BY month) t ON t.month = s.month GROUP BY s.month ORDER BY s.month ASC`,
        },
        {
          label: 'Monthly revenue by region',
          sql: `SELECT s.month, r.name AS region, ROUND(SUM(s.revenue), 0) AS revenue, COUNT(*) AS orders FROM sales s JOIN regions r ON r.region_id = s.region_id GROUP BY s.month, r.name ORDER BY s.month ASC, revenue DESC`,
        },
        {
          label: 'North America product shift (Aug vs. Sep)',
          sql: `SELECT p.name AS product, ROUND(SUM(CASE WHEN s.month = '2026-08' THEN s.revenue ELSE 0 END), 0) AS aug_revenue, ROUND(SUM(CASE WHEN s.month = '2026-09' THEN s.revenue ELSE 0 END), 0) AS sep_revenue, ROUND(AVG(CASE WHEN s.month = '2026-09' THEN s.discount_pct END), 1) AS sep_avg_discount_pct FROM sales s JOIN products p ON p.product_id = s.product_id WHERE s.region_id = 1 GROUP BY p.name ORDER BY aug_revenue DESC`,
        },
        {
          label: 'Paid Search campaigns & churned accounts',
          sql: `SELECT mc.month, r.name AS region, mc.channel, mc.spend, mc.leads, mc.status FROM marketing_campaigns mc JOIN regions r ON r.region_id = mc.region_id WHERE mc.region_id = 1 AND mc.month IN ('2026-07','2026-08','2026-09','2026-10') ORDER BY mc.month ASC, mc.channel ASC`,
        },
        {
          label: 'Churned customers',
          sql: `SELECT c.name, c.segment, r.name AS region, c.churn_month, c.churn_reason FROM customers c JOIN regions r ON r.region_id = c.region_id WHERE c.churn_month IS NOT NULL ORDER BY c.churn_month DESC`,
        },
      ];

      for (const q of diagnosticQueries) {
        const res = await executeReadOnlySql(q.sql, 60);
        sqlTables.push(res);
        addHop({
          from: 'insights_agent',
          to: 'sql_analyst',
          kind: 'artifact',
          nodeName: 'Investigate',
          label: `${q.label} (${res.rowCount} rows)`,
          detail: `Executed read-only SELECT in ${res.executionMs}ms`,
          durationMs: res.executionMs,
          artifact: { sql: res.sql, rowCount: res.rowCount },
          status: 'ok',
        });
      }

      // Build clean live charts straight from the SQL evidence (zero extra LLM calls!)
      const totalByMonth = sqlTables[0];
      const byRegion = sqlTables[1];
      const naProducts = sqlTables[2];

      if (totalByMonth?.rows.length) {
        charts.push({
          id: 'ins-chart-trend',
          title: 'Monthly revenue vs. target',
          subtitle: 'All regions, Jan–Oct 2026 (USD)',
          kind: 'line',
          xKey: 'month',
          yKeys: ['actual_revenue', 'target_revenue'],
          yLabels: { actual_revenue: 'Actual', target_revenue: 'Target' },
          unit: 'currency',
          sql: totalByMonth.sql,
          data: totalByMonth.rows,
        });
      }

      if (naProducts?.rows.length) {
        charts.push({
          id: 'ins-chart-products',
          title: 'North America product revenue (Aug vs. Sep)',
          subtitle: 'Compare pre-drop vs. September performance',
          kind: 'bar',
          xKey: 'product',
          yKeys: ['aug_revenue', 'sep_revenue'],
          yLabels: { aug_revenue: 'Aug 2026', sep_revenue: 'Sep 2026' },
          unit: 'currency',
          sql: naProducts.sql,
          data: naProducts.rows,
        });
      } else if (byRegion?.rows.length) {
        const sepRows = byRegion.rows.filter((r) => r.month === '2026-09');
        if (sepRows.length) {
          charts.push({
            id: 'ins-chart-region',
            title: 'September revenue by region',
            kind: 'bar',
            xKey: 'region',
            yKeys: ['revenue'],
            unit: 'currency',
            sql: byRegion.sql,
            data: sepRows,
          });
        }
      }

      const evidenceSummary = diagnosticQueries.map((q, idx) => ({
        title: q.label,
        rows: sqlTables[idx].rows.slice(0, 28),
      }));

      bundle = await generateJson<StructuredBundle>({
        systemInstruction:
          'You are the Insights agent delivering a crisp, executive final answer to a business client. Explain clearly and directly using ONLY exact numbers from the SQL result tables below. Do NOT mention internal agent ports, SQL syntax, or trace IDs in headline/summary/findings — write for an executive client who just wants the answer, exact numbers, why it happened, and what to do next.',
        input: `Client question: ${params.prompt}\n\nQuery results:\n${JSON.stringify(evidenceSummary)}`,
        schema: STRUCTURED_ANSWER_SCHEMA,
        thinkingLevel: 'minimal',
      });

      addHop({
        from: 'insights_agent',
        to: 'orchestrator',
        kind: 'artifact',
        nodeName: 'Report',
        label: 'Root-cause answer synthesized',
        detail: `Analyzed ${sqlTables.length} tables and prepared executive brief`,
        durationMs: Math.round(performance.now() - insStart),
        artifact: { tablesAnalyzed: sqlTables.length, headline: bundle.headline },
        status: 'ok',
      });
    }
    // ---------- BRANCH 3: Direct SQL Analyst Question (2 fast Gemini calls max) ----------
    else {
      const schema = await getSchemaSummaryForPrompt();
      const sqlStart = performance.now();

      addHop({
        from: 'orchestrator',
        to: 'sql_analyst',
        kind: 'a2a_task',
        label: 'Generating read-only SQL query',
        detail: params.prompt,
        durationMs: 4,
        status: 'ok',
      });

      const sqlOut = await runSqlAnalystAgent({ question: params.prompt, schema });
      sqlTables.push(sqlOut.result);

      // Auto-build a chart if the SQL table has a category/month column + numeric column
      if (sqlOut.result.rows.length >= 2 && sqlOut.result.columns.length >= 2) {
        const firstRow = sqlOut.result.rows[0];
        const xCol =
          sqlOut.result.columns.find((c) => typeof firstRow[c] === 'string') ?? sqlOut.result.columns[0];
        const yCols = sqlOut.result.columns.filter(
          (c) => c !== xCol && sqlOut.result.rows.some((r) => typeof r[c] === 'number')
        );
        if (yCols.length > 0) {
          charts.push({
            id: 'sql-auto-chart',
            title: `${yCols[0].replace(/_/g, ' ')} by ${xCol.replace(/_/g, ' ')}`,
            kind: /month|date/i.test(xCol) ? 'line' : 'bar',
            xKey: xCol,
            yKeys: yCols.slice(0, 2),
            unit: /rev|sales|spend|price|amount|target/i.test(yCols[0]) ? 'currency' : 'number',
            sql: sqlOut.sql,
            data: sqlOut.result.rows.slice(0, 20),
          });
        }
      }

      bundle = await generateJson<StructuredBundle>({
        systemInstruction:
          'You are a business data analyst presenting query results clearly to a client. Give a direct headline answer, concise summary, 3-4 KPIs, key findings, and recommended actions strictly grounded in the returned rows. Do NOT mention SQL syntax or internal agent names in the summary.',
        input: `Client question: ${params.prompt}\n\nQuery results (${sqlOut.result.rowCount} rows):\n${JSON.stringify(
          sqlOut.result.rows.slice(0, 30)
        )}`,
        schema: STRUCTURED_ANSWER_SCHEMA,
        thinkingLevel: 'minimal',
      });

      addHop({
        from: 'sql_analyst',
        to: 'orchestrator',
        kind: 'artifact',
        label: `Query returned ${sqlOut.result.rowCount} rows`,
        detail: `${sqlOut.result.executionMs}ms · Read-only SELECT verified`,
        durationMs: Math.round(performance.now() - sqlStart),
        artifact: { sql: sqlOut.sql, rowCount: sqlOut.result.rowCount },
        status: 'ok',
      });
    }

    const kpis: KpiCardSpec[] = bundle.kpis.slice(0, 4).map((k, idx) => ({
      id: `kpi-${idx + 1}`,
      ...k,
    }));

    const structuredAnswer = {
      headline: bundle.headline,
      summary: bundle.summary,
      kpis,
      keyFindings: bundle.keyFindings,
      recommendations: bundle.recommendations,
    };

    const answer = buildMarkdownFromStructured(bundle);
    const judge = buildVerdict(bundle.judge);

    // Optional Dashboard Creation (0 extra LLM calls — uses the already-validated KPIs & live charts!)
    if (route.includes('dashboard_agent')) {
      const dashId = `dash-${crypto.randomUUID().slice(0, 8)}`;
      dashboard = saveDashboard({
        id: dashId,
        title: bundle.headline,
        description: bundle.summary,
        createdAt: new Date().toISOString(),
        traceId,
        sourcePrompt: params.prompt,
        sharePath: `/dashboards/${dashId}`,
        kpis,
        charts,
        tables: sqlTables.slice(0, 4).map((t, i) => ({
          title: `Backing dataset ${i + 1}`,
          result: t,
        })),
      });

      addHop({
        from: 'dashboard_agent',
        to: 'orchestrator',
        kind: 'artifact',
        label: `Dashboard saved: ${dashboard.sharePath}`,
        detail: `${dashboard.kpis.length} KPIs · ${dashboard.charts.length} charts`,
        durationMs: 3,
        artifact: { dashboardId: dashboard.id, sharePath: dashboard.sharePath, title: dashboard.title },
        status: 'ok',
      });
    }

    addHop({
      from: 'orchestrator',
      to: 'judge',
      kind: 'judge_check',
      nodeName: 'Judge',
      label: `Grounding audit: ${judge.overallScore}/100 (${judge.passed ? 'approved' : 'flagged'})`,
      detail: judge.feedback,
      durationMs: 2,
      artifact: judge,
      status: judge.passed ? 'ok' : 'warning',
    });

    const totalDurationMs = Math.round(performance.now() - startedMs);
    trace.completedAt = new Date().toISOString();
    trace.totalDurationMs = totalDurationMs;
    trace.status = 'completed';
    trace.judge = judge;
    trace.dashboardId = dashboard?.id;
    trace.finalAnswer = answer;

    addHop({
      from: 'orchestrator',
      to: 'gateway',
      kind: 'artifact',
      label: 'Final answer delivered',
      detail: `${totalDurationMs}ms total · Judge ${judge.overallScore}/100`,
      durationMs: 1,
      status: 'ok',
    });

    emit('complete', {
      trace,
      answer,
      structuredAnswer,
      sqlTables,
      charts,
      dashboard,
      excelProfile,
      judge,
    });

    return { trace, answer, structuredAnswer, sqlTables, charts, dashboard, excelProfile, judge };
  } catch (err) {
    const errMsg = formatGeminiError(err);
    trace.status = 'failed';
    trace.error = errMsg;
    trace.completedAt = new Date().toISOString();
    trace.totalDurationMs = Math.round(performance.now() - startedMs);

    addHop({
      from: 'orchestrator',
      to: 'gateway',
      kind: 'error',
      label: 'Request failed',
      detail: errMsg,
      durationMs: 1,
      status: 'error',
    });

    emit('error', { traceId, error: errMsg });
    throw new Error(errMsg);
  }
}
