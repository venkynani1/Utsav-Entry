import { z } from 'zod';
import { route, json, body, clientIp } from '@/lib/http';
import { db } from '@/lib/db';
import { deviceFromCookie, setDeviceCookie } from '@/lib/auth';
import { deviceHash, newDeviceId } from '@/lib/crypto';
import { getSettings } from '@/lib/settings';
import { checkIn, passesForDevice } from '@/lib/services/checkin';
import { empIdSchema } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Page state: event name, whether check-in is open, and passes already on this phone. */
export const GET = route(async () => {
  const s = await getSettings(db());
  const dev = await deviceFromCookie();
  const passes = dev ? await passesForDevice(db(), deviceHash(dev)) : [];
  return json({ event_name: s.event_name, open: s.checkin_open, passes });
});

export const POST = route(async (req) => {
  const { emp_id } = await body(req, z.object({ emp_id: empIdSchema }));
  const existing = await deviceFromCookie();
  const dev = existing ?? newDeviceId();
  const result = await checkIn(db(), { empId: emp_id, devHash: deviceHash(dev), ip: clientIp(req) });
  const res = json(result);
  if (!existing) setDeviceCookie(res, dev);
  return res;
});
