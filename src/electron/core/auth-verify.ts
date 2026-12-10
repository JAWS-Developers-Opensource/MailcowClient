import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { probeSieve } from '../sieveProtocol.js';
import { verifyDav } from './auth-discovery.js';
import { AuthError } from './auth-net.js';
import type { AccountRecord, Secret } from './auth-store.js';

async function verifyMailbox(account: AccountRecord, secret: Secret, signal: AbortSignal) {
    const client = new ImapFlow({ ...account.imap, doSTARTTLS: !account.imap.secure, logger: false, emitLogs: false, disableAutoIdle: true,
        tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true }, greetingTimeout: 5000, connectionTimeout: 7000, socketTimeout: 8000,
        auth: secret.kind === 'native' ? { user: account.email, accessToken: secret.tokens.access } : { user: account.email, pass: secret.password } });
    const close = () => client.close();
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
    if (deadline.aborted) throw new AuthError('cancelled');
    deadline.addEventListener('abort', close, { once: true });
    client.on('error', close);
    try {
        await client.connect();
        // A PREAUTH greeting alone does not verify a password or token. ImapFlow tracks
        // successful SASL mechanisms separately from its post-login capability list.
        const used = 'authCapabilities' in client ? client.authCapabilities : undefined;
        if (!client.secureConnection || !(used instanceof Map) || ![...used.values()].includes(true)) throw new AuthError('mailbox');
        if (secret.kind === 'native' && !['AUTH=XOAUTH2', 'AUTH=OAUTHBEARER'].some(s => used.get(s) === true)) throw new AuthError('mailbox');
        await client.mailboxOpen('INBOX', { readOnly: true });
    } catch (e) {
        if (signal.aborted) throw new AuthError('cancelled');
        if (deadline.aborted) throw new AuthError('timeout');
        if (e instanceof AuthError) throw e;
        throw new AuthError((e as { authenticationFailed?: boolean })?.authenticationFailed ? 'mailbox' : 'network');
    } finally { deadline.removeEventListener('abort', close); close(); }
}

async function verifySubmission(account: AccountRecord, secret: Secret) {
    const options: SMTPTransport.Options & { forceAuth: true } = { ...account.smtp, requireTLS: !account.smtp.secure, forceAuth: true,
        tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true }, connectionTimeout: 6000, greetingTimeout: 4000, socketTimeout: 7000,
        auth: secret.kind === 'native' ? { type: 'OAuth2', user: account.email, accessToken: secret.tokens.access } : { user: account.email, pass: secret.password } };
    const transport = nodemailer.createTransport(options);
    try { return await transport.verify(); } finally { transport.close(); }
}

export async function verifyProtocols(account: AccountRecord, secret: Secret, signal: AbortSignal): Promise<AccountRecord> {
    await verifyMailbox(account, secret, signal);
    const supports = (protocol: 'smtp' | 'caldav' | 'carddav') => secret.kind === 'password' || account.provider?.protocols.includes(protocol);
    const authorization = secret.kind === 'native' ? `Bearer ${secret.tokens.access}` : `Basic ${Buffer.from(`${account.email}:${secret.password}`).toString('base64')}`;
    const options = await Promise.allSettled([
        supports('smtp') ? verifySubmission(account, secret) : false,
        account.caldav && supports('caldav') ? verifyDav(account.caldav, 'caldav', authorization, signal) : false,
        account.carddav && supports('carddav') ? verifyDav(account.carddav, 'carddav', authorization, signal) : false,
        secret.kind === 'password' ? probeSieve({ email: account.email, host: account.host, password: secret.password }) : false,
    ]);
    if (signal.aborted) throw new AuthError('cancelled');
    // Each optional probe owns its failure. Its status is reported independently; it does not sign out IMAP.
    const [smtp, caldav, carddav, sieve] = options.map(r => r.status === 'fulfilled' && r.value === true);
    return { ...account, verified: { imap: true, smtp, caldav, carddav, sieve } };
}
