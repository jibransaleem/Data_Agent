export type AgentId =
  | 'gateway'
  | 'orchestrator'
  | 'sql_analyst'
  | 'insights_agent'
  | 'excel_agent'
  | 'dashboard_agent'
  | 'judge';

export interface AgentCard {
  id: AgentId;
  name: string;
  role: string;
  port: number | null;
  endpoint: string;
  category: 'entry' | 'agent' | 'store';
  framework: string;
  description: string;
  capabilities: string[];
  credentials: string[];
  owner: string;
  healthEndpoint: string;
  inputModes: string[];
  outputModes: string[];
  status: 'online' | 'degraded' | 'offline';
  latencyMs?: number;
}

export interface TableResult {
  sql: string;
  columns: string[];
  rows: Record<string, string | number | null>[];
  rowCount: number;
  truncated: boolean;
  executionMs: number;
}

export type ChartKind = 'bar' | 'line' | 'area' | 'pie';

export interface ChartCardSpec {
  id: string;
  title: string;
  subtitle?: string;
  kind: ChartKind;
  xKey: string;
  yKeys: string[];
  yLabels?: Record<string, string>;
  unit?: 'currency' | 'number' | 'percent';
  sql?: string;
  data: Record<string, string | number | null>[];
}

export interface KpiCardSpec {
  id: string;
  label: string;
  value: string;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  context?: string;
}

export interface DashboardSpec {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  traceId?: string;
  sourcePrompt?: string;
  sharePath: string;
  kpis: KpiCardSpec[];
  charts: ChartCardSpec[];
  tables: { title: string; result: TableResult }[];
}

export interface ColumnProfile {
  name: string;
  type: 'numeric' | 'string' | 'date' | 'boolean' | 'mixed';
  nonNullCount: number;
  nullCount: number;
  nullPercent: number;
  uniqueCount: number;
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | null;
  median?: number | null;
  stdDev?: number | null;
  sampleValues: string[];
}

export interface FileRecord {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  sheetNames: string[];
  rowCount: number;
  columnCount: number;
  duplicateRows: number;
  cleanedRowCount: number;
  cleanedUrl: string;
  rawUrl: string;
  profiles: ColumnProfile[];
  previewRows: Record<string, string | number | null>[];
  columns: string[];
  autoCharts: ChartCardSpec[];
}

export interface JudgeVerdict {
  overallScore: number;
  correctness: number;
  safety: number;
  grounding: number;
  passed: boolean;
  threshold: number;
  attempt: number;
  feedback: string;
  checkedClaims: { claim: string; supported: boolean; evidence: string }[];
}

export interface TraceHop {
  id: string;
  traceId: string;
  seq: number;
  from: AgentId;
  to: AgentId;
  kind: 'request' | 'a2a_task' | 'artifact' | 'loop_step' | 'judge_check' | 'retry' | 'error';
  label: string;
  detail: string;
  nodeName?: string; // e.g. Plan, Investigate, Evaluate, Conclude, Verify, Report
  timestamp: string;
  durationMs: number;
  payload?: unknown;
  artifact?: unknown;
  status: 'ok' | 'warning' | 'error';
}

export interface TraceRecord {
  traceId: string;
  sessionId: string;
  prompt: string;
  fileId?: string;
  startedAt: string;
  completedAt?: string;
  totalDurationMs?: number;
  route: AgentId[];
  status: 'running' | 'completed' | 'failed';
  hops: TraceHop[];
  judge?: JudgeVerdict;
  dashboardId?: string;
  finalAnswer?: string;
  sqlTables: TableResult[];
  error?: string;
}

export interface ExecutiveAnswer {
  headline: string;
  summary: string;
  kpis: KpiCardSpec[];
  keyFindings: string[];
  recommendations: string[];
}

export interface WorkbenchMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  structuredAnswer?: ExecutiveAnswer;
  timestamp: string;
  traceId?: string;
  fileName?: string;
  route?: AgentId[];
  sqlTables?: TableResult[];
  charts?: ChartCardSpec[];
  dashboard?: DashboardSpec;
  excelProfile?: FileRecord;
  judge?: JudgeVerdict;
  hops?: TraceHop[];
  error?: string;
}

export interface SchemaTableInfo {
  name: string;
  description: string;
  rowCount: number;
  columns: { name: string; type: string; primaryKey: boolean; nullable: boolean }[];
  sampleRows: Record<string, string | number | null>[];
}

export interface EvalTestResult {
  id: string;
  suite: 'unit' | 'contract' | 'security' | 'eval' | 'smoke';
  name: string;
  description: string;
  status: 'pass' | 'fail';
  durationMs: number;
  evidence: string;
}

export interface ServiceCatalogItem {
  service: string;
  port: string;
  language: string;
  owner: string;
  credentials: string;
  health: string;
  dockerfile: string;
  public: boolean;
  notes: string;
}

export interface RoadmapPhase {
  phase: string;
  title: string;
  status: 'completed' | 'active' | 'planned';
  deliverables: string[];
  exitCriteria: string;
}
