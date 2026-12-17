'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, apiFetch, clearTokens, setTokens } from './api';
import { detectBrowserTimeZone } from './date-utils';
import { ThemeMode, useTheme } from './theme-context';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  timezone: string;
  preferences?: {
    theme: ThemeMode;
    weekStartsOn: string;
    dateFormat: string;
    timeFormat: string;
    dailyFocusTarget: number;
    workDayStart: string;
    workDayEnd: string;
    activePersona?: 'GENERAL' | 'STUDENT' | 'EMPLOYEE' | 'FREELANCER' | 'ENTREPRENEUR';
    enabledPersonas?: string[];
    workflowSpaceFilter?: 'ALL' | 'PERSONAL' | 'PROFESSIONAL';
  };
  notificationPreferences?: {
    dailyPlanningEnabled: boolean;
    planningTime: string;
    morningSummaryEnabled: boolean;
    morningSummaryTime: string;
    habitRemindersEnabled: boolean;
    overdueAlertsEnabled: boolean;
    weeklyReviewEnabled: boolean;
    quietHoursStart: string | null;
    quietHoursEnd: string | null;
    soundEnabled: boolean;
  };
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginDemo: () => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
    timezone?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  login: async () => {},
  loginDemo: async () => {},
  register: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
});

const USER_CACHE_KEY = 'dayflow_user';

function readCachedUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(profile: UserProfile | null) {
  if (typeof window === 'undefined') return;
  if (profile) {
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(profile));
  } else {
    localStorage.removeItem(USER_CACHE_KEY);
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const { setTheme } = useTheme();

  const applyUser = useCallback(
    (profile: UserProfile | null) => {
      setUser(profile);
      writeCachedUser(profile);
      if (profile?.preferences?.theme) {
        setTheme(profile.preferences.theme);
      }
    },
    [setTheme],
  );

  const refreshUser = useCallback(async () => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('dayflow_access_token')
        : null;
    if (!token) {
      applyUser(null);
      setLoading(false);
      return;
    }

    const cached = readCachedUser();
    if (cached) {
      setUser(cached);
      setLoading(false);
    }

    try {
      const me = await apiFetch<UserProfile>('/users/me');
      applyUser(me);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearTokens();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [applyUser]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => {
      clearTokens();
      setUser(null);
      setLoading(false);
    };
    window.addEventListener('dayflow:session-expired', onExpired);
    return () => window.removeEventListener('dayflow:session-expired', onExpired);
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken: string;
      user: UserProfile;
    }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      false,
    );
    setTokens(res.accessToken, res.refreshToken);
    applyUser(res.user);
    setLoading(false);
  };

  const loginDemo = async () => {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken: string;
      user: UserProfile;
    }>('/demo/login', { method: 'POST' }, false);
    setTokens(res.accessToken, res.refreshToken);
    applyUser(res.user);
    setLoading(false);
  };

  const register = async (
    email: string,
    password: string,
    displayName: string,
    timezone = detectBrowserTimeZone(),
  ) => {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken: string;
      user: UserProfile;
    }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, displayName, timezone }),
      },
      false,
    );
    setTokens(res.accessToken, res.refreshToken);
    applyUser(res.user);
    setLoading(false);
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' }, false);
    } catch {
      // Ignore logout network failure
    } finally {
      clearTokens();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, loginDemo, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
