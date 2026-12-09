import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from './harness';
import { checkIn } from '@/lib/services/checkin';
import { scan } from '@/lib/services/entry';
import { applyImport } from '@/lib/services/import';
import { resetEventData } from '@/lib/services/reset';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.close(); });

describe('start fresh', () => {
  it('deletes everyone, closes check-in, kills old passes, then a new list works', async () => {
    await t.pool.query('update settings set checkin_open = true');
    await applyImport(t.pool, [{ emp_id: '2000000001', name: 'Old Person', registered: true }], 'old.csv');
    const r = await checkIn(t.pool, { empId: '2000000001', devHash: 'd1', ip: '10.0.0.1' });
    if (r.status !== 'pass') throw new Error('no pass');

    expect(await resetEventData(t.pool, 'organizer')).toEqual({ deleted: 1 });
    expect((await t.pool.query('select count(*)::int c from employees')).rows[0].c).toBe(0);
    expect((await t.pool.query('select checkin_open from settings')).rows[0].checkin_open).toBe(false);
    expect((await t.pool.query(`select count(*)::int c from audit_log where action = 'data_reset'`)).rows[0].c).toBe(1);
    const v = (await t.pool.query('select volunteer_version v from settings')).rows[0].v;
    await expect(scan(t.pool, { token: r.pass.token, volunteer: 'Gate 1', version: v })).resolves.not.toMatchObject({ result: 'allow' });

    await applyImport(t.pool, [{ emp_id: '2000000001', name: 'New Person', registered: true }], 'new.csv');
    await t.pool.query('update settings set checkin_open = true');
    const r2 = await checkIn(t.pool, { empId: '2000000001', devHash: 'd2', ip: '10.0.0.2' });
    expect(r2.status).toBe('pass');
  });
});
