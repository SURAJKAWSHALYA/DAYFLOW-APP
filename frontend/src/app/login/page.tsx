'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { detectBrowserTimeZone, isValidIanaTimeZone } from '@/lib/date-utils';
import { Button, Input } from '@/components/ui';

type AuthMode = 'login' | 'register' | 'reset' | 'verify';

function evaluatePasswordStrength(pw: string) {
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label =
    score <= 2 ? 'Weak' : score === 3 ? 'Fair' : score === 4 ? 'Good' : 'Strong';
  return { checks, score, label };
}

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, login, loginDemo, register } = useAuth();
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    router.prefetch('/dashboard');
  }, [router]);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/dashboard');
    }
  }, [loading, user, router]);

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState(() => detectBrowserTimeZone());
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('expired=1')) {
      setInfo('Your session has expired. Please sign in again.');
    }
    Promise.resolve(apiFetch<{ enabled: boolean }>('/demo/status', {}, false))
      .then((res) => {
        if (res?.enabled) setDemoEnabled(true);
      })
      .catch(() => {
        // Demo endpoint disabled or unavailable
      });
  }, []);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setPassword('');
    setConfirmPassword('');
    setResetToken('');
    setNewPassword('');
    setVerifyToken('');
    setError('');
    setInfo('');
    setShowPassword(false);
  };

  const activePasswordForStrength = mode === 'reset' ? newPassword : password;
  const strength = useMemo(
    () => evaluatePasswordStrength(activePasswordForStrength),
    [activePasswordForStrength],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (mode === 'register') {
      if (!displayName.trim()) {
        setError('Display name is required.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!isValidIanaTimeZone(timezone)) {
        setError('Please enter a valid IANA timezone (e.g. America/New_York, UTC).');
        return;
      }
    }

    if (mode === 'reset' && resetToken && newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
        router.push('/dashboard');
      } else if (mode === 'register') {
        await register(email.trim(), password, displayName.trim(), timezone.trim());
        router.push('/dashboard');
      } else if (mode === 'reset') {
        if (!resetToken.trim()) {
          const res = await apiFetch<{ message: string; devResetToken?: string }>(
            '/auth/forgot-password',
            { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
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
              body: JSON.stringify({
                email: email.trim(),
                token: resetToken.trim(),
                newPassword,
              }),
            },
            false,
          );
          switchMode('login');
          setInfo('Password updated. You can now sign in.');
        }
      } else if (mode === 'verify') {
        if (!verifyToken.trim()) {
          const res = await apiFetch<{ message: string; devVerificationToken?: string }>(
            '/auth/request-verification',
            { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
            false,
          );
          setInfo(
            res.devVerificationToken
              ? `${res.message} (Dev token: ${res.devVerificationToken})`
              : res.message,
          );
        } else {
          await apiFetch(
            '/auth/verify-email',
            { method: 'POST', body: JSON.stringify({ token: verifyToken.trim() }) },
            false,
          );
          switchMode('login');
          setInfo('Email verified successfully. You can now sign in.');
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
      <div className="w-full max-w-md rounded-2xl border border-df-border bg-df-card p-6 shadow-df-lg sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-df-primary text-xl font-bold text-white shadow-df-sm">
            D
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-df-text">DAYFLOW</h1>
          <p className="mt-1 text-sm text-df-muted">Your Life. Your Time. Your Progress.</p>
        </div>

        <div
          role="tablist"
          aria-label="Authentication mode"
          className="mb-6 grid grid-cols-4 gap-1 rounded-lg bg-df-bg p-1 text-xs font-medium"
        >
          {(
            [
              ['login', 'Login'],
              ['register', 'Register'],
              ['reset', 'Reset'],
              ['verify', 'Verify'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => switchMode(key)}
              className={`rounded-md py-2 transition-colors ${
                mode === key
                  ? 'bg-df-card text-df-text shadow-df-sm'
                  : 'text-df-muted hover:text-df-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-df-error/40 bg-df-error/10 p-3 text-xs text-df-error"
          >
            {error}
          </div>
        )}
        {info && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 rounded-lg border border-df-primary/40 bg-df-primary/10 p-3 text-xs text-df-primary"
          >
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <Input
              label="Display Name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
            />
          )}

          {(mode !== 'verify' || !verifyToken) && (
            <Input
              label="Email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          )}

          {(mode === 'login' || mode === 'register') && (
            <div className="space-y-1">
              <div className="relative">
                <Input
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-[29px] rounded p-1 text-df-muted hover:text-df-text"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {mode === 'register' && password.length > 0 && (
                <div className="space-y-1.5 pt-1" aria-live="polite">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-df-muted">Password strength</span>
                    <span
                      className={
                        strength.score <= 2
                          ? 'font-medium text-df-error'
                          : strength.score === 3
                            ? 'font-medium text-df-warning'
                            : 'font-medium text-df-primary'
                      }
                    >
                      {strength.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[1, 2, 3, 4, 5].map((idx) => (
                      <div
                        key={idx}
                        className={`h-1 rounded-full ${
                          idx <= strength.score
                            ? strength.score <= 2
                              ? 'bg-df-error'
                              : strength.score === 3
                                ? 'bg-df-warning'
                                : 'bg-df-primary'
                            : 'bg-df-border'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'register' && (
            <>
              <Input
                label="Confirm Password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                error={
                  confirmPassword && confirmPassword !== password
                    ? 'Passwords do not match'
                    : undefined
                }
              />
              <Input
                label="Timezone"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                hint="Auto-detected from your browser (IANA format)"
              />
            </>
          )}

          {mode === 'reset' && (
            <>
              <Input
                label="Reset Token (leave blank to request one)"
                type="text"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Paste reset token"
              />
              {resetToken && (
                <>
                  <Input
                    label="New Password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                  />
                  <Input
                    label="Confirm New Password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    error={
                      confirmPassword && confirmPassword !== newPassword
                        ? 'Passwords do not match'
                        : undefined
                    }
                  />
                </>
              )}
            </>
          )}

          {mode === 'verify' && (
            <Input
              label="Verification Token (leave blank to request one)"
              type="text"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
              placeholder="Paste verification token"
            />
          )}

          <Button type="submit" loading={submitting} size="lg" className="w-full">
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'reset'
                    ? resetToken
                      ? 'Update Password'
                      : 'Request Reset Token'
                    : verifyToken
                      ? 'Verify Email'
                      : 'Send Verification Token'}
          </Button>
        </form>

        {mode === 'login' && demoEnabled && (
          <div className="mt-4 border-t border-df-border pt-4">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              disabled={submitting}
              onClick={async () => {
                setError('');
                setInfo('');
                setSubmitting(true);
                try {
                  await loginDemo();
                  router.replace('/dashboard');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Demo login failed');
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              Try Demo Workspace (Alex Morgan)
            </Button>
            <p className="mt-1.5 text-center text-[11px] text-df-muted">
              Development-only isolated demo account (<span className="font-mono">demo@dayflow.local</span>)
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
