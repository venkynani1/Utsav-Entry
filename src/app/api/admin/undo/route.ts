import { z } from 'zod';
import { route, json, body } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { undoEntry } from '@/lib/services/entry';
import { empIdSchema } from '@/lib/validation';
import { UeError } from '@/lib/errors';

export const runtime = 'nodejs';

export const POST = route(async (req) => {
  await requireAdmin(db());
  const { emp_id } = await body(req, z.object({ emp_id: empIdSchema }));
  if (!(await undoEntry(db(), emp_id))) throw new UeError('NOT_FOUND', 'No entry found for that ID');
  return json({ ok: true });
});
