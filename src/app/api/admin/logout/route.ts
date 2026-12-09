import { route, json } from '@/lib/http';
import { ADMIN_COOKIE, clearCookie } from '@/lib/auth';

export const POST = route(async () => {
  const res = json({ ok: true });
  clearCookie(res, ADMIN_COOKIE);
  return res;
});
