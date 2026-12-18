'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/components/api';
import { EventTitle, Hexaware } from '@/components/brand';

interface Stats { registered: number; entered: number; entered_registered: number; by_scan: number; by_manual: number; walk_ins: number; passes_issued: number }
interface SettingsRes { event_name: string; checkin_open: boolean; volunteer_pin_set: boolean; manual_pin_set: boolean; stats: Stats }
type Tab = 'overview' | 'upload' | 'attendance' | 'audit';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <div className="retro-floor" />
      <div className="mb-6 text-center"><Hexaware /><div className="mt-4"><EventTitle name="Mavericks Utsav 2026" size="sm" /></div></div>
      <form className="card space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr('');
        try { await api('/api/admin/login', { body: { password: pw } }); onDone(); }
        catch (x) { setErr(x instanceof ApiError ? x.message : 'Sign-in failed'); }
        finally { setBusy(false); setPw(''); }
      }}>
        <h1 className="text-center font-head text-2xl uppercase">Organizer console</h1>
        <label className="block"><span className="label">Password</span>
          <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
        </label>
        {err && <p role="alert" className="text-sm font-semibold text-rose-700">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>Sign in</button>
      </form>
    </main>
  );
}

function StatTiles({ s }: { s: Stats }) {
  const tiles: [string, number, string][] = [
    ['Entered', s.entered, 'text-emerald-700'],
    ['Registered (Yes)', s.registered, ''],
    ['Still to come', Math.max(0, s.registered - s.entered_registered), 'text-amber-700'],
    ['Passes issued', s.passes_issued, ''],
    ['By QR scan', s.by_scan, ''],
    ['Manual', s.by_manual, ''],
    ['Walk-ins', s.walk_ins, ''],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      {tiles.map(([label, n, c]) => (
        <div key={label} className="card p-4"><div className={`text-3xl font-black tabular-nums ${c}`}>{n}</div><div className="text-sm text-slate-600">{label}</div></div>
      ))}
    </div>
  );
}

function Overview({ data, reload }: { data: SettingsRes; reload: () => void }) {
  const [name, setName] = useState(data.event_name);
  const [pin, setPin] = useState('');
  const [manualPin, setManualPin] = useState('');
  const [wipe, setWipe] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const save = async (b: Record<string, unknown>, ok: string) => {
    setMsg(''); setErr('');
    try { await api('/api/admin/settings', { body: b }); setMsg(ok); reload(); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Save failed'); }
  };
  return (
    <div className="space-y-6">
      <StatTiles s={data.stats} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card space-y-4">
          <h2 className="font-head text-lg uppercase">Self check-in</h2>
          <div className={`rounded-xl p-4 ${data.checkin_open ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100'}`}>
            <div className="text-xl font-bold">{data.checkin_open ? 'OPEN: employees can get passes' : 'CLOSED: no passes are issued'}</div>
            <p className="text-sm">Open this on event day. Closing it stops new passes; passes already issued still scan at the gate.</p>
          </div>
          <button className={data.checkin_open ? 'btn-secondary w-full' : 'btn-primary w-full'}
            onClick={() => save({ checkin_open: !data.checkin_open }, data.checkin_open ? 'Check-in closed' : 'Check-in opened')}>
            {data.checkin_open ? 'Close check-in' : 'Open check-in now'}
          </button>
          <div className="flex flex-wrap gap-2 text-sm">
            <a className="btn-secondary px-3 py-2 text-sm" href="/admin/poster" target="_blank">Print check-in QR poster</a>
            <a className="btn-secondary px-3 py-2 text-sm" href="/gate" target="_blank">Open gate scanner</a>
            <a className="btn-secondary px-3 py-2 text-sm" href="/gate-manual" target="_blank">Open manual-entry gate</a>
          </div>
        </div>
        <div className="card space-y-4">
          <h2 className="font-head text-lg uppercase">Gate volunteers</h2>
          <p className="text-sm text-slate-600">Volunteers open <b>/gate</b> on their phones and sign in with their name and this PIN. {data.volunteer_pin_set ? 'A PIN is set.' : <b className="text-rose-700">No PIN set yet.</b>}</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save({ volunteer_pin: pin }, 'Gate PIN changed. All volunteers must sign in again.').then(() => setPin('')); }}>
            <input className="input flex-1 font-mono" inputMode="numeric" placeholder="New 6–12 digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={12} />
            <button className="btn-primary" disabled={pin.length < 6}>Set PIN</button>
          </form>
          <button className="btn-secondary w-full" onClick={() => save({ sign_out_volunteers: true }, 'All volunteers signed out')}>Sign out all volunteers</button>
        </div>
        <div className="card space-y-4">
          <h2 className="font-head text-lg uppercase">Manual-entry gate</h2>
          <p className="text-sm text-slate-600">Only trusted volunteers get this PIN. They open <b>/gate-manual</b>, which can scan passes and also admit people by Employee ID. The normal <b>/gate</b> page can only scan. {data.manual_pin_set ? 'A manual-entry PIN is set.' : <b className="text-rose-700">No manual-entry PIN set yet.</b>}</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save({ manual_pin: manualPin }, 'Manual-entry PIN changed. Manual-entry phones must sign in again.').then(() => setManualPin('')); }}>
            <input className="input flex-1 font-mono" inputMode="numeric" placeholder="New 6–12 digit PIN (not the gate PIN)" value={manualPin} onChange={(e) => setManualPin(e.target.value.replace(/\D/g, ''))} maxLength={12} />
            <button className="btn-primary" disabled={manualPin.length < 6}>Set PIN</button>
          </form>
        </div>
        <div className="card space-y-3">
          <h2 className="font-head text-lg uppercase">Event name</h2>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save({ event_name: name }, 'Saved'); }}>
            <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            <button className="btn-primary">Save</button>
          </form>
        </div>
        <div className="card space-y-3">
          <h2 className="font-head text-lg uppercase">Security</h2>
          <button className="btn-secondary w-full" onClick={() => save({ sign_out_admins: true }, 'All organizer sessions signed out')}>Sign out every organizer session</button>
        </div>
        <div className="card space-y-3 lg:col-span-2">
          <h2 className="font-head text-lg uppercase">Start fresh</h2>
          <p className="text-sm text-slate-600">Deletes every uploaded Emp ID and name, all passes and all entries, and closes check-in. Old passes stop working. The gate PIN, event name and activity log are kept. This cannot be undone, so download the attendance first if you need it.</p>
          <form className="flex gap-2" onSubmit={async (e) => {
            e.preventDefault(); setMsg(''); setErr('');
            try { const r = await api<{ deleted: number }>('/api/admin/reset', { body: { confirm: wipe } }); setWipe(''); setMsg(`Deleted ${r.deleted} people. Upload the new list next.`); reload(); }
            catch (x) { setErr(x instanceof ApiError ? x.message : 'Delete failed'); }
          }}>
            <input className="input flex-1 font-mono" placeholder="Type DELETE to confirm" value={wipe} onChange={(e) => setWipe(e.target.value)} maxLength={10} />
            <button className="btn-primary" disabled={wipe !== 'DELETE'}>Delete all data</button>
          </form>
        </div>
      </div>
      {msg && <p role="status" className="font-bold text-neon-yellow">{msg}</p>}
      {err && <p role="alert" className="font-bold text-neon-pink">{err}</p>}
    </div>
  );
}

interface Preview {
  total: number; valid: number; registered_yes: number; errors: number; warnings: number;
  issues: { row: number; emp_id: string; message: string; severity: 'error' | 'warning' }[];
  sample: { emp_id: string; name: string; registered: boolean }[];
  diff: { added: number; updated: number; unchanged: number; status_changed_after_pass: string[] };
}

function Upload({ reload }: { reload: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [skip, setSkip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function send(mode: 'preview' | 'commit') {
    if (!file) return;
    setBusy(true); setErr(''); setMsg('');
    const fd = new FormData();
    fd.set('file', file);
    fd.set('mode', mode);
    if (skip) fd.set('skip_errors', '1');
    try {
      const res = await fetch('/api/admin/import', { method: 'POST', body: fd, credentials: 'same-origin' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message ?? 'Upload failed');
      if (mode === 'preview') setPreview(data);
      else {
        setMsg(`Saved ${data.saved} employees (${data.diff.added} new, ${data.diff.updated} updated${data.skipped ? `, ${data.skipped} rows skipped` : ''}).`);
        setPreview(null); setFile(null); if (input.current) input.current.value = '';
        reload();
      }
    } catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="card space-y-4">
        <h2 className="font-head text-lg uppercase">Upload registration list</h2>
        <p className="text-sm text-slate-600">Excel (.xlsx) or CSV with columns <b>Emp ID</b>, <b>Emp Name</b>, <b>Status</b> (Yes/No). Uploading again updates names and status; it never duplicates people and never touches who has already entered.</p>
        <input ref={input} type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setMsg(''); setErr(''); }} className="block w-full text-sm" />
        <button className="btn-primary" disabled={!file || busy} onClick={() => send('preview')}>{busy && !preview ? 'Checking…' : 'Check file'}</button>
      </div>
      {preview && (
        <div className="card space-y-4">
          <h3 className="text-lg font-bold">Preview (nothing saved yet)</h3>
          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-5">
            {[['Rows', preview.total], ['Valid', preview.valid], ['Status Yes', preview.registered_yes], ['New', preview.diff.added], ['Changed', preview.diff.updated]].map(([l, n]) => (
              <div key={l} className="rounded-xl bg-slate-50 p-3"><div className="text-2xl font-bold">{n}</div><div className="text-xs text-slate-600">{l}</div></div>
            ))}
          </div>
          {preview.diff.status_changed_after_pass.length > 0 && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{preview.diff.status_changed_after_pass.length} people who already have a pass will change to Status No; their pass will show red at the gate.</p>
          )}
          {preview.issues.length > 0 && (
            <div>
              <div className="mb-2 font-semibold">{preview.errors} error(s), {preview.warnings} warning(s)</div>
              <div className="max-h-72 overflow-auto rounded-xl ring-1 ring-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-100 text-left"><tr><th className="p-2">Row</th><th className="p-2">Emp ID</th><th className="p-2">Problem</th></tr></thead>
                  <tbody>{preview.issues.map((i, k) => (
                    <tr key={k} className={i.severity === 'error' ? 'bg-rose-50' : 'bg-amber-50/50'}><td className="p-2">{i.row}</td><td className="p-2 font-mono">{i.emp_id}</td><td className="p-2">{i.message}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}
          <div>
            <div className="mb-2 font-semibold">First rows</div>
            <table className="w-full text-sm"><tbody>{preview.sample.map((r) => (
              <tr key={r.emp_id} className="border-t"><td className="p-2 font-mono">{r.emp_id}</td><td className="p-2">{r.name}</td><td className="p-2">{r.registered ? 'Yes' : 'No'}</td></tr>
            ))}</tbody></table>
          </div>
          {preview.errors > 0 && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Skip the {preview.errors} rows with errors and save the rest</label>
          )}
          <button className="btn-primary" disabled={busy || preview.valid === 0 || (preview.errors > 0 && !skip)} onClick={() => send('commit')}>
            {busy ? 'Saving…' : `Save ${preview.valid} employees`}
          </button>
        </div>
      )}
      {msg && <p role="status" className="font-bold text-neon-yellow">{msg}</p>}
      {err && <p role="alert" className="font-bold text-neon-pink">{err}</p>}
    </div>
  );
}

interface Row { emp_id: string; name: string; registered: boolean; source: string; entered_at: string | null; entered_by: string | null; entry_method: string | null; entry_note: string | null }

function Attendance() {
  const [filter, setFilter] = useState('entered');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: Row[]; total: number; stats: Stats } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    const p = new URLSearchParams({ filter, q, page: String(page) });
    api<{ rows: Row[]; total: number; stats: Stats }>(`/api/admin/attendance?${p}`).then(setData).catch((x) => setErr(x.message));
  }, [filter, q, page]);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  async function undo(id: string) {
    if (!window.confirm(`Undo the entry for ${id}? Their pass will work again.`)) return;
    try { await api('/api/admin/undo', { body: { emp_id: id } }); load(); } catch (x) { setErr((x as Error).message); }
  }

  return (
    <div className="space-y-4">
      {data && <StatTiles s={data.stats} />}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {[['entered', 'Entered'], ['not_entered', 'Not yet entered'], ['manual', 'Manual'], ['walk_in', 'Walk-ins'], ['all', 'Everyone']].map(([k, l]) => (
            <button key={k} onClick={() => { setFilter(k); setPage(0); }} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filter === k ? 'bg-neon-pink text-white' : 'bg-paper-dark'}`}>{l}</button>
          ))}
          <input className="input ml-auto max-w-xs py-2 text-sm" placeholder="Search ID or name" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <a className="btn-primary px-3 py-2 text-sm" href="/api/admin/attendance/export">Download Excel</a>
        </div>
        {err && <p className="text-rose-700">{err}</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left"><tr>
              <th className="p-2">Emp ID</th><th className="p-2">Name</th><th className="p-2">Status</th><th className="p-2">Entered</th><th className="p-2">By</th><th className="p-2">Method</th><th className="p-2"></th>
            </tr></thead>
            <tbody>{data?.rows.map((r) => (
              <tr key={r.emp_id} className="border-t">
                <td className="p-2 font-mono">{r.emp_id}</td>
                <td className="p-2">{r.name}{r.source === 'walk_in' && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs">walk-in</span>}</td>
                <td className="p-2">{r.registered ? 'Yes' : 'No'}</td>
                <td className="p-2">{fmt(r.entered_at)}</td>
                <td className="p-2">{r.entered_by}</td>
                <td className="p-2">{r.entry_method === 'scan' ? 'QR' : r.entry_method === 'manual' ? `Manual${r.entry_note ? `: ${r.entry_note}` : ''}` : ''}</td>
                <td className="p-2 text-right">{r.entered_at && <button className="text-xs text-rose-700 underline" onClick={() => undo(r.emp_id)}>Undo</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {data && (
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} people</span>
            <span className="flex gap-2">
              <button className="btn-secondary px-3 py-1 text-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Prev</button>
              <button className="btn-secondary px-3 py-1 text-sm" disabled={(page + 1) * 100 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<{ id: number; at: string; actor: string; action: string; emp_id: string | null; detail: unknown }[]>([]);
  useEffect(() => { api<{ rows: typeof rows }>('/api/admin/audit').then((d) => setRows(d.rows)).catch(() => {}); }, []);
  return (
    <div className="card overflow-x-auto">
      <h2 className="mb-3 text-lg font-bold">Audit log (latest 300)</h2>
      <table className="w-full text-sm"><tbody>{rows.map((r) => (
        <tr key={r.id} className="border-t align-top"><td className="whitespace-nowrap p-2">{fmt(r.at)}</td><td className="p-2">{r.actor}</td><td className="p-2 font-mono text-xs">{r.action}</td><td className="p-2 font-mono">{r.emp_id}</td><td className="p-2 text-xs text-slate-500">{r.detail ? JSON.stringify(r.detail) : ''}</td></tr>
      ))}</tbody></table>
    </div>
  );
}

export default function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<SettingsRes | null>(null);
  const reload = useCallback(() => api<SettingsRes>('/api/admin/settings').then(setData).catch((x) => { if (x instanceof ApiError && x.status === 401) setAuthed(false); }), []);
  const check = useCallback(() => api<{ admin: boolean }>('/api/admin/me').then((r) => { setAuthed(r.admin); if (r.admin) void reload(); }).catch(() => setAuthed(false)), [reload]);
  useEffect(() => { void check(); }, [check]);
  useEffect(() => { if (!authed || tab !== 'overview') return; const t = setInterval(reload, 15_000); return () => clearInterval(t); }, [authed, tab, reload]);

  if (authed === null) return <main className="p-8 font-head text-neon-cyan">Loading…</main>;
  if (!authed) return <Login onDone={check} />;
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <Hexaware />
          <h1 className="mt-1 flex items-baseline gap-3"><span className="mavericks text-3xl">{(data?.event_name ?? 'Mavericks').split(' ')[0]}</span><span className="chrome text-lg tracking-[0.15em]">{(data?.event_name ?? 'Mavericks Utsav 2026').split(' ').slice(1).join(' ')} · Entry console</span></h1>
        </div>
        {(['overview', 'upload', 'attendance', 'audit'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-3 py-2 font-head text-xs uppercase tracking-wider ${tab === t ? 'bg-neon-pink text-white shadow-[0_0_14px_#ff2a6d]' : 'bg-night-900 text-neon-cyan ring-1 ring-neon-cyan/50'}`}>{t}</button>
        ))}
        <button className="text-sm text-white/60 underline" onClick={async () => { await api('/api/admin/logout', { body: {} }).catch(() => {}); setAuthed(false); }}>Sign out</button>
      </header>
      {tab === 'overview' && data && <Overview data={data} reload={reload} />}
      {tab === 'upload' && <Upload reload={reload} />}
      {tab === 'attendance' && <Attendance />}
      {tab === 'audit' && <Audit />}
    </main>
  );
}
