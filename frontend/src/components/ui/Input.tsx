'use client';

import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({
  label,
  error,
  hint,
  id,
  className = '',
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = error ? `${inputId}-error` : undefined;
  const hintId = hint && !error ? `${inputId}-hint` : undefined;

  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-df-muted">
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId ?? hintId}
        className={`w-full rounded-lg border bg-df-bg px-3 py-2 text-sm text-df-text placeholder:text-df-muted/70 transition-colors focus:border-df-primary focus:outline-none disabled:opacity-50 ${
          error ? 'border-df-error' : 'border-df-border'
        } ${className}`}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="text-xs text-df-error">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="text-xs text-df-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
