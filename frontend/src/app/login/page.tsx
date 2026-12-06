'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { detectBrowserTimeZone } from '@/lib/date-utils';

export default function LoginPage() {
  const router = useRouter();
  const { login, register } = useAuth();

  useEffect(() => {
    router.prefetch('/dashboard');
  }, [router]);
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState(() => detectBrowserTimeZone());
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email, password);
        router.push('/dashboard');
      } else if (mode === 'register') {
        await register(email, password, displayName, timezone);
        router.push('/dashboard');
      } else {
        if (!resetToken) {
          const res = await apiFetch<{ message: string; devResetToken?: string }>(
            '/auth/forgot-password',
            { method: 'POST', body: JSON.stringify({ email }) },
            false,
          );
          setInfo(
            res.devResetToken
              ? `${res.message} (Dev token: ${res.devResetToken})`
              : res.message,
          );
        } else {
          await apiFetch(
            '/auth/reset-password',
            {
              method: 'POST',
              body: JSON.stringify({ email, token: resetToken, newPassword }),
            },
            false,
          );
          setInfo('Password updated. You can now log in.');
          setMode('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-df-bg p-4">
      <div className="w-full max-w-md rounded-2xl border border-df-border bg-df-card p-8 shadow-xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-df-primary text-xl font-bold text-white">
            D
          </div>
          <h1 className="text-2xl font-bold tracking-tight">DAYFLOW</h1>
          <p className="mt-1 text-sm text-df-muted">Your Life. Your Time. Your Progress.</p>
        </div>

        <div className="mb-6 grid grid-cols-3 gap-1 rounded-lg bg-df-bg p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); setInfo(''); }}
            className={`rounded-md py-2 ${mode === 'login' ? 'bg-df-card text-df-text shadow' : 'text-df-muted'}`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); setInfo(''); }}
            className={`rounded-md py-2 ${mode === 'register' ? 'bg-df-card text-df-text shadow' : 'text-df-muted'}`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => { setMode('reset'); setError(''); setInfo(''); }}
            className={`rounded-md py-2 ${mode === 'reset' ? 'bg-df-card text-df-text shadow' : 'text-df-muted'}`}
          >
            Reset
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-df-error/40 bg-df-error/10 p-3 text-xs text-df-error">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 rounded-lg border border-df-primary/40 bg-df-primary/10 p-3 text-xs text-df-primary">
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Suraj"
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm focus:border-df-primary focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-df-muted">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm focus:border-df-primary focus:outline-none"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm focus:border-df-primary focus:outline-none"
              />
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-df-muted">Timezone</label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
              />
            </div>
          )}

          {mode === 'reset' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-df-muted">
                  Reset Token (leave blank to request one)
                </label>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                />
              </div>
              {resetToken && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-df-muted">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-df-border bg-df-bg px-3 py-2 text-sm"
                  />
                </div>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-df-primary py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : resetToken
                    ? 'Update Password'
                    : 'Request Reset Token'}
          </button>
        </form>
      </div>
    </div>
  );
}
