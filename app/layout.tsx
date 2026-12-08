import type { Metadata, Viewport } from 'next';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';

import './globals.css';

export const metadata: Metadata = {
  title: 'Document Agent — citation-first RAG',
  description:
    'Ask questions across your PDFs and get answers with verifiable page-level citations, multi-step retrieval and memory.',
  applicationName: 'Document Agent',
  authors: [{ name: 'Document Agent' }],
  openGraph: {
    title: 'Document Agent',
    description: 'Citation-first document Q&A: multi-step retrieval, verification and memory.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0e13' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
