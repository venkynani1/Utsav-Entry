'use client';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, ApiError, fmtTime } from '@/components/api';
import { EventTitle, Hexaware } from '@/components/brand';

interface Pass { first_name: string; emp_id_masked: string; token: string; entered_at: string | null }
interface State { event_name: string; open: boolean; passes: Pass[] }
type Result =
  | { status: 'pass'; pass: Pass }
  | { status: 'not_registered' } | { status: 'other_phone' } | { status: 'closed' } | { status: 'phone_limit' };

function PassCard({ pass, eventName }: { pass: Pass; eventName: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(pass.token, { errorCorrectionLevel: 'M', margin: 1, width: 640, color: { dark: '#0b0220', light: '#ffffff' } }).then(setSrc);
  }, [pass.token]);
  const used = !!pass.entered_at;
  const serial = pass.token.slice(4, 10).toUpperCase();
  const [first, ...rest] = eventName.trim().split(/\s+/);
  return (
    <div className="ticket mx-auto w-full max-w-[360px]">
      <div className="ticket-top px-5 pb-6 pt-5 text-center">
        <div className="stars" />
        <div className="grid-floor" />
        <div className="relative">
          <div className="hexaware">Hexaware presents</div>
          <div className="mavericks mt-3 text-[44px]">{first}</div>
          {rest.length > 0 && <div className="chrome mt-1 text-2xl tracking-[0.2em]">{rest.join(' ')}</div>}
          <div className="mt-3 inline-block rounded-full border-2 border-neon-yellow px-3 py-0.5 font-head text-xs tracking-[0.3em] text-neon-yellow" style={{ textShadow: '0 0 8px #ffd319' }}>
            ★ Admit one ★
          </div>
        </div>
      </div>
      <div className="ticket-perf"><span /></div>
      <div className="ticket-body relative px-6 pb-5 pt-1 text-center">
        <div className="label !text-night-700/70">Entry pass for</div>
        <div className="break-words font-head text-4xl uppercase leading-tight text-night-950">{pass.first_name}</div>
        <div className="mt-1 font-mono text-sm tracking-widest text-night-700">ID {pass.emp_id_masked}</div>
        {!used && src && (
          <div className="mx-auto mt-4 w-full max-w-[260px] rounded-xl border-4 border-night-950 bg-white p-2" style={{ boxShadow: '5px 5px 0 #ff2a6d' }}>
            <img src={src} alt="Entry pass QR code" className="w-full [image-rendering:pixelated]" />
          </div>
        )}
        {used && (
          <div className="relative mx-auto mt-4 flex h-[200px] w-full max-w-[260px] items-center justify-center rounded-xl border-4 border-dashed border-night-700/40">
            <div className="stamp">
              <div className="text-2xl leading-none">Entered</div>
              <div className="mt-1 font-mono text-sm font-bold">{fmtTime(pass.entered_at)}</div>
            </div>
          </div>
        )}
        <div className="mt-3 font-mono text-[11px] uppercase tracking-widest text-night-700/80">Pass № {serial}</div>
      </div>
      <div className="ticket-stub px-6 pb-5 pt-3">
        <div className="ticket-barcode opacity-80" />
        <p className="mt-3 text-center font-mono text-[11px] leading-snug text-night-800">
          {used ? `Welcome in, Maverick! Enjoy ${eventName}.` : 'Show this QR with your ID badge at the entrance. Turn brightness up. Valid for one entry.'}
        </p>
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

  if (!state) return <main className="flex min-h-dvh items-center justify-center font-head text-neon-cyan">Loading…</main>;
  const passes = state.passes;
  const formVisible = passes.length === 0 || showForm;

  return (
    <main className="relative mx-auto min-h-dvh max-w-md px-4 pb-16 pt-6">
      <div className="retro-floor" />
      {passes.length === 0 && (
        <header className="mb-8 text-center">
          <Hexaware />
          <div className="mt-5"><EventTitle name={state.event_name} /></div>
          <div className="retro-sun mt-6" />
        </header>
      )}

      <div className="space-y-6">
        {passes.map((p) => <PassCard key={p.token} pass={p} eventName={state.event_name} />)}

        {!state.open && passes.length === 0 && (
          <div className="neon-panel text-center">
            <div className="font-head text-xl uppercase text-neon-yellow">Check-in opens on event day</div>
            <p className="mt-2 text-sm text-white/80">Come back to this page when you reach the venue.</p>
          </div>
        )}

        {state.open && formVisible && (
          <form onSubmit={submit} className="card space-y-4">
            <div>
              <h2 className="font-head text-2xl uppercase">Get your pass</h2>
              <p className="text-sm">Enter the employee ID printed on your badge.</p>
            </div>
            <label className="block">
              <span className="label">Employee ID</span>
              <input
                className="input text-center text-2xl font-bold tracking-widest"
                inputMode="numeric" autoComplete="off" pattern="[0-9]*" maxLength={15} placeholder="2000123456"
                value={empId} onChange={(e) => setEmpId(e.target.value.replace(/\D/g, ''))} autoFocus
              />
            </label>
            <button className="btn-primary w-full text-lg" disabled={busy}>{busy ? 'Checking…' : 'Get my pass ▶'}</button>
          </form>
        )}

        {msg && (
          <div role="alert" className={`rounded-2xl border-2 p-5 text-center ${msg.tone === 'red' ? 'border-neon-pink bg-[#3a0620]/90 text-white' : 'border-neon-yellow bg-[#3a2a06]/90 text-white'}`}
            style={{ boxShadow: msg.tone === 'red' ? '0 0 22px rgba(255,42,109,0.6)' : '0 0 22px rgba(255,211,25,0.45)' }}>
            <div className={`font-head text-2xl uppercase ${msg.tone === 'red' ? 'text-neon-pink' : 'text-neon-yellow'}`}>{msg.title}</div>
            <p className="mt-2 text-sm">{msg.text}</p>
          </div>
        )}

        {state.open && passes.length > 0 && !showForm && (
          <button className="w-full text-center font-mono text-xs text-white/60 underline" onClick={() => setShowForm(true)}>
            Get a pass for another employee ID
          </button>
        )}
      </div>
    </main>
  );
}
