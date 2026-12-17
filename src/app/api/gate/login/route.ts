import { z } from 'zod';
import { verify } from '@node-rs/argon2';
import { route, json, body, clientIp } from '@/lib/http';
import { db } from '@/lib/db';
import { setVolunteerCookie } from '@/lib/auth';
import { hit, overLimit, WINDOW } from '@/lib/rateLimit';
import { audit } from '@/lib/audit';
import { UeError } from '@/lib/errors';
import { volunteerNameSchema } from '@/lib/validation';

export const runtime = 'nodejs';

/** Volunteer signs in with their name + the gate PIN the organizer set. */
/* 15 volunteers may share one office Wi-Fi address, so allow 30 wrong PINs per address (the all-gates cap of 100 still stops guessing). */
export const POST = route(async (req) => {
  const { name, pin } = await body(req, z.object({ name: volunteerNameSchema, pin: z.string().trim().max(12) }));
  const ipRule = { key: `gate-fail:ip:${clientIp(req)}`, max: 30, windowSeconds: WINDOW };
  const allRule = { key: 'gate-fail:all', max: 100, windowSeconds: WINDOW };
  if ((await overLimit(db(), ipRule)) || (await overLimit(db(), allRule))) {
    throw new UeError('RATE_LIMITED', 'Too many wrong PINs. Wait 15 minutes or ask the organizer.', { retryAfter: WINDOW });
  }
  const { rows } = await db().query('select volunteer_pin_hash, volunteer_version from settings where id = 1');
  const s = rows[0];
  if (!s?.volunteer_pin_hash) throw new UeError('FORBIDDEN', 'The organizer has not set a gate PIN yet');
  const ok = /^\d{4,12}$/.test(pin) && (await verify(s.volunteer_pin_hash, pin).catch(() => false));
  if (!ok) {
    await hit(db(), [ipRule, allRule]).catch(() => {});
    await audit(db(), name, 'gate_login_failed', null, { ip: clientIp(req) });
    throw new UeError('UNAUTHORIZED', 'Wrong gate PIN');
  }
  await audit(db(), name, 'gate_login');
  const res = json({ ok: true, name });
  setVolunteerCookie(res, name, s.volunteer_version);
  return res;
});
