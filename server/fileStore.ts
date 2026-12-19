import crypto from 'node:crypto';
import readXlsxFile from 'read-excel-file/node';
import type { ChartCardSpec, ColumnProfile, FileRecord } from '../src/shared/types.ts';

interface StoredFileEntry {
  record: FileRecord;
  cleanedCsv: string;
  rawBuffer: Buffer;
  rows: Record<string, string | number | null>[];
}

const files = new Map<string, StoredFileEntry>();

function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

function matrixToObjects(matrix: unknown[][]): { columns: string[]; rows: Record<string, unknown>[] } {
  if (!matrix.length) return { columns: [], rows: [] };
  const headers = matrix[0].map((h, idx) => {
    const cleaned = String(h ?? '').trim();
    return cleaned || `column_${idx + 1}`;
  });
  const rows = matrix.slice(1).map((r) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      const val = r[i];
      obj[h] = val === undefined ? null : val instanceof Date ? val.toISOString().slice(0, 10) : val;
    });
    return obj;
  });
  return { columns: headers, rows };
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'upload.csv';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return cleaned || 'upload.csv';
}

function escapeCsvValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  const str = String(v);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(columns: string[], rows: Record<string, string | number | null>[]): string {
  const header = columns.map(escapeCsvValue).join(',');
  const lines = rows.map((r) => columns.map((c) => escapeCsvValue(r[c])).join(','));
  return [header, ...lines].join('\n');
}

function inferType(values: (string | number | null)[]): ColumnProfile['type'] {
  const nonNull = values.filter((v) => v !== null && String(v).trim() !== '');
  if (!nonNull.length) return 'string';
  let numCount = 0;
  let boolCount = 0;
  let dateCount = 0;
  for (const v of nonNull) {
    const s = String(v).trim();
    if (typeof v === 'number' || (s !== '' && !Number.isNaN(Number(s)) && /^[-+]?\d*\.?\d+$/.test(s))) {
      numCount++;
    } else if (/^(true|false|yes|no)$/i.test(s)) {
      boolCount++;
    } else if (/^\d{4}-\d{2}(-\d{2})?/.test(s) || !Number.isNaN(Date.parse(s))) {
      if (/\d{4}|\d{1,2}\/\d{1,2}/.test(s)) dateCount++;
    }
  }
  const n = nonNull.length;
  if (numCount / n >= 0.85) return 'numeric';
  if (boolCount / n >= 0.85) return 'boolean';
  if (dateCount / n >= 0.8) return 'date';
  if (numCount > 0 && numCount / n < 0.85) return 'mixed';
  return 'string';
}

function computeStats(nums: number[]) {
  if (!nums.length) return { min: null, max: null, mean: null, median: null, stdDev: null };
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / sorted.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = sorted.reduce((acc, x) => acc + Math.pow(x - mean, 2), 0) / sorted.length;
  const stdDev = Math.sqrt(variance);
  return {
    min: Number(sorted[0].toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
    mean: Number(mean.toFixed(2)),
    median: Number(median.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
  };
}

function buildAutoCharts(
  columns: string[],
  profiles: ColumnProfile[],
  rows: Record<string, string | number | null>[]
): ChartCardSpec[] {
  const charts: ChartCardSpec[] = [];
  const numCols = profiles.filter((p) => p.type === 'numeric');
  const catCols = profiles.filter((p) => p.type === 'date' || p.type === 'string');

  if (catCols.length > 0 && numCols.length > 0) {
    const xCol = catCols.find((c) => c.type === 'date') ?? catCols[0];
    const yCol = numCols[0];

    // Group & sum by xCol (limit to 16 buckets for readability)
    const agg = new Map<string, number>();
    for (const row of rows) {
      const key = String(row[xCol.name] ?? 'Unknown').slice(0, 24);
      const rawVal = row[yCol.name];
      const numVal = typeof rawVal === 'number' ? rawVal : Number(String(rawVal ?? '').replace(/[$,]/g, ''));
      if (!Number.isNaN(numVal)) {
        agg.set(key, (agg.get(key) ?? 0) + numVal);
      }
    }
    const entries = [...agg.entries()]
      .slice(0, 16)
      .map(([k, v]) => ({ [xCol.name]: k, [yCol.name]: Number(v.toFixed(2)) }));

    if (entries.length >= 2) {
      charts.push({
        id: `excel-chart-1`,
        title: `${yCol.name} by ${xCol.name}`,
        subtitle: `Aggregated from ${rows.length} cleaned rows`,
        kind: xCol.type === 'date' ? 'line' : 'bar',
        xKey: xCol.name,
        yKeys: [yCol.name],
        unit: /rev|sales|amount|price|cost|spend|usd/i.test(yCol.name) ? 'currency' : 'number',
        data: entries,
      });
    }
  }

  if (catCols.length > 1 && numCols.length > 0) {
    const xCol = catCols[1];
    const yCol = numCols[0];
    const agg = new Map<string, number>();
    for (const row of rows) {
      const key = String(row[xCol.name] ?? 'Unknown').slice(0, 24);
      const rawVal = row[yCol.name];
      const numVal = typeof rawVal === 'number' ? rawVal : Number(String(rawVal ?? '').replace(/[$,]/g, ''));
      if (!Number.isNaN(numVal)) {
        agg.set(key, (agg.get(key) ?? 0) + numVal);
      }
    }
    const entries = [...agg.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k, v]) => ({ [xCol.name]: k, [yCol.name]: Number(v.toFixed(2)) }));
    if (entries.length >= 2) {
      charts.push({
        id: `excel-chart-2`,
        title: `Top ${xCol.name} by ${yCol.name}`,
        kind: 'bar',
        xKey: xCol.name,
        yKeys: [yCol.name],
        unit: /rev|sales|amount|price|cost|spend|usd/i.test(yCol.name) ? 'currency' : 'number',
        data: entries,
      });
    }
  }

  return charts;
}

export async function ingestAndProfileFile(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
}): Promise<FileRecord> {
  const id = crypto.randomUUID().slice(0, 12);
  const safeName = sanitizeFileName(params.originalName);
  const lower = safeName.toLowerCase();

  let sheetNames: string[] = ['Sheet1'];
  let rawRows: Record<string, unknown>[] = [];
  let initialCols: string[] = [];

  if (lower.endsWith('.csv')) {
    const matrix = parseCsvMatrix(params.buffer.toString('utf8'));
    const parsed = matrixToObjects(matrix);
    initialCols = parsed.columns;
    rawRows = parsed.rows;
    sheetNames = ['CSV'];
  } else if (lower.endsWith('.xlsx')) {
    const sheets = await readXlsxFile(params.buffer);
    if (!sheets.length) {
      throw new Error('Uploaded Excel workbook contains no readable sheets.');
    }
    sheetNames = sheets.map((s) => s.sheet);
    const parsed = matrixToObjects(sheets[0].data);
    initialCols = parsed.columns;
    rawRows = parsed.rows;
  } else {
    throw new Error('Only .csv and .xlsx files are supported.');
  }

  if (!rawRows.length) {
    throw new Error('Uploaded file contains no data rows.');
  }

  const columns = (
    initialCols.length
      ? initialCols
      : Array.from(new Set(rawRows.flatMap((r) => Object.keys(r).map((k) => k.trim()).filter(Boolean))))
  ).slice(0, 40);

  // Normalize rows and trim string whitespace
  const normalizedRows: Record<string, string | number | null>[] = rawRows
    .slice(0, 5000)
    .map((r) => {
      const out: Record<string, string | number | null> = {};
      for (const col of columns) {
        const val = r[col] ?? r[col.trim()] ?? null;
        if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) {
          out[col] = null;
        } else if (typeof val === 'number') {
          out[col] = Number.isFinite(val) ? val : null;
        } else if (typeof val === 'boolean') {
          out[col] = val ? 'true' : 'false';
        } else {
          out[col] = String(val).trim();
        }
      }
      return out;
    })
    .filter((r) => Object.values(r).some((v) => v !== null));

  // Detect & remove exact duplicate rows for cleaned output
  const seen = new Set<string>();
  const cleanedRows: Record<string, string | number | null>[] = [];
  let duplicateRows = 0;
  for (const row of normalizedRows) {
    const key = JSON.stringify(row);
    if (seen.has(key)) {
      duplicateRows++;
    } else {
      seen.add(key);
      cleanedRows.push(row);
    }
  }

  // Profile each column
  const profiles: ColumnProfile[] = columns.map((name) => {
    const vals = cleanedRows.map((r) => r[name]);
    const nonNull = vals.filter((v) => v !== null && String(v).trim() !== '');
    const nullCount = cleanedRows.length - nonNull.length;
    const type = inferType(vals);
    const uniqueCount = new Set(nonNull.map((v) => String(v))).size;
    const sampleValues = Array.from(new Set(nonNull.map((v) => String(v)))).slice(0, 4);

    if (type === 'numeric') {
      const nums = nonNull
        .map((v) => (typeof v === 'number' ? v : Number(String(v).replace(/[$,]/g, ''))))
        .filter((n) => Number.isFinite(n));
      const stats = computeStats(nums);
      return {
        name,
        type,
        nonNullCount: nonNull.length,
        nullCount,
        nullPercent: Number(((nullCount / Math.max(1, cleanedRows.length)) * 100).toFixed(1)),
        uniqueCount,
        ...stats,
        sampleValues,
      };
    }

    const sortedStr = nonNull.map((v) => String(v)).sort();
    return {
      name,
      type,
      nonNullCount: nonNull.length,
      nullCount,
      nullPercent: Number(((nullCount / Math.max(1, cleanedRows.length)) * 100).toFixed(1)),
      uniqueCount,
      min: sortedStr[0] ?? null,
      max: sortedStr[sortedStr.length - 1] ?? null,
      sampleValues,
    };
  });

  // Coerce numeric columns in cleaned rows
  const numericColNames = new Set(profiles.filter((p) => p.type === 'numeric').map((p) => p.name));
  for (const row of cleanedRows) {
    for (const col of numericColNames) {
      const v = row[col];
      if (typeof v === 'string') {
        const parsed = Number(v.replace(/[$,]/g, ''));
        if (Number.isFinite(parsed)) row[col] = parsed;
      }
    }
  }

  const cleanedCsv = toCsv(columns, cleanedRows);
  const autoCharts = buildAutoCharts(columns, profiles, cleanedRows);

  const record: FileRecord = {
    id,
    originalName: safeName,
    mimeType: params.mimeType || 'application/octet-stream',
    sizeBytes: params.buffer.length,
    uploadedAt: new Date().toISOString(),
    sheetNames,
    rowCount: normalizedRows.length,
    columnCount: columns.length,
    duplicateRows,
    cleanedRowCount: cleanedRows.length,
    cleanedUrl: `/api/files/${id}/cleaned.csv`,
    rawUrl: `/api/files/${id}/raw`,
    profiles,
    previewRows: cleanedRows.slice(0, 15),
    columns,
    autoCharts,
  };

  files.set(id, { record, cleanedCsv, rawBuffer: params.buffer, rows: cleanedRows });
  return record;
}

export function listFiles(): FileRecord[] {
  return [...files.values()]
    .map((e) => e.record)
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function getFileEntry(id: string): StoredFileEntry | undefined {
  return files.get(id);
}

export function deleteFileEntry(id: string): boolean {
  return files.delete(id);
}

export function seedSampleCsvIfEmpty() {
  if (files.size > 0) return;
  const csv = [
    'month,region,channel,orders,revenue,refunds,ad_spend',
    '2026-07,North America,Paid Search,42,148200,2400,31200',
    '2026-07,Europe,Paid Search,29,98400,1100,20400',
    '2026-08,North America,Paid Search,45,161500,2900,33000',
    '2026-08,Europe,Paid Search,31,105900,1300,21800',
    '2026-09,North America,Paid Search,11,39400,4800,4200',
    '2026-09,Europe,Paid Search,28,96100,1500,21500',
    '2026-10,North America,Paid Search,36,134800,1900,29500',
    '2026-10,Europe,Paid Search,32,110200,1200,22100',
    '2026-10,Europe,Paid Search,32,110200,1200,22100',
    '2026-09,North America,Partner Referral,14,54200,,18400',
  ].join('\n');
  ingestAndProfileFile({
    buffer: Buffer.from(csv, 'utf8'),
    originalName: 'q3_paid_search_export.csv',
    mimeType: 'text/csv',
  });
}
