'use client';

import React, { useEffect, useState } from 'react';
import { Bell, Download, RotateCcw, Save, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button, ConfirmDialog, ErrorState, Input, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { detectBrowserTimeZone, isValidIanaTimeZone } from '@/lib/date-utils';
import { ThemeMode, useTheme } from '@/lib/theme-context';

interface DemoStatus {
  enabled: boolean;
  active: boolean;
  demoEmail: string;
  seeded: boolean;
  lastSeededAt: string | null;
  counts: {
    projects: number;
    tasks: number;
    schedules: number;
    reminders: number;
    habits: number;
    dailyReviews: number;
    notifications: number;
    total: number;
  };
}

export default function SettingsPage() {
  const { user, logout, refreshUser, loginDemo } = useAuth();
  const { success, error: showToastError } = useToast();
  const { theme, setTheme } = useTheme();
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState(() => detectBrowserTimeZone());
  const [weekStartsOn, setWeekStartsOn] = useState<'MONDAY' | 'SUNDAY'>('MONDAY');
  const [timeFormat, setTimeFormat] = useState<'12H' | '24H'>('24H');
  const [workDayStart, setWorkDayStart] = useState('08:00');
  const [workDayEnd, setWorkDayEnd] = useState('22:00');
  const [dailyFocusTarget, setDailyFocusTarget] = useState(120);
  const [activePersona, setActivePersona] = useState<
    'GENERAL' | 'STUDENT' | 'EMPLOYEE' | 'FREELANCER' | 'ENTREPRENEUR'
  >('GENERAL');
  const [enabledPersonas, setEnabledPersonas] = useState<string[]>(['GENERAL']);
  const [workflowSpaceFilter, setWorkflowSpaceFilter] = useState<
    'ALL' | 'PERSONAL' | 'PROFESSIONAL'
  >('ALL');
  const [planningTime, setPlanningTime] = useState('21:00');
  const [morningSummaryTime, setMorningSummaryTime] = useState('07:30');
  const [dailyPlanningEnabled, setDailyPlanningEnabled] = useState(true);
  const [morningSummaryEnabled, setMorningSummaryEnabled] = useState(true);
  const [habitRemindersEnabled, setHabitRemindersEnabled] = useState(true);
  const [overdueAlertsEnabled, setOverdueAlertsEnabled] = useState(true);
  const [weeklyReviewEnabled, setWeeklyReviewEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [quietHoursStart, setQuietHoursStart] = useState('');
  const [quietHoursEnd, setQuietHoursEnd] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pushStatus, setPushStatus] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const loadDemoStatus = async () => {
    try {
      const res = await apiFetch<DemoStatus>('/demo/me-status');
      setDemoStatus(res);
    } catch {
      // Demo mode disabled or unavailable
    }
  };

  useEffect(() => {
    if (user) {
      void loadDemoStatus();
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setTimezone(user.timezone);
    setWeekStartsOn((user.preferences?.weekStartsOn as 'MONDAY' | 'SUNDAY') ?? 'MONDAY');
    setTimeFormat((user.preferences?.timeFormat as '12H' | '24H') ?? '24H');
    setWorkDayStart(user.preferences?.workDayStart ?? '08:00');
    setWorkDayEnd(user.preferences?.workDayEnd ?? '22:00');
    setDailyFocusTarget(user.preferences?.dailyFocusTarget ?? 120);
    setActivePersona(user.preferences?.activePersona ?? 'GENERAL');
    setEnabledPersonas(user.preferences?.enabledPersonas ?? [user.preferences?.activePersona ?? 'GENERAL']);
    setWorkflowSpaceFilter(user.preferences?.workflowSpaceFilter ?? 'ALL');
    setPlanningTime(user.notificationPreferences?.planningTime ?? '21:00');
    setMorningSummaryTime(user.notificationPreferences?.morningSummaryTime ?? '07:30');
    setDailyPlanningEnabled(user.notificationPreferences?.dailyPlanningEnabled ?? true);
    setMorningSummaryEnabled(user.notificationPreferences?.morningSummaryEnabled ?? true);
    setHabitRemindersEnabled(user.notificationPreferences?.habitRemindersEnabled ?? true);
    setOverdueAlertsEnabled(user.notificationPreferences?.overdueAlertsEnabled ?? true);
    setWeeklyReviewEnabled(user.notificationPreferences?.weeklyReviewEnabled ?? true);
    setSoundEnabled(user.notificationPreferences?.soundEnabled ?? true);
    setQuietHoursStart(user.notificationPreferences?.quietHoursStart ?? '');
    setQuietHoursEnd(user.notificationPreferences?.quietHoursEnd ?? '');
  }, [user]);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    return Uint8Array.from(rawData, (char) => char.charCodeAt(0));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved('');
    setError('');

    const trimmedName = displayName.trim();
    const trimmedTz = timezone.trim();
    if (!trimmedName) {
      setError('Display name is required.');
      return;
    }
    if (!trimmedTz || !isValidIanaTimeZone(trimmedTz)) {
      setError('Please enter a valid IANA timezone (e.g. America/New_York, Europe/London, UTC).');
      return;
    }
    const focusTarget = Number(dailyFocusTarget);
    if (!Number.isInteger(focusTarget) || focusTarget < 15 || focusTarget > 720) {
      setError('Daily focus target must be an integer between 15 and 720 minutes.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(workDayStart) || !/^\d{2}:\d{2}$/.test(workDayEnd)) {
      setError('Work day start and end must be in HH:mm format.');
      return;
    }
    if (workDayStart >= workDayEnd) {
      setError('Work day end must be after work day start.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(planningTime) || !/^\d{2}:\d{2}$/.test(morningSummaryTime)) {
      setError('Planning time and morning summary time must be in HH:mm format.');
      return;
    }
    if ((quietHoursStart && !quietHoursEnd) || (!quietHoursStart && quietHoursEnd)) {
      setError('Provide both Quiet Start and Quiet End, or leave both blank.');
      return;
    }

    setSaving(true);
    try {
      await Promise.all([
        apiFetch('/users/me', {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: trimmedName,
            timezone: trimmedTz,
            theme,
            weekStartsOn,
            timeFormat,
            workDayStart,
            workDayEnd,
            dailyFocusTarget: focusTarget,
            activePersona,
            enabledPersonas: Array.from(new Set([activePersona, ...enabledPersonas])),
            workflowSpaceFilter,
          }),
        }),
        apiFetch('/users/me/notifications', {
          method: 'PATCH',
          body: JSON.stringify({
            planningTime,
            morningSummaryTime,
            dailyPlanningEnabled,
            morningSummaryEnabled,
            habitRemindersEnabled,
            overdueAlertsEnabled,
            weeklyReviewEnabled,
            soundEnabled,
            quietHoursStart: quietHoursStart || null,
            quietHoursEnd: quietHoursEnd || null,
          }),
        }),
      ]);
      await refreshUser();
      setSaved('Settings saved successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    setError('');
    try {
      const data = await apiFetch<Record<string, unknown>>('/users/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dayflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export personal data.');
    }
  };

  const handleEnablePush = async () => {
    setPushStatus('');
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        setPushStatus('Browser does not support Web Push notifications.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushStatus('Notification permission denied by browser.');
        return;
      }
      const vapid = await apiFetch<{ configured: boolean; publicKey: string | null }>(
        '/notifications/vapid-public-key',
      );
      if (!vapid.configured || !vapid.publicKey) {
        setPushStatus('Browser permission granted. In-app notifications active (VAPID keys not configured on server).');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
      const json = sub.toJSON();
      await apiFetch('/notifications/push-subscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      setPushStatus('Web Push notifications enabled!');
    } catch (err) {
      setPushStatus(err instanceof Error ? err.message : 'Failed to enable Web Push notifications.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaved('');
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }
    setChangingPassword(true);
    try {
      await apiFetch('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSaved('Password changed successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
          <p className="text-sm text-df-muted">
            Configure your profile, timezone, theme, notifications, and data backup.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-df-error/40 bg-df-error/10 p-3 text-sm text-df-error"
          >
            {error}
          </div>
        )}
        {saved && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-df-primary/40 bg-df-primary/10 p-3 text-sm text-df-primary"
          >
            {saved}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-df-border bg-df-card p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Timezone</label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Theme</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              >
                <option value="DARK">Dark</option>
                <option value="LIGHT">Light</option>
                <option value="SYSTEM">System Default</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">
                Daily Focus Target (minutes)
              </label>
              <input
                type="number"
                min={15}
                max={720}
                value={dailyFocusTarget}
                onChange={(e) => setDailyFocusTarget(Number(e.target.value))}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Week Starts On</label>
              <select
                value={weekStartsOn}
                onChange={(e) => setWeekStartsOn(e.target.value as 'MONDAY' | 'SUNDAY')}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              >
                <option value="MONDAY">Monday</option>
                <option value="SUNDAY">Sunday</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Time Format</label>
              <select
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value as '12H' | '24H')}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              >
                <option value="24H">24-hour (14:30)</option>
                <option value="12H">12-hour (2:30 PM)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Work Day Start</label>
              <input
                type="time"
                value={workDayStart}
                onChange={(e) => setWorkDayStart(e.target.value)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Work Day End</label>
              <input
                type="time"
                value={workDayEnd}
                onChange={(e) => setWorkDayEnd(e.target.value)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-df-border pt-5">
            <h2 className="text-base font-semibold">Productivity Persona &amp; Combined Workflows</h2>
            <p className="text-xs text-df-muted">
              Choose your active productivity mode and optionally combine personal with academic or professional workflows.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">
                  Active Productivity Mode
                </label>
                <select
                  aria-label="Active Productivity Mode"
                  value={activePersona}
                  onChange={(e) => {
                    const next = e.target.value as
                      | 'GENERAL'
                      | 'STUDENT'
                      | 'EMPLOYEE'
                      | 'FREELANCER'
                      | 'ENTREPRENEUR';
                    setActivePersona(next);
                    if (!enabledPersonas.includes(next)) {
                      setEnabledPersonas((prev) => [...prev, next]);
                    }
                  }}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                >
                  <option value="GENERAL">General Personal Productivity</option>
                  <option value="STUDENT">Student Mode</option>
                  <option value="EMPLOYEE">Employee / Professional Mode</option>
                  <option value="FREELANCER">Freelancer Mode</option>
                  <option value="ENTREPRENEUR">Entrepreneur Mode</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">
                  Default Workflow Filter
                </label>
                <select
                  aria-label="Default Workflow Filter"
                  value={workflowSpaceFilter}
                  onChange={(e) =>
                    setWorkflowSpaceFilter(e.target.value as 'ALL' | 'PERSONAL' | 'PROFESSIONAL')
                  }
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                >
                  <option value="ALL">Combined (Personal + Work/Study)</option>
                  <option value="PROFESSIONAL">Work / Study / Client Only</option>
                  <option value="PERSONAL">Personal Only</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              {(
                [
                  ['GENERAL', 'General Personal'],
                  ['STUDENT', 'Student'],
                  ['EMPLOYEE', 'Employee / Work'],
                  ['FREELANCER', 'Freelancer'],
                  ['ENTREPRENEUR', 'Entrepreneur'],
                ] as const
              ).map(([code, label]) => (
                <label key={code} className="flex items-center gap-1.5 rounded-lg border border-df-border bg-df-bg px-2.5 py-1.5">
                  <input
                    type="checkbox"
                    checked={enabledPersonas.includes(code) || activePersona === code}
                    disabled={activePersona === code}
                    onChange={(e) => {
                      setEnabledPersonas((prev) =>
                        e.target.checked
                          ? Array.from(new Set([...prev, code]))
                          : prev.filter((item) => item !== code),
                      );
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div id="notifications" className="scroll-mt-20 space-y-3 border-t border-df-border pt-5">
            <h2 className="text-base font-semibold">Notifications & Daily Planning</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dailyPlanningEnabled}
                  onChange={(e) => setDailyPlanningEnabled(e.target.checked)}
                />
                <span>Daily Planning Reminder</span>
              </label>
              <div>
                <label className="mb-1 block text-xs text-df-muted">Planning Time</label>
                <input
                  type="time"
                  value={planningTime}
                  onChange={(e) => setPlanningTime(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={morningSummaryEnabled}
                  onChange={(e) => setMorningSummaryEnabled(e.target.checked)}
                />
                <span>Morning Daily Summary</span>
              </label>
              <div>
                <label className="mb-1 block text-xs text-df-muted">Morning Summary Time</label>
                <input
                  type="time"
                  value={morningSummaryTime}
                  onChange={(e) => setMorningSummaryTime(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={habitRemindersEnabled}
                  onChange={(e) => setHabitRemindersEnabled(e.target.checked)}
                />
                <span>Habit Reminders</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={overdueAlertsEnabled}
                  onChange={(e) => setOverdueAlertsEnabled(e.target.checked)}
                />
                <span>Overdue Task Alerts</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={weeklyReviewEnabled}
                  onChange={(e) => setWeeklyReviewEnabled(e.target.checked)}
                />
                <span>Weekly Review Reminder</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
                <span>Notification Sound</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-df-muted">Quiet Start</label>
                  <input
                    type="time"
                    value={quietHoursStart}
                    onChange={(e) => setQuietHoursStart(e.target.value)}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-2 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-df-muted">Quiet End</label>
                  <input
                    type="time"
                    value={quietHoursEnd}
                    onChange={(e) => setQuietHoursEnd(e.target.value)}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-2 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleEnablePush}
              className="inline-flex items-center gap-2 rounded-lg border border-df-border px-3 py-2 text-xs font-medium hover:bg-df-bg"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Enable Browser Web Push</span>
            </button>
            {pushStatus && <p className="text-xs text-df-muted">{pushStatus}</p>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-df-border pt-5">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-lg border border-df-border px-4 py-2 text-sm font-medium hover:bg-df-bg"
            >
              <Download className="h-4 w-4" />
              <span>Export Personal Data (JSON)</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-df-primary px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </form>

        <section
          aria-label="Security and Session"
          className="space-y-4 rounded-xl border border-df-border bg-df-card p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-df-primary" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold">Security & Active Session</h2>
                <p className="text-xs text-df-muted">
                  Signed in as {user?.email ?? 'unknown'} · Refresh tokens rotate on use.
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => logout()}>
              Sign Out
            </Button>
          </div>

          <form onSubmit={handleChangePassword} className="grid gap-3 border-t border-df-border pt-4 sm:grid-cols-3">
            <Input
              label="Current Password"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <Input
              label="New Password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Input
              label="Confirm New Password"
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
            />
            <div className="sm:col-span-3 flex justify-end">
              <Button type="submit" variant="secondary" size="sm" loading={changingPassword}>
                Update Password
              </Button>
            </div>
          </form>
        </section>

        {demoStatus?.enabled && (
          <section
            id="demo"
            aria-label="Demo Workspace and Sample Data"
            className="space-y-4 rounded-xl border border-df-border bg-df-card p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-500" aria-hidden="true" />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold">Demo Workspace & Sample Data</h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        demoStatus.active
                          ? 'bg-amber-500/15 text-amber-500'
                          : 'border border-df-border text-df-muted'
                      }`}
                    >
                      {demoStatus.active ? 'DEMO MODE ACTIVE' : 'DEMO MODE INACTIVE'}
                    </span>
                  </div>
                  <p className="text-xs text-df-muted">
                    Isolated demo account: <span className="font-mono">{demoStatus.demoEmail}</span> · Real user data is never modified.
                  </p>
                </div>
              </div>
              {!demoStatus.active && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={demoBusy}
                  onClick={async () => {
                    setDemoBusy(true);
                    setDemoError('');
                    try {
                      await loginDemo();
                      await loadDemoStatus();
                      success('Switched to Demo Workspace (Alex Morgan)');
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : 'Failed to switch to demo';
                      setDemoError(msg);
                      showToastError(msg);
                    } finally {
                      setDemoBusy(false);
                    }
                  }}
                >
                  Switch to Demo Account
                </Button>
              )}
            </div>

            {demoError && <ErrorState message={demoError} onRetry={loadDemoStatus} />}

            <div className="grid gap-3 rounded-lg border border-df-border bg-df-bg p-4 text-xs sm:grid-cols-4">
              <div>
                <div className="text-df-muted">Total Demo Records</div>
                <div className="mt-1 text-lg font-bold">{demoStatus.counts.total}</div>
              </div>
              <div>
                <div className="text-df-muted">Projects / Tasks</div>
                <div className="mt-1 text-lg font-bold">
                  {demoStatus.counts.projects} / {demoStatus.counts.tasks}
                </div>
              </div>
              <div>
                <div className="text-df-muted">Events / Notifications</div>
                <div className="mt-1 text-lg font-bold">
                  {demoStatus.counts.schedules} / {demoStatus.counts.notifications}
                </div>
              </div>
              <div>
                <div className="text-df-muted">Last Seed Date</div>
                <div className="mt-1 font-medium">
                  {demoStatus.lastSeededAt
                    ? new Date(demoStatus.lastSeededAt).toLocaleString()
                    : 'Not seeded'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={demoBusy}
                onClick={async () => {
                  setDemoBusy(true);
                  setDemoError('');
                  try {
                    const res = await apiFetch<DemoStatus & { alreadySeeded?: boolean }>(
                      '/demo/seed',
                      { method: 'POST' },
                    );
                    setDemoStatus(res);
                    success(
                      res.alreadySeeded
                        ? 'Demo data is already seeded (no duplicates created).'
                        : 'Demo data seeded successfully!',
                    );
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to seed demo data';
                    setDemoError(msg);
                    showToastError(msg);
                  } finally {
                    setDemoBusy(false);
                  }
                }}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Seed Demo Data</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={demoBusy}
                onClick={async () => {
                  setDemoBusy(true);
                  setDemoError('');
                  try {
                    const res = await apiFetch<DemoStatus>('/demo/regenerate', {
                      method: 'POST',
                    });
                    setDemoStatus(res);
                    success('Demo data regenerated cleanly!');
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : 'Failed to regenerate demo data';
                    setDemoError(msg);
                    showToastError(msg);
                  } finally {
                    setDemoBusy(false);
                  }
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Regenerate Demo Data</span>
              </Button>

              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={demoBusy || !demoStatus.seeded}
                onClick={() => setConfirmResetOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Demo Data</span>
              </Button>
            </div>

            <ConfirmDialog
              open={confirmResetOpen}
              onClose={() => setConfirmResetOpen(false)}
              title="Reset Demo Data?"
              message="This deletes only records belonging to the isolated demo@dayflow.local workspace. Your real user accounts and data will not be affected."
              confirmLabel="Reset Demo Data"
              loading={demoBusy}
              onConfirm={async () => {
                setDemoBusy(true);
                setDemoError('');
                try {
                  const res = await apiFetch<DemoStatus>('/demo/reset', { method: 'POST' });
                  setDemoStatus(res);
                  setConfirmResetOpen(false);
                  success('Demo workspace reset cleanly.');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Failed to reset demo data';
                  setDemoError(msg);
                  showToastError(msg);
                } finally {
                  setDemoBusy(false);
                }
              }}
            />
          </section>
        )}
      </div>
    </AppShell>
  );
}
