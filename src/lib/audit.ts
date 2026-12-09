import type { Queryable } from './db';

export async function audit(db: Queryable, actor: string, action: string, empId: string | null = null, detail: Record<string, unknown> | null = null) {
  await db.query('insert into audit_log (actor, action, emp_id, detail) values ($1, $2, $3, $4)', [actor.slice(0, 80), action, empId, detail ? JSON.stringify(detail) : null]);
}
