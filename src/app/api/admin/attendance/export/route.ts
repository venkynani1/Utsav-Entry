import { route, fileResponse } from '@/lib/http';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { attendance, attendanceWorkbook } from '@/lib/services/report';
import { stats } from '@/lib/services/entry';
import { getSettings } from '@/lib/settings';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = route(async () => {
  await requireAdmin(db());
  const s = await getSettings(db());
  const { rows } = await attendance(db(), { filter: 'all' });
  const st = await stats(db());
  const buf = await attendanceWorkbook(s.event_name, rows, {
    'Registered (Status Yes)': st.registered,
    'Entered (total)': st.entered,
    'Entered, registered': st.entered_registered,
    'Not yet entered (registered)': st.registered - st.entered_registered,
    'Entered by QR scan': st.by_scan,
    'Entered manually': st.by_manual,
    'Walk-ins (not on list)': st.walk_ins,
    'Passes issued': st.passes_issued,
  });
  await audit(db(), 'organizer', 'attendance_export', null, { rows: rows.length });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  return fileResponse(buf, `utsav-attendance-${stamp}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
