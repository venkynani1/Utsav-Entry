import { describe, expect, it } from 'vitest';
import { newPassNonce, passToken, verifyPassToken, signValue, readSigned, safeEqual, deviceHash } from '@/lib/crypto';

describe('pass tokens', () => {
  it('round-trips and does not contain the employee ID', () => {
    const n = newPassNonce();
    const t = passToken(n);
    expect(t).toMatch(/^UE1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{16}$/);
    expect(verifyPassToken(t)?.equals(n)).toBe(true);
  });
  it('rejects tampering, forgeries and junk', () => {
    const t = passToken(newPassNonce());
    const flipped = t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A');
    expect(verifyPassToken(flipped)).toBeNull();
    const otherNonce = passToken(newPassNonce()).split('.')[1];
    expect(verifyPassToken(`UE1.${otherNonce}.${t.split('.')[2]}`)).toBeNull();
    for (const bad of ['', 'UE1..', '2000168956', 'x'.repeat(500), null, 42, { a: 1 }, `${t} extra`]) expect(verifyPassToken(bad)).toBeNull();
  });
  it('nonces are unique', () => {
    const s = new Set(Array.from({ length: 5000 }, () => newPassNonce().toString('hex')));
    expect(s.size).toBe(5000);
  });
});

describe('signed cookies', () => {
  it('verifies, rejects tampering, cross-purpose use and expiry', () => {
    const v = signValue('volunteer', { n: 'Asha', v: 1, x: Date.now() / 1000 + 60 });
    expect(readSigned<{ n: string }>('volunteer', v)?.n).toBe('Asha');
    expect(readSigned('admin', v)).toBeNull(); // a volunteer cookie can never act as admin
    const [b, s] = v.split('.');
    const forged = Buffer.from(JSON.stringify({ n: 'Mallory', v: 1, x: Date.now() / 1000 + 60 })).toString('base64url');
    expect(readSigned('volunteer', `${forged}.${s}`)).toBeNull();
    expect(readSigned('volunteer', `${b}.${s}x`)).toBeNull();
    expect(readSigned('volunteer', signValue('volunteer', { n: 'A', v: 1, x: Date.now() / 1000 - 1 }))).toBeNull();
  });
  it('safeEqual and device hashing', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(deviceHash('a')).not.toBe('a');
    expect(deviceHash('a')).toBe(deviceHash('a'));
  });
});
