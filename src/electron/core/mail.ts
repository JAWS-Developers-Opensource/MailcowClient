/** Main-process credentials. Never expose this type's values through the bridge. */
export interface MailCredentials {
    email: string;
    host: string;
    password: string;
    accessToken?: string;
    imap?: { host: string; port: number; secure: boolean };
    smtp?: { host: string; port: number; secure: boolean };
    verified?: { smtp: boolean };
}

export interface MailAccount { email: string; host: string }
export interface AccountRequest { account?: MailAccount }
export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'archive' | 'junk';
export interface MailFolder { path: string; name: string; delimiter: string; role?: FolderRole }
export interface MailResult { success: boolean; error?: string }
export interface MailAttachment {
    id: string;
    filename: string;
    contentType: string;
    size: number;
    contentId?: string;
    inline?: boolean;
}
export interface MailMessage {
    uid: number;
    uidValidity?: string;
    subject: string;
    from: string;
    to: string;
    cc?: string;
    date: string;
    flags: string[];
    folder: string;
    messageId?: string;
    inReplyTo?: string;
    references?: string[];
}
export interface MailBody extends MailResult {
    uid?: number;
    uidValidity?: string;
    subject?: string;
    from?: string;
    to?: string;
    cc?: string;
    replyTo?: string;
    date?: string;
    bodyText?: string;
    /** Untrusted HTML: sanitize and block external resources in the renderer. */
    bodyHtml?: string;
    rawHeaders?: string;
    messageId?: string;
    inReplyTo?: string;
    references?: string[];
    attachments?: MailAttachment[];
}
export interface MailSearch {
    from?: string;
    to?: string;
    subject?: string;
    text?: string;
    since?: string;
    before?: string;
    unread?: boolean;
    flagged?: boolean;
}
export interface MailListRequest extends AccountRequest {
    folder: string;
    limit?: number;
    beforeUid?: number;
    uidValidity?: string;
    search?: MailSearch;
}
export interface MailListResult extends MailResult {
    emails: MailMessage[];
    hasMore: boolean;
    /** Mailbox count, not an expensive full-search match count. */
    total: number;
    nextBeforeUid?: number;
    uidValidity?: string;
}
export interface MessageRequest extends AccountRequest { folder: string; uid: number; uidValidity?: string }
export interface MessagesRequest extends AccountRequest { folder: string; uids: number[]; uidValidity?: string }
export interface ComposeMessage {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body: string;
    isHtml?: boolean;
    attachmentIds?: string[];
    replyTo?: string;
    inReplyTo?: string;
    references?: string[];
}
export interface MailSendRequest extends AccountRequest, ComposeMessage { submissionId?: string }
export interface MailSendResult extends MailResult {
    messageId?: string;
    delivery: 'sent' | 'partial' | 'failed' | 'unknown';
    sentCopy: 'saved' | 'already-present' | 'failed' | 'not-attempted';
    accepted?: string[];
    rejected?: string[];
    warning?: string;
}
export interface MailDraft extends ComposeMessage {
    id: string;
    updatedAt: string;
    attachmentIds: string[];
    attachments: MailAttachment[];
    syncState: 'pending' | 'synced' | 'error';
    syncError?: string;
}
export interface DraftSaveRequest extends AccountRequest, ComposeMessage { id?: string; sync?: boolean }
export interface MailBridge {
    folders(params?: AccountRequest): Promise<MailResult & { folders: string[]; details: MailFolder[] }>;
    list(params: MailListRequest): Promise<MailListResult>;
    body(params: MessageRequest): Promise<MailBody>;
    setFlag(params: MessagesRequest & { flag: 'seen' | 'flagged' | 'answered'; value: boolean }): Promise<MailResult>;
    move(params: MessagesRequest & { toFolder?: string; role?: 'archive' | 'junk' | 'trash' }): Promise<MailResult>;
    trash(params: MessagesRequest & { permanent?: boolean; confirmed?: boolean }): Promise<MailResult>;
    chooseAttachments(params?: AccountRequest): Promise<MailResult & { attachments: MailAttachment[]; canceled?: boolean }>;
    saveAttachment(params: AccountRequest & { id: string }): Promise<MailResult & { canceled?: boolean }>;
    draftList(params?: AccountRequest): Promise<MailResult & { drafts: MailDraft[] }>;
    draftGet(params: AccountRequest & { id: string }): Promise<MailResult & { draft?: MailDraft }>;
    draftSave(params: DraftSaveRequest): Promise<MailResult & { draft?: MailDraft }>;
    draftDelete(params: AccountRequest & { id: string }): Promise<MailResult>;
    send(params: MailSendRequest): Promise<MailSendResult>;
}

export interface UnreadSnapshot {
    accountKey: string;
    uidValidity: string;
    uidNext: number;
    uids: number[];
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_MESSAGE_BYTES = 40 * 1024 * 1024;
export const MAX_BULK_MESSAGES = 500;

export function mailAccountKey(account: MailAccount): string {
    return JSON.stringify([account.host.toLowerCase().replace(/\.$/, ''), account.email.toLowerCase()]);
}

export function mailError(error: unknown): string {
    return error instanceof Error ? error.message : 'Mail operation failed';
}

export function assertRecord(value: unknown): asserts value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid mail request');
}

export function assertMailString(value: unknown, field: string, max = 512, empty = false): asserts value is string {
    if (typeof value !== 'string' || value.length > max || (!empty && !value.length) || value.includes('\0')) {
        throw new Error(`Invalid ${field}`);
    }
}

export function assertMailId(value: unknown, field: string): asserts value is string {
    assertMailString(value, field, 128);
    if (!/^[a-z0-9_-]+$/i.test(value) || Object.prototype.hasOwnProperty.call(Object.prototype, value)) throw new Error(`Invalid ${field}`);
}

export function assertHeader(value: unknown, field: string, max = 4096): asserts value is string {
    assertMailString(value, field, max, true);
    if (/[\r\n]/.test(value)) throw new Error(`Invalid ${field}`);
}

export function assertUid(value: unknown): asserts value is number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 0xffffffff) {
        throw new Error('Invalid message UID');
    }
}

export function assertUidValidity(value: unknown): asserts value is string | undefined {
    if (value !== undefined && (typeof value !== 'string' || !/^\d{1,20}$/.test(value))) {
        throw new Error('Invalid UIDVALIDITY');
    }
}

export function assertFolder(value: unknown): asserts value is string {
    assertMailString(value, 'folder', 1024);
    if (/[\r\n]/.test(value)) throw new Error('Invalid folder');
}

export function assertMessages(value: unknown): asserts value is MessagesRequest {
    assertRecord(value);
    assertFolder(value.folder);
    assertUidValidity(value.uidValidity);
    if (!Array.isArray(value.uids) || !value.uids.length || value.uids.length > MAX_BULK_MESSAGES) {
        throw new Error(`Select between 1 and ${MAX_BULK_MESSAGES} messages`);
    }
    value.uids.forEach(assertUid);
}

export function assertCompose(value: unknown, draft = false): asserts value is ComposeMessage {
    assertRecord(value);
    assertHeader(value.to, 'recipient');
    if (!draft && ![value.to, value.cc, value.bcc].some(v => typeof v === 'string' && v.trim())) {
        throw new Error('At least one recipient is required');
    }
    assertHeader(value.subject, 'subject');
    assertMailString(value.body, 'message body', 5 * 1024 * 1024, true);
    for (const name of ['cc', 'bcc', 'replyTo', 'inReplyTo'] as const) {
        if (value[name] !== undefined) assertHeader(value[name], name);
    }
    if (value.isHtml !== undefined && typeof value.isHtml !== 'boolean') throw new Error('Invalid body format');
    if (value.attachmentIds !== undefined) {
        if (!Array.isArray(value.attachmentIds) || value.attachmentIds.length > 30) throw new Error('Too many attachments');
        value.attachmentIds.forEach(id => assertMailString(id, 'attachment ID', 128));
        if (new Set(value.attachmentIds).size !== value.attachmentIds.length) throw new Error('Duplicate attachment ID');
    }
    if (value.references !== undefined) {
        if (!Array.isArray(value.references) || value.references.length > 100) throw new Error('Too many reply references');
        value.references.forEach(reference => assertHeader(reference, 'reply reference', 998));
    }
}

/** Pick fields rather than forwarding renderer-controlled transport options. */
export function composeFields(value: ComposeMessage): ComposeMessage {
    return {
        to: value.to, cc: value.cc, bcc: value.bcc, subject: value.subject, body: value.body,
        isHtml: value.isHtml, attachmentIds: value.attachmentIds,
        replyTo: value.replyTo, inReplyTo: value.inReplyTo, references: value.references,
    };
}
