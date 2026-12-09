import pg from 'pg';
import { UeError } from './errors';

let pool: pg.Pool | null = null;

export function db(): pg.Pool {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new UeError('CONFIG', 'DATABASE_URL is not set');
  pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.UE_DATABASE_POOL) || 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (e) => console.error('[ue] pg pool error', e.message));
  return pool;
}

/** Test hook: use a specific pool. */
export function _setPool(p: pg.Pool | null) {
  pool = p;
}

export type Queryable = Pick<pg.Pool, 'query'>;
