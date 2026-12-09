import type { Queryable } from './db';
import { UeError } from './errors';

export interface Rule { key: string; max: number; windowSeconds: number }

/**
 * Fixed-window counters in PostgreSQL (works across every serverless instance).
 * All rules are counted in ONE statement. Throws RATE_LIMITED if any rule is over its limit.
 */
export async function hit(db: Queryable, rules: Rule[], message = 'Too many attempts. Please wait a few minutes and try again.'): Promise<void> {
  if (rules.length === 0) return;
  const keys = rules.map((r) => r.key.slice(0, 200));
  const windows = rules.map((r) => r.windowSeconds);
  const { rows } = await db.query<{ key: string; hits: number; start: number }>(
    `insert into rate_counters (key, window_start, hits)
       select k, to_timestamp(floor(extract(epoch from now()) / w) * w), 1
         from unnest($1::text[], $2::int[]) as t(k, w)
     on conflict (key, window_start) do update set hits = rate_counters.hits + 1
     returning key, hits, extract(epoch from window_start)::float8 as start`,
    [keys, windows],
  );
  const now = Date.now() / 1000;
  let retryAfter = 0;
  for (const r of rules) {
    const row = rows.find((x) => x.key === r.key.slice(0, 200));
    if (row && row.hits > r.max) retryAfter = Math.max(retryAfter, Math.ceil(row.start + r.windowSeconds - now), 1);
  }
  if (Math.random() < 0.01) void db.query(`delete from rate_counters where window_start < now() - interval '1 day'`).catch(() => {});
  if (retryAfter > 0) throw new UeError('RATE_LIMITED', message, { retryAfter });
}

/** Read-only check (used for "failed attempts" limits that only count failures). */
export async function overLimit(db: Queryable, rule: Rule): Promise<boolean> {
  const { rows } = await db.query<{ hits: number }>(
    `select hits from rate_counters where key = $1 and window_start = to_timestamp(floor(extract(epoch from now()) / $2) * $2)`,
    [rule.key.slice(0, 200), rule.windowSeconds],
  );
  return (rows[0]?.hits ?? 0) >= rule.max;
}

export const WINDOW = 15 * 60;
