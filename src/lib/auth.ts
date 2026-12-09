import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { readSigned, signValue } from './crypto';
import { env } from './env';
import { UeError } from './errors';
import type { Queryable } from './db';

export const VOLUNTEER_COOKIE = 'ue_vol';
export const ADMIN_COOKIE = 'ue_admin';
export const DEVICE_COOKIE = 'ue_dev';
const VOLUNTEER_HOURS = 14;
const ADMIN_HOURS = 12;

function cookieOpts(maxAge: number, sameSite: 'lax' | 'strict' = 'strict') {
  return { httpOnly: true, secure: env.secureCookies(), sameSite, path: '/', maxAge };
}

// ---------- volunteers (name + shared gate PIN). Changing the PIN signs every volunteer out.
export interface Volunteer { n: string; v: number; x: number }

export function setVolunteerCookie(res: NextResponse, name: string, version: number) {
  const x = Math.floor(Date.now() / 1000) + VOLUNTEER_HOURS * 3600;
  res.cookies.set(VOLUNTEER_COOKIE, signValue('volunteer', { n: name, v: version, x }), cookieOpts(VOLUNTEER_HOURS * 3600));
}
export function clearCookie(res: NextResponse, name: string) {
  res.cookies.set(name, '', cookieOpts(0));
}

/** Signature + expiry only. The PIN version is checked by the caller (scan does it inside its single SQL statement). */
export async function volunteerFromCookie(): Promise<Volunteer | null> {
  return readSigned<Volunteer>('volunteer', (await cookies()).get(VOLUNTEER_COOKIE)?.value);
}

export async function requireVolunteer(db: Queryable): Promise<Volunteer> {
  const v = await volunteerFromCookie();
  if (!v) throw new UeError('UNAUTHORIZED', 'Please sign in to the gate again');
  const { rows } = await db.query('select volunteer_version from settings where id = 1');
  if (rows[0]?.volunteer_version !== v.v) throw new UeError('UNAUTHORIZED', 'The gate PIN changed. Please sign in again');
  return v;
}

// ---------- organizer console
interface AdminSession { a: 1; v: number; x: number }

export function setAdminCookie(res: NextResponse, version: number) {
  const x = Math.floor(Date.now() / 1000) + ADMIN_HOURS * 3600;
  res.cookies.set(ADMIN_COOKIE, signValue('admin', { a: 1, v: version, x }), cookieOpts(ADMIN_HOURS * 3600));
}

export async function isAdmin(db: Queryable): Promise<boolean> {
  const s = readSigned<AdminSession>('admin', (await cookies()).get(ADMIN_COOKIE)?.value);
  if (!s || s.a !== 1) return false;
  const { rows } = await db.query('select admin_version from settings where id = 1');
  return rows[0]?.admin_version === s.v;
}

export async function requireAdmin(db: Queryable): Promise<void> {
  if (!(await isAdmin(db))) throw new UeError('UNAUTHORIZED', 'Please sign in as organizer');
}

// ---------- employee phone (random id, only its keyed hash is stored with the pass)
export async function deviceFromCookie(): Promise<string | null> {
  const id = (await cookies()).get(DEVICE_COOKIE)?.value;
  return id && /^[A-Za-z0-9_-]{32}$/.test(id) ? id : null;
}

export function setDeviceCookie(res: NextResponse, id: string) {
  res.cookies.set(DEVICE_COOKIE, id, cookieOpts(3 * 24 * 3600, 'lax'));
}
