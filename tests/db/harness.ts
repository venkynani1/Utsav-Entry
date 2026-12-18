import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

/** Fresh PostgreSQL database per test file, with the production migrations applied. */
const ADMIN_URL = process.env.UE_TEST_PG ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const ROOT = path.resolve(__dirname, '../..');

export async function createTestDb() {
  const name = `ue_test_${randomBytes(4).toString('hex')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  const url = ADMIN_URL.replace(/\/[^/]*$/, `/${name}`);
  const pool = new pg.Pool({ connectionString: url, max: 40 });
  for (const f of readdirSync(path.join(ROOT, 'db/migrations')).filter((x) => x.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(path.join(ROOT, 'db/migrations', f), 'utf8'));
  }
  return {
    pool, url,
    close: async () => {
      await pool.end();
      const c = new pg.Client({ connectionString: ADMIN_URL });
      await c.connect();
      // pool.end() can resolve before every backend has hung up. Dropping "with (force)" while one
      // is still closing kills it with 57P01, which then surfaces as an unhandled error in vitest.
      for (let i = 0; i < 100; i++) {
        const { rows } = await c.query('select count(*)::int as n from pg_stat_activity where datname = $1', [name]);
        if (rows[0].n === 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    },
  };
}
