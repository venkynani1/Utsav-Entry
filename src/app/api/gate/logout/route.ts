import { route, json } from '@/lib/http';
import { clearCookie, VOLUNTEER_COOKIE } from '@/lib/auth';

export const POST = route(async () => {
  const res = json({ ok: true });
  clearCookie(res, VOLUNTEER_COOKIE);
  return res;
});
