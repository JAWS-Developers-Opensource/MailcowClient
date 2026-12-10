import { createHash, randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import {
    assertCompose, assertMailString, composeFields, mailAccountKey, mailError,
    type MailCredentials, type MailSendRequest, type MailSendResult,
} from './core/mail.js';
import { composeMail } from './mail-mime.js';
import { saveSentCopy } from './imap.js';
import { getMailStore, type EncryptedMailStore } from './mail-store.js';

interface Submission { fingerprint: string; result: MailSendResult; createdAt: string }
type Submissions = Record<string, Submission>;
const inFlight = new Map<string, { fingerprint: string; promise: Promise<MailSendResult> }>();

function definitelyRejected(error: unknown): boolean {
    const failure = error as { code?: string; responseCode?: number };
    return (typeof failure.responseCode === 'number' && failure.responseCode >= 400)
        || ['EAUTH', 'EENVELOPE', 'EMESSAGE', 'ETLS', 'EDNS'].includes(failure.code ?? '');
}

function recipients(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map(item => typeof item === 'string' ? item : String(item.address ?? '')).filter(Boolean);
}

async function performSend(
    credentials: MailCredentials, message: MailSendRequest, submissionId: string,
    fingerprint: string, store: EncryptedMailStore,
): Promise<MailSendResult> {
    if (credentials.verified && !credentials.verified.smtp) {
        throw new Error('SMTP is not verified for this account. Verify it in account settings before sending.');
    }
    const composed = await composeMail(credentials, message);
    if (!composed.envelope.to.length) throw new Error('At least one valid recipient is required');
    const pending: MailSendResult = {
        success: false, messageId: composed.messageId, delivery: 'unknown', sentCopy: 'not-attempted',
        error: 'This submission was started. Check Sent or Mailcow webmail before attempting a new send.',
    };
    const existing = await store.update<Submissions, MailSendResult | undefined>(credentials, 'submissions', {}, records => {
        const saved = records[submissionId];
        if (saved) {
            if (saved.fingerprint !== fingerprint) throw new Error('This submission ID belongs to a different message');
            return saved.result;
        }
        if (Object.keys(records).length >= 10_000) throw new Error('The send history is full; archive it before sending more messages');
        records[submissionId] = { fingerprint, result: pending, createdAt: new Date().toISOString() };
        return undefined;
    });
    if (existing) return existing;

    const endpoint = credentials.smtp ?? { host: credentials.host, port: 587, secure: false };
    const transporter = nodemailer.createTransport({
        host: endpoint.host, port: endpoint.port, secure: endpoint.secure,
        requireTLS: !endpoint.secure,
        auth: credentials.accessToken
            ? { type: 'OAuth2', user: credentials.email, accessToken: credentials.accessToken }
            : { user: credentials.email, pass: credentials.password },
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 60_000,
        disableFileAccess: true, disableUrlAccess: true,
    });
    let result: MailSendResult;
    try {
        const info = await transporter.sendMail({ raw: composed.source, envelope: composed.envelope });
        const accepted = recipients(info.accepted);
        const rejected = recipients(info.rejected);
        result = {
            success: rejected.length === 0, messageId: composed.messageId,
            delivery: rejected.length ? 'partial' : 'sent', sentCopy: 'not-attempted', accepted, rejected,
            ...(rejected.length ? { error: 'Some recipients were rejected. Do not resend to recipients who already accepted the message.' } : {}),
        };
        if (!accepted.length) {
            result = {
                ...result, success: false, delivery: 'failed',
                error: 'The SMTP server did not accept any recipients',
            };
        } else {
            try {
                result.sentCopy = await saveSentCopy(credentials, composed.sentSource, composed.messageId);
            } catch (error) {
                result.sentCopy = 'failed';
                result.warning = `SMTP accepted the message, but the Sent copy could not be saved: ${mailError(error)}. Do not resend.`;
            }
        }
    } catch (error) {
        const rejected = definitelyRejected(error);
        result = {
            success: false, messageId: composed.messageId, delivery: rejected ? 'failed' : 'unknown', sentCopy: 'not-attempted',
            error: rejected ? mailError(error)
                : `SMTP delivery could not be confirmed: ${mailError(error)}. Check Sent or Mailcow webmail before retrying.`,
        };
    } finally {
        transporter.close();
    }
    try {
        await store.update<Submissions, void>(credentials, 'submissions', {}, records => {
            records[submissionId] = { fingerprint, result, createdAt: new Date().toISOString() };
        });
    } catch (error) {
        result.warning = [result.warning, `The send outcome could not be saved locally: ${mailError(error)}. Do not resend automatically.`]
            .filter(Boolean).join(' ');
    }
    return result;
}

/** Durable submission IDs prevent replay after success, uncertainty, or process restart. */
export async function sendMail(
    credentials: MailCredentials, message: MailSendRequest, store: EncryptedMailStore = getMailStore(),
): Promise<MailSendResult> {
    try {
        assertCompose(message);
        const submissionId = message.submissionId ?? randomUUID();
        assertMailString(submissionId, 'submission ID', 128);
        const fingerprint = createHash('sha256').update(JSON.stringify(composeFields(message))).digest('hex');
        const key = `${mailAccountKey(credentials)}:${submissionId}`;
        const running = inFlight.get(key);
        if (running) {
            if (running.fingerprint !== fingerprint) throw new Error('This submission ID belongs to a different message');
            return running.promise;
        }
        const promise = performSend(credentials, message, submissionId, fingerprint, store);
        inFlight.set(key, { fingerprint, promise });
        try { return await promise; } finally { inFlight.delete(key); }
    } catch (error) {
        return { success: false, delivery: 'failed', sentCopy: 'not-attempted', error: mailError(error) };
    }
}
