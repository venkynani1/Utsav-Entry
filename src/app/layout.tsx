import type { Metadata, Viewport } from 'next';
import '@fontsource/monoton';
import '@fontsource/bungee';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mavericks Utsav 2026 · Hexaware',
  description: 'Entry passes for Mavericks Utsav 2026',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#140433' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
