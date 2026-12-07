import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '@/app/login/page';

const mockPush = vi.fn();
const mockPrefetch = vi.fn();
const mockLogin = vi.fn();
const mockRegister = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    prefetch: mockPrefetch,
  }),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    login: mockLogin,
    register: mockRegister,
  }),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

describe('LoginPage', () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockPrefetch.mockReset();
    mockLogin.mockReset();
    mockRegister.mockReset();
  });

  it('submits login and navigates to /dashboard', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    render(<LoginPage />);

    fireEvent.change(screen.getByPlaceholderText('you@example.com'), {
      target: { value: 'user@dayflow.app' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'Password123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('user@dayflow.app', 'Password123!');
      expect(mockPush).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('shows error banner when login fails', async () => {
    mockLogin.mockRejectedValueOnce(new Error('Invalid email or password'));
    render(<LoginPage />);

    fireEvent.change(screen.getByPlaceholderText('you@example.com'), {
      target: { value: 'user@dayflow.app' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), {
      target: { value: 'WrongPass!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
  });

  it('shows password strength meter, mismatch validation, and show/hide toggle on Register', async () => {
    render(<LoginPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Register' }));
    fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Suraj' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 's@dayflow.app' } });

    const pwInput = screen.getByLabelText('Password');
    expect(pwInput).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(pwInput).toHaveAttribute('type', 'text');

    fireEvent.change(pwInput, { target: { value: 'StrongPass1!' } });
    expect(screen.getByText('Strong')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Confirm Password'), {
      target: { value: 'Mismatch1!' },
    });
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('displays session expired notice when ?expired=1 is present', () => {
    window.history.pushState({}, '', '/login?expired=1');
    render(<LoginPage />);
    expect(
      screen.getByText('Your session has expired. Please sign in again.'),
    ).toBeInTheDocument();
    window.history.pushState({}, '', '/login');
  });
});
