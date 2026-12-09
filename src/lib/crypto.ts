import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { key } from './env';

/**
 * Entry pass QR content: "UE1.<nonce>.<sig>"
 *  - nonce: 16 random bytes (128-bit, unguessable), stored on the employee row
 *  - sig:   HMAC-SHA256(pass key, nonce), first 12 bytes
 * The Emp ID is NOT in the QR. A forged or mistyped code is rejected before touching the database.
 */
const TOKEN_RE = /^UE1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{16})$/;

export const newPassNonce = (): Buffer => randomBytes(16);

function passSig(nonce: Buffer): Buffer {
  return createHmac('sha256', key('pass')).update(nonce).digest().subarray(0, 12);
}

export function passToken(nonce: Buffer): string {
  return `UE1.${nonce.toString('base64url')}.${passSig(nonce).toString('base64url')}`;
}

/** Returns the nonce if the token is authentic, otherwise null. Constant-time comparison. */
export function verifyPassToken(token: unknown): Buffer | null {
  if (typeof token !== 'string' || token.length > 64) return null;
  const m = TOKEN_RE.exec(token.trim());
  if (!m) return null;
  const nonce = Buffer.from(m[1], 'base64url');
  const sig = Buffer.from(m[2], 'base64url');
  if (nonce.length !== 16 || sig.length !== 12) return null;
  return timingSafeEqual(sig, passSig(nonce)) ? nonce : null;
}

/** Signed cookie value: base64url(JSON).base64url(HMAC). */
export function signValue(purpose: 'volunteer' | 'admin', payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', key(purpose)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readSigned<T>(purpose: 'volunteer' | 'admin', raw: string | undefined | null): T | null {
  if (!raw || raw.length > 2000) return null;
  const [body, sig, extra] = raw.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = Buffer.from(createHmac('sha256', key(purpose)).update(body).digest('base64url'));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { x?: number };
    if (typeof p.x === 'number' && p.x < Date.now() / 1000) return null;
    return p;
  } catch {
    return null;
  }
}

export const newDeviceId = (): string => randomBytes(24).toString('base64url');
/** Only a keyed hash of the device id is stored, never the cookie value itself. */
export const deviceHash = (id: string): string => createHmac('sha256', key('device')).update(id).digest('base64url');

export const sha256 = (s: string): Buffer => createHash('sha256').update(s).digest();

/** Constant-time string equality (hash first so lengths always match). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}
