import { z } from 'zod';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { resetEventData } from '@/lib/services/reset';

export const runtime = 'nodejs';

/** Delete all imported people, passes and entries. Needs the organizer session and the typed word DELETE. */
export const POST = route(async (req) => {
  await requireAdmin(db());
  await body(req, z.object({ confirm: z.literal('DELETE') }));
  return json(await resetEventData(db(), 'organizer'));
});
