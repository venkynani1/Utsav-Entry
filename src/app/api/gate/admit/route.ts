import { z } from 'zod';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { requireManualVolunteer } from '@/lib/auth';
import { admitManually } from '@/lib/services/entry';
import { cleanName, empIdSchema } from '@/lib/validation';

export const runtime = 'nodejs';

/** Manual entry for the red case. Always logged with the volunteer's name. */
export const POST = route(async (req) => {
  const v = await requireManualVolunteer(db());
  const b = await body(req, z.object({
    emp_id: empIdSchema,
    name: z.string().max(120).optional().nullable(),
    note: z.string().max(200).optional().nullable(),
  }));
  const name = b.name ? cleanName(b.name) : null;
  const note = b.note ? cleanName(b.note) : null;
  return json(await admitManually(db(), { empId: b.emp_id, name: name && name.length >= 2 ? name : null, note: note || null, volunteer: v.n }));
});
