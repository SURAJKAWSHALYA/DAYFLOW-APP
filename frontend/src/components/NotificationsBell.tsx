'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check, Clock, Play, Settings, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';
import { useAuth } from '@/lib/auth-context';
import { Button, Dialog, EmptyState, ErrorState, LoadingSkeleton, useToast } from '@/components/ui';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  notificationType: string;
  status: string;
  pushStatus: string;
  scheduledAt: string;
  sentAt?: string | null;
  readAt: string | null;
}

interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

export function NotificationsBell({ unreadCount }: { unreadCount: number }) {
  const router = useRouter();
  const { user } = useAuth();
  const { success, error: showError } = useToast();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(unreadCount);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const tz = user?.timezone || 'UTC';
  const timeFmt = user?.preferences?.timeFormat || '24H';

  useEffect(() => {
    setCount(unreadCount);
  }, [unreadCount]);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<NotificationsResponse>('/notifications');
      setItems(data.items ?? []);
      setCount(data.unreadCount ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOpen = () => {
    setOpen(true);
    void loadNotifications();
  };

  const handleMarkRead = async (id: string) => {
    setBusyId(id);
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
      );
      setCount((c) => Math.max(0, c - 1));
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to mark as read');
    } finally {
      setBusyId(null);
    }
  };

  const handleStartPlanning = async (n: NotificationItem) => {
    setBusyId(n.id);
    try {
      if (!n.readAt) {
        await apiFetch(`/notifications/${n.id}/read`, { method: 'PATCH' });
        setCount((c) => Math.max(0, c - 1));
      }
      setOpen(false);
      router.push('/planner');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not open planner');
    } finally {
      setBusyId(null);
    }
  };

  const handleSnooze = async (id: string) => {
    setBusyId(id);
    try {
      const updated = await apiFetch<NotificationItem>(`/notifications/${id}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ minutes: 15 }),
      });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, ...updated } : n)));
      success('Reminder snoozed for 15 minutes');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to snooze reminder');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (n: NotificationItem) => {
    setBusyId(n.id);
    try {
      await apiFetch(`/notifications/${n.id}/dismiss`, { method: 'PATCH' });
      setItems((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, status: 'DISMISSED' } : item)),
      );
      if (!n.readAt) {
        setCount((c) => Math.max(0, c - 1));
      }
      success('Notification dismissed');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to dismiss notification');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label="Notifications"
        className="relative rounded-lg border border-df-border p-2 text-df-muted transition-colors hover:bg-df-hover hover:text-df-text"
        title="Notifications"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-df-error text-[10px] font-bold text-white">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications & Reminders"
        description={`Timezone: ${tz} (${timeFmt})`}
        maxWidthClass="max-w-lg"
      >
        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          {loading ? (
            <LoadingSkeleton rows={3} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadNotifications} />
          ) : items.length === 0 ? (
            <EmptyState
              title="No notifications yet"
              description="Your 9 PM daily planning reminders and event alerts will appear here."
            />
          ) : (
            items.map((n) => {
              const isDismissed = n.status === 'DISMISSED';
              const isUnread = !n.readAt && !isDismissed;
              const isPlanning = n.notificationType === 'DAILY_PLANNING';
              const busy = busyId === n.id;

              return (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isUnread
                      ? 'border-df-primary/50 bg-df-primary/5'
                      : 'border-df-border bg-df-bg/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-df-text">{n.title}</span>
                        <span className="rounded-full border border-df-border px-2 py-0.5 text-[10px] font-medium uppercase text-df-muted">
                          {n.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-df-muted">{n.body}</p>
                      <div className="mt-1.5 text-[11px] text-df-muted">
                        Scheduled: {formatDateInZone(n.scheduledAt, tz)} at{' '}
                        {formatTimeInZone(n.scheduledAt, tz, timeFmt)}
                      </div>
                    </div>
                  </div>

                  {!isDismissed && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {isPlanning && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          onClick={() => handleStartPlanning(n)}
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Start Planning</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleSnooze(n.id)}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        <span>Snooze 15m</span>
                      </Button>
                      {isUnread && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => handleMarkRead(n.id)}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Mark read</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => handleDismiss(n)}
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Skip</span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-df-border pt-3 text-xs">
          <Link
            href="/settings#notifications"
            onClick={() => setOpen(false)}
            className="inline-flex items-center gap-1.5 font-medium text-df-primary hover:underline"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Notification Preferences</span>
          </Link>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </Dialog>
    </>
  );
}
