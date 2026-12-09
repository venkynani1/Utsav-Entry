import { z } from 'zod';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { volunteerFromCookie } from '@/lib/auth';
import { scan } from '@/lib/services/entry';
import { UeError } from '@/lib/errors';

export const runtime = 'nodejs';
export const preferredRegion = 'bom1';

/** Hot path: signature check in memory, then a single SQL statement. */
export const POST = route(async (req) => {
  const v = await volunteerFromCookie();
  if (!v) throw new UeError('UNAUTHORIZED', 'Please sign in to the gate again');
  const { token } = await body(req, z.object({ token: z.string().max(200) }));
  return json(await scan(db(), { token, volunteer: v.n, version: v.v }));
});
