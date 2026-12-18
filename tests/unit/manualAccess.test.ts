import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
const { checkManualAccess } = await import('@/lib/auth');

const settings = { volunteer_version: 3, manual_version: 5 };
const code = (fn: () => void) => { try { fn(); return 'ok'; } catch (e) { return (e as { code: string }).code; } };

describe('manual entry access (/gate-manual only)', () => {
  it('allows a phone signed in with the current manual-entry PIN', () => {
    expect(code(() => checkManualAccess({ n: 'Asha', v: 3, x: 0, m: 5 }, settings))).toBe('ok');
  });
  it('refuses a phone signed in with only the ordinary gate PIN', () => {
    expect(code(() => checkManualAccess({ n: 'Ravi', v: 3, x: 0 }, settings))).toBe('FORBIDDEN');
  });
  it('signs out manual phones when the manual-entry PIN changes', () => {
    expect(code(() => checkManualAccess({ n: 'Asha', v: 3, x: 0, m: 4 }, settings))).toBe('UNAUTHORIZED');
  });
  it('signs out everyone when the gate PIN changes or all volunteers are signed out', () => {
    expect(code(() => checkManualAccess({ n: 'Asha', v: 2, x: 0, m: 5 }, settings))).toBe('UNAUTHORIZED');
  });
});
