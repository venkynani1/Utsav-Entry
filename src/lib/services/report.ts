import ExcelJS from 'exceljs';
import type { Queryable } from '../db';
import { env } from '../env';

export interface AttendanceRow {
  emp_id: string; name: string; registered: boolean; source: string;
  entered_at: Date | null; entered_by: string | null; entry_method: string | null; entry_note: string | null;
  pass_issued_at: Date | null;
}

export type AttendanceFilter = 'all' | 'entered' | 'not_entered' | 'manual' | 'walk_in';

const FILTER_SQL: Record<AttendanceFilter, string> = {
  all: 'true',
  entered: 'entered_at is not null',
  not_entered: 'entered_at is null and registered',
  manual: "entry_method = 'manual'",
  walk_in: "source = 'walk_in'",
};

export async function attendance(db: Queryable, opts: { filter: AttendanceFilter; q?: string; limit?: number; offset?: number }) {
  const q = (opts.q ?? '').trim().slice(0, 60);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = `${FILTER_SQL[opts.filter]} and ($1 = '' or emp_id like $2 or name ilike $2)`;
  const { rows } = await db.query<AttendanceRow>(
    `select emp_id, name, registered, source, entered_at, entered_by, entry_method, entry_note, pass_issued_at
       from employees where ${where}
      order by entered_at desc nulls last, name limit $3 offset $4`,
    [q, like, opts.limit ?? 100_000, opts.offset ?? 0],
  );
  const total = (await db.query(`select count(*)::int c from employees where ${where}`, [q, like])).rows[0].c as number;
  return { rows, total };
}

export function formatTime(d: Date | null): string {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: env.timezone(), dateStyle: 'medium', timeStyle: 'medium' }).format(d);
}

export async function attendanceWorkbook(eventName: string, rows: AttendanceRow[], counts: Record<string, number>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Utsav Entry';
  wb.created = new Date();
  const ws = wb.addWorksheet('Attendance', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Emp ID', key: 'id', width: 14 },
    { header: 'Emp Name', key: 'name', width: 30 },
    { header: 'Registered', key: 'reg', width: 12 },
    { header: 'Entered', key: 'in', width: 10 },
    { header: `Entry Time (${env.timezone()})`, key: 'at', width: 26 },
    { header: 'Volunteer', key: 'by', width: 18 },
    { header: 'Method', key: 'method', width: 10 },
    { header: 'Note', key: 'note', width: 30 },
    { header: 'On List', key: 'list', width: 10 },
    { header: 'Pass Issued', key: 'pass', width: 26 },
  ];
  for (const r of rows) {
    ws.addRow({
      id: r.emp_id, name: r.name, reg: r.registered ? 'Yes' : 'No', in: r.entered_at ? 'Yes' : 'No', at: formatTime(r.entered_at),
      by: r.entered_by ?? '', method: r.entry_method === 'scan' ? 'QR scan' : r.entry_method === 'manual' ? 'Manual' : '',
      note: r.entry_note ?? '', list: r.source === 'list' ? 'Yes' : 'Walk-in', pass: formatTime(r.pass_issued_at),
    });
  }
  ws.getColumn('id').numFmt = '@'; // keep 10-digit IDs as text
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C2D12' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 10 } };
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 32 }, { width: 14 }];
  sum.addRow([`${eventName} attendance`]).font = { bold: true, size: 14 };
  sum.addRow([`Generated ${formatTime(new Date())}`]);
  sum.addRow([]);
  for (const [k, v] of Object.entries(counts)) sum.addRow([k, v]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
