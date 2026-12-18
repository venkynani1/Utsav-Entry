import { z } from 'zod';
import { hash, verify } from '@node-rs/argon2';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { audit } from '@/lib/audit';
import { UeError } from '@/lib/errors';
import { cleanName, isWeakPin } from '@/lib/validation';
import { stats } from '@/lib/services/entry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ARGON2 = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export const GET = route(async () => {
  await requireAdmin(db());
  const s = await getSettings(db());
  return json({ event_name: s.event_name, checkin_open: s.checkin_open, volunteer_pin_set: s.volunteer_pin_set, manual_pin_set: s.manual_pin_set, stats: await stats(db()) });
});

export const POST = route(async (req) => {
  await requireAdmin(db());
  const b = await body(req, z.object({
    event_name: z.string().max(80).optional(),
    checkin_open: z.boolean().optional(),
    volunteer_pin: z.string().trim().optional(),
    manual_pin: z.string().trim().optional(),
    sign_out_volunteers: z.boolean().optional(),
    sign_out_admins: z.boolean().optional(),
  }));
  const changes: Record<string, unknown> = {};
  if (b.event_name !== undefined) {
    const n = cleanName(b.event_name);
    if (n.length < 2) throw new UeError('INVALID_INPUT', 'Event name is too short');
    await db().query('update settings set event_name = $1, updated_at = now() where id = 1', [n]);
    changes.event_name = n;
  }
  if (b.checkin_open !== undefined) {
    await db().query('update settings set checkin_open = $1, updated_at = now() where id = 1', [b.checkin_open]);
    changes.checkin_open = b.checkin_open;
  }
  if (b.volunteer_pin !== undefined) {
    if (!/^\d{6,12}$/.test(b.volunteer_pin)) throw new UeError('INVALID_INPUT', 'Gate PIN must be 6 to 12 digits');
    if (isWeakPin(b.volunteer_pin)) throw new UeError('INVALID_INPUT', 'That PIN is too easy to guess');
    const { rows } = await db().query('select manual_pin_hash from settings where id = 1');
    const manualHash: string | null = rows[0]?.manual_pin_hash ?? null;
    if (manualHash && (await verify(manualHash, b.volunteer_pin).catch(() => false))) {
      throw new UeError('INVALID_INPUT', 'The gate PIN must be different from the manual-entry PIN');
    }
    // New PIN signs every volunteer out (version bump).
    await db().query('update settings set volunteer_pin_hash = $1, volunteer_version = volunteer_version + 1, updated_at = now() where id = 1', [await hash(b.volunteer_pin, ARGON2)]);
    changes.volunteer_pin = 'changed';
  }
  if (b.manual_pin !== undefined) {
    if (!/^\d{6,12}$/.test(b.manual_pin)) throw new UeError('INVALID_INPUT', 'Manual-entry PIN must be 6 to 12 digits');
    if (isWeakPin(b.manual_pin)) throw new UeError('INVALID_INPUT', 'That PIN is too easy to guess');
    const { rows } = await db().query('select volunteer_pin_hash from settings where id = 1');
    const gateHash: string | null = rows[0]?.volunteer_pin_hash ?? null;
    if (gateHash && (await verify(gateHash, b.manual_pin).catch(() => false))) {
      throw new UeError('INVALID_INPUT', 'The manual-entry PIN must be different from the gate PIN');
    }
    // New manual PIN signs out only the manual-entry phones (version bump).
    await db().query('update settings set manual_pin_hash = $1, manual_version = manual_version + 1, updated_at = now() where id = 1', [await hash(b.manual_pin, ARGON2)]);
    changes.manual_pin = 'changed';
  }
  if (b.sign_out_volunteers) {
    await db().query('update settings set volunteer_version = volunteer_version + 1 where id = 1');
    changes.sign_out_volunteers = true;
  }
  if (b.sign_out_admins) {
    await db().query('update settings set admin_version = admin_version + 1 where id = 1');
    changes.sign_out_admins = true;
  }
  if (Object.keys(changes).length) await audit(db(), 'organizer', 'settings', null, changes);
  return json({ ok: true });
});
