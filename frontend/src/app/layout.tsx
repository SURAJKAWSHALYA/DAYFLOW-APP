import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import { ThemeProvider } from '@/lib/theme-context';

export const metadata: Metadata = {
  title: 'DAYFLOW – Your Life. Your Time. Your Progress.',
  description:
    'Personal Life Management & Productivity System for tasks, schedules, daily planning, focus, habits, goals, projects, and analytics.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#22C55E',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-df-bg text-df-text antialiased">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
