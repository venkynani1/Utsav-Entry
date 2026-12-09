import { z } from 'zod';
import { route, json, body, clientIp } from '@/lib/http';
import { db } from '@/lib/db';
import { setAdminCookie } from '@/lib/auth';
import { env } from '@/lib/env';
import { safeEqual } from '@/lib/crypto';
import { hit, overLimit, WINDOW } from '@/lib/rateLimit';
import { audit } from '@/lib/audit';
import { UeError } from '@/lib/errors';

export const runtime = 'nodejs';

export const POST = route(async (req) => {
  const { password } = await body(req, z.object({ password: z.string().max(200) }));
  const ip = clientIp(req);
  const ipRule = { key: `admin-fail:ip:${ip}`, max: 8, windowSeconds: WINDOW };
  const allRule = { key: 'admin-fail:all', max: 50, windowSeconds: WINDOW };
  if ((await overLimit(db(), ipRule)) || (await overLimit(db(), allRule))) {
    throw new UeError('RATE_LIMITED', 'Too many wrong passwords. Try again in 15 minutes.', { retryAfter: WINDOW });
  }
  if (!safeEqual(password, env.adminPassword())) {
    await hit(db(), [ipRule, allRule]).catch(() => {});
    await audit(db(), 'organizer', 'admin_login_failed', null, { ip });
    throw new UeError('UNAUTHORIZED', 'Wrong password');
  }
  const { rows } = await db().query('select admin_version from settings where id = 1');
  await audit(db(), 'organizer', 'admin_login', null, { ip });
  const res = json({ ok: true });
  setAdminCookie(res, rows[0].admin_version);
  return res;
});
