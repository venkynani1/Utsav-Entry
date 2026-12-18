'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, fmtTime } from '@/components/api';
import { EventTitle, Hexaware } from '@/components/brand';
import { shouldProcess, NO_SCAN, type LastScan } from '@/lib/scanGate';

/* ------------------------------------------------------------------ types */
type Scan =
  | { result: 'allow'; name: string; emp_id: string; entered_at: string; walk_in?: boolean }
  | { result: 'already'; name: string; emp_id: string; entered_at: string; entered_by: string | null }
  | { result: 'not_registered'; name: string; emp_id: string }
  | { result: 'invalid' }
  | { result: 'error'; message: string };
interface Me { signed_in: boolean; manual?: boolean; name: string | null; event_name: string; pin_set: boolean; manual_pin_set?: boolean }
interface Lookup { found: boolean; emp_id: string; name: string | null; registered: boolean; entered_at: string | null; entered_by: string | null }
interface Stats { registered: number; entered: number; by_scan: number; by_manual: number; mine: number }

declare global {
  interface Window { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }
}

const AUTO_NEXT_MS = 2000; // green screen returns to scanning by itself

/* ------------------------------------------------------------------ feedback */
let audioCtx: AudioContext | null = null;
function unlockAudio() {
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
  } catch { /* no audio */ }
}
function beep(ok: boolean) {
  try {
    if (!audioCtx) return;
    const tones = ok ? [[880, 0, 0.12]] : [[220, 0, 0.18], [220, 0.25, 0.18]];
    for (const [f, start, dur] of tones) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = f;
      o.type = ok ? 'sine' : 'square';
      g.gain.value = 0.15;
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + start);
      o.stop(audioCtx.currentTime + start + dur);
    }
    navigator.vibrate?.(ok ? 80 : [200, 100, 200]);
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ login */
function Login({ me, manualGate, onDone }: { me: Me; manualGate: boolean; onDone: () => void }) {
  const [name, setName] = useState(() => (typeof localStorage !== 'undefined' ? localStorage.getItem('ue_vol_name') ?? '' : ''));
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    setBusy(true);
    setErr('');
    try {
      await api('/api/gate/login', { body: manualGate ? { name, pin, manual: true } : { name, pin } });
      localStorage.setItem('ue_vol_name', name);
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'Sign-in failed');
    } finally {
      setBusy(false);
      setPin('');
    }
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <div className="retro-floor" />
      <div className="mb-6 text-center"><Hexaware /><div className="mt-4"><EventTitle name={me.event_name} size="sm" /></div></div>
      <form onSubmit={submit} className="card space-y-4">
        <div className="text-center">
          <div className="label">{me.event_name}</div>
          <h1 className="font-head text-3xl uppercase">{manualGate ? 'Manual entry gate' : 'Entry gate'}</h1>
          <p className="text-sm">{manualGate
            ? 'For the manual-entry desk: scan passes and admit people by Employee ID. Sign in with your name and the manual-entry PIN.'
            : 'Volunteers sign in with their name and the gate PIN.'}</p>
        </div>
        {(manualGate ? !me.manual_pin_set : !me.pin_set) && (
          <p className="rounded-xl border-2 border-neon-orange bg-neon-yellow/30 p-3 text-sm">The organizer has not set a {manualGate ? 'manual-entry' : 'gate'} PIN yet.</p>
        )}
        <label className="block"><span className="label">Your name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" required />
        </label>
        <label className="block"><span className="label">{manualGate ? 'Manual-entry PIN' : 'Gate PIN'}</span>
          <input className="input text-center text-2xl tracking-[0.4em]" type="password" inputMode="numeric" pattern="[0-9]*"
            value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={12} required />
        </label>
        {err && <p role="alert" className="text-sm font-bold text-rose-700">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Start scanning ▶'}</button>
      </form>
    </main>
  );
}

/* ------------------------------------------------------------------ result overlay */
/** onManual is only given on /gate-manual. On /gate, red results send the person to the manual-entry desk. */
function ResultScreen({ r, onNext, onManual }: { r: Scan; onNext: () => void; onManual?: (empId?: string) => void }) {
  const green = r.result === 'allow';
  useEffect(() => {
    if (!green) return;
    const t = setTimeout(onNext, AUTO_NEXT_MS);
    return () => clearTimeout(t);
  }, [green, onNext]);
  const empId = 'emp_id' in r ? r.emp_id : undefined;
  return (
    <div className={`fixed inset-0 z-30 flex flex-col text-white ${green ? 'bg-[#00a86b]' : r.result === 'error' ? 'bg-[#c26a00]' : 'bg-[#d9184f]'}`}
      style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.10) 0 2px, transparent 2px 5px), radial-gradient(ellipse at 50% 35%, rgba(255,255,255,0.25), transparent 60%)' }}
      onClick={green ? onNext : undefined}>
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="font-head text-[96px] leading-none" style={{ textShadow: '0 0 24px rgba(255,255,255,0.7)' }}>{green ? '✓' : r.result === 'error' ? '!' : '✕'}</div>
        {r.result === 'allow' && (<>
          <div className="mt-2 font-head text-4xl tracking-widest" style={{ textShadow: '3px 3px 0 #0b0220' }}>ALLOW</div>
          <div className="mt-6 break-words font-head text-5xl uppercase leading-tight" style={{ textShadow: '3px 3px 0 #0b0220' }}>{r.name}</div>
          <div className="mt-3 font-mono text-2xl opacity-90">{r.emp_id}</div>
          {r.walk_in && <div className="mt-2 rounded-full bg-white/20 px-3 py-1 text-sm font-semibold">Walk-in (not on list)</div>}
          <div className="mt-4 text-lg opacity-90">Check the name matches the badge</div>
        </>)}
        {r.result === 'already' && (<>
          <div className="mt-2 font-head text-3xl" style={{ textShadow: '3px 3px 0 #0b0220' }}>ALREADY ENTERED</div>
          <div className="mt-4 font-head text-4xl uppercase">{r.name}</div>
          <div className="mt-2 font-mono text-xl opacity-90">{r.emp_id}</div>
          <div className="mt-4 text-2xl font-bold">at {fmtTime(r.entered_at)}{r.entered_by ? ` by ${r.entered_by}` : ''}</div>
        </>)}
        {r.result === 'not_registered' && (<>
          <div className="mt-2 font-head text-3xl" style={{ textShadow: '3px 3px 0 #0b0220' }}>NOT REGISTERED</div>
          <div className="mt-4 font-head text-4xl uppercase">{r.name}</div>
          <div className="mt-2 font-mono text-xl opacity-90">{r.emp_id}</div>
          <div className="mt-4 text-xl">{onManual ? 'Ask them to wait. Check the badge, then admit manually if allowed.' : 'Send them to the manual-entry desk.'}</div>
        </>)}
        {r.result === 'invalid' && (<>
          <div className="mt-2 font-head text-3xl" style={{ textShadow: '3px 3px 0 #0b0220' }}>NOT A VALID PASS</div>
          <div className="mt-4 text-xl">{onManual ? 'Ask for their employee ID and check them in manually.' : 'Scan again, or send them to the manual-entry desk.'}</div>
        </>)}
        {r.result === 'error' && (<>
          <div className="mt-2 font-head text-3xl" style={{ textShadow: '3px 3px 0 #0b0220' }}>COULD NOT CHECK</div>
          <div className="mt-4 text-xl">{r.message}</div>
        </>)}
      </div>
      <div className="grid gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {onManual && !green && r.result !== 'already' && (
          <button className="btn w-full border-2 border-night-950 bg-paper py-5 text-xl text-night-950" onClick={(e) => { e.stopPropagation(); onManual(empId); }}>Enter ID manually</button>
        )}
        <button className="btn w-full bg-night-950/40 py-5 text-2xl text-white ring-2 ring-white/70" onClick={(e) => { e.stopPropagation(); onNext(); }}>
          Next scan
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ manual entry */
function Manual({ initialId, onClose, onAdmitted, onSignedOut }: { initialId?: string; onClose: () => void; onAdmitted: (r: Scan) => void; onSignedOut: () => void }) {
  const [empId, setEmpId] = useState(initialId ?? '');
  const [found, setFound] = useState<Lookup | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const signedOutRef = useRef(onSignedOut);
  signedOutRef.current = onSignedOut;

  const find = useCallback(async (id: string) => {
    setErr('');
    setFound(null);
    if (id.length < 4) return setErr('Enter the employee ID from the badge');
    setBusy(true);
    try { setFound(await api<Lookup>('/api/gate/lookup', { body: { emp_id: id } })); }
    catch (x) {
      if (x instanceof ApiError && x.status === 401) return signedOutRef.current();
      setErr(x instanceof ApiError ? x.message : 'Lookup failed');
    }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { if (initialId) void find(initialId); }, [initialId, find]);

  async function admit() {
    if (!found) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api<Scan>('/api/gate/admit', { body: { emp_id: found.emp_id, name: found.found ? null : name, note: note || null } });
      onAdmitted(r);
    } catch (x) {
      if (x instanceof ApiError && x.status === 401) return onSignedOut();
      setErr(x instanceof ApiError ? x.message : 'Could not admit');
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-night-950">
      <div className="mx-auto max-w-md space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-head text-2xl uppercase text-neon-yellow">Manual entry</h2>
          <button className="btn-secondary px-3 py-2 text-sm" onClick={onClose}>Back to scan</button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void find(empId); }} className="flex gap-2">
          <input className="input flex-1 text-center text-2xl tracking-widest" inputMode="numeric" pattern="[0-9]*" maxLength={15}
            placeholder="Employee ID" value={empId} onChange={(e) => { setEmpId(e.target.value.replace(/\D/g, '')); setFound(null); }} autoFocus={!initialId} />
          <button className="btn-primary" disabled={busy}>Find</button>
        </form>
        {found && (
          <div className="card space-y-3">
            {found.found ? (<>
              <div className="font-head text-3xl uppercase">{found.name}</div>
              <div className="font-mono text-lg">{found.emp_id}</div>
              <div className={`inline-block rounded-full px-3 py-1 text-sm font-bold ${found.registered ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                {found.registered ? 'Registered' : 'Not registered (Status No)'}
              </div>
              {found.entered_at && <div className="rounded-xl bg-rose-50 p-3 font-semibold text-rose-800">Already entered at {fmtTime(found.entered_at)}{found.entered_by ? ` by ${found.entered_by}` : ''}</div>}
            </>) : (<>
              <div className="rounded-xl bg-amber-50 p-3 text-amber-900"><b>Not on the list.</b> Check their badge and type the name exactly as printed.</div>
              <label className="block"><span className="label">Name on badge</span>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
              </label>
            </>)}
            {!found.entered_at && (<>
              <label className="block"><span className="label">Note (optional)</span>
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. badge checked, approved by HR" />
              </label>
              <button className="btn w-full bg-[#00a86b] py-4 text-xl text-white" disabled={busy || (!found.found && name.trim().length < 2)} onClick={admit}>
                {busy ? 'Saving…' : `Admit ${found.found ? found.name : name || ''}`.trim()}
              </button>
            </>)}
          </div>
        )}
        {err && <p role="alert" className="font-bold text-neon-pink">{err}</p>}
        <p className="text-xs text-white/60">Every manual entry is recorded with your name.</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ stats */
function StatsPanel({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    const load = () => api<Stats>('/api/gate/stats').then(setS).catch(() => {});
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="fixed inset-0 z-40 bg-slate-900/60 p-4" onClick={onClose}>
      <div className="card mx-auto mt-16 max-w-sm" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 font-head text-2xl uppercase">Attendance</h2>
        {!s ? <p>Loading…</p> : (
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl bg-emerald-50 p-3"><div className="text-4xl font-black text-emerald-700">{s.entered}</div><div className="text-sm">Entered</div></div>
            <div className="rounded-xl bg-slate-100 p-3"><div className="text-4xl font-black">{s.registered}</div><div className="text-sm">Registered</div></div>
            <div className="rounded-xl bg-slate-50 p-3"><div className="text-2xl font-bold">{s.by_scan}</div><div className="text-sm">By QR</div></div>
            <div className="rounded-xl bg-slate-50 p-3"><div className="text-2xl font-bold">{s.by_manual}</div><div className="text-sm">Manual</div></div>
            <div className="col-span-2 rounded-xl bg-brand-50 p-3"><div className="text-2xl font-bold">{s.mine}</div><div className="text-sm">Admitted by you</div></div>
          </div>
        )}
        <button className="btn-secondary mt-4 w-full" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ scanner */
export default function GateScreen({ manualGate }: { manualGate: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<'scanning' | 'checking' | 'result'>('scanning');
  const [result, setResult] = useState<Scan | null>(null);
  const [manual, setManual] = useState<{ id?: string } | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [camError, setCamError] = useState('');
  const [count, setCount] = useState<{ entered: number; registered: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  const pausedRef = useRef(false); // manual/stats open
  // On /gate-manual a phone signed in with only the ordinary gate PIN must sign in again with the manual-entry PIN.
  const ready = !!me?.signed_in && (!manualGate || !!me.manual);
  const lastRef = useRef<LastScan>(NO_SCAN);

  modeRef.current = mode;
  pausedRef.current = !!manual || showStats;

  const loadMe = useCallback(() => api<Me>('/api/gate/me').then(setMe).catch(() => setMe({ signed_in: false, name: null, event_name: 'Utsav', pin_set: true, manual_pin_set: true })), []);
  useEffect(() => { void loadMe(); }, [loadMe]);

  // Live counter for the top-right badge: refreshed every 5 s and right after every result.
  const refreshCount = useCallback(() => {
    api<Stats>('/api/gate/stats').then((s) => setCount({ entered: s.entered, registered: s.registered })).catch(() => {});
  }, []);
  useEffect(() => {
    if (!ready) return;
    refreshCount();
    const t = setInterval(() => { if (document.visibilityState === 'visible') refreshCount(); }, 5000);
    return () => clearInterval(t);
  }, [ready, refreshCount]);

  const next = useCallback(() => {
    // Closing a red screen lets the same pass be scanned again almost at once.
    if (!lastRef.current.green) lastRef.current = { ...lastRef.current, closedAt: Date.now() };
    setResult(null);
    setMode('scanning');
  }, []);

  const show = useCallback((r: Scan) => {
    beep(r.result === 'allow');
    if (r.result === 'allow') {
      setCount((c) => (c ? { ...c, entered: c.entered + 1 } : c));
      refreshCount();
    }
    setResult(r);
    setMode('result');
  }, [refreshCount]);

  const onCode = useCallback(async (code: string) => {
    if (!shouldProcess(code, Date.now(), modeRef.current, lastRef.current)) return;
    if (!code.startsWith('UE1.')) {
      lastRef.current = { code, at: Date.now(), green: false, closedAt: null };
      return show({ result: 'invalid' });
    }
    modeRef.current = 'checking';
    setResult(null);
    setMode('checking');
    try {
      const r = await api<Scan>('/api/gate/scan', { body: { token: code } });
      lastRef.current = { code, at: Date.now(), green: r.result === 'allow', closedAt: null };
      show(r);
    } catch (x) {
      lastRef.current = NO_SCAN; // allow an immediate retry
      if (x instanceof ApiError && x.status === 401) { setMode('scanning'); void loadMe(); return; }
      show({ result: 'error', message: x instanceof ApiError ? x.message : 'Network problem. Scan again.' });
    }
  }, [show, loadMe]);

  // Camera + decode loop. The camera keeps running the whole time, so "Next scan" is instant.
  useEffect(() => {
    if (!ready) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    let raf = 0;
    let lastJsqr = 0;
    let decoding = false;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let jsQR: typeof import('jsqr').default | null = null;
    const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setCamError('');
      } catch {
        setCamError(manualGate ? 'Camera not available. Allow camera access for this site, or use manual entry.' : 'Camera not available. Allow camera access for this site, or send people to the manual-entry desk.');
        return;
      }
      if (!detector) jsQR = (await import('jsqr')).default;
      try { wakeLock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* optional */ }
      raf = requestAnimationFrame(tick);
    }

    async function tick(ts: number) {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      const v = videoRef.current;
      // Keeps decoding behind a result screen too, so the next person's pass replaces it without a tap.
      if (decoding || !v || v.readyState < 2 || modeRef.current === 'checking' || pausedRef.current) return;
      decoding = true;
      try {
        let text: string | null = null;
        if (detector) {
          const codes = await detector.detect(v);
          text = codes[0]?.rawValue ?? null;
        } else if (jsQR && ts - lastJsqr > 60) {
          lastJsqr = ts;
          const scale = Math.min(1, 640 / v.videoWidth);
          const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
          const c = (canvasRef.current ??= document.createElement('canvas'));
          c.width = w; c.height = h;
          const ctx = c.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          text = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
        }
        if (text && (modeRef.current as string) !== 'checking' && !pausedRef.current) void onCode(text.trim());
      } catch { /* frame not ready */ } finally {
        decoding = false;
      }
    }

    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      void wakeLock?.release().catch(() => {});
    };
  }, [ready, onCode]);

  if (!me) return <main className="flex min-h-dvh items-center justify-center font-head text-neon-cyan">Loading…</main>;
  if (!ready) return <Login me={me} manualGate={manualGate} onDone={loadMe} />;

  async function signOut() {
    await api('/api/gate/logout', { body: {} }).catch(() => {});
    void loadMe();
  }

  return (
    <main className="fixed inset-0 bg-night-950 text-white" onPointerDown={unlockAudio}>
      <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-cover" />
      {/* aiming frame */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="aspect-square w-[70vmin] rounded-3xl border-4 border-neon-pink shadow-[0_0_0_9999px_rgba(11,2,32,0.45),0_0_24px_#ff2a6d]" />
      </div>
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div>
          <div className="mavericks text-xl">{me.event_name.split(' ')[0]}</div>
          <div className="font-head text-xs uppercase tracking-widest text-neon-cyan">{manualGate ? 'Manual gate' : 'Gate'} · {me.name}</div>
          <button className="mt-1 rounded-md bg-white/15 px-2 py-1 text-xs" onClick={signOut}>Sign out</button>
        </div>
        <button onClick={() => setShowStats(true)} className="rounded-xl bg-night-950/80 px-3 py-1.5 text-right ring-2 ring-neon-cyan/70" style={{ boxShadow: '0 0 14px rgba(5,217,232,0.45)' }} aria-label="Checked in out of expected">
          <div className="font-head text-2xl tabular-nums leading-tight">
            <span className="text-neon-yellow" style={{ textShadow: '0 0 10px #ffd319' }}>{count ? count.entered.toLocaleString() : '…'}</span>
            <span className="text-base font-semibold text-white/70"> / {count ? count.registered.toLocaleString() : '…'}</span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-white/70">checked in / expected</div>
        </button>
      </div>
      {mode === 'checking' && (
        <div className="absolute inset-x-0 top-1/2 flex justify-center">
          <div className="rounded-full bg-night-950/80 px-5 py-2 font-head text-lg text-neon-cyan">Checking…</div>
        </div>
      )}
      {camError && <div className="absolute inset-x-4 top-24 rounded-xl bg-amber-500 p-4 text-center font-semibold text-black">{camError}</div>}
      <div className={`absolute inset-x-0 bottom-0 grid ${manualGate ? 'grid-cols-2' : 'grid-cols-1'} gap-3 bg-gradient-to-t from-black/80 to-transparent p-4 pb-[max(1rem,env(safe-area-inset-bottom))]`}>
        {manualGate && <button className="btn-secondary py-4" onClick={() => setManual({})}>Manual entry</button>}
        <button className="btn-primary py-4" onClick={() => setShowStats(true)}>Attendance</button>
      </div>
      {mode === 'result' && result && <ResultScreen r={result} onNext={next} onManual={manualGate ? (id) => { setManual({ id }); next(); } : undefined} />}
      {manualGate && manual && <Manual initialId={manual.id} onClose={() => setManual(null)} onAdmitted={(r) => { setManual(null); lastRef.current = { ...lastRef.current, green: true, at: Date.now(), closedAt: null }; show(r); }} onSignedOut={() => { setManual(null); void loadMe(); }} />}
      {showStats && <StatsPanel onClose={() => setShowStats(false)} />}
    </main>
  );
}
