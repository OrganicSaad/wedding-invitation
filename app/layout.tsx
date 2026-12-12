import type { Metadata } from 'next';
import '@fontsource-variable/cormorant-garamond';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-arabic';
import './globals.css';

export const metadata: Metadata = {
  title: 'دعوة زفاف | Wedding Invitation',
  description: 'Wedding invitation · 17 December 2026 · Kuwait',
  formatDetection: { telephone: false, date: false, address: false },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar"><body>{children}</body></html>;
}
