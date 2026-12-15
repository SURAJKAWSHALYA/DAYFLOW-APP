'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  useToast,
} from '@/components/ui';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDateInZone, formatTimeInZone } from '@/lib/date-utils';

interface ScopeOption {
  scope: string;
  label: string;
  description: string;
  required: boolean;
}

interface IntegrationConnectionDto {
  id: string;
  provider: string;
  category: string;
  status: string;
  accountEmail: string | null;
  hasRefreshToken: boolean;
  tokenExpiresAt: string | null;
  grantedScopes: string[];
  requestedScopes: string[];
  settings: {
    syncEnabled: boolean;
    syncIntervalMinutes: number;
    syncDirection: 'READ_ONLY' | 'TWO_WAY';
    autoCreateTasksFromEmails: boolean;
    conflictPolicy: 'PREFER_EXTERNAL' | 'PREFER_DAYFLOW' | 'ASK';
  };
  healthStatus: string;
  lastHealthCheckAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

interface IntegrationItem {
  provider: string;
  name: string;
  vendor: string;
  category: string;
  protocol: string;
  description: string;
  availability: 'SUPPORTED' | 'PLANNED';
  configured: boolean;
  missingConfigKeys: string[];
  minScopes: string[];
  optionalScopes: string[];
  scopeOptions: ScopeOption[];
  connection?: IntegrationConnectionDto | null;
}

interface SyncLogItem {
  id: string;
  provider: string;
  action: string;
  status: string;
  itemsProcessed: number;
  durationMs: number;
  errorMessage?: string | null;
  createdAt: string;
}

export default function IntegrationsPage() {
  const { user } = useAuth();
  const { success, error: showToastError } = useToast();
  const tz = user?.timezone || 'UTC';
  const timeFmt = user?.preferences?.timeFormat || '24H';

  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [planned, setPlanned] = useState<IntegrationItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<Record<string, string[]>>({});
  const [callbackNotice, setCallbackNotice] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const [settingsTarget, setSettingsTarget] = useState<IntegrationItem | null>(null);
  const [draftSyncEnabled, setDraftSyncEnabled] = useState(true);
  const [draftInterval, setDraftInterval] = useState(30);
  const [draftDirection, setDraftDirection] = useState<'READ_ONLY' | 'TWO_WAY'>('READ_ONLY');
  const [draftAutoTasks, setDraftAutoTasks] = useState(false);
  const [draftConflict, setDraftConflict] = useState<'PREFER_EXTERNAL' | 'PREFER_DAYFLOW' | 'ASK'>('ASK');
  const [draftScopes, setDraftScopes] = useState<string[]>([]);

  const [confirmAction, setConfirmAction] = useState<{
    type: 'revoke' | 'disconnect';
    provider: string;
    name: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [catalogRes, historyRes] = await Promise.all([
        apiFetch<{ integrations: IntegrationItem[]; planned: IntegrationItem[] }>('/integrations'),
        apiFetch<SyncLogItem[]>('/integrations/sync-history'),
      ]);
      setIntegrations(catalogRes.integrations ?? []);
      setPlanned(catalogRes.planned ?? []);
      setSyncLogs(historyRes ?? []);

      const initialScopes: Record<string, string[]> = {};
      for (const item of catalogRes.integrations ?? []) {
        initialScopes[item.provider] =
          item.connection?.requestedScopes?.length
            ? item.connection.requestedScopes
            : item.minScopes;
      }
      setSelectedScopes(initialScopes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integrations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const connected = params.get('connected');
      const oauthErr = params.get('oauth_error');
      if (connected) {
        setCallbackNotice({
          tone: 'success',
          message: `${connected} connected cleanly via OAuth 2.0 + PKCE.`,
        });
      } else if (oauthErr) {
        setCallbackNotice({
          tone: 'error',
          message: `OAuth authorization error: ${oauthErr}`,
        });
      }
    }
    void loadAll();
  }, [loadAll]);

  const toggleScope = (provider: string, scope: string, required: boolean) => {
    if (required) return;
    setSelectedScopes((prev) => {
      const current = prev[provider] ?? [];
      const next = current.includes(scope)
        ? current.filter((s) => s !== scope)
        : [...current, scope];
      return { ...prev, [provider]: next };
    });
  };

  const handleConnect = async (item: IntegrationItem) => {
    setBusyKey(item.provider);
    setError('');
    try {
      const scopes = selectedScopes[item.provider] ?? item.minScopes;
      const res = await apiFetch<{ authorizationUrl: string }>(
        `/integrations/${item.provider}/authorize`,
        {
          method: 'POST',
          body: JSON.stringify({ scopes }),
        },
      );
      if (typeof window !== 'undefined' && res.authorizationUrl) {
        window.location.assign(res.authorizationUrl);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initiate OAuth';
      setError(msg);
      showToastError(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleConnectionAction = async (
    provider: string,
    action: 'health' | 'sync' | 'refresh' | 'recover',
    successMessage: string,
  ) => {
    setBusyKey(provider);
    setError('');
    try {
      await apiFetch(`/integrations/${provider}/${action}`, { method: 'POST' });
      success(successMessage);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to run ${action}`;
      setError(msg);
      showToastError(msg);
      await loadAll();
    } finally {
      setBusyKey(null);
    }
  };

  const openSettingsModal = (item: IntegrationItem) => {
    const s = item.connection?.settings;
    setSettingsTarget(item);
    setDraftSyncEnabled(s?.syncEnabled ?? true);
    setDraftInterval(s?.syncIntervalMinutes ?? 30);
    setDraftDirection(s?.syncDirection ?? 'READ_ONLY');
    setDraftAutoTasks(s?.autoCreateTasksFromEmails ?? false);
    setDraftConflict(s?.conflictPolicy ?? 'ASK');
    setDraftScopes(
      item.connection?.requestedScopes?.length
        ? item.connection.requestedScopes
        : item.minScopes,
    );
  };

  const handleSaveSettingsAndPermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsTarget) return;
    setBusyKey(settingsTarget.provider);
    setError('');
    try {
      await apiFetch(`/integrations/${settingsTarget.provider}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          syncEnabled: draftSyncEnabled,
          syncIntervalMinutes: Number(draftInterval) || 30,
          syncDirection: draftDirection,
          autoCreateTasksFromEmails: draftAutoTasks,
          conflictPolicy: draftConflict,
        }),
      });
      const permRes = await apiFetch<{ requiresReauth: boolean }>(
        `/integrations/${settingsTarget.provider}/permissions`,
        {
          method: 'PATCH',
          body: JSON.stringify({ scopes: draftScopes }),
        },
      );
      setSettingsTarget(null);
      success(
        permRes.requiresReauth
          ? 'Settings & permissions updated. Re-authorize via OAuth to grant newly requested scopes.'
          : 'Integration settings & permissions saved.',
      );
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save integration settings';
      setError(msg);
      showToastError(msg);
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmedDangerAction = async () => {
    if (!confirmAction) return;
    setBusyKey(confirmAction.provider);
    setError('');
    try {
      if (confirmAction.type === 'revoke') {
        await apiFetch(`/integrations/${confirmAction.provider}/revoke`, { method: 'POST' });
        success(`${confirmAction.name} permissions revoked and tokens wiped.`);
      } else {
        await apiFetch(`/integrations/${confirmAction.provider}`, { method: 'DELETE' });
        success(`${confirmAction.name} disconnected cleanly.`);
      }
      setConfirmAction(null);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operation failed';
      setError(msg);
      showToastError(msg);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Smart Integration Center"
          description="Connect email and calendar providers securely via OAuth 2.0 + PKCE. Credentials are encrypted at rest with AES-256-GCM and never exposed to client scripts."
          actions={
            <Button type="button" variant="outline" size="sm" onClick={() => void loadAll()}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Refresh Status</span>
            </Button>
          }
        />

        {callbackNotice && (
          <div
            role="status"
            className={`rounded-xl border p-3.5 text-sm ${
              callbackNotice.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-df-error/40 bg-df-error/10 text-df-error'
            }`}
          >
            {callbackNotice.message}
          </div>
        )}

        {error && <ErrorState message={error} onRetry={loadAll} />}

        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <>
            <section aria-label="Available Integrations" className="grid gap-4 md:grid-cols-2">
              {integrations.map((item) => {
                const conn = item.connection;
                const status = conn?.status ?? 'DISCONNECTED';
                const isConnected = status === 'CONNECTED';
                const needsRecovery = status === 'ERROR' || status === 'EXPIRED' || Boolean(conn?.lastError);
                const isBusy = busyKey === item.provider;

                return (
                  <div
                    key={item.provider}
                    className="flex flex-col justify-between space-y-4 rounded-xl border border-df-border bg-df-card p-5"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            {item.category === 'CALENDAR' ? (
                              <Calendar className="h-4 w-4 text-df-primary" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-4 w-4 text-df-primary" aria-hidden="true" />
                            )}
                            <h2 className="text-base font-semibold text-df-text">{item.name}</h2>
                          </div>
                          <p className="text-xs text-df-muted">
                            {item.vendor} · {item.protocol}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                          <span
                            className={`rounded-full px-2 py-0.5 ${
                              isConnected
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : needsRecovery
                                  ? 'bg-df-error/15 text-df-error'
                                  : 'border border-df-border text-df-muted'
                            }`}
                          >
                            {status}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 ${
                              item.configured
                                ? 'bg-sky-500/15 text-sky-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {item.configured ? 'Configured' : 'Credentials Required'}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-df-muted">{item.description}</p>

                      {!item.configured && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300">
                          Disabled until verified backend OAuth credentials are configured:{' '}
                          <span className="font-mono">{item.missingConfigKeys.join(', ')}</span>
                        </div>
                      )}

                      {conn && status !== 'DISCONNECTED' && (
                        <div className="space-y-1.5 rounded-lg border border-df-border bg-df-bg p-3 text-xs">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="text-df-muted">Account:</span>
                            <span className="font-medium text-df-text">
                              {conn.accountEmail || conn.provider}
                            </span>
                          </div>
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="text-df-muted">Health Status:</span>
                            <span className="font-medium text-df-text">{conn.healthStatus}</span>
                          </div>
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="text-df-muted">Last Sync:</span>
                            <span>
                              {conn.lastSyncAt
                                ? `${formatDateInZone(conn.lastSyncAt, tz)} ${formatTimeInZone(conn.lastSyncAt, tz, timeFmt)}`
                                : 'Never'}
                            </span>
                          </div>
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="text-df-muted">Granted Scopes:</span>
                            <span>{conn.grantedScopes.length} scope(s)</span>
                          </div>
                        </div>
                      )}

                      {needsRecovery && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-df-error/40 bg-df-error/10 p-2.5 text-xs text-df-error">
                          <div className="flex items-center gap-1.5">
                            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{conn?.lastError || `Connection is ${status}`}</span>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() =>
                              void handleConnectionAction(
                                item.provider,
                                'recover',
                                `${item.name} recovered cleanly.`,
                              )
                            }
                          >
                            Recover Connection
                          </Button>
                        </div>
                      )}

                      {(!conn || status === 'DISCONNECTED' || status === 'REVOKED') && (
                        <div className="space-y-1.5 border-t border-df-border pt-2.5">
                          <div className="text-[11px] font-medium text-df-muted">
                            Minimum & Optional Permissions:
                          </div>
                          {item.scopeOptions.map((opt) => {
                            const checked = (selectedScopes[item.provider] ?? item.minScopes).includes(
                              opt.scope,
                            );
                            return (
                              <label
                                key={opt.scope}
                                className="flex items-start gap-2 text-xs text-df-text"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={opt.required}
                                  onChange={() =>
                                    toggleScope(item.provider, opt.scope, opt.required)
                                  }
                                />
                                <span>
                                  <span className="font-medium">{opt.label}</span>
                                  {opt.required && (
                                    <span className="ml-1 text-[10px] text-df-muted">
                                      (Required)
                                    </span>
                                  )}
                                  <span className="block text-[11px] text-df-muted">
                                    {opt.description}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-df-border pt-3">
                      {!conn || status === 'DISCONNECTED' || status === 'REVOKED' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={isBusy}
                          disabled={!item.configured}
                          onClick={() => void handleConnect(item)}
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Connect via OAuth</span>
                        </Button>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            disabled={isBusy}
                            onClick={() =>
                              void handleConnectionAction(
                                item.provider,
                                'sync',
                                `${item.name} metadata synced cleanly.`,
                              )
                            }
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Sync Now</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() =>
                              void handleConnectionAction(
                                item.provider,
                                'health',
                                `${item.name} health check completed.`,
                              )
                            }
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Health Check</span>
                          </Button>
                          {conn.hasRefreshToken && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() =>
                                void handleConnectionAction(
                                  item.provider,
                                  'refresh',
                                  `${item.name} OAuth token refreshed.`,
                                )
                              }
                            >
                              <span>Refresh Token</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => openSettingsModal(item)}
                          >
                            <span>Settings & Permissions</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({
                                type: 'revoke',
                                provider: item.provider,
                                name: item.name,
                              })
                            }
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Revoke</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({
                                type: 'disconnect',
                                provider: item.provider,
                                name: item.name,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Disconnect</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* Sync History */}
            <section
              aria-label="Integration Sync History"
              className="space-y-3 rounded-xl border border-df-border bg-df-card p-5"
            >
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-df-primary" aria-hidden="true" />
                <h2 className="text-base font-semibold">Sync, Refresh & Health Check History</h2>
              </div>
              {syncLogs.length === 0 ? (
                <EmptyState
                  title="No integration events yet"
                  description="OAuth connections, health checks, token refreshes, syncs, and revocations appear here."
                />
              ) : (
                <div className="space-y-2">
                  {syncLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-df-border bg-df-bg px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-df-card px-2 py-0.5 font-mono font-semibold">
                          {log.provider}
                        </span>
                        <span className="font-medium text-df-text">{log.action}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            log.status === 'SUCCESS'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-df-error/15 text-df-error'
                          }`}
                        >
                          {log.status}
                        </span>
                        {log.errorMessage && (
                          <span className="text-df-error">{log.errorMessage}</span>
                        )}
                      </div>
                      <div className="text-df-muted">
                        {log.itemsProcessed} items · {log.durationMs}ms ·{' '}
                        {formatDateInZone(log.createdAt, tz)}{' '}
                        {formatTimeInZone(log.createdAt, tz, timeFmt)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Planned Extensible Adapter Roadmap */}
            <section
              aria-label="Future Extensible Integrations"
              className="space-y-3 rounded-xl border border-df-border bg-df-card p-5"
            >
              <h2 className="text-base font-semibold">Future Integration Adapter Slots</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {planned.map((p) => (
                  <div
                    key={p.provider}
                    className="rounded-lg border border-df-border bg-df-bg p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-df-text">{p.name}</span>
                      <span className="rounded border border-df-border px-1.5 py-0.5 text-[10px] text-df-muted">
                        PLANNED
                      </span>
                    </div>
                    <p className="mt-1 text-df-muted">{p.description}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <Dialog
          open={Boolean(settingsTarget)}
          onClose={() => setSettingsTarget(null)}
          title={
            settingsTarget ? `${settingsTarget.name} — Settings & Permissions` : 'Settings'
          }
          maxWidthClass="max-w-lg"
        >
          {settingsTarget && (
            <form onSubmit={handleSaveSettingsAndPermissions} className="space-y-4 text-xs">
              <label className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg p-3">
                <span className="font-medium text-df-text">Enable Periodic Sync</span>
                <input
                  type="checkbox"
                  checked={draftSyncEnabled}
                  onChange={(e) => setDraftSyncEnabled(e.target.checked)}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block font-medium text-df-muted">Sync Interval (minutes)</span>
                  <input
                    type="number"
                    min={5}
                    max={1440}
                    value={draftInterval}
                    onChange={(e) => setDraftInterval(Number(e.target.value))}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-df-text"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-df-muted">Sync Direction</span>
                  <select
                    value={draftDirection}
                    onChange={(e) =>
                      setDraftDirection(e.target.value as 'READ_ONLY' | 'TWO_WAY')
                    }
                    className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-df-text"
                  >
                    <option value="READ_ONLY">Read-Only (Minimum Privilege)</option>
                    <option value="TWO_WAY">Two-Way Sync</option>
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="block font-medium text-df-muted">Conflict Resolution Policy</span>
                <select
                  value={draftConflict}
                  onChange={(e) =>
                    setDraftConflict(
                      e.target.value as 'PREFER_EXTERNAL' | 'PREFER_DAYFLOW' | 'ASK',
                    )
                  }
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-df-text"
                >
                  <option value="ASK">Ask Before Overwriting</option>
                  <option value="PREFER_DAYFLOW">Prefer DAYFLOW Schedule</option>
                  <option value="PREFER_EXTERNAL">Prefer External Provider</option>
                </select>
              </label>

              {settingsTarget.category === 'EMAIL' && (
                <label className="flex items-center justify-between rounded-lg border border-df-border bg-df-bg p-3">
                  <span className="font-medium text-df-text">
                    Allow AI Assistant Task Suggestions from Flagged Emails
                  </span>
                  <input
                    type="checkbox"
                    checked={draftAutoTasks}
                    onChange={(e) => setDraftAutoTasks(e.target.checked)}
                  />
                </label>
              )}

              <div className="space-y-2 border-t border-df-border pt-3">
                <div className="font-semibold text-df-text">Permission Scopes</div>
                {settingsTarget.scopeOptions.map((opt) => {
                  const checked = draftScopes.includes(opt.scope);
                  return (
                    <label key={opt.scope} className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={opt.required}
                        onChange={() => {
                          if (opt.required) return;
                          setDraftScopes((prev) =>
                            prev.includes(opt.scope)
                              ? prev.filter((s) => s !== opt.scope)
                              : [...prev, opt.scope],
                          );
                        }}
                      />
                      <span>
                        <span className="font-medium text-df-text">{opt.label}</span>
                        <span className="block text-df-muted">{opt.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSettingsTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={busyKey === settingsTarget.provider}
                >
                  Save Settings
                </Button>
              </div>
            </form>
          )}
        </Dialog>

        <ConfirmDialog
          open={Boolean(confirmAction)}
          onClose={() => setConfirmAction(null)}
          title={
            confirmAction?.type === 'revoke'
              ? `Revoke ${confirmAction.name} Permissions?`
              : `Disconnect ${confirmAction?.name}?`
          }
          message={
            confirmAction?.type === 'revoke'
              ? 'This revokes OAuth consent and wipes encrypted access/refresh tokens immediately.'
              : 'This disconnects your external account and removes all stored credentials from DAYFLOW.'
          }
          confirmLabel={confirmAction?.type === 'revoke' ? 'Revoke Permissions' : 'Disconnect'}
          loading={Boolean(confirmAction && busyKey === confirmAction.provider)}
          onConfirm={handleConfirmedDangerAction}
        />
      </div>
    </AppShell>
  );
}
