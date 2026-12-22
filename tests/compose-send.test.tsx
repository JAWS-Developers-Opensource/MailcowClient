// @vitest-environment jsdom
import { cleanup, fireEvent, render as mount, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { ReactElement } from 'react';
import LanguageProvider from '../src/ui/src/contexts/LanguageContext';
import ComposeEmailComponent from '../src/ui/src/components/email/ComposeEmailComponent';

const render = (ui: ReactElement) => mount(ui, { wrapper: LanguageProvider });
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

it('keeps replies bound to their account and forwards threading headers', async () => {
    const send = vi.fn().mockResolvedValue({ success: true, delivery: 'sent' });
    vi.stubGlobal('electron', { mail: { send } });
    const account = { email: 'me@example.test', host: 'mail.example.test' };
    render(<ComposeEmailComponent onClose={vi.fn()} account={account} seed={{
        to: 'alex@example.test', cc: 'team@example.test', subject: 'Re: Meeting',
        inReplyTo: '<parent@example.test>', references: ['<root@example.test>', '<parent@example.test>'],
    }} />);
    fireEvent.click(screen.getByRole('button', { name: /Send$/ }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({
        account, to: 'alex@example.test', cc: 'team@example.test', subject: 'Re: Meeting',
        inReplyTo: '<parent@example.test>', references: ['<root@example.test>', '<parent@example.test>'],
    })));
});

it('sanitizes forwarded HTML before inserting it into the editor', () => {
    render(<ComposeEmailComponent onClose={vi.fn()} seed={{
        subject: 'Fwd: Message', isHtml: true,
        body: '<p>Quoted text</p><img src="https://tracking.example.test/pixel" onerror="alert(1)"><script>alert(2)</script>',
    }} />);
    const editor = document.querySelector('.compose-editor')!;
    expect(editor.innerHTML).toBe('<p>Quoted text</p>');
});
