import { createHmac } from 'node:crypto';
import { UeError } from './errors';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new UeError('CONFIG', `Missing environment variable ${name}`);
  return v;
}

let master: Buffer | null = null;
function masterKey(): Buffer {
  if (master) return master;
  const buf = Buffer.from(required('UE_SECRET'), 'base64');
  if (buf.length < 32) throw new UeError('CONFIG', 'UE_SECRET must be at least 32 random bytes, base64-encoded');
  master = buf;
  return buf;
}

const derived = new Map<string, Buffer>();
/** Separate keys per purpose, all derived from UE_SECRET, so one leaked use can't forge another. */
export function key(purpose: 'pass' | 'volunteer' | 'admin' | 'device'): Buffer {
  let k = derived.get(purpose);
  if (!k) {
    k = createHmac('sha256', masterKey()).update(`utsav-entry:${purpose}:v1`).digest();
    derived.set(purpose, k);
  }
  return k;
}

export const env = {
  adminPassword: () => {
    const p = required('UE_ADMIN_PASSWORD');
    if (p.length < 12) throw new UeError('CONFIG', 'UE_ADMIN_PASSWORD must be at least 12 characters');
    return p;
  },
  timezone: () => process.env.UE_TIMEZONE || 'Asia/Kolkata',
  ipLimit: () => {
    const v = Number(process.env.UE_RL_IP_MAX);
    return Number.isInteger(v) && v > 0 ? v : 3000;
  },
  secureCookies: () => process.env.NODE_ENV === 'production' && process.env.UE_INSECURE_COOKIES !== '1',
};

/** Test hook: forget cached keys after UE_SECRET changes. */
export function _resetKeys() {
  master = null;
  derived.clear();
}
