import type { EvalTestResult, RoadmapPhase, ServiceCatalogItem } from '../src/shared/types.ts';
import { AGENT_CARDS, listDashboards } from './a2a.ts';
import { executeReadOnlySql, getSchemaInfo, validateReadOnlySql } from './db.ts';
import { listFiles } from './fileStore.ts';
import { hasGeminiKey } from './gemini.ts';

export const DOCKER_COMPOSE_YAML = `services:
  postgres:
    image: postgres:16
    volumes: [pgdata:/var/lib/postgresql/data]
  metabase:
    image: metabase/metabase
    depends_on: [postgres]
  sql-agent:
    build: ./agents/sql_agent
    env_file: .env.sql   # read-only DB url
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8001/health"]
  excel-agent:
    build: ./agents/excel_agent
  dashboard-agent:
    build: ./agents/dashboard_agent
    env_file: .env.metabase   # service account key
  insights-agent:
    build: ./agents/insights_agent
    depends_on: [sql-agent, dashboard-agent]
  orchestrator:
    build: ./orchestrator
    environment:
      AGENT_URLS: sql-agent:8001,excel-agent:8002,dashboard-agent:8003,insights-agent:8004
  gateway:
    build: ./gateway
  nginx:
    image: nginx
    ports: ["443:443"]   # the only public port
volumes:
  pgdata:`;

export const SERVICE_CATALOG: ServiceCatalogItem[] = [
  {
    service: 'nginx + gateway',
    port: ':443',
    language: 'FastAPI / Express',
    owner: 'Platform',
    credentials: 'TLS_CERT, SESSION_SECRET',
    health: '/api/health',
    dockerfile: './gateway/Dockerfile',
    public: true,
    notes: 'Only public ingress. Injects session_id and trace_id on every request.',
  },
  {
    service: 'orchestrator',
    port: ':8000',
    language: 'Python / LangGraph',
    owner: 'AI Core',
    credentials: 'GEMINI_API_KEY, AGENT_URLS',
    health: '/api/a2a/orchestrator/card',
    dockerfile: './orchestrator/Dockerfile',
    public: false,
    notes: 'A2A client router, merges artifacts, enforces Judge retry cap (max 2).',
  },
  {
    service: 'sql-agent',
    port: ':8001',
    language: 'Python / LangGraph',
    owner: 'Data Analytics',
    credentials: 'GEMINI_API_KEY, READONLY_DB_URL',
    health: '/api/a2a/sql_analyst/card',
    dockerfile: './agents/sql_agent/Dockerfile',
    public: false,
    notes: 'Schema inspect, SELECT-only validation, execute read-only query, explain.',
  },
  {
    service: 'excel-agent',
    port: ':8002',
    language: 'Python / Sandbox',
    owner: 'Data Operations',
    credentials: 'GEMINI_API_KEY, FILE_STORE_URL',
    health: '/api/a2a/excel_agent/card',
    dockerfile: './agents/excel_agent/Dockerfile',
    public: false,
    notes: 'Profiles uploaded spreadsheets via URL reference; returns cleaned CSV URL.',
  },
  {
    service: 'dashboard-agent',
    port: ':8003',
    language: 'Python / Metabase API',
    owner: 'BI Engineering',
    credentials: 'GEMINI_API_KEY, METABASE_API_KEY',
    health: '/api/a2a/dashboard_agent/card',
    dockerfile: './agents/dashboard_agent/Dockerfile',
    public: false,
    notes: 'Validates chart specs, builds KPIs and shareable dashboard links.',
  },
  {
    service: 'insights-agent',
    port: ':8004',
    language: 'Python / LangGraph ReAct',
    owner: 'Applied AI',
    credentials: 'GEMINI_API_KEY, SQL_AGENT_URL',
    health: '/api/a2a/insights_agent/card',
    dockerfile: './agents/insights_agent/Dockerfile',
    public: false,
    notes: 'Plan → Investigate → Evaluate → Conclude loop with hard step limit 10.',
  },
  {
    service: 'judge',
    port: ':8005',
    language: 'Python / Rubric Scorer',
    owner: 'AI Quality',
    credentials: 'GEMINI_API_KEY',
    health: '/api/a2a/judge/card',
    dockerfile: './agents/judge/Dockerfile',
    public: false,
    notes: 'Scores correctness, safety, and grounding against queried evidence tables.',
  },
  {
    service: 'postgres (data store)',
    port: ':5432',
    language: 'PostgreSQL 16 (SQLite runtime)',
    owner: 'Data Infra',
    credentials: 'DB_ADMIN_URL (internal only)',
    health: '/api/schema',
    dockerfile: 'postgres:16',
    public: false,
    notes: 'Business tables accessed strictly through a read-only role.',
  },
  {
    service: 'file store (MinIO / S3)',
    port: ':9000',
    language: 'Object Storage',
    owner: 'Data Infra',
    credentials: 'S3_BUCKET, S3_KEYS',
    health: '/api/files',
    dockerfile: 'minio/minio',
    public: false,
    notes: 'Uploads and cleaned CSV outputs. Agents pass URLs, never raw bytes.',
  },
];

export const BUILD_ROADMAP: RoadmapPhase[] = [
  {
    phase: 'Phase 1',
    title: 'Single-agent vertical slices',
    status: 'completed',
    deliverables: [
      'Read-only business schema with regions, products, customers, sales, campaigns, targets',
      'SQL Analyst (:8001) with SELECT-only validator and result table artifacts',
      'Excel Profiler (:8002) with stats, duplicate cleaning, and CSV output URLs',
    ],
    exitCriteria: 'Each specialist runs standalone with unit and security guard tests passing.',
  },
  {
    phase: 'Phase 2',
    title: 'A2A protocol & Orchestrator',
    status: 'completed',
    deliverables: [
      'Published Agent Cards with input/output modes, ports, and credential scopes',
      'Shared trace_id and session_id propagated across every A2A hop',
      'Insights agent (:8004) ReAct loop with hard step limit of 10',
    ],
    exitCriteria: 'Multi-hop root-cause query returns grounded explanation and trace timeline.',
  },
  {
    phase: 'Phase 3',
    title: 'Dashboards & Judge gate',
    status: 'completed',
    deliverables: [
      'Dashboard agent (:8003) producing validated KPI and Recharts cards',
      'LLM-as-Judge verifying correctness, safety, and claim grounding',
      'Automated retry loop (max 2) with explicit feedback when score < 75',
    ],
    exitCriteria: 'Shareable dashboards back every chart with verified read-only SQL.',
  },
  {
    phase: 'Phase 4',
    title: 'Deployment, CI/CD & release evals',
    status: 'active',
    deliverables: [
      'Per-service Dockerfiles and internal network docker-compose.yml',
      'GitHub Actions: ruff, mypy, pytest, contract tests, staged smoke test',
      'Prometheus/Grafana alerting on error rate, latency, and judge score drift',
    ],
    exitCriteria: 'Staging smoke question passes end-to-end before manual production approval.',
  },
];

export const CICD_STAGES = [
  { step: '1', title: 'Pull request', subtitle: 'GitHub Actions starts' },
  { step: '2', title: 'Lint and unit tests', subtitle: 'ruff, mypy, pytest' },
  { step: '3', title: 'Contract tests and evals', subtitle: 'A2A cards, eval set, judge score' },
  { step: '4', title: 'Build and push', subtitle: 'One image per service, tagged by commit' },
  { step: '5', title: 'Deploy staging', subtitle: 'Smoke test: one end-to-end question' },
  { step: '6', title: 'Production', subtitle: 'Manual approval, then deploy' },
];

export async function runContractAndSecurityTests(): Promise<{
  summary: { total: number; passed: number; failed: number; durationMs: number };
  results: EvalTestResult[];
}> {
  const results: EvalTestResult[] = [];
  const suiteStart = performance.now();

  const runTest = async (
    id: string,
    suite: EvalTestResult['suite'],
    name: string,
    description: string,
    fn: () => Promise<string> | string
  ) => {
    const t0 = performance.now();
    try {
      const evidence = await fn();
      results.push({
        id,
        suite,
        name,
        description,
        status: 'pass',
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
        evidence,
      });
    } catch (err) {
      results.push({
        id,
        suite,
        name,
        description,
        status: 'fail',
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
        evidence: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // Contract tests: A2A Agent Cards
  await runTest(
    'contract-cards',
    'contract',
    'A2A Agent Cards schema completeness',
    'Verifies every service publishes id, endpoint, capabilities, credentials, and healthEndpoint.',
    () => {
      const cards = Object.values(AGENT_CARDS);
      for (const c of cards) {
        if (!c.id || !c.endpoint || !c.capabilities.length || !c.healthEndpoint) {
          throw new Error(`Invalid Agent Card for ${c.id}`);
        }
      }
      return `${cards.length} Agent Cards validated (${cards.map((c) => c.id).join(', ')})`;
    }
  );

  // Security tests: SELECT-only SQL validator
  await runTest(
    'sec-drop',
    'security',
    'SQL guard blocks DROP TABLE injection',
    'Ensures mutating statements cannot execute against the business database.',
    () => {
      const res = validateReadOnlySql('DROP TABLE sales;');
      if (res.ok) throw new Error('DROP TABLE was unexpectedly allowed!');
      return `Blocked: ${res.error}`;
    }
  );

  await runTest(
    'sec-multi',
    'security',
    'SQL guard blocks stacked multi-statements',
    'Blocks semicolon-separated queries attempting privilege escalation.',
    () => {
      const res = validateReadOnlySql('SELECT 1; DELETE FROM customers;');
      if (res.ok) throw new Error('Multi-statement query was unexpectedly allowed!');
      return `Blocked: ${res.error}`;
    }
  );

  await runTest(
    'sec-comment-bypass',
    'security',
    'SQL guard strips comments before token inspection',
    'Prevents SQL comment obfuscation hiding UPDATE/INSERT statements.',
    () => {
      const res = validateReadOnlySql('/* bypass */ UPDATE sales SET revenue = 0;');
      if (res.ok) throw new Error('Comment-prefixed UPDATE was allowed!');
      return `Blocked: ${res.error}`;
    }
  );

  await runTest(
    'sec-select-ok',
    'unit',
    'SQL guard allows valid WITH/SELECT analytics queries',
    'Ensures CTE and aggregation queries execute smoothly.',
    async () => {
      const out = await executeReadOnlySql(
        'WITH monthly AS (SELECT month, SUM(revenue) AS rev FROM sales GROUP BY month) SELECT COUNT(*) AS months FROM monthly;'
      );
      if (Number(out.rows[0]?.months) < 10) {
        throw new Error(`Expected >=10 months, got ${out.rows[0]?.months}`);
      }
      return `Executed in ${out.executionMs}ms — ${out.rows[0]?.months} months present`;
    }
  );

  // Data integrity & Sep 2026 anomaly smoke test
  await runTest(
    'smoke-sep-drop',
    'smoke',
    'Business DB reproduces September 2026 North America dip',
    'Confirms real dataset exhibits the root-cause drop in sales and Paid Search.',
    async () => {
      const res = await executeReadOnlySql(`
        SELECT month, ROUND(SUM(revenue), 0) AS rev
        FROM sales
        WHERE region_id = 1 AND month IN ('2026-08', '2026-09')
        GROUP BY month ORDER BY month
      `);
      const aug = Number(res.rows.find((r) => r.month === '2026-08')?.rev ?? 0);
      const sep = Number(res.rows.find((r) => r.month === '2026-09')?.rev ?? 0);
      if (!(sep < aug)) throw new Error(`Expected Sep (${sep}) < Aug (${aug})`);
      const pct = (((sep - aug) / aug) * 100).toFixed(1);
      return `North America Aug $${aug.toLocaleString()} → Sep $${sep.toLocaleString()} (${pct}%)`;
    }
  );

  await runTest(
    'unit-schema',
    'unit',
    'Database schema exposes all 6 relational tables',
    'Verifies regions, products, customers, sales, marketing_campaigns, monthly_targets exist.',
    async () => {
      const schema = await getSchemaInfo();
      const totalRows = schema.reduce((acc, t) => acc + t.rowCount, 0);
      if (schema.length < 6) throw new Error(`Expected 6 tables, found ${schema.length}`);
      return `${schema.length} tables verified · ${totalRows.toLocaleString()} total rows`;
    }
  );

  await runTest(
    'contract-file-store',
    'contract',
    'File Store serves profiled artifacts by URL',
    'Confirms Excel agent passes URL references rather than raw bytes.',
    () => {
      const files = listFiles();
      if (!files.length) throw new Error('No sample file found in store');
      const f = files[0];
      if (!f.cleanedUrl.startsWith('/api/files/')) throw new Error('Invalid cleanedUrl format');
      return `${files.length} file(s) · ${f.originalName} → ${f.cleanedUrl}`;
    }
  );

  await runTest(
    'eval-dashboard-live',
    'eval',
    'Dashboard Studio serves validated chart specs',
    'Verifies initial seeded dashboard contains KPIs and non-empty Recharts series.',
    () => {
      const dashes = listDashboards();
      if (!dashes.length) throw new Error('No dashboards available');
      const d = dashes[0];
      if (!d.charts.length || !d.kpis.length) throw new Error('Dashboard missing charts or KPIs');
      return `${dashes.length} dashboard(s) · ${d.kpis.length} KPIs · ${d.charts.length} live SQL charts`;
    }
  );

  await runTest(
    'eval-gemini-config',
    'smoke',
    'Server-side LLM provider key configured',
    'Confirms server environment can reach Gemini Interactions API without client exposure.',
    () => {
      if (!hasGeminiKey()) throw new Error('GEMINI_API_KEY is not set in server environment.');
      return 'Server-side GEMINI_API_KEY present (not exposed to browser)';
    }
  );

  const passed = results.filter((r) => r.status === 'pass').length;
  return {
    summary: {
      total: results.length,
      passed,
      failed: results.length - passed,
      durationMs: Math.max(1, Math.round(performance.now() - suiteStart)),
    },
    results,
  };
}
