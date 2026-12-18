import { z } from 'zod';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { requireManualVolunteer } from '@/lib/auth';
import { lookup } from '@/lib/services/entry';
import { hit, WINDOW } from '@/lib/rateLimit';
import { empIdSchema } from '@/lib/validation';

export const runtime = 'nodejs';

export const POST = route(async (req) => {
  const v = await requireManualVolunteer(db());
  const { emp_id } = await body(req, z.object({ emp_id: empIdSchema }));
  await hit(db(), [{ key: `gate-lookup:${v.n}`, max: 200, windowSeconds: WINDOW }]);
  return json(await lookup(db(), emp_id));
});
