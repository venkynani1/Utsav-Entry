import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './harness';
import { checkIn, passesForDevice, MAX_PASSES_PER_PHONE } from '@/lib/services/checkin';
import { scan, admitManually, lookup, undoEntry, stats } from '@/lib/services/entry';
import { applyImport, diffWithDatabase } from '@/lib/services/import';
import { hit } from '@/lib/rateLimit';
import { passToken, newPassNonce } from '@/lib/crypto';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.close(); });

const ID = (n: number) => String(2000000000 + n);
let ipCounter = 0;
const ip = () => `10.0.0.${++ipCounter}`;

async function seed(n = 20) {
  await t.pool.query('truncate employees, audit_log, rate_counters');
  await t.pool.query('update settings set checkin_open = true, volunteer_version = 1');
  await applyImport(t.pool, Array.from({ length: n }, (_, i) => ({ emp_id: ID(i), name: `Person ${i} Test`, registered: i % 10 !== 9 })), 'seed.csv');
}

describe('self check-in', () => {
  beforeEach(() => seed());

  it('issues a pass to a registered employee with first name only', async () => {
    const r = await checkIn(t.pool, { empId: ID(1), devHash: 'dev-a', ip: ip() });
    expect(r.status).toBe('pass');
    if (r.status !== 'pass') return;
    expect(r.pass.first_name).toBe('Person');
    expect(r.pass.emp_id_masked).toBe('••••••0001');
    expect(r.pass.token).not.toContain(ID(1));
    // same phone again: the SAME pass
    const again = await checkIn(t.pool, { empId: ID(1), devHash: 'dev-a', ip: ip() });
    expect(again.status === 'pass' && again.pass.token).toBe(r.pass.token);
    expect((await passesForDevice(t.pool, 'dev-a')).map((p) => p.token)).toEqual([r.pass.token]);
  });

  it('Status No and unknown IDs get the same answer', async () => {
    expect((await checkIn(t.pool, { empId: ID(9), devHash: 'd1', ip: ip() })).status).toBe('not_registered');
    expect((await checkIn(t.pool, { empId: '2999999999', devHash: 'd2', ip: ip() })).status).toBe('not_registered');
  });

  it('is closed until the organizer opens it', async () => {
    await t.pool.query('update settings set checkin_open = false');
    expect((await checkIn(t.pool, { empId: ID(1), devHash: 'd', ip: ip() })).status).toBe('closed');
  });

  it('binds a pass to the first phone; a second phone is refused', async () => {
    await checkIn(t.pool, { empId: ID(2), devHash: 'owner', ip: ip() });
    expect((await checkIn(t.pool, { empId: ID(2), devHash: 'thief', ip: ip() })).status).toBe('other_phone');
  });

  it('concurrent claims from many phones: exactly one wins', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => checkIn(t.pool, { empId: ID(3), devHash: `p${i}`, ip: ip() })));
    expect(results.filter((r) => r.status === 'pass')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'other_phone')).toHaveLength(9);
  });

  it('limits passes per phone', async () => {
    for (let i = 0; i < MAX_PASSES_PER_PHONE; i++) expect((await checkIn(t.pool, { empId: ID(i), devHash: 'shared', ip: ip() })).status).toBe('pass');
    expect((await checkIn(t.pool, { empId: ID(5), devHash: 'shared', ip: ip() })).status).toBe('phone_limit');
  });

  it('stops ID guessing from one phone after 5 misses', async () => {
    for (let i = 0; i < 5; i++) expect((await checkIn(t.pool, { empId: `29999999${10 + i}`, devHash: 'guesser', ip: ip() })).status).toBe('not_registered');
    await expect(checkIn(t.pool, { empId: ID(1), devHash: 'guesser', ip: ip() })).rejects.toThrow(/Too many tries/);
  });

  it('per-network ceiling applies even with fresh phones', async () => {
    process.env.UE_RL_IP_MAX = '5';
    try {
      for (let i = 0; i < 5; i++) await checkIn(t.pool, { empId: ID(i), devHash: `n${i}`, ip: '1.1.1.1' });
      await expect(checkIn(t.pool, { empId: ID(6), devHash: 'n6', ip: '1.1.1.1' })).rejects.toThrow();
    } finally { delete process.env.UE_RL_IP_MAX; }
  });
});

describe('gate scanning', () => {
  beforeEach(() => seed());
  const passFor = async (n: number) => {
    const r = await checkIn(t.pool, { empId: ID(n), devHash: `dev${n}`, ip: ip() });
    if (r.status !== 'pass') throw new Error('no pass');
    return r.pass.token;
  };

  it('green once, then red "already entered" with time and volunteer', async () => {
    const tok = await passFor(1);
    const a = await scan(t.pool, { token: tok, volunteer: 'Gate A', version: 1 });
    expect(a).toMatchObject({ result: 'allow', name: 'Person 1 Test', emp_id: ID(1) });
    const b = await scan(t.pool, { token: tok, volunteer: 'Gate B', version: 1 });
    expect(b).toMatchObject({ result: 'already', name: 'Person 1 Test', entered_by: 'Gate A' });
  });

  it('50 simultaneous scans of the same pass on 5 gates: exactly one green', async () => {
    const tok = await passFor(2);
    const res = await Promise.all(Array.from({ length: 50 }, (_, i) => scan(t.pool, { token: tok, volunteer: `Gate ${i % 5}`, version: 1 })));
    expect(res.filter((r) => r.result === 'allow')).toHaveLength(1);
    expect(res.filter((r) => r.result === 'already')).toHaveLength(49);
    const audits = (await t.pool.query(`select action, count(*)::int c from audit_log where emp_id = $1 and action like 'scan%' group by 1`, [ID(2)])).rows;
    expect(audits.find((a) => a.action === 'scan_admit')?.c).toBe(1);
  });

  it('rejects forged / unknown tokens and stale volunteer sessions', async () => {
    expect((await scan(t.pool, { token: 'UE1.forged', volunteer: 'G', version: 1 })).result).toBe('invalid');
    expect((await scan(t.pool, { token: passToken(newPassNonce()), volunteer: 'G', version: 1 })).result).toBe('invalid');
    const tok = await passFor(3);
    await expect(scan(t.pool, { token: tok, volunteer: 'G', version: 99 })).rejects.toThrow(/PIN changed/);
    expect((await lookup(t.pool, ID(3))).entered_at).toBeNull();
  });

  it('a pass turns red if the person is switched to Status No', async () => {
    const tok = await passFor(4);
    await applyImport(t.pool, [{ emp_id: ID(4), name: 'Person 4 Test', registered: false }], 'u.csv');
    expect((await scan(t.pool, { token: tok, volunteer: 'G', version: 1 })).result).toBe('not_registered');
  });

  it('manual admit: listed (Status No), walk-in, double admit, undo', async () => {
    expect(await admitManually(t.pool, { empId: ID(9), name: null, note: 'HR ok', volunteer: 'G' })).toMatchObject({ result: 'allow', name: 'Person 9 Test', walk_in: false });
    await expect(admitManually(t.pool, { empId: '2111111111', name: null, note: null, volunteer: 'G' })).rejects.toThrow(/not on the list/);
    expect(await admitManually(t.pool, { empId: '2111111111', name: 'New Person', note: null, volunteer: 'G' })).toMatchObject({ result: 'allow', walk_in: true });
    expect((await admitManually(t.pool, { empId: '2111111111', name: 'New Person', note: null, volunteer: 'H' })).result).toBe('already');
    const parallel = await Promise.all(Array.from({ length: 20 }, () => admitManually(t.pool, { empId: ID(5), name: null, note: null, volunteer: 'G' })));
    expect(parallel.filter((r) => r.result === 'allow')).toHaveLength(1);
    // manual entry then QR scan: red
    const tok = await passFor(6);
    await admitManually(t.pool, { empId: ID(6), name: null, note: null, volunteer: 'G' });
    expect((await scan(t.pool, { token: tok, volunteer: 'G', version: 1 })).result).toBe('already');
    expect(await undoEntry(t.pool, ID(6))).toBe(true);
    expect((await scan(t.pool, { token: tok, volunteer: 'G', version: 1 })).result).toBe('allow');
    const s = await stats(t.pool);
    expect(s.entered).toBe(4);
    expect(s.walk_ins).toBe(1);
  });
});

describe('import upsert', () => {
  beforeEach(() => seed(5));
  it('re-upload updates and never duplicates or clears entries', async () => {
    await admitManually(t.pool, { empId: ID(1), name: null, note: null, volunteer: 'G' });
    const rows = [{ emp_id: ID(1), name: 'Renamed', registered: true }, { emp_id: ID(2), name: 'Person 2 Test', registered: true }, { emp_id: ID(50), name: 'New', registered: true }];
    expect(await diffWithDatabase(t.pool, rows)).toMatchObject({ added: 1, updated: 1, unchanged: 1 });
    expect((await applyImport(t.pool, rows, 'again.csv')).written).toBe(2);
    expect((await t.pool.query('select count(*)::int c from employees')).rows[0].c).toBe(6);
    const r = await lookup(t.pool, ID(1));
    expect(r.name).toBe('Renamed');
    expect(r.entered_at).not.toBeNull();
  });
});

describe('rate limiter', () => {
  it('counts across calls and reports retry-after', async () => {
    const rule = { key: 'test:x', max: 3, windowSeconds: 60 };
    for (let i = 0; i < 3; i++) await hit(t.pool, [rule]);
    await expect(hit(t.pool, [rule])).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});
