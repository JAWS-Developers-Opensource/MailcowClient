import { beforeEach, expect, it, vi } from 'vitest';
import type { AccountRecord } from '../src/electron/core/auth-store';
import { unverified } from '../src/electron/core/auth-store';
import { verifyProtocols } from '../src/electron/core/auth-verify';

const mocks = vi.hoisted(() => ({
    imap: vi.fn(), mailbox: vi.fn(), connect: vi.fn(), smtp: vi.fn(), submit: vi.fn(), dav: vi.fn(), sieve: vi.fn(),
    mechanisms: new Map<string, boolean>(),
}));
vi.mock('imapflow', () => ({ ImapFlow: class {
    secureConnection = true;
    authCapabilities = mocks.mechanisms;
    connect = mocks.connect;
    mailboxOpen = mocks.mailbox;
    constructor(options: unknown) { mocks.imap(options); }
    on() { return this; } close() { return; }
} }));
vi.mock('nodemailer', () => ({ default: { createTransport: (options: unknown) => {
    mocks.smtp(options); return { verify: mocks.submit, close() { return; } };
} } }));
vi.mock('../src/electron/core/auth-discovery', () => ({ verifyDav: mocks.dav }));
vi.mock('../src/electron/sieveProtocol', () => ({ probeSieve: mocks.sieve }));

const account: AccountRecord = { id: 'fixture', email: 'alex@example.test', host: 'mail.example.test', method: 'password',
    verified: unverified(), imap: { host: 'imap.example.test', port: 9143, secure: false }, smtp: { host: 'smtp.example.test', port: 587, secure: false },
    caldav: 'https://mail.example.test/calendar', carddav: 'https://mail.example.test/contacts' };
const signal = () => new AbortController().signal;
beforeEach(() => {
    mocks.mechanisms.clear(); mocks.connect.mockResolvedValue(undefined); mocks.mailbox.mockResolvedValue(undefined);
    mocks.submit.mockResolvedValue(true); mocks.sieve.mockResolvedValue(false); mocks.dav.mockResolvedValue(false);
});
it('requires authenticated mailbox access before probing anything else', async () => {
    await expect(verifyProtocols(account, { kind: 'password', password: 'sample' }, signal())).rejects.toThrow('auth/mailbox');
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.dav).not.toHaveBeenCalled();
    mocks.mechanisms.set('LOGIN', true);
    mocks.mailbox.mockRejectedValue(new Error('not accessible'));
    await expect(verifyProtocols(account, { kind: 'password', password: 'sample' }, signal())).rejects.toThrow();
    expect(mocks.smtp).not.toHaveBeenCalled();
});
it('requires STARTTLS and reports partial service failure without signing out mail', async () => {
    mocks.mechanisms.set('AUTH=PLAIN', true);
    mocks.submit.mockRejectedValue(new Error('service unavailable'));
    mocks.sieve.mockResolvedValue(true);
    const r = await verifyProtocols(account, { kind: 'password', password: 'sample' }, signal());
    expect(mocks.imap).toHaveBeenCalledWith(expect.objectContaining({ host: 'imap.example.test', port: 9143, doSTARTTLS: true, auth: { user: account.email, pass: 'sample' } }));
    expect(mocks.mailbox).toHaveBeenCalledWith('INBOX', { readOnly: true });
    expect(mocks.smtp).toHaveBeenCalledWith(expect.objectContaining({ requireTLS: true, forceAuth: true }));
    expect(r.verified).toEqual({ imap: true, smtp: false, sieve: true, carddav: false, caldav: false });
});
it('uses SASL tokens only for explicitly configured transports; never passes a bearer token as a password', async () => {
    mocks.mechanisms.set('AUTH=XOAUTH2', true);
    const provider = { issuer: 'https://identity.example.test', authorize: 'unused', userinfo: 'unused', token: 'unused',
        clientId: 'fixture', protocols: ['imap' as const], scopes: ['mail'], requireIssuerResponse: false, refresh: false, callbackPort: 8521 };
    const r = await verifyProtocols({ ...account, method: 'native', provider }, { kind: 'native', tokens: { expiresAt: 100, access: 'fixture-only' } }, signal());
    expect(mocks.imap).toHaveBeenCalledWith(expect.objectContaining({ auth: { user: account.email, accessToken: 'fixture-only' } }));
    expect(mocks.smtp).not.toHaveBeenCalled(); expect(mocks.sieve).not.toHaveBeenCalled(); expect(mocks.dav).not.toHaveBeenCalled();
    expect(r.verified).toEqual({ ...unverified(), imap: true });
});
