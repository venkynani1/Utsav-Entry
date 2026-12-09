'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** Printable poster with the self check-in QR. The QR only holds the public /checkin link. */
export default function Poster() {
  const [src, setSrc] = useState('');
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = `${window.location.origin}/checkin`;
    setUrl(u);
    QRCode.toDataURL(u, { errorCorrectionLevel: 'H', margin: 1, width: 1000, color: { dark: '#0b0220', light: '#ffffff' } }).then(setSrc);
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center gap-6 p-8 text-center">
      <div className="retro-floor" />
      <div className="hexaware text-base">Hexaware presents</div>
      <div className="mavericks text-7xl">Mavericks</div>
      <div className="chrome -mt-2 text-4xl tracking-[0.2em]">Utsav 2026</div>
      <div className="retro-sun" />
      <h1 className="font-head text-3xl uppercase text-neon-yellow" style={{ textShadow: '0 0 12px #ffd319' }}>Scan to get your entry pass</h1>
      {src && (
        <div className="rounded-3xl border-4 border-night-950 bg-white p-4" style={{ boxShadow: '10px 10px 0 #ff2a6d, 0 0 40px rgba(255,42,109,0.5)' }}>
          <img src={src} alt="Check-in QR code" className="w-[min(70vw,380px)]" />
        </div>
      )}
      <p className="text-xl">Enter your employee ID, then show the pass at the entrance.</p>
      <p className="font-mono text-sm text-neon-cyan">{url}</p>
      <button className="no-print btn-primary" onClick={() => window.print()}>Print poster</button>
    </main>
  );
}
