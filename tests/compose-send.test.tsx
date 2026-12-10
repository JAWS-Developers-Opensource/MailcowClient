// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import ComposeEmailComponent from '../src/ui/src/components/email/ComposeEmailComponent';

const notify = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/src/contexts/NotificationContext', () => ({ useNotification: () => ({ addNotification: notify }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); notify.mockReset(); });

it('reuses the submission ID after an uncertain delivery and changes it when the message changes', async () => {
    const send = vi.fn().mockResolvedValue({ success: false, delivery: 'unknown', error: 'Check Sent first.' });
    vi.stubGlobal('electron', { mail: { send } });
    let next = 0;
    vi.stubGlobal('crypto', { randomUUID: () => `submission-${++next}` });
    render(<ComposeEmailComponent onClose={vi.fn()} initialTo="alex@example.test" initialSubject="Hello" />);
    fireEvent.click(screen.getByRole('button', { name: /Send$/ }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /Send$/ })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /Send$/ }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[0][0].submissionId).toBe(send.mock.calls[1][0].submissionId);
    fireEvent.change(screen.getByPlaceholderText('Subject'), { target: { value: 'Changed' } });
    await waitFor(() => expect(screen.getByRole('button', { name: /Send$/ })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /Send$/ }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    expect(send.mock.calls[2][0].submissionId).not.toBe(send.mock.calls[0][0].submissionId);
});
