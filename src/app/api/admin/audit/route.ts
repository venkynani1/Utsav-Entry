import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  await requireAdmin(db());
  const { rows } = await db().query('select id, at, actor, action, emp_id, detail from audit_log order by id desc limit 300');
  return json({ rows });
});
