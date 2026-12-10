// @vitest-environment jsdom
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import LoginPage from '../src/ui/src/pages/Auth/LoginPage';
import type { AccountPublic, Discovery } from '../src/electron/core/auth-contract';

const state = vi.hoisted(() => ({ login: vi.fn(), account: null, loading: false, restoreError: null }));
vi.mock('../src/ui/src/contexts/AuthContext', () => ({ useAuth: () => state }));
vi.mock('../src/ui/src/contexts/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('guides browser login without authenticating, requests trust, then accepts only a verified mailbox session', async () => {
    const config: Discovery = {
        email: 'alex@example.test', host: 'mail.example.test', ticket: 'fixture', native: false,
        trustHosts: ['imap.example.test'], imap: { host: 'imap.example.test', port: 993, secure: true },
        smtp: { host: 'mail.example.test', port: 587, secure: false }, services: { imap: 'discovered', smtp: 'default', caldav: 'unavailable', carddav: 'unavailable', sieve: 'default' },
    };
    const account: AccountPublic = { id: 'fixture-account', email: config.email, host: config.host, method: 'password',
        verified: { imap: true, smtp: true, caldav: false, carddav: false, sieve: false } };
    const auth = { discover: vi.fn().mockResolvedValue(config), openWeb: vi.fn().mockResolvedValue(undefined),
        password: vi.fn().mockRejectedValueOnce(new Error('auth/mailbox')).mockResolvedValueOnce(account) };
    vi.stubGlobal('electron', { auth });
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Mailbox email'), { target: { value: config.email } });
    fireEvent.change(screen.getByLabelText('Mailcow server'), { target: { value: config.host } });
    fireEvent.click(screen.getByText('Discover services'));
    await screen.findByText('Service discovery');
    expect(screen.queryByText('Sign in with the configured provider')).toBeNull();
    expect((screen.getByText('Connect mailbox') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Use browser sign-in and an app password'));
    await screen.findByText(/Browser opened/);
    expect(auth.openWeb).toHaveBeenCalledWith({ ticket: config.ticket });
    expect(state.login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox'));
    const submit = () => {
        fireEvent.change(screen.getByLabelText('Mailbox or app password'), { target: { value: 'sample-app-password' } });
        fireEvent.click(screen.getByText('Connect mailbox'));
    };
    submit();
    await screen.findByRole('alert');
    expect((screen.getByLabelText('Mailbox or app password') as HTMLInputElement).value).toBe('');
    submit();
    await screen.findByText('Mailbox verified');
    expect(auth.password).toHaveBeenCalledWith({ ticket: 'fixture', trustHosts: ['imap.example.test'], password: 'sample-app-password' });
    expect(screen.getAllByText('Not verified')).toHaveLength(3);
    fireEvent.click(screen.getByText('Open mailbox'));
    expect(state.login).toHaveBeenCalledWith(account);
});
