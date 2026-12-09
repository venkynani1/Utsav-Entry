/** Shared retro branding pieces for Mavericks Utsav 2026 (Hexaware). */

/** "Mavericks Utsav 2026" → neon first word + chrome rest. */
export function EventTitle({ name, size = 'lg' }: { name: string; size?: 'sm' | 'lg' | 'xl' }) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const big = { sm: 'text-3xl', lg: 'text-5xl', xl: 'text-7xl' }[size];
  const small = { sm: 'text-lg', lg: 'text-2xl', xl: 'text-4xl' }[size];
  return (
    <div className="text-center">
      <div className={`mavericks ${big}`}>{first}</div>
      {rest.length > 0 && <div className={`chrome mt-1 ${small} tracking-[0.18em]`}>{rest.join(' ')}</div>}
    </div>
  );
}

export function Hexaware({ className = '' }: { className?: string }) {
  return <div className={`hexaware ${className}`}>Hexaware</div>;
}
