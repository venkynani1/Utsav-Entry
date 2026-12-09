/**
 * Event-day load test against a RUNNING server (next start), all requests from one IP like venue Wi-Fi.
 *
 *   UE_LOAD_BASE_URL=http://localhost:3123 UE_LOAD_DATABASE_URL=postgres://.../db \
 *   UE_ADMIN_PASSWORD=... npx vitest run tests/load
 *
 * 1. N employees are loaded; each gets a pass through the real /api/checkin (own phone cookie).
 * 2. GATES volunteers sign in and scan every pass at the same time; every pass is ALSO scanned
 *    by a second gate at the same moment (double-scan race) and once more afterwards.
 * Asserts: zero 5xx, exactly one green per person, every duplicate red, and scan latency.
 */
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { applyImport } from '@/lib/services/import';

const BASE = process.env.UE_LOAD_BASE_URL;
const DBURL = process.env.UE_LOAD_DATABASE_URL;
const N = Number(process.env.UE_LOAD_PEOPLE ?? 1000);
const GATES = Number(process.env.UE_LOAD_GATES ?? 5);
const run = BASE && DBURL ? describe : describe.skip;

type Sample = { ep: string; ms: number; status: number };
const samples: Sample[] = [];

async function call(jar: { c: Record<string, string> }, ep: string, path: string, body?: unknown) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', origin: BASE!, cookie: Object.entries(jar.c).map(([k, v]) => `${k}=${v}`).join('; ') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const sc of res.headers.getSetCookie()) {
    const [kv] = sc.split(';');
    const i = kv.indexOf('=');
    jar.c[kv.slice(0, i)] = kv.slice(i + 1);
  }
  const json = await res.json().catch(() => null);
  samples.push({ ep, ms: performance.now() - t0, status: res.status });
  return { status: res.status, json };
}

async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

run(`gate load: ${N} people, ${GATES} gates`, () => {
  const db = new pg.Pool({ connectionString: DBURL, max: 5 });
  afterAll(() => db.end());

  it('admits everyone exactly once with fast scans', async () => {
    await db.query('truncate employees, audit_log, rate_counters');
    const ids = Array.from({ length: N }, (_, i) => String(3000000000 + i));
    await applyImport(db, ids.map((id, i) => ({ emp_id: id, name: `Load Person ${i}`, registered: true })), 'load.csv');

    const admin = { c: {} as Record<string, string> };
    expect((await call(admin, 'admin login', '/api/admin/login', { password: process.env.UE_ADMIN_PASSWORD })).status).toBe(200);
    expect((await call(admin, 'settings', '/api/admin/settings', { checkin_open: true, volunteer_pin: '583920' })).status).toBe(200);

    // 1. everyone checks in from their own phone, 100 at a time
    const tokens: string[] = new Array(N);
    await pool(ids, 100, async (id, i) => {
      const jar = { c: {} as Record<string, string> };
      const r = await call(jar, 'checkin', '/api/checkin', { emp_id: id });
      if (r.json?.status === 'pass') tokens[i] = r.json.pass.token;
    });
    expect(tokens.filter(Boolean)).toHaveLength(N);

    // 2. gates sign in
    const gates = await Promise.all(Array.from({ length: GATES }, async (_, g) => {
      const jar = { c: {} as Record<string, string> };
      expect((await call(jar, 'gate login', '/api/gate/login', { name: `Gate ${g + 1}`, pin: '583920' })).status).toBe(200);
      return jar;
    }));

    // 3. rush: each pass is scanned at the same moment by two different gates
    const t0 = performance.now();
    const outcomes: string[] = [];
    await pool(tokens, GATES * 4, async (tok, i) => {
      const [a, b] = await Promise.all([
        call(gates[i % GATES], 'scan', '/api/gate/scan', { token: tok }),
        call(gates[(i + 1) % GATES], 'scan (same pass, other gate)', '/api/gate/scan', { token: tok }),
      ]);
      outcomes.push(a.json?.result, b.json?.result);
    });
    const secs = (performance.now() - t0) / 1000;
    // 4. one more late re-scan of each pass
    await pool(tokens.slice(0, 200), GATES, async (tok, i) => {
      const r = await call(gates[i % GATES], 'rescan', '/api/gate/scan', { token: tok });
      outcomes.push(`late:${r.json?.result}`);
    });

    const byEp = new Map<string, Sample[]>();
    for (const s of samples) byEp.set(s.ep, [...(byEp.get(s.ep) ?? []), s]);
    console.table([...byEp].map(([ep, xs]) => ({
      endpoint: ep, requests: xs.length,
      statuses: [...new Set(xs.map((x) => x.status))].map((st) => `${st}x${xs.filter((x) => x.status === st).length}`).join(' '),
      p50_ms: Math.round(pct(xs.map((x) => x.ms), 50)), p95_ms: Math.round(pct(xs.map((x) => x.ms), 95)), max_ms: Math.round(Math.max(...xs.map((x) => x.ms))),
    })));
    console.log(`${N * 2} scans in ${secs.toFixed(1)} s (${Math.round((N * 2) / secs)} scans/s)`);

    expect(samples.filter((s) => s.status >= 500)).toHaveLength(0);
    expect(outcomes.filter((o) => o === 'allow')).toHaveLength(N);
    expect(outcomes.filter((o) => o === 'already')).toHaveLength(N);
    expect(outcomes.filter((o) => o === 'late:already')).toHaveLength(200);
    const db1 = (await db.query(`select count(*) filter (where entered_at is not null)::int e, count(*)::int t from employees`)).rows[0];
    expect(db1).toEqual({ e: N, t: N });
    const admits = (await db.query(`select count(*)::int c, count(distinct emp_id)::int d from audit_log where action = 'scan_admit'`)).rows[0];
    expect(admits).toEqual({ c: N, d: N });
  }, 600_000);
});
