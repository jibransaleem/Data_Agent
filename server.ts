import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  AGENT_CARDS,
  deleteDashboard,
  getDashboard,
  getTrace,
  listDashboards,
  listTraces,
  runOrchestratorPipeline,
  seedInitialDashboard,
} from './server/a2a.ts';
import {
  BUILD_ROADMAP,
  CICD_STAGES,
  DOCKER_COMPOSE_YAML,
  runContractAndSecurityTests,
  SERVICE_CATALOG,
} from './server/contracts.ts';
import { executeReadOnlySql, getDb, getSchemaInfo } from './server/db.ts';
import {
  deleteFileEntry,
  getFileEntry,
  ingestAndProfileFile,
  listFiles,
  seedSampleCsvIfEmpty,
} from './server/fileStore.ts';
import { hasGeminiKey } from './server/gemini.ts';
import type { AgentId } from './src/shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Simple per-IP in-memory rate limit on expensive AI routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count++;
  return true;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.csv', '.xlsx'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only .csv and .xlsx files are supported.'));
    }
  },
});

// Boot data stores
await getDb();
await seedSampleCsvIfEmpty();
await seedInitialDashboard();

// ---------- A2A Discovery & Health ----------

app.get('/.well-known/agent.json', (_req: Request, res: Response) => {
  res.json(AGENT_CARDS.orchestrator);
});

app.get('/api/health', async (_req: Request, res: Response) => {
  const schema = await getSchemaInfo();
  const totalRows = schema.reduce((acc, t) => acc + t.rowCount, 0);
  res.json({
    ok: true,
    llmConfigured: hasGeminiKey(),
    tables: schema.length,
    totalRows,
    dashboards: listDashboards().length,
    files: listFiles().length,
    traces: listTraces().length,
    agents: Object.values(AGENT_CARDS).map((a) => ({
      id: a.id,
      name: a.name,
      port: a.port,
      status: a.status,
    })),
  });
});

app.get('/api/a2a/cards', (_req: Request, res: Response) => {
  res.json({ cards: Object.values(AGENT_CARDS) });
});

app.get('/api/a2a/:agentId/card', (req: Request, res: Response) => {
  const id = req.params.agentId as AgentId;
  const card = AGENT_CARDS[id];
  if (!card) {
    res.status(404).json({ error: `Unknown agent "${id}"` });
    return;
  }
  res.json(card);
});

// ---------- Orchestrator SSE Streaming Pipeline ----------

const chatSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  sessionId: z.string().trim().max(64).optional(),
  fileId: z.string().trim().max(64).optional(),
  forceRoute: z
    .array(z.enum(['sql_analyst', 'insights_agent', 'excel_agent', 'dashboard_agent']))
    .optional(),
});

app.post('/api/chat/stream', async (req: Request, res: Response) => {
  if (!checkRateLimit(req.ip || 'local')) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    return;
  }

  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid prompt (1–2000 characters).' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  const sendEvent = (type: string, data: unknown) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runOrchestratorPipeline({
      prompt: parsed.data.prompt,
      sessionId: parsed.data.sessionId,
      fileId: parsed.data.fileId,
      forceRoute: parsed.data.forceRoute,
      onEvent: (evt) => sendEvent(evt.type, evt.data),
    });
  } catch (err) {
    sendEvent('error', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

// Direct JSON A2A endpoint (for contract callers & curl smoke tests)
app.post('/api/a2a/:agentId/tasks', async (req: Request, res: Response) => {
  if (!checkRateLimit(req.ip || 'local')) {
    res.status(429).json({ error: 'Rate limit exceeded' });
    return;
  }
  const agentId = req.params.agentId as AgentId;
  if (!AGENT_CARDS[agentId]) {
    res.status(404).json({ error: `Unknown A2A agent "${agentId}"` });
    return;
  }
  const parsed = z
    .object({
      prompt: z.string().trim().min(1).max(2000),
      sessionId: z.string().optional(),
      fileId: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid A2A task payload. Expected { prompt: string }.' });
    return;
  }

  try {
    const forceRoute =
      agentId === 'orchestrator' || agentId === 'gateway' || agentId === 'judge'
        ? undefined
        : [agentId];
    const result = await runOrchestratorPipeline({
      prompt: parsed.data.prompt,
      sessionId: parsed.data.sessionId,
      fileId: parsed.data.fileId,
      forceRoute,
    });
    res.json({
      jsonrpc: '2.0',
      result: {
        traceId: result.trace.traceId,
        status: result.trace.status,
        answer: result.answer,
        judge: result.judge,
        dashboardId: result.dashboard?.id,
        sqlTableCount: result.sqlTables.length,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- SQL Schema & Read-Only Query Explorer ----------

app.get('/api/schema', async (_req: Request, res: Response) => {
  try {
    const tables = await getSchemaInfo();
    res.json({ tables });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/sql/run', async (req: Request, res: Response) => {
  const parsed = z.object({ sql: z.string().trim().min(1).max(5000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a SQL query.' });
    return;
  }
  try {
    const result = await executeReadOnlySql(parsed.data.sql, 200);
    res.json({ result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- File Store (Excel Agent :8002) ----------

app.get('/api/files', (_req: Request, res: Response) => {
  res.json({ files: listFiles() });
});

app.post('/api/files', (req: Request, res: Response) => {
  upload.single('file')(req, res, async (err: unknown) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'File upload failed.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file attached. Upload a .csv or .xlsx file.' });
      return;
    }
    try {
      const record = await ingestAndProfileFile({
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType: file.mimetype,
      });
      res.status(201).json({ file: record });
    } catch (parseErr) {
      res.status(400).json({
        error: parseErr instanceof Error ? parseErr.message : 'Could not parse spreadsheet.',
      });
    }
  });
});

app.get('/api/files/:id/cleaned.csv', (req: Request, res: Response) => {
  const entry = getFileEntry(req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  const downloadName = `cleaned_${entry.record.originalName.replace(/\.xlsx?$/i, '.csv')}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.send(entry.cleanedCsv);
});

app.delete('/api/files/:id', (req: Request, res: Response) => {
  const ok = deleteFileEntry(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.json({ deleted: true });
});

// ---------- Dashboards Studio (Dashboard Agent :8003) ----------

app.get('/api/dashboards', (_req: Request, res: Response) => {
  res.json({ dashboards: listDashboards() });
});

app.get('/api/dashboards/:id', (req: Request, res: Response) => {
  const dash = getDashboard(req.params.id);
  if (!dash) {
    res.status(404).json({ error: 'Dashboard not found' });
    return;
  }
  res.json({ dashboard: dash });
});

app.delete('/api/dashboards/:id', (req: Request, res: Response) => {
  const ok = deleteDashboard(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Dashboard not found' });
    return;
  }
  res.json({ deleted: true });
});

// ---------- Traces & Observability ----------

app.get('/api/traces', (_req: Request, res: Response) => {
  res.json({ traces: listTraces() });
});

app.get('/api/traces/:id', (req: Request, res: Response) => {
  const trace = getTrace(req.params.id);
  if (!trace) {
    res.status(404).json({ error: 'Trace not found' });
    return;
  }
  res.json({ trace });
});

// ---------- Architecture, Deploy & Contract Tests ----------

app.get('/api/architecture', (_req: Request, res: Response) => {
  res.json({
    cards: Object.values(AGENT_CARDS),
    dockerCompose: DOCKER_COMPOSE_YAML,
    cicdStages: CICD_STAGES,
    serviceCatalog: SERVICE_CATALOG,
    roadmap: BUILD_ROADMAP,
  });
});

app.post('/api/evals/run', async (_req: Request, res: Response) => {
  try {
    const out = await runContractAndSecurityTests();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- Static / Vite Middleware ----------

const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) {
  const distDir = path.resolve(__dirname, 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req: Request, res: Response) => {
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.status(404).send('Production build not found. Run npm run build.');
    }
  });
} else {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Data Agent Platform server listening on http://0.0.0.0:${PORT}`);
});
