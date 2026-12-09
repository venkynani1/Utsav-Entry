#!/usr/bin/env node
/**
 * Applies db/migrations/*.sql in order, each exactly once, under an advisory lock.
 * Runs before every Vercel build (see vercel.json) and by hand:  DATABASE_URL=... node scripts/migrate.mjs
 * Uses the direct (non-pooled) connection when DATABASE_URL_UNPOOLED is set.
 */
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.log('[migrate] no DATABASE_URL, skipping');
  process.exit(0);
}
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 20_000 });
await client.connect();
await client.query(`select pg_advisory_lock(hashtext('utsav-migrate'))`);
try {
  await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
  const dir = path.join(process.cwd(), 'db/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await client.query('begin');
    try {
      await client.query(readFileSync(path.join(dir, f), 'utf8'));
      await client.query('insert into schema_migrations (name) values ($1)', [f]);
      await client.query('commit');
      console.log(`[migrate] applied ${f}`);
    } catch (e) {
      await client.query('rollback');
      throw new Error(`migration ${f} failed: ${e.message}`);
    }
  }
} finally {
  await client.query(`select pg_advisory_unlock(hashtext('utsav-migrate'))`).catch(() => {});
  await client.end();
}
