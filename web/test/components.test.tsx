import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmSheet } from '../src/components/BottomSheet';
import { Button } from '../src/components/Button';
import { TextField } from '../src/components/TextField';

describe('TextField', () => {
  it('ties its label, its hint and its error line to the input', () => {
    render(<TextField label="Where from?" hint="2 to 60 letters" error="Say a little more." defaultValue="P" />);

    const input = screen.getByLabelText('Where from?');
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('2 to 60 letters Say a little more.');
  });

  it('is valid, with no error line, when it has no error', () => {
    render(<TextField label="Where from?" />);
    expect(screen.getByLabelText('Where from?')).toBeValid();
  });
});

describe('Button', () => {
  it('takes no press while its action runs, and says that it is busy', async () => {
    const press = vi.fn();
    render(
      <Button busy onClick={press}>
        Claim this job
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Claim this job' });
    await userEvent.click(button);

    expect(press).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });
});

describe('ConfirmSheet', () => {
  it('opens as a dialog named by its title, confirms on the action and closes on the other button', async () => {
    const confirm = vi.fn();
    const close = vi.fn();
    render(<ConfirmSheet open onClose={close} title="Claim this job for ₹40?" confirmLabel="Claim this job" onConfirm={confirm} />);

    expect(screen.getByRole('dialog', { name: 'Claim this job for ₹40?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Claim this job' }));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));

    expect(confirm).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('is not shown while it is closed', () => {
    render(<ConfirmSheet open={false} onClose={() => {}} title="Claim this job?" confirmLabel="Claim" onConfirm={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
