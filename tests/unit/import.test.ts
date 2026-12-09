import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parseFile, planImport, parseStatus, findColumns } from '@/lib/services/import';
import { normalizeEmpId, cleanName, isWeakPin, maskEmpId, firstName } from '@/lib/validation';

describe('import parsing', () => {
  it('reads CSV with flexible headers', async () => {
    const csv = 'Employee ID,Employee Name,Status\n2000168956,Asha Rao,Yes\n2000168957, Ravi  Kumar ,no\n';
    const plan = planImport(await parseFile(Buffer.from(csv), 'list.csv'));
    expect(plan.rows).toEqual([
      { emp_id: '2000168956', name: 'Asha Rao', registered: true },
      { emp_id: '2000168957', name: 'Ravi Kumar', registered: false },
    ]);
    expect(plan.issues).toHaveLength(0);
  });

  it('reads XLSX where IDs are numbers and keeps all 10 digits', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.addRow(['Emp ID', 'Emp Name', 'Status']);
    ws.addRow([2000168956, 'Asha Rao', 'Yes']);
    ws.addRow(['2000168957', 'Ravi', 'NO']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const plan = planImport(await parseFile(buf, 'list.xlsx'));
    expect(plan.rows.map((r) => r.emp_id)).toEqual(['2000168956', '2000168957']);
  });

  it('flags bad rows, duplicates and conflicting duplicates', async () => {
    const csv = [
      'Emp ID,Emp Name,Status',
      '2000000001,A One,Yes',
      '2000000001,A One,Yes', // exact duplicate → warning, kept once
      '2000000002,B Two,Yes',
      '2000000002,B Other,Yes', // conflict → error, ID excluded
      'abc,C,Yes', // bad id
      '2000000004,,Yes', // no name
      '2000000005,E,Maybe', // bad status
      '12345,F Short,Yes', // warning: not 10 digits
    ].join('\n');
    const plan = planImport(await parseFile(Buffer.from(csv), 'x.csv'));
    expect(plan.rows.map((r) => r.emp_id)).toEqual(['2000000001', '12345']);
    const errs = plan.issues.filter((i) => i.severity === 'error').map((i) => i.row);
    expect(errs).toEqual([5, 6, 7, 8]);
    expect(plan.issues.filter((i) => i.severity === 'warning').map((i) => i.row)).toEqual([3, 9]);
  });

  it('rejects missing columns and wrong file types', async () => {
    expect(() => findColumns(['Emp ID', 'Name'])).toThrow(/Status/);
    await expect(parseFile(Buffer.from('x'), 'list.pdf')).rejects.toThrow(/xlsx or .csv/);
    await expect(parseFile(Buffer.alloc(11 * 1024 * 1024), 'big.csv')).rejects.toThrow(/10 MB/);
  });

  it('status and id normalisation', () => {
    expect(parseStatus('YES')).toBe(true);
    expect(parseStatus(' n ')).toBe(false);
    expect(parseStatus('maybe')).toBeNull();
    expect(normalizeEmpId("'2000168956")).toBe('2000168956');
    expect(normalizeEmpId('2000168956.0')).toBe('2000168956');
    expect(normalizeEmpId(' 2000 168 956 ')).toBe('2000168956');
    expect(cleanName('A\u0000sha‮  Rao')).toBe('Asha Rao');
  });
});

describe('validation helpers', () => {
  it('weak PINs, masking, first name', () => {
    expect(isWeakPin('123456')).toBe(true);
    expect(isWeakPin('111111')).toBe(true);
    expect(isWeakPin('121212')).toBe(true);
    expect(isWeakPin('583920')).toBe(false);
    expect(maskEmpId('2000168956')).toBe('••••••8956');
    expect(firstName('  Asha   Rao ')).toBe('Asha');
  });
});
