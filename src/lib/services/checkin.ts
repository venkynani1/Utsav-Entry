import type { Queryable } from '../db';
import { newPassNonce, passToken } from '../crypto';
import { hit, overLimit, WINDOW } from '../rateLimit';
import { firstName, maskEmpId } from '../validation';
import { env } from '../env';
import { audit } from '../audit';
import { UeError } from '../errors';

export const MAX_PASSES_PER_PHONE = 3;

export interface Pass {
  first_name: string;
  emp_id_masked: string;
  token: string;
  entered_at: string | null;
}

export type CheckinResult =
  | { status: 'pass'; pass: Pass }
  | { status: 'not_registered' }
  | { status: 'other_phone' }
  | { status: 'closed' }
  | { status: 'phone_limit' };

/** Passes already issued to this phone (shown again when the employee reopens the page). */
export async function passesForDevice(db: Queryable, devHash: string): Promise<Pass[]> {
  const { rows } = await db.query(
    `select emp_id, name, pass_nonce, entered_at from employees where pass_device = $1 and registered order by pass_issued_at`,
    [devHash],
  );
  return rows.map((r) => ({ first_name: firstName(r.name), emp_id_masked: maskEmpId(r.emp_id), token: passToken(r.pass_nonce), entered_at: r.entered_at?.toISOString() ?? null }));
}

/**
 * Self check-in. Rules:
 *  - only while check-in is open
 *  - rate limited per network, per phone and per employee ID; failed lookups are limited harder per phone
 *  - "not found" and "Status No" give the SAME answer, so the page can't be used to learn who is on the list
 *  - a pass is bound to the first phone that claims it (atomic); other phones are sent to the desk
 *  - only the first name is returned
 */
export async function checkIn(db: Queryable, args: { empId: string; devHash: string; ip: string }): Promise<CheckinResult> {
  const { empId, devHash, ip } = args;
  const open = (await db.query('select checkin_open from settings where id = 1')).rows[0]?.checkin_open;
  if (!open) return { status: 'closed' };

  const failRule = { key: `ci-fail:dev:${devHash}`, max: 5, windowSeconds: WINDOW };
  const failIpRule = { key: `ci-fail:ip:${ip}`, max: Math.max(50, Math.floor(env.ipLimit() / 5)), windowSeconds: WINDOW };
  if ((await overLimit(db, failRule)) || (await overLimit(db, failIpRule))) {
    throw new UeError('RATE_LIMITED', 'Too many tries from this phone. Please go to the entry desk; a volunteer will check you in.', { retryAfter: WINDOW });
  }
  await hit(db, [
    { key: `ci:ip:${ip}`, max: env.ipLimit(), windowSeconds: WINDOW },
    { key: `ci:dev:${devHash}`, max: 10, windowSeconds: WINDOW },
    { key: `ci:emp:${empId}`, max: 10, windowSeconds: WINDOW },
  ]);

  const nonce = newPassNonce();
  // Atomic claim: the first phone wins; COALESCE keeps an existing pass unchanged.
  const { rows } = await db.query(
    `with mine as (select count(*)::int c from employees where pass_device = $3 and emp_id <> $1)
     update employees set
         pass_nonce = coalesce(pass_nonce, $2),
         pass_device = coalesce(pass_device, $3),
         pass_issued_at = coalesce(pass_issued_at, now()),
         updated_at = now()
       where emp_id = $1 and registered
         and (pass_device is not null or (select c from mine) < $4)
     returning name, pass_nonce, pass_device, entered_at , pass_issued_at = now() as issued_now`,
    [empId, nonce, devHash, MAX_PASSES_PER_PHONE],
  );
  const r = rows[0];
  if (!r) {
    // Either not registered / not found, or this phone already holds the maximum number of passes.
    const exists = await db.query('select registered, pass_device from employees where emp_id = $1', [empId]);
    const e = exists.rows[0];
    if (e?.registered && e.pass_device == null) return { status: 'phone_limit' };
    await hit(db, [failRule, failIpRule]).catch(() => {});
    await audit(db, 'self-checkin', 'checkin_not_registered', empId);
    return { status: 'not_registered' };
  }
  if (r.pass_device !== devHash) {
    await audit(db, 'self-checkin', 'checkin_other_phone', empId);
    return { status: 'other_phone' };
  }
  if (r.issued_now) await audit(db, 'self-checkin', 'pass_issued', empId);
  return {
    status: 'pass',
    pass: { first_name: firstName(r.name), emp_id_masked: maskEmpId(empId), token: passToken(r.pass_nonce), entered_at: r.entered_at?.toISOString() ?? null },
  };
}
