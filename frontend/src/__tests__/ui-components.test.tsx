import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Select,
  ToastProvider,
  useToast,
} from '@/components/ui';

function ToastTrigger() {
  const { success, error } = useToast();
  return (
    <div>
      <button onClick={() => success('Saved!')}>Trigger Success</button>
      <button onClick={() => error('Failed!')}>Trigger Error</button>
    </div>
  );
}

describe('DAYFLOW Design System UI Primitives', () => {
  it('associates Input and Select labels with controls via htmlFor/id and shows errors', () => {
    render(
      <div>
        <Input label="Task Title" error="Title is required" />
        <Select label="Priority">
          <option value="HIGH">High</option>
        </Select>
      </div>,
    );

    const input = screen.getByLabelText('Task Title');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Title is required');

    const select = screen.getByLabelText('Priority');
    expect(select).toHaveValue('HIGH');
  });

  it('supports accessible ConfirmDialog Escape close and confirm action', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="Delete Item"
        message="Are you sure?"
        confirmLabel="Delete"
      />,
    );

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens DropdownMenu and executes item action', () => {
    const onEdit = vi.fn();
    render(
      <DropdownMenu
        trigger={<span>Menu</span>}
        triggerLabel="More actions"
        items={[{ label: 'Edit', onSelect: onEdit }]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'More actions' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('renders Toast notifications, LoadingSkeleton, EmptyState, ErrorState, and Button loading', () => {
    const onRetry = vi.fn();
    render(
      <ToastProvider>
        <ToastTrigger />
        <LoadingSkeleton rows={2} />
        <EmptyState title="Nothing here" description="Create your first item" />
        <ErrorState message="Network error" onRetry={onRetry} />
        <Button loading>Saving</Button>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Trigger Success'));
    expect(screen.getByRole('status')).toHaveTextContent('Saved!');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /saving/i })).toBeDisabled();
  });
});
