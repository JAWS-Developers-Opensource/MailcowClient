import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    handlers: new Map<string, (...args: never[]) => Promise<unknown>>(),
    discover: vi.fn(),
    verify: vi.fn(),
    activate: vi.fn(),
    open: vi.fn(),
}));
vi.mock('electron', () => ({ shell: { openExternal: mocks.open } }));
vi.mock('../src/electron/utils', () => ({
    trustedHandle: (name: string, handler: (...args: never[]) => Promise<unknown>) => mocks.handlers.set(name, handler),
}));
vi.mock('../src/electron/core/auth-discovery', () => ({ discoverServer: mocks.discover }));
vi.mock('../src/electron/core/auth-verify', () => ({ verifyProtocols: mocks.verify }));
vi.mock('../src/electron/storage', () => ({
    activate: mocks.activate, getAccounts: vi.fn(), getSelected: vi.fn(), readForVerification: vi.fn(),
    forget: vi.fn(), signOut: vi.fn(),
}));

import { registerAuthHandlers } from '../src/electron/auth';

const config = {
    email: 'alex@example.test', host: 'mail.example.test',
    imap: { host: 'imap.example.test', port: 993, secure: true },
    smtp: { host: 'mail.example.test', port: 587, secure: false },
    caldav: 'https://mail.example.test/dav/', trustHosts: ['imap.example.test'],
    services: { imap: 'discovered', smtp: 'default', caldav: 'discovered', carddav: 'unavailable', sieve: 'default' },
};

function invoke(name: string, input: unknown): Promise<unknown> {
    return mocks.handlers.get(`auth:${name}`)!(input as never);
}

describe('authentication IPC', () => {
    beforeEach(() => {
        mocks.handlers.clear();
        mocks.discover.mockReset().mockResolvedValue(config);
        mocks.verify.mockReset().mockImplementation(async account => account);
        mocks.activate.mockReset().mockResolvedValue({ id: 'public', email: config.email, host: config.host });
        mocks.open.mockReset();
        registerAuthHandlers(vi.fn());
    });

    it('requires explicit trust before sending credentials and returns only public metadata', async () => {
        const found = await invoke('discover', { email: config.email, host: config.host }) as { ticket: string; caldav?: string };
        expect(found.caldav).toBeUndefined();
        await expect(invoke('password', { ticket: found.ticket, trustHosts: [], password: 'secret' })).rejects.toThrow('auth/trust');
        expect(mocks.verify).not.toHaveBeenCalled();
        const result = await invoke('password', { ticket: found.ticket, trustHosts: config.trustHosts, password: 'secret' });
        expect(result).toEqual({ id: 'public', email: config.email, host: config.host });
        expect(mocks.verify).toHaveBeenCalledOnce();
        await expect(invoke('password', { ticket: found.ticket, trustHosts: config.trustHosts, password: 'secret' })).rejects.toThrow('auth/discovery');
    });

    it('opens only the discovered server and does not advertise unsupported native SSO', async () => {
        const found = await invoke('discover', { email: config.email, host: config.host }) as { ticket: string; native: boolean };
        expect(found.native).toBe(false);
        await invoke('openWeb', { ticket: found.ticket });
        expect(mocks.open).toHaveBeenCalledWith('https://mail.example.test/');
        await expect(invoke('native', { ticket: found.ticket, trustHosts: config.trustHosts })).rejects.toThrow('auth/provider');
    });
});
