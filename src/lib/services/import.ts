import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import { UeError } from '../errors';
import type { Queryable } from '../db';
import { EMP_ID_RE, STANDARD_EMP_ID_LENGTH, cleanName, normalizeEmpId } from '../validation';

export const MAX_ROWS = 20_000;
export const MAX_BYTES = 10 * 1024 * 1024;

export interface Sheet { headers: string[]; rows: string[][] }

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
  }
  return String(v);
}

export async function parseFile(data: Buffer, filename: string): Promise<Sheet> {
  if (data.length > MAX_BYTES) throw new UeError('INVALID_INPUT', 'File is larger than 10 MB');
  const lower = filename.toLowerCase();
  let table: string[][];
  if (lower.endsWith('.csv')) {
    const text = data.toString('utf8').replace(/^﻿/, '');
    const res = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
    table = res.data.map((r) => r.map((c) => String(c ?? '')));
  } else if (lower.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(data as unknown as ArrayBuffer);
    } catch {
      throw new UeError('INVALID_INPUT', 'Could not read the Excel file. Save it as .xlsx and try again.');
    }
    const ws = wb.worksheets[0];
    if (!ws) throw new UeError('INVALID_INPUT', 'The workbook has no sheets');
    table = [];
    const width = Math.min(ws.columnCount, 50);
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= width; c++) cells.push(cellText(row.getCell(c).value));
      table.push(cells);
    }
  } else {
    throw new UeError('INVALID_INPUT', 'Upload a .xlsx or .csv file');
  }
  table = table.filter((r) => r.some((c) => c.trim() !== ''));
  if (table.length < 2) throw new UeError('INVALID_INPUT', 'The file needs a header row and at least one data row');
  if (table.length - 1 > MAX_ROWS) throw new UeError('INVALID_INPUT', `Maximum ${MAX_ROWS} rows per upload`);
  return { headers: table[0].map((h) => h.trim()), rows: table.slice(1) };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');
const ID_HEADERS = ['empid', 'employeeid', 'empno', 'employeeno', 'employeenumber', 'empcode', 'employeecode', 'id'];
const NAME_HEADERS = ['empname', 'employeename', 'name', 'fullname'];
const STATUS_HEADERS = ['status', 'registered', 'registrationstatus', 'attending', 'rsvp'];

export function findColumns(headers: string[]) {
  const find = (opts: string[]) => {
    for (const o of opts) {
      const i = headers.findIndex((h) => norm(h) === o);
      if (i >= 0) return i;
    }
    return -1;
  };
  const cols = { id: find(ID_HEADERS), name: find(NAME_HEADERS), status: find(STATUS_HEADERS) };
  const missing = [cols.id < 0 && 'Emp ID', cols.name < 0 && 'Emp Name', cols.status < 0 && 'Status'].filter(Boolean);
  if (missing.length) throw new UeError('INVALID_INPUT', `Missing column(s): ${missing.join(', ')}. Found: ${headers.filter(Boolean).join(', ') || 'none'}`);
  return cols;
}

export function parseStatus(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'registered', 'confirmed'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'not registered', 'cancelled', 'canceled'].includes(s)) return false;
  return null;
}

export interface PlanRow { emp_id: string; name: string; registered: boolean }
export interface Issue { row: number; emp_id: string; message: string; severity: 'error' | 'warning' }
export interface Plan { rows: PlanRow[]; issues: Issue[]; total: number }

/** Validates every row. Row numbers match the spreadsheet (header = row 1). */
export function planImport(sheet: Sheet): Plan {
  const cols = findColumns(sheet.headers);
  const issues: Issue[] = [];
  const byId = new Map<string, { row: number; r: PlanRow }>();
  sheet.rows.forEach((cells, i) => {
    const rowNo = i + 2;
    const empId = normalizeEmpId(cells[cols.id]);
    const name = cleanName(cells[cols.name]);
    const status = parseStatus(cells[cols.status] ?? '');
    const errs: string[] = [];
    if (!empId) errs.push('Emp ID is empty');
    else if (!EMP_ID_RE.test(empId)) errs.push(`Emp ID "${empId.slice(0, 20)}" must be digits only`);
    if (!name) errs.push('Name is empty');
    else if (name.length > 120) errs.push('Name is longer than 120 characters');
    if (status === null) errs.push(`Status "${String(cells[cols.status] ?? '').slice(0, 20)}" must be Yes or No`);
    if (errs.length) {
      issues.push({ row: rowNo, emp_id: empId, message: errs.join('; '), severity: 'error' });
      return;
    }
    if (empId.length !== STANDARD_EMP_ID_LENGTH) {
      issues.push({ row: rowNo, emp_id: empId, message: `Emp ID has ${empId.length} digits (usually ${STANDARD_EMP_ID_LENGTH})`, severity: 'warning' });
    }
    const r = { emp_id: empId, name, registered: status! };
    const prev = byId.get(empId);
    if (prev) {
      if (prev.r.name.toLowerCase() === name.toLowerCase() && prev.r.registered === r.registered) {
        issues.push({ row: rowNo, emp_id: empId, message: `Duplicate of row ${prev.row} (ignored)`, severity: 'warning' });
      } else {
        issues.push({ row: rowNo, emp_id: empId, message: `Same Emp ID as row ${prev.row} but different name or status`, severity: 'error' });
      }
      return;
    }
    byId.set(empId, { row: rowNo, r });
  });
  // An ID that conflicts anywhere is excluded entirely: it must be fixed in the file.
  const conflicted = new Set(issues.filter((x) => x.severity === 'error' && x.message.startsWith('Same Emp ID')).map((x) => x.emp_id));
  const rows = [...byId.values()].map((v) => v.r).filter((r) => !conflicted.has(r.emp_id));
  return { rows, issues, total: sheet.rows.length };
}

export interface Diff { added: number; updated: number; unchanged: number; status_changed_after_pass: string[] }

export async function diffWithDatabase(db: Queryable, rows: PlanRow[]): Promise<Diff> {
  const { rows: existing } = await db.query(
    'select emp_id, name, registered, pass_nonce is not null as has_pass from employees where emp_id = any($1::text[])',
    [rows.map((r) => r.emp_id)],
  );
  const map = new Map(existing.map((e) => [e.emp_id as string, e]));
  const d: Diff = { added: 0, updated: 0, unchanged: 0, status_changed_after_pass: [] };
  for (const r of rows) {
    const e = map.get(r.emp_id);
    if (!e) d.added++;
    else if (e.name === r.name && e.registered === r.registered) d.unchanged++;
    else {
      d.updated++;
      if (e.has_pass && e.registered && !r.registered) d.status_changed_after_pass.push(r.emp_id);
    }
  }
  return d;
}

/** Upsert in one statement: re-uploading updates names/status and never duplicates or touches entry records. */
export async function applyImport(db: Queryable, rows: PlanRow[], filename: string): Promise<{ written: number }> {
  const { rows: out } = await db.query(
    `with up as (
       insert into employees (emp_id, name, registered, source)
       select t.i, t.n, t.r, 'list' from unnest($1::text[], $2::text[], $3::boolean[]) as t(i, n, r)
       on conflict (emp_id) do update set name = excluded.name, registered = excluded.registered, source = 'list', updated_at = now()
         where (employees.name, employees.registered, employees.source) is distinct from (excluded.name, excluded.registered, 'list')
       returning 1),
     a as (insert into audit_log (actor, action, detail)
       select 'organizer', 'import', jsonb_build_object('file', $4::text, 'rows', $5::int, 'written', (select count(*) from up)))
     select count(*)::int as written from up`,
    [rows.map((r) => r.emp_id), rows.map((r) => r.name), rows.map((r) => r.registered), filename.slice(0, 120), rows.length],
  );
  return { written: out[0].written };
}
