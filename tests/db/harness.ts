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
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    },
  };
}
