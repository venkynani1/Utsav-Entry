import { z } from 'zod';

/** Hexaware employee IDs are 10-digit numbers (e.g. 2000168956). Other lengths are accepted with a warning on import. */
export const EMP_ID_RE = /^[0-9]{4,15}$/;
export const STANDARD_EMP_ID_LENGTH = 10;

/** Strips spaces, a leading apostrophe (Excel text marker) and a trailing ".0" from numeric cells. */
export function normalizeEmpId(raw: unknown): string {
  let s = String(raw ?? '').trim().replace(/^'/, '').replace(/[\s -]/g, '');
  if (/^[0-9]+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
}

/** Removes control characters and collapses whitespace. */
export function cleanName(raw: unknown): string {
  return String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const empIdSchema = z.string().transform(normalizeEmpId).pipe(z.string().regex(EMP_ID_RE, 'Enter a valid employee ID (numbers only)'));
export const personNameSchema = z.string().transform(cleanName).pipe(z.string().min(2, 'Enter the name').max(120));
export const volunteerNameSchema = z.string().transform(cleanName).pipe(z.string().min(2, 'Enter your name').max(40));

export function firstName(full: string): string {
  return cleanName(full).split(' ')[0] ?? '';
}

export function maskEmpId(id: string): string {
  return id.length <= 4 ? id : `${'•'.repeat(id.length - 4)}${id.slice(-4)}`;
}

/** Rejects PINs people guess first: 000000, 123456, 654321, 121212. */
export function isWeakPin(pin: string): boolean {
  const d = pin.split('').map(Number);
  if (new Set(d).size <= 2) return true;
  const asc = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10);
  const desc = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10);
  return asc || desc;
}
