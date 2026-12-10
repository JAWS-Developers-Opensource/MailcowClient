import { createHash } from 'node:crypto';
import { ImapFlow, type FetchMessageObject, type SearchObject } from 'imapflow';
import { simpleParser, type AddressObject } from 'mailparser';
import {
    assertFolder, assertMessages, assertUid, assertUidValidity, mailAccountKey, mailError, MAX_MESSAGE_BYTES,
    type FolderRole, type MailBody, type MailCredentials, type MailFolder, type MailListRequest,
    type MailListResult, type MailMessage, type MailSearch, type MessagesRequest, type UnreadSnapshot,
} from './core/mail.js';
import { clearMailAttachments, releaseAttachments, retainAttachment } from './mail-attachments.js';

interface ConnectionEntry { client: ImapFlow; fingerprint: string; failure?: Error }
const connections = new Map<string, ConnectionEntry>();
const queues = new Map<string, Promise<void>>();

function fingerprint(credentials: MailCredentials): string {
    return createHash('sha256').update(JSON.stringify([
        credentials.imap, credentials.password, credentials.accessToken,
    ])).digest('hex');
}

function createClient(credentials: MailCredentials): ImapFlow {
    const endpoint = credentials.imap ?? { host: credentials.host, port: 993, secure: true };
    return new ImapFlow({
        host: endpoint.host, port: endpoint.port, secure: endpoint.secure,
        ...(endpoint.secure ? {} : { doSTARTTLS: true }),
        auth: credentials.accessToken
            ? { user: credentials.email, accessToken: credentials.accessToken }
            : { user: credentials.email, pass: credentials.password },
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        logger: false, emitLogs: false, connectionTimeout: 20_000,
        greetingTimeout: 15_000, socketTimeout: 60_000,
    });
}

async function queued<T>(credentials: MailCredentials, operation: () => Promise<T>): Promise<T> {
    const key = mailAccountKey(credentials);
    const predecessor = queues.get(key) ?? Promise.resolve();
    const result = predecessor.then(operation);
    // The caller receives failures; the queue itself must remain usable afterwards.
    const settled = result.then(() => undefined, () => undefined);
    queues.set(key, settled);
    void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
    return result;
}

async function connection(credentials: MailCredentials): Promise<ImapFlow> {
    const key = mailAccountKey(credentials);
    const token = fingerprint(credentials);
    const existing = connections.get(key);
    if (existing && existing.fingerprint === token && existing.client.usable && !existing.failure) return existing.client;
    if (existing) {
        connections.delete(key);
        existing.client.close();
    }
    const client = createClient(credentials);
    const entry: ConnectionEntry = { client, fingerprint: token };
    client.on('error', (error: Error) => { entry.failure = error; });
    client.on('close', () => { if (connections.get(key) === entry) connections.delete(key); });
    try {
        await client.connect();
        connections.set(key, entry);
        return client;
    } catch (error) {
        client.close();
        throw error;
    }
}

function mailboxState(client: ImapFlow): { exists: number; uidNext: number; uidValidity: string } {
    if (!client.mailbox) throw new Error('No mailbox is selected');
    return {
        exists: client.mailbox.exists, uidNext: client.mailbox.uidNext,
        uidValidity: String(client.mailbox.uidValidity),
    };
}

function checkValidity(client: ImapFlow, expected?: string): void {
    if (expected && mailboxState(client).uidValidity !== expected) {
        throw new Error('This folder changed on the server. Refresh the message list before continuing.');
    }
}

async function withMailbox<T>(
    credentials: MailCredentials, folder: string, operation: (client: ImapFlow) => Promise<T>, uidValidity?: string,
): Promise<T> {
    assertFolder(folder);
    assertUidValidity(uidValidity);
    return queued(credentials, async () => {
        const client = await connection(credentials);
        const lock = await client.getMailboxLock(folder);
        try {
            checkValidity(client, uidValidity);
            return await operation(client);
        } finally {
            lock.release();
        }
    });
}

/** Close on logout/account removal; ongoing operations fail rather than crossing accounts. */
export function closeConnection(account?: { email: string; host: string }): void {
    for (const [key, entry] of connections) {
        if (!account || mailAccountKey(account) === key) {
            connections.delete(key);
            entry.client.close();
        }
    }
    clearMailAttachments(account);
}

export class ImapManager {
    constructor(credentials: MailCredentials) { void credentials; }

    static async checkAuthCredentials(params: MailCredentials): Promise<ImapLogin> {
        const client = createClient(params);
        // ImapFlow may emit the same connection error it rejects with.
        let emittedError: Error | undefined;
        client.on('error', (error: Error) => { emittedError = error; });
        try {
            await client.connect();
            const lock = await client.getMailboxLock('INBOX');
            lock.release();
            await client.logout();
            return { status: 'success' };
        } catch (cause) {
            const error = cause as { code?: string; authenticationFailed?: boolean; responseText?: string; message?: string };
            if (error.code === 'ENOTFOUND') return { status: 'host-not-found' };
            if (error.authenticationFailed || /authenti/i.test(error.responseText ?? error.message ?? '')) {
                return { status: 'credentials' };
            }
            return { status: 'unkonw', info: error.code ?? error.message ?? emittedError?.message ?? 'IMAP connection failed' };
        } finally {
            client.close();
        }
    }
}

const roles: Record<string, FolderRole> = {
    '\\Inbox': 'inbox', '\\Sent': 'sent', '\\Drafts': 'drafts',
    '\\Trash': 'trash', '\\Archive': 'archive', '\\Junk': 'junk',
};
const fallbackNames: Record<FolderRole, string[]> = {
    inbox: ['inbox'], sent: ['sent', 'sent items', 'sent messages'],
    drafts: ['drafts', 'draft'], trash: ['trash', 'deleted items', 'deleted messages'],
    archive: ['archive', 'archives'], junk: ['junk', 'spam', 'junk email'],
};

async function listFolders(client: ImapFlow): Promise<MailFolder[]> {
    const listed = await client.list();
    return listed.filter(folder => !folder.flags.has('\\Noselect')).map(folder => {
        const role = folder.path.toUpperCase() === 'INBOX' ? 'inbox' : roles[folder.specialUse ?? ''];
        return { path: folder.path, name: folder.name, delimiter: folder.delimiter, role };
    });
}

async function specialFolder(client: ImapFlow, role: FolderRole): Promise<string> {
    const folders = await listFolders(client);
    const found = folders.find(folder => folder.role === role)
        ?? folders.find(folder => fallbackNames[role].includes(folder.path.toLowerCase()));
    if (!found) throw new Error(`The server does not provide a ${role} folder. Configure it in Mailcow webmail.`);
    return found.path;
}

export async function fetchFolders(params: MailCredentials): Promise<{
    success: boolean; folders: string[]; details: MailFolder[]; error?: string;
}> {
    try {
        const details = await queued(params, async () => listFolders(await connection(params)));
        return { success: true, folders: details.map(folder => folder.path), details };
    } catch (error) {
        return { success: false, folders: [], details: [], error: mailError(error) };
    }
}

function addresses(value: AddressObject | AddressObject[] | undefined): string {
    return Array.isArray(value) ? value.map(address => address.text).join(', ') : value?.text ?? '';
}

const headerQuery = {
    uid: true, flags: true,
    headers: ['from', 'to', 'cc', 'subject', 'date', 'message-id', 'in-reply-to', 'references'],
};

async function messageSummary(message: FetchMessageObject, folder: string, uidValidity: string): Promise<MailMessage> {
    const parsed = await simpleParser(message.headers ?? Buffer.alloc(0), { skipHtmlToText: true, skipTextToHtml: true });
    return {
        uid: message.uid, uidValidity, folder,
        subject: parsed.subject || '(no subject)', from: addresses(parsed.from), to: addresses(parsed.to),
        cc: addresses(parsed.cc), date: parsed.date?.toISOString() ?? '',
        flags: [...(message.flags ?? [])], messageId: parsed.messageId, inReplyTo: parsed.inReplyTo,
        references: typeof parsed.references === 'string' ? [parsed.references] : parsed.references ?? [],
    };
}

async function fetchSummaries(client: ImapFlow, range: string | number[], folder: string, uid: boolean): Promise<MailMessage[]> {
    const messages: FetchMessageObject[] = [];
    for await (const message of client.fetch(range, headerQuery, { uid })) messages.push(message);
    const validity = mailboxState(client).uidValidity;
    return Promise.all(messages.sort((a, b) => b.uid - a.uid).map(message => messageSummary(message, folder, validity)));
}

function validateSearch(search: MailSearch = {}): SearchObject {
    if (!search || typeof search !== 'object' || Array.isArray(search)) throw new Error('Invalid search');
    const query: SearchObject = {};
    for (const key of ['from', 'to', 'subject', 'text'] as const) {
        const value = search[key];
        if (value !== undefined) {
            if (typeof value !== 'string' || value.length > 512 || /[\0\r\n]/.test(value)) throw new Error(`Invalid search ${key}`);
            if (value) query[key] = value;
        }
    }
    for (const key of ['since', 'before'] as const) {
        if (search[key] !== undefined) {
            if (typeof search[key] !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(search[key]!)) throw new Error('Invalid search date');
            const date = new Date(search[key]!);
            if (!Number.isFinite(date.getTime())) throw new Error('Invalid search date');
            query[key] = date;
        }
    }
    for (const key of ['unread', 'flagged'] as const) {
        if (search[key] !== undefined && typeof search[key] !== 'boolean') throw new Error('Invalid search flag');
    }
    if (search.unread !== undefined) query.seen = !search.unread;
    if (search.flagged !== undefined) query.flagged = search.flagged;
    return query;
}

/** Bounded UID-window search; empty pages can still have a continuation cursor. */
export async function listEmails(credentials: MailCredentials, params: MailListRequest): Promise<MailListResult> {
    try {
        const limit = params.limit ?? 50;
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Page size must be between 1 and 100');
        if (params.beforeUid !== undefined) assertUid(params.beforeUid);
        const search = validateSearch(params.search);
        return await withMailbox(credentials, params.folder, async client => {
            const state = mailboxState(client);
            let upper = Math.min(state.uidNext - 1, (params.beforeUid ?? state.uidNext) - 1);
            const selected: number[] = [];
            for (let window = 0; window < 5 && upper >= 1 && selected.length < limit; window++) {
                const lower = Math.max(1, upper - 1999);
                const found = await client.search({ ...search, uid: `${lower}:${upper}` }, { uid: true });
                const matches = (found || []).filter(uid => uid >= lower && uid <= upper).sort((a, b) => b - a);
                const take = matches.slice(0, limit - selected.length);
                selected.push(...take);
                upper = selected.length === limit ? selected[selected.length - 1] - 1 : lower - 1;
            }
            return {
                success: true, emails: selected.length ? await fetchSummaries(client, selected, params.folder, true) : [],
                total: state.exists, hasMore: upper >= 1,
                nextBeforeUid: upper >= 1 ? upper + 1 : undefined, uidValidity: state.uidValidity,
            };
        }, params.uidValidity);
    } catch (error) {
        return { success: false, emails: [], hasMore: false, total: 0, error: mailError(error) };
    }
}

/** Legacy offset pagination fetches only the requested sequence range, not ALL headers. */
export async function fetchEmails(params: MailCredentials & {
    folder: string; page: number; limit: number;
}): Promise<MailListResult> {
    try {
        if (!Number.isInteger(params.page) || params.page < 0 || !Number.isInteger(params.limit)
            || params.limit < 1 || params.limit > 100) throw new Error('Invalid page or page size');
        return await withMailbox(params, params.folder, async client => {
            const state = mailboxState(client);
            const upper = state.exists - params.page * params.limit;
            const lower = Math.max(1, upper - params.limit + 1);
            return {
                success: true,
                emails: upper >= 1 ? await fetchSummaries(client, `${lower}:${upper}`, params.folder, false) : [],
                hasMore: lower > 1, total: state.exists, uidValidity: state.uidValidity,
            };
        });
    } catch (error) {
        return { success: false, emails: [], hasMore: false, total: 0, error: mailError(error) };
    }
}

export async function fetchEmailBody(params: MailCredentials & {
    folder: string; uid: number; uidValidity?: string;
}): Promise<MailBody> {
    const retained: string[] = [];
    try {
        assertUid(params.uid);
        return await withMailbox(params, params.folder, async client => {
            const metadata = await client.fetchOne(params.uid, { size: true }, { uid: true });
            if (!metadata) throw new Error('Message not found');
            if ((metadata.size ?? Infinity) > MAX_MESSAGE_BYTES) throw new Error('Message exceeds the 40 MB viewing limit');
            const message = await client.fetchOne(params.uid, { source: { maxLength: MAX_MESSAGE_BYTES + 1 } }, { uid: true });
            if (!message || !message.source) throw new Error('Message not found');
            if (message.source.length > MAX_MESSAGE_BYTES) throw new Error('Message exceeds the 40 MB viewing limit');
            const parsed = await simpleParser(message.source, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
            const attachments = parsed.attachments.map(attachment => {
                const result = retainAttachment(params, attachment.content, {
                    filename: attachment.filename || 'attachment.bin', contentType: attachment.contentType,
                    contentId: attachment.contentId?.replace(/^<|>$/g, ''), inline: attachment.contentDisposition === 'inline',
                });
                retained.push(result.id);
                return result;
            });
            await client.messageFlagsAdd(params.uid, ['\\Seen'], { uid: true });
            return {
                success: true, uid: params.uid, uidValidity: mailboxState(client).uidValidity,
                subject: parsed.subject ?? '', from: addresses(parsed.from), to: addresses(parsed.to),
                cc: addresses(parsed.cc), replyTo: addresses(parsed.replyTo), date: parsed.date?.toISOString() ?? '',
                bodyText: parsed.text ?? '', bodyHtml: parsed.html || '',
                rawHeaders: parsed.headerLines.map(header => header.line).join('\r\n'),
                messageId: parsed.messageId, inReplyTo: parsed.inReplyTo,
                references: typeof parsed.references === 'string' ? [parsed.references] : parsed.references ?? [],
                attachments,
            };
        }, params.uidValidity);
    } catch (error) {
        releaseAttachments(retained);
        return { success: false, error: mailError(error) };
    }
}

export async function setMessageFlag(credentials: MailCredentials, params: MessagesRequest & {
    flag: 'seen' | 'flagged' | 'answered'; value: boolean;
}): Promise<void> {
    assertMessages(params);
    const flag = { seen: '\\Seen', flagged: '\\Flagged', answered: '\\Answered' }[params.flag];
    if (!flag || typeof params.value !== 'boolean') throw new Error('Invalid message flag');
    await withMailbox(credentials, params.folder, async client => {
        const result = params.value
            ? await client.messageFlagsAdd(params.uids, [flag], { uid: true })
            : await client.messageFlagsRemove(params.uids, [flag], { uid: true });
        if (!result) throw new Error('The server did not update the message flags');
    }, params.uidValidity);
}

export async function moveMessages(credentials: MailCredentials, params: MessagesRequest & {
    toFolder?: string; role?: 'archive' | 'junk' | 'trash';
}): Promise<void> {
    assertMessages(params);
    if (params.toFolder !== undefined) assertFolder(params.toFolder);
    if (params.role !== undefined && !['archive', 'junk', 'trash'].includes(params.role)) throw new Error('Invalid folder role');
    if (!params.toFolder && !params.role) throw new Error('Choose a destination folder');
    await withMailbox(credentials, params.folder, async client => {
        const target = params.toFolder ?? await specialFolder(client, params.role!);
        if (target === params.folder) throw new Error('The message is already in the destination folder');
        if (!client.capabilities.has('MOVE') && !client.capabilities.has('UIDPLUS')) {
            throw new Error('The server cannot safely move selected messages');
        }
        if (!await client.messageMove(params.uids, target, { uid: true })) throw new Error('The server did not move the messages');
    }, params.uidValidity);
}

export async function trashMessages(credentials: MailCredentials, params: MessagesRequest & {
    permanent?: boolean; confirmed?: boolean;
}): Promise<void> {
    assertMessages(params);
    if (params.permanent !== undefined && typeof params.permanent !== 'boolean') throw new Error('Invalid delete request');
    if (!params.permanent) return moveMessages(credentials, { ...params, role: 'trash' });
    if (params.confirmed !== true) throw new Error('Permanent deletion requires confirmation');
    await withMailbox(credentials, params.folder, async client => {
        if (!client.capabilities.has('UIDPLUS')) throw new Error('The server cannot safely delete selected messages');
        if (!await client.messageDelete(params.uids, { uid: true })) throw new Error('The server did not delete the messages');
    }, params.uidValidity);
}

export async function deleteEmail(params: MailCredentials & { folder: string; uid: number }): Promise<void> {
    return trashMessages(params, { folder: params.folder, uids: [params.uid] });
}

export async function moveEmail(params: MailCredentials & { folder: string; uid: number; toFolder: string }): Promise<void> {
    return moveMessages(params, { folder: params.folder, uids: [params.uid], toFolder: params.toFolder });
}

export async function markEmailSeen(params: MailCredentials & { folder: string; uid: number; seen: boolean }): Promise<void> {
    return setMessageFlag(params, { folder: params.folder, uids: [params.uid], flag: 'seen', value: params.seen });
}

export async function saveSentCopy(credentials: MailCredentials, source: Buffer, messageId: string): Promise<'saved' | 'already-present'> {
    return queued(credentials, async () => {
        const client = await connection(credentials);
        const folder = await specialFolder(client, 'sent');
        const lock = await client.getMailboxLock(folder);
        try {
            const existing = await client.search({ header: { 'message-id': messageId } }, { uid: true });
            if (existing && existing.length) return 'already-present';
            if (!await client.append(folder, source, ['\\Seen'])) throw new Error('The server did not save the Sent copy');
            return 'saved';
        } finally { lock.release(); }
    });
}

export interface RemoteDraft { folder: string; uid: number; uidValidity: string }

export async function syncRemoteDraft(
    credentials: MailCredentials, source: Buffer, messageId: string, previous?: RemoteDraft,
): Promise<RemoteDraft> {
    return queued(credentials, async () => {
        const client = await connection(credentials);
        const folder = previous?.folder ?? await specialFolder(client, 'drafts');
        const lock = await client.getMailboxLock(folder);
        try {
            if (!client.capabilities.has('UIDPLUS')) throw new Error('The server does not support safe draft synchronization');
            const validity = mailboxState(client).uidValidity;
            const existing = await client.search({ header: { 'message-id': messageId } }, { uid: true });
            let uid = existing && existing.length ? Math.max(...existing) : undefined;
            if (!uid) {
                const appended = await client.append(folder, source, ['\\Draft']);
                if (!appended || !appended.uid) throw new Error('The server did not confirm the draft UID. Retry synchronization, not sending.');
                uid = appended.uid;
            }
            // Append first: never destroy the previous draft until the new copy is confirmed.
            if (previous && previous.uid !== uid) {
                if (previous.uidValidity !== validity) throw new Error('The Drafts folder changed. The local draft is preserved.');
                if (!await client.messageDelete(previous.uid, { uid: true })) throw new Error('The previous server draft could not be removed');
            }
            return { folder, uid, uidValidity: validity };
        } finally { lock.release(); }
    });
}

export async function deleteRemoteDraft(credentials: MailCredentials, draft: RemoteDraft): Promise<void> {
    await withMailbox(credentials, draft.folder, async client => {
        if (!client.capabilities.has('UIDPLUS')) throw new Error('The server cannot safely delete the draft');
        if (!await client.messageDelete(draft.uid, { uid: true })) throw new Error('The server did not delete the draft');
    }, draft.uidValidity);
}

/** Bounded metadata-only polling; use uidNext as the next baseline, not the highest unread UID. */
export async function pollUnreadSnapshot(credentials: MailCredentials, previous?: UnreadSnapshot): Promise<UnreadSnapshot> {
    return withMailbox(credentials, 'INBOX', async client => {
        const state = mailboxState(client);
        const accountKey = mailAccountKey(credentials);
        const sameMailbox = previous?.accountKey === accountKey && previous.uidValidity === state.uidValidity;
        const lower = Math.max(1, state.uidNext - 2000, sameMailbox ? previous.uidNext : 1);
        const upper = state.uidNext - 1;
        const result = upper >= lower
            ? await client.search({ seen: false, uid: `${lower}:${upper}` }, { uid: true }) : [];
        return {
            accountKey, uidValidity: state.uidValidity, uidNext: state.uidNext,
            uids: (result || []).filter(uid => uid >= lower && uid <= upper),
        };
    });
}
