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
    QRCode.toDataURL(u, { errorCorrectionLevel: 'H', margin: 2, width: 1000 }).then(setSrc);
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center gap-6 bg-white p-8 text-center">
      <div className="text-2xl font-semibold uppercase tracking-widest text-brand-700">Hexaware Utsav</div>
      <h1 className="text-5xl font-black">Scan to get your entry pass</h1>
      {src && <img src={src} alt="Check-in QR code" className="w-full max-w-md" />}
      <p className="text-2xl">Enter your employee ID, then show the pass at the entrance.</p>
      <p className="font-mono text-lg text-slate-500">{url}</p>
      <button className="no-print btn-primary" onClick={() => window.print()}>Print</button>
    </main>
  );
}
