import type pg from 'pg';

/**
 * "Start fresh": removes every employee, pass and entry (test data or last event), closes
 * self check-in and clears rate counters. Old passes stop working (their codes no longer exist).
 * Keeps settings (event name, gate PIN) and the audit log, which records the reset.
 */
export async function resetEventData(pool: pg.Pool, actor: string): Promise<{ deleted: number }> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const { rowCount } = await c.query('delete from employees');
    await c.query('delete from rate_counters');
    await c.query('update settings set checkin_open = false where id = 1');
    await c.query(`insert into audit_log (actor, action, detail) values ($1, 'data_reset', $2)`, [actor, JSON.stringify({ deleted: rowCount ?? 0 })]);
    await c.query('commit');
    return { deleted: rowCount ?? 0 };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
