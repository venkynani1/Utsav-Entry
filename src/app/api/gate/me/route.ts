import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { volunteerFromCookie } from '@/lib/auth';
import { getSettings } from '@/lib/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const s = await getSettings(db());
  const v = await volunteerFromCookie();
  const signedIn = !!v && v.v === s.volunteer_version;
  const manual = signedIn && v!.m === s.manual_version;
  return json({ signed_in: signedIn, manual, name: signedIn ? v!.n : null, event_name: s.event_name, pin_set: s.volunteer_pin_set, manual_pin_set: s.manual_pin_set });
});
