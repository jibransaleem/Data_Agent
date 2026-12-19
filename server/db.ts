import initSqlJs, { type Database } from 'sql.js';
import type { SchemaTableInfo, TableResult } from '../src/shared/types.ts';

let dbInstance: Database | null = null;

const TABLE_DESCRIPTIONS: Record<string, string> = {
  regions: 'Operating sales territories, VP owners, and currency codes.',
  products: 'Product catalog across SaaS, Data Platform, and Advisory lines.',
  customers: 'Enterprise, Mid-Market, and SMB customer accounts with status and churn month.',
  sales: 'Order-level revenue transactions from Jan 2026 through Oct 2026.',
  marketing_campaigns: 'Monthly acquisition & brand spend, impressions, and leads by region.',
  monthly_targets: 'Monthly revenue targets by region for plan-vs-actual variance.',
};

// Deterministic PRNG so the business dataset is repeatable across restarts
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  seedDatabase(db);
  dbInstance = db;
  return db;
}

function seedDatabase(db: Database) {
  db.run(`
    CREATE TABLE regions (
      region_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      vp_owner TEXT NOT NULL,
      currency TEXT NOT NULL
    );

    CREATE TABLE products (
      product_id INTEGER PRIMARY KEY,
      sku TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit_price REAL NOT NULL,
      margin_pct REAL NOT NULL
    );

    CREATE TABLE customers (
      customer_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      segment TEXT NOT NULL,
      region_id INTEGER NOT NULL,
      signup_month TEXT NOT NULL,
      status TEXT NOT NULL,
      churn_month TEXT,
      churn_reason TEXT,
      FOREIGN KEY (region_id) REFERENCES regions(region_id)
    );

    CREATE TABLE sales (
      sale_id INTEGER PRIMARY KEY,
      order_date TEXT NOT NULL,
      month TEXT NOT NULL,
      region_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      channel TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      discount_pct REAL NOT NULL,
      revenue REAL NOT NULL,
      FOREIGN KEY (region_id) REFERENCES regions(region_id),
      FOREIGN KEY (product_id) REFERENCES products(product_id),
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
    );

    CREATE TABLE marketing_campaigns (
      campaign_id INTEGER PRIMARY KEY,
      month TEXT NOT NULL,
      region_id INTEGER NOT NULL,
      channel TEXT NOT NULL,
      spend REAL NOT NULL,
      leads INTEGER NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (region_id) REFERENCES regions(region_id)
    );

    CREATE TABLE monthly_targets (
      month TEXT NOT NULL,
      region_id INTEGER NOT NULL,
      target_revenue REAL NOT NULL,
      PRIMARY KEY (month, region_id),
      FOREIGN KEY (region_id) REFERENCES regions(region_id)
    );
  `);

  const regions = [
    [1, 'North America', 'Elena Torres', 'USD'],
    [2, 'Europe', 'Martin Lindqvist', 'EUR'],
    [3, 'Asia Pacific', 'Kenji Sato', 'USD'],
    [4, 'Latin America', 'Camila Duarte', 'USD'],
  ] as const;

  const insertRegion = db.prepare('INSERT INTO regions VALUES (?, ?, ?, ?)');
  for (const r of regions) insertRegion.run([...r]);
  insertRegion.free();

  const products = [
    [1, 'CAP-PRO', 'Cloud Analytics Pro', 'Data Platform', 4800, 78],
    [2, 'PIPE-ENT', 'Pipeline Orchestrator', 'Data Platform', 3600, 74],
    [3, 'GOV-KIT', 'Governance Suite', 'Security', 2900, 82],
    [4, 'BI-TEAM', 'Embedded Dashboards', 'Analytics', 1650, 71],
    [5, 'ADV-QTR', 'Migration Advisory', 'Services', 5200, 56],
  ] as const;

  const insertProduct = db.prepare('INSERT INTO products VALUES (?, ?, ?, ?, ?, ?)');
  for (const p of products) insertProduct.run([...p]);
  insertProduct.free();

  const rng = createRng(20260918);
  const segments = ['Enterprise', 'Mid-Market', 'SMB'] as const;
  const companies = [
    'Northstar Freight', 'Meridian Bio', 'Kestrel Energy', 'Harbor Health',
    'Summit Retail', 'Alder Logistics', 'Clearwater Bank', 'Bramwell Mfg',
    'Solstice Telecom', 'Redwood Media', 'Helios Power', 'Vanguard Foods',
    'Pacific Rail', 'Beacon Insurance', 'Stratos Cloud', 'Cinder Labs',
    'Crestview Pharma', 'Oakhaven Credit', 'Trellis Homes', 'Loomis Shipping',
    'Veridian Agritech', 'Halcyon Marine', 'Mariner Travel', 'Pinnacle Steel',
    'Cobalt Mining', 'Bayside Utilities', 'Foothills Health', 'Sable Apparel',
    'Riverstone Capital', 'Keystone Parts', 'Arcadia Schools', 'Delta Packaging',
  ];

  const churnedNaIds = new Set<number>([1, 5, 9]); // 3 Enterprise NA accounts churned in Sep 2026
  const insertCustomer = db.prepare('INSERT INTO customers VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const customers: { id: number; regionId: number; segment: string; churnMonth: string | null }[] = [];
  for (let i = 1; i <= 32; i++) {
    const regionId = ((i - 1) % 4) + 1;
    const isChurnedNa = churnedNaIds.has(i) && regionId === 1;
    const segment = isChurnedNa ? 'Enterprise' : segments[i % 3];
    const signupMonth = `2025-${String(((i * 3) % 12) + 1).padStart(2, '0')}`;
    const churnMonth = isChurnedNa ? '2026-09' : i === 18 ? '2026-07' : null;
    const churnReason = isChurnedNa
      ? i % 2 === 1
        ? 'Contract delayed / billing outage'
        : 'Switched to lower-cost competitor'
      : i === 18
      ? 'Budget freeze'
      : null;
    const status = churnMonth ? 'Churned' : 'Active';
    insertCustomer.run([i, companies[i - 1], segment, regionId, signupMonth, status, churnMonth, churnReason]);
    customers.push({ id: i, regionId, segment, churnMonth });
  }
  insertCustomer.free();

  const months = [
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
    '2026-06', '2026-07', '2026-08', '2026-09', '2026-10',
  ];

  const insertTarget = db.prepare('INSERT INTO monthly_targets VALUES (?, ?, ?)');
  const baseTargets: Record<number, number> = { 1: 210000, 2: 145000, 3: 112000, 4: 72000 };
  months.forEach((m, idx) => {
    const growth = 1 + idx * 0.025;
    for (const r of regions) {
      insertTarget.run([m, r[0], Math.round(baseTargets[r[0]] * growth)]);
    }
  });
  insertTarget.free();

  // Marketing campaigns — Paid Search paused in North America in 2026-09!
  const insertCampaign = db.prepare('INSERT INTO marketing_campaigns VALUES (?, ?, ?, ?, ?, ?, ?)');
  let campId = 1;
  months.forEach((m, mIdx) => {
    for (const r of regions) {
      const regionId = r[0];
      const baseSpend = regionId === 1 ? 32000 : regionId === 2 ? 21000 : regionId === 3 ? 16000 : 10000;
      const isNaSepPaidPause = regionId === 1 && m === '2026-09';
      const paidSpend = isNaSepPaidPause ? 4200 : Math.round(baseSpend * (0.95 + mIdx * 0.02 + rng() * 0.08));
      const paidLeads = isNaSepPaidPause ? 48 : Math.round((paidSpend / 95) * (0.92 + rng() * 0.16));
      insertCampaign.run([
        campId++,
        m,
        regionId,
        'Paid Search',
        paidSpend,
        paidLeads,
        isNaSepPaidPause ? 'Paused (tracking issue)' : 'Active',
      ]);

      const partnerSpend = Math.round(baseSpend * 0.55 * (0.95 + rng() * 0.12));
      const partnerLeads = Math.round((partnerSpend / 130) * (0.9 + rng() * 0.2));
      insertCampaign.run([campId++, m, regionId, 'Partner Referral', partnerSpend, partnerLeads, 'Active']);

      const contentSpend = Math.round(baseSpend * 0.35 * (0.95 + rng() * 0.1));
      const contentLeads = Math.round((contentSpend / 110) * (0.92 + rng() * 0.16));
      insertCampaign.run([campId++, m, regionId, 'Organic Content', contentSpend, contentLeads, 'Active']);
    }
  });
  insertCampaign.free();

  // Order-level sales transactions (deterministic anomaly in Sep 2026 North America)
  const insertSale = db.prepare('INSERT INTO sales VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let saleId = 1;
  const channels = ['Paid Search', 'Direct Sales', 'Partner Referral', 'Organic Content'] as const;

  months.forEach((m, mIdx) => {
    const seasonal = 1 + mIdx * 0.024 + (m === '2026-06' ? 0.06 : 0) + (m === '2026-08' ? 0.04 : 0);

    for (const r of regions) {
      const regionId = r[0];
      const regCustomers = customers.filter((c) => c.regionId === regionId);
      const baseOrders = regionId === 1 ? 38 : regionId === 2 ? 27 : regionId === 3 ? 21 : 14;

      // North America September 2026 drop: fewer orders, Paid Search collapsed, CAP-PRO outage dip
      let orderCount = Math.round(baseOrders * (0.94 + mIdx * 0.015));
      if (regionId === 1 && m === '2026-09') orderCount = 29;
      if (regionId === 2 && m === '2026-09') orderCount = 26;
      if (regionId === 1 && m === '2026-10') orderCount = 35; // partial recovery

      for (let o = 0; o < orderCount; o++) {
        const cust = regCustomers[Math.floor(rng() * regCustomers.length)];
        // Skip churned customers in/after churn month
        if (cust.churnMonth && m >= cust.churnMonth && rng() > 0.12) continue;

        let prodIdx = Math.floor(rng() * products.length);
        // CAP-PRO (index 0) outage in North America in Sep 2026 drastically cut renewals/new sales
        if (regionId === 1 && m === '2026-09' && prodIdx === 0 && rng() > 0.25) {
          prodIdx = 3; // fell back to lower-price Embedded Dashboards
        }
        const prod = products[prodIdx];

        let channel: string = channels[Math.floor(rng() * channels.length)];
        if (regionId === 1 && m === '2026-09' && channel === 'Paid Search' && rng() > 0.2) {
          channel = 'Organic Content';
        }

        let qty = Math.max(1, Math.round((1 + rng() * (regionId === 1 ? 2.2 : 1.7)) * (prod[0] === 5 ? 0.6 : 1)));
        if (regionId === 1 && m === '2026-09') {
          qty = Math.max(1, Math.floor(qty * 0.75));
        }

        const discountPct =
          regionId === 1 && m === '2026-09'
            ? Number((14 + rng() * 10).toFixed(1)) // deeper defensive discounting
            : Number((rng() * 8).toFixed(1));
        const unitPrice = prod[4];
        const revenue = Math.round(unitPrice * qty * (1 - discountPct / 100) * seasonal * (0.93 + rng() * 0.14));
        const day = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
        insertSale.run([
          saleId++,
          `${m}-${day}`,
          m,
          regionId,
          prod[0],
          cust.id,
          channel,
          qty,
          unitPrice,
          discountPct,
          revenue,
        ]);
      }
    }
  });
  insertSale.free();
}

const FORBIDDEN_SQL_REGEX =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|GRANT|REVOKE|COPY|LOAD_EXTENSION)\b/i;

export function validateReadOnlySql(sql: string): { ok: boolean; normalized: string; error?: string } {
  if (!sql || typeof sql !== 'string') {
    return { ok: false, normalized: '', error: 'Query must be a non-empty string.' };
  }

  // Strip SQL comments before inspecting tokens
  const stripped = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();

  if (!stripped) {
    return { ok: false, normalized: '', error: 'Query is empty after removing comments.' };
  }

  // Remove optional single trailing semicolon
  const withoutTrailingSemi = stripped.replace(/;\s*$/, '').trim();
  if (withoutTrailingSemi.includes(';')) {
    return { ok: false, normalized: '', error: 'Multiple SQL statements are blocked (SELECT only).' };
  }

  if (!/^(SELECT|WITH)\b/i.test(withoutTrailingSemi)) {
    return { ok: false, normalized: '', error: 'Only SELECT or WITH read-only queries are permitted.' };
  }

  const forbiddenMatch = withoutTrailingSemi.match(FORBIDDEN_SQL_REGEX);
  if (forbiddenMatch) {
    return {
      ok: false,
      normalized: '',
      error: `Blocked disallowed SQL keyword "${forbiddenMatch[1].toUpperCase()}". Database role is read-only.`,
    };
  }

  return { ok: true, normalized: withoutTrailingSemi };
}

export async function executeReadOnlySql(sql: string, maxRows = 120): Promise<TableResult> {
  const check = validateReadOnlySql(sql);
  if (!check.ok) {
    throw new Error(check.error ?? 'SQL validation failed');
  }

  const db = await getDb();
  const started = performance.now();
  const results = db.exec(check.normalized);
  const executionMs = Math.max(1, Math.round(performance.now() - started));

  if (!results.length) {
    return {
      sql: check.normalized,
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      executionMs,
    };
  }

  const first = results[0];
  const truncated = first.values.length > maxRows;
  const slice = first.values.slice(0, maxRows);
  const rows = slice.map((vals) => {
    const obj: Record<string, string | number | null> = {};
    first.columns.forEach((col, i) => {
      const v = vals[i];
      obj[col] = v === undefined ? null : typeof v === 'number' || typeof v === 'string' ? v : String(v);
    });
    return obj;
  });

  return {
    sql: check.normalized,
    columns: first.columns,
    rows,
    rowCount: first.values.length,
    truncated,
    executionMs,
  };
}

export async function getSchemaInfo(): Promise<SchemaTableInfo[]> {
  const db = await getDb();
  const tablesRes = db.exec(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
  );
  const tableNames = (tablesRes[0]?.values ?? []).map((row) => String(row[0]));

  return tableNames.map((name) => {
    const pragma = db.exec(`PRAGMA table_info("${name}")`);
    const columns = (pragma[0]?.values ?? []).map((c) => ({
      name: String(c[1]),
      type: String(c[2] || 'TEXT'),
      nullable: Number(c[3]) === 0,
      primaryKey: Number(c[5]) === 1,
    }));

    const countRes = db.exec(`SELECT COUNT(*) FROM "${name}"`);
    const rowCount = Number(countRes[0]?.values?.[0]?.[0] ?? 0);

    const sampleRes = db.exec(`SELECT * FROM "${name}" LIMIT 5`);
    const sampleRows = (sampleRes[0]?.values ?? []).map((vals) => {
      const obj: Record<string, string | number | null> = {};
      sampleRes[0].columns.forEach((col, i) => {
        const v = vals[i];
        obj[col] = v === undefined ? null : typeof v === 'number' || typeof v === 'string' ? v : String(v);
      });
      return obj;
    });

    return {
      name,
      description: TABLE_DESCRIPTIONS[name] ?? 'Business data table.',
      rowCount,
      columns,
      sampleRows,
    };
  });
}

export async function getSchemaSummaryForPrompt(): Promise<string> {
  const tables = await getSchemaInfo();
  return tables
    .map(
      (t) =>
        `Table ${t.name} (${t.rowCount} rows) — ${t.description}\n  Columns: ${t.columns
          .map((c) => `${c.name} ${c.type}${c.primaryKey ? ' PK' : ''}`)
          .join(', ')}`
    )
    .join('\n\n');
}
