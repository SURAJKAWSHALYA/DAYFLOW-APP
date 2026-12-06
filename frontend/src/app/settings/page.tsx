'use client';

import React, { useEffect, useState } from 'react';
import { Bell, Download, Save } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { ThemeMode, useTheme } from '@/lib/theme-context';

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Colombo');
  const [dailyFocusTarget, setDailyFocusTarget] = useState(120);
  const [planningTime, setPlanningTime] = useState('21:00');
  const [dailyPlanningEnabled, setDailyPlanningEnabled] = useState(true);
  const [morningSummaryEnabled, setMorningSummaryEnabled] = useState(true);
  const [quietHoursStart, setQuietHoursStart] = useState('');
  const [quietHoursEnd, setQuietHoursEnd] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pushStatus, setPushStatus] = useState('');

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setTimezone(user.timezone);
    setDailyFocusTarget(user.preferences?.dailyFocusTarget ?? 120);
    setPlanningTime(user.notificationPreferences?.planningTime ?? '21:00');
    setDailyPlanningEnabled(user.notificationPreferences?.dailyPlanningEnabled ?? true);
    setMorningSummaryEnabled(user.notificationPreferences?.morningSummaryEnabled ?? true);
    setQuietHoursStart(user.notificationPreferences?.quietHoursStart ?? '');
    setQuietHoursEnd(user.notificationPreferences?.quietHoursEnd ?? '');
  }, [user]);

  const isValidTimeZone = (tz: string) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  };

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
    if (!trimmedTz || !isValidTimeZone(trimmedTz)) {
      setError('Please enter a valid IANA timezone (e.g. Asia/Colombo, UTC).');
      return;
    }
    const focusTarget = Number(dailyFocusTarget);
    if (!Number.isInteger(focusTarget) || focusTarget < 15 || focusTarget > 720) {
      setError('Daily focus target must be an integer between 15 and 720 minutes.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(planningTime)) {
      setError('Planning time must be in HH:mm format.');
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
            dailyFocusTarget: focusTarget,
          }),
        }),
        apiFetch('/users/me/notifications', {
          method: 'PATCH',
          body: JSON.stringify({
            planningTime,
            dailyPlanningEnabled,
            morningSummaryEnabled,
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
          </div>

          <div id="notifications" className="space-y-3 border-t border-df-border pt-5">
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
      </div>
    </AppShell>
  );
}
