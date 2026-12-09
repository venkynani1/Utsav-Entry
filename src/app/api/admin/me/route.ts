import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { isAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async () => json({ admin: await isAdmin(db()) }));
