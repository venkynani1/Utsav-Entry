import type { NextRequest } from 'next/server';
import { route, json } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { attendance, type AttendanceFilter } from '@/lib/services/report';
import { stats } from '@/lib/services/entry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FILTERS: AttendanceFilter[] = ['all', 'entered', 'not_entered', 'manual', 'walk_in'];

export const GET = route(async (req: NextRequest) => {
  await requireAdmin(db());
  const p = req.nextUrl.searchParams;
  const filter = FILTERS.includes(p.get('filter') as AttendanceFilter) ? (p.get('filter') as AttendanceFilter) : 'entered';
  const page = Math.max(0, Math.min(1000, Number(p.get('page')) || 0));
  const { rows, total } = await attendance(db(), { filter, q: p.get('q') ?? '', limit: 100, offset: page * 100 });
  return json({ rows, total, page, stats: await stats(db()) });
});
