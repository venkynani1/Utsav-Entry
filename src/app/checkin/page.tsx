'use client';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, ApiError, fmtTime } from '@/components/api';

interface Pass { first_name: string; emp_id_masked: string; token: string; entered_at: string | null }
interface State { event_name: string; open: boolean; passes: Pass[] }
type Result =
  | { status: 'pass'; pass: Pass }
  | { status: 'not_registered' } | { status: 'other_phone' } | { status: 'closed' } | { status: 'phone_limit' };

function PassCard({ pass, eventName }: { pass: Pass; eventName: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(pass.token, { errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark: '#000000', light: '#ffffff' } }).then(setSrc);
  }, [pass.token]);
  const used = !!pass.entered_at;
  return (
    <div className={`overflow-hidden rounded-3xl shadow-lg ring-4 ${used ? 'ring-slate-300' : 'ring-emerald-500'}`}>
      <div className={`px-5 py-4 text-center text-white ${used ? 'bg-slate-500' : 'bg-emerald-600'}`}>
        <div className="text-sm font-semibold uppercase tracking-widest opacity-90">{eventName}</div>
        <div className="text-2xl font-extrabold">{used ? `Entered at ${fmtTime(pass.entered_at)}` : 'ENTRY PASS'}</div>
      </div>
      <div className="bg-white p-5 text-center">
        <div className="text-3xl font-bold">{pass.first_name}</div>
        <div className="mt-1 font-mono text-sm text-slate-500">ID {pass.emp_id_masked}</div>
        {src && !used && <img src={src} alt="Entry pass QR code" className="mx-auto mt-4 w-full max-w-[320px] [image-rendering:pixelated]" />}
        {!used && (
          <p className="mt-4 text-sm text-slate-600">
            Show this QR at the entrance with your ID badge. Turn your screen brightness up. A screenshot also works. The pass works once.
          </p>
        )}
        {used && <p className="mt-4 text-slate-600">Welcome in. Enjoy {eventName}!</p>}
      </div>
    </div>
  );
}

export default function CheckinPage() {
  const [state, setState] = useState<State | null>(null);
  const [empId, setEmpId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'red' | 'amber'; title: string; text: string } | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => api<State>('/api/checkin').then(setState).catch(() => {}), []);
  useEffect(() => {
    load();
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const id = empId.replace(/\D/g, '');
    if (id.length < 4) return setMsg({ tone: 'amber', title: 'Check your ID', text: 'Enter the employee ID printed on your badge.' });
    setBusy(true);
    try {
      const r = await api<Result>('/api/checkin', { body: { emp_id: id } });
      if (r.status === 'pass') {
        setEmpId('');
        setShowForm(false);
        await load();
      } else if (r.status === 'not_registered') {
        setMsg({ tone: 'red', title: 'Not registered', text: 'We could not find a registration for this ID. Please wait at the entry desk; a volunteer will check your ID and let you in.' });
      } else if (r.status === 'other_phone') {
        setMsg({ tone: 'amber', title: 'Pass already on another phone', text: 'A pass for this ID was opened on a different phone. Use that phone, or go to the entry desk with your badge.' });
      } else if (r.status === 'phone_limit') {
        setMsg({ tone: 'amber', title: 'Too many passes on this phone', text: 'Please use your own phone, or go to the entry desk with your badge.' });
      } else {
        setMsg({ tone: 'amber', title: 'Check-in is not open yet', text: 'Entry passes open on event day. Please try again when check-in starts.' });
        load();
      }
    } catch (err) {
      const m = err instanceof ApiError ? err.message : 'Something went wrong. Try again.';
      setMsg({ tone: err instanceof ApiError && err.code === 'RATE_LIMITED' ? 'amber' : 'red', title: 'Could not get your pass', text: m });
    } finally {
      setBusy(false);
    }
  }

  if (!state) return <main className="flex min-h-dvh items-center justify-center text-slate-500">Loading…</main>;
  const passes = state.passes;
  const formVisible = passes.length === 0 || showForm;

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 py-6">
      <header className="mb-6 text-center">
        <div className="text-sm font-semibold uppercase tracking-widest text-brand-700">Hexaware</div>
        <h1 className="text-3xl font-extrabold text-brand-900">{state.event_name}</h1>
      </header>

      <div className="space-y-6">
        {passes.map((p) => <PassCard key={p.token} pass={p} eventName={state.event_name} />)}

        {!state.open && passes.length === 0 && (
          <div className="card text-center">
            <div className="text-xl font-bold">Check-in opens on event day</div>
            <p className="mt-2 text-slate-600">Come back to this page when you reach the venue.</p>
          </div>
        )}

        {state.open && formVisible && (
          <form onSubmit={submit} className="card space-y-4">
            <div>
              <h2 className="text-xl font-bold">Get your entry pass</h2>
              <p className="text-sm text-slate-600">Enter the employee ID printed on your badge.</p>
            </div>
            <label className="block">
              <span className="label">Employee ID</span>
              <input
                className="input text-center font-mono text-2xl tracking-widest"
                inputMode="numeric" autoComplete="off" pattern="[0-9]*" maxLength={15} placeholder="2000123456"
                value={empId} onChange={(e) => setEmpId(e.target.value.replace(/\D/g, ''))} autoFocus
              />
            </label>
            <button className="btn-primary w-full text-lg" disabled={busy}>{busy ? 'Checking…' : 'Get my pass'}</button>
          </form>
        )}

        {msg && (
          <div role="alert" className={`rounded-2xl p-5 text-center ring-2 ${msg.tone === 'red' ? 'bg-rose-50 text-rose-900 ring-rose-400' : 'bg-amber-50 text-amber-900 ring-amber-300'}`}>
            <div className="text-2xl font-extrabold">{msg.title}</div>
            <p className="mt-2">{msg.text}</p>
          </div>
        )}

        {state.open && passes.length > 0 && !showForm && (
          <button className="w-full text-center text-sm text-slate-500 underline" onClick={() => setShowForm(true)}>
            Get a pass for another employee ID
          </button>
        )}
      </div>
    </main>
  );
}
