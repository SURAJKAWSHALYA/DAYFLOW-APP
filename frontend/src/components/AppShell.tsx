'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  CalendarDays,
  CheckSquare,
  Flame,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Target,
  Timer,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { apiFetch } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/tasks', label: 'My Tasks', icon: CheckSquare },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/planner', label: 'Daily Planner', icon: Sparkles },
  { href: '/focus', label: 'Focus Room', icon: Timer },
  { href: '/habits', label: 'Habits', icon: Flame },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/projects', label: 'Projects', icon: FolderKanban },
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/notes', label: 'Notes', icon: NotebookPen },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState('MEDIUM');
  const [quickMinutes, setQuickMinutes] = useState('30');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState('');

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user?.id) return;
    apiFetch<{ unreadCount: number }>('/notifications')
      .then((res) => setUnreadCount(res.unreadCount))
      .catch(() => {});
  }, [user?.id]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-df-bg text-df-muted">
        <div className="animate-pulse text-sm font-medium">Loading DAYFLOW...</div>
      </div>
    );
  }

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    setQuickSaving(true);
    setQuickError('');
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: quickTitle.trim(),
          priority: quickPriority,
          estimatedMinutes: Number(quickMinutes) || 30,
        }),
      });
      setQuickTitle('');
      setQuickOpen(false);
      window.dispatchEvent(new CustomEvent('dayflow:data-changed'));
      router.refresh();
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setQuickSaving(false);
    }
  };

  const handleToggleTheme = () => {
    const nextTheme = resolvedTheme === 'dark' ? 'LIGHT' : 'DARK';
    setTheme(nextTheme);
    if (user) {
      apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ theme: nextTheme }),
      }).catch(() => {});
    }
  };

  return (
    <div className="flex min-h-screen bg-df-bg text-df-text">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-df-border bg-df-sidebar lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-df-border px-6">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-df-primary text-white font-bold">
            D
          </div>
          <div>
            <div className="text-base font-bold tracking-tight">DAYFLOW</div>
            <div className="text-[11px] text-df-muted">Your Life. Your Time.</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-df-primary/15 text-df-primary'
                    : 'text-df-muted hover:bg-df-card hover:text-df-text'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-df-border p-4">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{user.displayName}</p>
              <p className="truncate text-xs text-df-muted">{user.timezone}</p>
            </div>
            <button
              onClick={() => logout().then(() => router.push('/login'))}
              title="Logout"
              className="rounded-lg p-2 text-df-muted hover:bg-df-card hover:text-df-error"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-df-sidebar p-4">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-lg font-bold">DAYFLOW</span>
              <button onClick={() => setMobileOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-df-primary/15 text-df-primary'
                        : 'text-df-muted hover:bg-df-card hover:text-df-text'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-df-border bg-df-sidebar/90 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-df-muted hover:bg-df-card lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link
              href="/tasks"
              className="hidden items-center gap-2 rounded-lg border border-df-border bg-df-bg px-3 py-1.5 text-sm text-df-muted hover:text-df-text sm:flex"
            >
              <Search className="h-4 w-4" />
              <span>Search tasks...</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setQuickOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-df-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Quick Add</span>
            </button>

            <button
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="rounded-lg border border-df-border p-2 text-df-muted hover:text-df-text"
              title="Toggle theme"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <Link
              href="/settings#notifications"
              className="relative rounded-lg border border-df-border p-2 text-df-muted hover:text-df-text"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-df-error text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-df-border bg-df-sidebar py-2 lg:hidden">
        {[
          { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
          { href: '/tasks', label: 'Tasks', icon: CheckSquare },
          { href: '/calendar', label: 'Calendar', icon: CalendarDays },
          { href: '/focus', label: 'Focus', icon: Timer },
          { href: '/planner', label: 'Plan', icon: Sparkles },
        ].map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 text-[11px] ${
                active ? 'text-df-primary font-semibold' : 'text-df-muted'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Quick Add Modal */}
      {quickOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-df-border bg-df-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Quick Add Task</h2>
              <button onClick={() => setQuickOpen(false)} className="text-df-muted hover:text-df-text">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleQuickAdd} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">Task Title</label>
                <input
                  type="text"
                  required
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder="What needs to be done?"
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm focus:border-df-primary focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-df-muted">Priority</label>
                  <select
                    value={quickPriority}
                    onChange={(e) => setQuickPriority(e.target.value)}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                  >
                    <option value="CRITICAL">Critical</option>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-df-muted">Est. Minutes</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={quickMinutes}
                    onChange={(e) => setQuickMinutes(e.target.value)}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickOpen(false)}
                  className="rounded-lg border border-df-border px-4 py-2 text-sm text-df-muted hover:text-df-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={quickSaving}
                  className="rounded-lg bg-df-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {quickSaving ? 'Saving...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
