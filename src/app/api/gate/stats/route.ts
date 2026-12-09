import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { requireVolunteer } from '@/lib/auth';
import { stats } from '@/lib/services/entry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Counts only for volunteers; the full list is organizer-only. */
export const GET = route(async () => {
  const v = await requireVolunteer(db());
  const s = await stats(db());
  const mine = (await db().query('select count(*)::int c from employees where entered_by = $1', [v.n])).rows[0].c;
  return json({ registered: s.registered, entered: s.entered, by_scan: s.by_scan, by_manual: s.by_manual, mine });
});
