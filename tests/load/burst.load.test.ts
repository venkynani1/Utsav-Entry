/**
 * Worst-case burst test against a RUNNING server, every request from ONE IP (office Wi-Fi / NAT).
 *
 *   UE_LOAD_BASE_URL=http://localhost:3200 UE_LOAD_DATABASE_URL=postgres://.../db \
 *   UE_ADMIN_PASSWORD=... npx vitest run tests/load/burst
 *
 * Vercel-like run: UE_LOAD_GATES=15 UE_LOAD_SKIP_ASSETS=1, with the app's database traffic sent through a
 * proxy that adds the server-to-database delay (see tests/load/latency-proxy.mjs).
 *
 * Phase 1 "1000 people scan the poster QR at the same second": every phone fires at once and does what a
 *   real phone does: load the page, ask for its saved passes, submit its Emp ID. 10% tap Submit twice,
 *   5% make a typo first. A few unregistered people try too.
 * Phase 2 "every volunteer scans at once": all gates scan flat out with no pause, every pass is scanned
 *   by two gates at the same instant, gate counters refresh, latecomers keep checking in, and all gates
 *   try to manually admit the same walk-ins at the same moment.
 * Asserts: zero errors (no 5xx, no 429 for genuine people), everyone gets a pass, exactly one green per
 * person, every double scan red, every walk-in admitted exactly once, and the counter matches the DB.
 */
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { applyImport } from '@/lib/services/import';

const BASE = process.env.UE_LOAD_BASE_URL;
const DBURL = process.env.UE_LOAD_DATABASE_URL;
const N = Number(process.env.UE_LOAD_PEOPLE ?? 1000);
const GATES = Number(process.env.UE_LOAD_GATES ?? 6);
const LATE = 100; // people who arrive during the scan rush
const WALKINS = 20;
const run = BASE && DBURL ? describe : describe.skip;

type Sample = { ep: string; ms: number; status: number };
const samples: Sample[] = [];
type Jar = { c: Record<string, string> };
const errorKinds = new Map<string, number>();

async function call(jar: Jar, ep: string, path: string, body?: unknown, raw = false) {
  const t0 = performance.now();
  try {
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
    const json = raw ? (await res.text(), null) : await res.json().catch(() => null);
    samples.push({ ep, ms: performance.now() - t0, status: res.status });
    return { status: res.status, json };
  } catch (e) {
    const why = String((e as Error & { cause?: unknown }).cause ?? e);
    errorKinds.set(why, (errorKinds.get(why) ?? 0) + 1);
    samples.push({ ep, ms: performance.now() - t0, status: 0 }); // network error / dropped connection
    return { status: 0, json: null };
  }
}

async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

function report() {
  if (errorKinds.size) console.log('connection errors', Object.fromEntries(errorKinds));
  const byEp = new Map<string, Sample[]>();
  for (const s of samples) byEp.set(s.ep, [...(byEp.get(s.ep) ?? []), s]);
  console.table([...byEp].map(([ep, xs]) => ({
    endpoint: ep, requests: xs.length,
    statuses: [...new Set(xs.map((x) => x.status))].map((st) => `${st}x${xs.filter((x) => x.status === st).length}`).join(' '),
    p50_ms: Math.round(pct(xs.map((x) => x.ms), 50)), p95_ms: Math.round(pct(xs.map((x) => x.ms), 95)), max_ms: Math.round(Math.max(...xs.map((x) => x.ms))),
  })));
}

run(`burst: ${N} people at once, ${GATES} gates at once`, () => {
  const db = new pg.Pool({ connectionString: DBURL, max: 5 });
  afterAll(() => db.end());

  it('survives the rush with zero errors and exactly one green per person', async () => {
    await db.query('truncate employees, audit_log, rate_counters');
    const ids = Array.from({ length: N + LATE }, (_, i) => String(3000000000 + i));
    await applyImport(db, ids.map((id, i) => ({ emp_id: id, name: `Load Person ${i}`, registered: true })), 'load.csv');

    const admin: Jar = { c: {} };
    expect((await call(admin, 'admin login', '/api/admin/login', { password: process.env.UE_ADMIN_PASSWORD })).status).toBe(200);
    expect((await call(admin, 'admin settings', '/api/admin/settings', { checkin_open: true, volunteer_pin: '583920' })).status).toBe(200);

    // Files a phone downloads the first time it opens the page (JS, CSS, fonts).
    const html = await (await fetch(BASE + '/checkin')).text();
    const assets = [...new Set(html.match(/\/_next\/static\/[A-Za-z0-9._/-]+/g) ?? [])];
    for (const css of assets.filter((a) => a.endsWith('.css'))) {
      const text = await (await fetch(BASE + css)).text();
      for (const m of text.matchAll(/url\(([^)]+\.woff2)\)/g)) assets.push(new URL(m[1].replace(/["']/g, ''), BASE + css).pathname);
    }
    // On Vercel these files come from the CDN, not from our functions: UE_LOAD_SKIP_ASSETS=1 leaves them out.
    const unique = process.env.UE_LOAD_SKIP_ASSETS === '1' ? [] : [...new Set(assets)];
    console.log(`each phone downloads ${unique.length} files on first visit`);

    // ---------- Phase 1: everyone at the same second ----------
    const tokens: string[] = new Array(N);
    const phones: Jar[] = ids.slice(0, N).map(() => ({ c: {} }));
    const t1 = performance.now();
    const notRegistered: string[] = [];
    await Promise.all([
      ...ids.slice(0, N).map(async (id, i) => {
        const jar = phones[i];
        await call(jar, 'page /checkin', '/checkin', undefined, true);
        await pool(unique, 6, async (a) => { await call(jar, 'page files (js/css/fonts)', a, undefined, true); }); // browsers open at most 6 connections per site
        await call(jar, 'GET /api/checkin', '/api/checkin');
        if (i % 20 === 0) await call(jar, 'POST checkin (typo)', '/api/checkin', { emp_id: '9' + id.slice(1) });
        const tries = i % 10 === 0 ? 2 : 1; // impatient double tap
        const rs = await Promise.all(Array.from({ length: tries }, () => call(jar, 'POST /api/checkin', '/api/checkin', { emp_id: id })));
        const ok = rs.find((r) => r.json?.status === 'pass');
        if (ok) tokens[i] = ok.json.pass.token;
      }),
      ...Array.from({ length: 30 }, async (_, k) => {
        const r = await call({ c: {} }, 'POST checkin (not on list)', '/api/checkin', { emp_id: String(4000000000 + k) });
        notRegistered.push(r.json?.status);
      }),
    ]);
    const phase1 = (performance.now() - t1) / 1000;
    console.log(`Phase 1: ${N} phones at once finished in ${phase1.toFixed(1)} s`);
    report();
    expect(samples.filter((s) => s.status === 0 || s.status >= 500)).toHaveLength(0);
    expect(samples.filter((s) => s.status === 429)).toHaveLength(0);
    expect(tokens.filter(Boolean)).toHaveLength(N);
    expect(new Set(tokens).size).toBe(N);
    expect(notRegistered.every((s) => s === 'not_registered')).toBe(true);
    samples.length = 0;

    // ---------- Phase 2: every volunteer at once ----------
    const gates = await Promise.all(Array.from({ length: GATES }, async (_, g) => {
      const jar: Jar = { c: {} };
      expect((await call(jar, 'gate login', '/api/gate/login', { name: `Gate ${g + 1}`, pin: '583920' })).status).toBe(200);
      return jar;
    }));

    let scanning = true;
    const outcomes: string[] = [];
    const lateTokens: string[] = [];
    const walkinResults: string[] = [];
    const t2 = performance.now();
    await Promise.all([
      // every pass scanned by two gates at the same instant, gates working flat out
      (async () => {
        await pool(tokens, GATES, async (tok, i) => {
          const [a, b] = await Promise.all([
            call(gates[i % GATES], 'scan', '/api/gate/scan', { token: tok }),
            call(gates[(i + 1) % GATES], 'scan (same pass, other gate)', '/api/gate/scan', { token: tok }),
          ]);
          outcomes.push(a.json?.result, b.json?.result);
        });
        scanning = false;
      })(),
      // every gate's live counter refreshing
      ...gates.map(async (g) => { while (scanning) { await call(g, 'gate counter', '/api/gate/stats'); await new Promise((r) => setTimeout(r, 1000)); } }),
      // latecomers checking in during the rush
      ...ids.slice(N).map(async (id) => {
        const jar: Jar = { c: {} };
        await call(jar, 'page /checkin', '/checkin', undefined, true);
        const r = await call(jar, 'POST /api/checkin (late)', '/api/checkin', { emp_id: id });
        if (r.json?.status === 'pass') lateTokens.push(r.json.pass.token);
      }),
      // every gate tries to admit the same walk-ins at the same moment
      ...Array.from({ length: WALKINS }, (_, k) => Promise.all(gates.map(async (g) => {
        const r = await call(g, 'manual admit (all gates, same person)', '/api/gate/admit', { emp_id: String(5000000000 + k), name: `Walk In ${k}`, note: 'load test' });
        walkinResults.push(r.json?.result);
      }))),
    ]);
    const phase2 = (performance.now() - t2) / 1000;
    console.log(`Phase 2: ${N * 2} scans by ${GATES} gates in ${phase2.toFixed(1)} s (${Math.round((N * 2) / phase2)} scans/s)`);
    // late arrivals walk through the gate too
    await pool(lateTokens, GATES, async (tok, i) => { outcomes.push(`late:${(await call(gates[i % GATES], 'scan', '/api/gate/scan', { token: tok })).json?.result}`); });
    const counter = (await call(gates[0], 'gate counter', '/api/gate/stats')).json;
    report();

    expect(samples.filter((s) => s.status === 0 || s.status >= 500)).toHaveLength(0);
    expect(samples.filter((s) => s.status === 429)).toHaveLength(0);
    expect(outcomes.filter((o) => o === 'allow')).toHaveLength(N);
    expect(outcomes.filter((o) => o === 'already')).toHaveLength(N);
    expect(lateTokens).toHaveLength(LATE);
    expect(outcomes.filter((o) => o === 'late:allow')).toHaveLength(LATE);
    console.log('walk-in results', Object.fromEntries([...new Set(walkinResults)].map((r) => [r, walkinResults.filter((x) => x === r).length])));
    expect(walkinResults.filter((r) => r === 'allow')).toHaveLength(WALKINS);

    const total = N + LATE + WALKINS;
    const db1 = (await db.query(`select count(*) filter (where entered_at is not null)::int e from employees`)).rows[0];
    expect(db1.e).toBe(total);
    const admits = (await db.query(`select count(*)::int c, count(distinct emp_id)::int d from audit_log where action in ('scan_admit','manual_admit','manual_walk_in')`)).rows[0];
    expect(admits).toEqual({ c: total, d: total });
    expect(counter.entered).toBe(total);
  }, 900_000);
});
