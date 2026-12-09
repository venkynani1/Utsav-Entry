import type { Queryable } from '../db';
import { verifyPassToken } from '../crypto';
import { UeError } from '../errors';

export type ScanResult =
  | { result: 'allow'; name: string; emp_id: string; entered_at: string }
  | { result: 'already'; name: string; emp_id: string; entered_at: string; entered_by: string | null }
  | { result: 'not_registered'; name: string; emp_id: string }
  | { result: 'invalid' };

/**
 * Gate scan, ONE database round trip:
 *  - checks the volunteer's PIN version (sign-out after a PIN change)
 *  - admits only if the pass is unused and the person is still registered: the UPDATE's
 *    "entered_at is null" condition plus PostgreSQL's row lock means two gates scanning the
 *    same pass at the same instant can never both get green
 *  - writes the audit row in the same statement
 */
export async function scan(db: Queryable, args: { token: string; volunteer: string; version: number }): Promise<ScanResult> {
  const nonce = verifyPassToken(args.token);
  if (!nonce) return { result: 'invalid' };
  const { rows } = await db.query(
    `with s as (select volunteer_version = $3 as ok from settings where id = 1),
     cur as (select emp_id, name, registered, entered_at, entered_by from employees where pass_nonce = $1),
     upd as (
       update employees set entered_at = now(), entered_by = $2, entry_method = 'scan', updated_at = now()
        where pass_nonce = $1 and entered_at is null and registered and (select ok from s)
        returning emp_id, name, entered_at),
     a1 as (insert into audit_log (actor, action, emp_id) select $2, 'scan_admit', emp_id from upd),
     a2 as (insert into audit_log (actor, action, emp_id, detail)
              select $2, case when not cur.registered then 'scan_not_registered' else 'scan_already_entered' end, cur.emp_id,
                     jsonb_build_object('first_entry', cur.entered_at)
                from cur where (select ok from s) and not exists (select 1 from upd))
     select (select ok from s) as ok, (select row_to_json(upd) from upd) as admitted, (select row_to_json(cur) from cur) as cur`,
    [nonce, args.volunteer, args.version],
  );
  const r = rows[0];
  if (!r?.ok) throw new UeError('UNAUTHORIZED', 'The gate PIN changed. Please sign in again');
  if (r.admitted) return { result: 'allow', name: r.admitted.name, emp_id: r.admitted.emp_id, entered_at: r.admitted.entered_at };
  const cur = r.cur;
  if (!cur) return { result: 'invalid' };
  if (!cur.registered) return { result: 'not_registered', name: cur.name, emp_id: cur.emp_id };
  if (cur.entered_at) return { result: 'already', name: cur.name, emp_id: cur.emp_id, entered_at: cur.entered_at, entered_by: cur.entered_by };
  // Lost a race with another gate inside the same instant: read the winner's record.
  const again = (await db.query('select emp_id, name, entered_at, entered_by from employees where pass_nonce = $1', [nonce])).rows[0];
  return { result: 'already', name: again.name, emp_id: again.emp_id, entered_at: again.entered_at.toISOString(), entered_by: again.entered_by };
}

export interface LookupResult {
  found: boolean;
  emp_id: string;
  name: string | null;
  registered: boolean;
  entered_at: string | null;
  entered_by: string | null;
}

/** Manual desk: look up an employee ID before admitting (volunteers only). */
export async function lookup(db: Queryable, empId: string): Promise<LookupResult> {
  const r = (await db.query('select name, registered, entered_at, entered_by from employees where emp_id = $1', [empId])).rows[0];
  return {
    found: !!r, emp_id: empId, name: r?.name ?? null, registered: !!r?.registered,
    entered_at: r?.entered_at?.toISOString() ?? null, entered_by: r?.entered_by ?? null,
  };
}

export type AdmitResult =
  | { result: 'allow'; name: string; emp_id: string; entered_at: string; walk_in: boolean }
  | { result: 'already'; name: string; emp_id: string; entered_at: string; entered_by: string | null };

/**
 * Manual admit (red case). Works for listed employees (Yes or No) and for people not on the list
 * (walk-in, name typed by the volunteer). Atomic: a person can be admitted only once.
 */
export async function admitManually(db: Queryable, args: { empId: string; name: string | null; note: string | null; volunteer: string }): Promise<AdmitResult> {
  const { empId, name, note, volunteer } = args;
  const existing = (await db.query('select 1 from employees where emp_id = $1', [empId])).rowCount;
  if (!existing && !name) throw new UeError('INVALID_INPUT', 'This ID is not on the list. Enter the person’s name from their badge.');
  const { rows } = await db.query(
    `with ins as (
       insert into employees (emp_id, name, registered, source, entered_at, entered_by, entry_method, entry_note)
       values ($1, coalesce($2, 'Unknown'), false, 'walk_in', now(), $3, 'manual', $4)
       on conflict (emp_id) do update set entered_at = now(), entered_by = $3, entry_method = 'manual', entry_note = $4, updated_at = now()
         where employees.entered_at is null
       returning emp_id, name, entered_at, source, (xmax = 0) as inserted),
     a as (insert into audit_log (actor, action, emp_id, detail)
             select $3, case when inserted then 'manual_walk_in' else 'manual_admit' end, emp_id, jsonb_build_object('note', $4::text) from ins)
     select (select row_to_json(ins) from ins) as admitted`,
    [empId, name, volunteer, note],
  );
  const a = rows[0]?.admitted;
  if (a) return { result: 'allow', name: a.name, emp_id: a.emp_id, entered_at: a.entered_at, walk_in: a.source === 'walk_in' };
  const cur = (await db.query('select name, entered_at, entered_by from employees where emp_id = $1', [empId])).rows[0];
  return { result: 'already', name: cur.name, emp_id: empId, entered_at: cur.entered_at.toISOString(), entered_by: cur.entered_by };
}

/** Organizer only: reverse a mistaken entry. The person's pass works again. */
export async function undoEntry(db: Queryable, empId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `with u as (update employees set entered_at = null, entered_by = null, entry_method = null, entry_note = null, updated_at = now()
                 where emp_id = $1 and entered_at is not null returning emp_id)
     insert into audit_log (actor, action, emp_id) select 'organizer', 'entry_undone', emp_id from u`,
    [empId],
  );
  return (rowCount ?? 0) > 0;
}

export async function stats(db: Queryable) {
  const { rows } = await db.query(
    `select count(*) filter (where registered)::int as registered,
            count(*) filter (where entered_at is not null)::int as entered,
            count(*) filter (where entered_at is not null and registered)::int as entered_registered,
            count(*) filter (where entry_method = 'scan')::int as by_scan,
            count(*) filter (where entry_method = 'manual')::int as by_manual,
            count(*) filter (where entered_at is not null and source = 'walk_in')::int as walk_ins,
            count(*) filter (where pass_nonce is not null)::int as passes_issued
       from employees`,
  );
  return rows[0] as { registered: number; entered: number; entered_registered: number; by_scan: number; by_manual: number; walk_ins: number; passes_issued: number };
}
