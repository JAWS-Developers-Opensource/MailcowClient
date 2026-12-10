import { createHash, randomUUID } from 'node:crypto';
import {
    assertCompose, assertMailId, composeFields, mailAccountKey, mailError,
    type ComposeMessage, type DraftSaveRequest, type MailAttachment, type MailCredentials, type MailDraft,
} from './core/mail.js';
import {
    attachmentsAvailable, releaseAttachments, resolveAttachments, retainAttachment,
} from './mail-attachments.js';
import { composeMail } from './mail-mime.js';
import { deleteRemoteDraft, syncRemoteDraft, type RemoteDraft } from './imap.js';
import { EncryptedMailStore, getMailStore } from './mail-store.js';

interface DraftAttachment {
    metadata: Omit<MailAttachment, 'id'>;
    base64: string;
}
interface StoredDraft extends Omit<MailDraft, 'attachments' | 'attachmentIds'> {
    attachments: DraftAttachment[];
    remote?: RemoteDraft;
    messageId: string;
    fingerprint?: string;
    attemptedSync?: boolean;
}
type Drafts = Record<string, StoredDraft>;

export class DraftService {
    private readonly queues = new Map<string, Promise<void>>();
    private readonly hydrated = new Map<string, { updatedAt: string; attachments: MailAttachment[] }>();

    constructor(private readonly store: EncryptedMailStore = getMailStore()) {}

    private queue<T>(credentials: MailCredentials, operation: () => Promise<T>): Promise<T> {
        const key = mailAccountKey(credentials);
        const result = (this.queues.get(key) ?? Promise.resolve()).then(operation);
        const settled = result.then(() => undefined, () => undefined);
        this.queues.set(key, settled);
        void settled.then(() => { if (this.queues.get(key) === settled) this.queues.delete(key); });
        return result;
    }

    private publicDraft(credentials: MailCredentials, stored: StoredDraft): MailDraft {
        const key = `${mailAccountKey(credentials)}:${stored.id}`;
        const cached = this.hydrated.get(key);
        let attachments = cached?.attachments;
        if (!cached || cached.updatedAt !== stored.updatedAt
            || !attachmentsAvailable(credentials, cached.attachments.map(attachment => attachment.id))) {
            const restored: MailAttachment[] = [];
            try {
                for (const attachment of stored.attachments) {
                    restored.push(retainAttachment(credentials, Buffer.from(attachment.base64, 'base64'), attachment.metadata));
                }
            } catch (error) {
                releaseAttachments(restored.map(attachment => attachment.id));
                throw error;
            }
            attachments = restored;
            this.hydrated.set(key, { updatedAt: stored.updatedAt, attachments });
        }
        return {
            ...composeFields(stored as ComposeMessage), id: stored.id, updatedAt: stored.updatedAt,
            attachmentIds: attachments!.map(attachment => attachment.id), attachments: attachments!,
            syncState: stored.syncState, syncError: stored.syncError,
        };
    }

    async list(credentials: MailCredentials): Promise<MailDraft[]> {
        return this.queue(credentials, async () => {
            const drafts = await this.store.read<Drafts>(credentials, 'drafts', {});
            return Object.values(drafts).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map(draft => this.publicDraft(credentials, draft));
        });
    }

    async get(credentials: MailCredentials, id: string): Promise<MailDraft> {
        assertMailId(id, 'draft ID');
        return this.queue(credentials, async () => {
            const drafts = await this.store.read<Drafts>(credentials, 'drafts', {});
            const draft = drafts[id];
            if (!draft) throw new Error('Draft not found');
            return this.publicDraft(credentials, draft);
        });
    }

    async save(credentials: MailCredentials, input: DraftSaveRequest): Promise<MailDraft> {
        assertCompose(input, true);
        if (input.id !== undefined) assertMailId(input.id, 'draft ID');
        if (input.sync !== undefined && typeof input.sync !== 'boolean') throw new Error('Invalid draft synchronization option');
        return this.queue(credentials, async () => {
            const id = input.id ?? randomUUID();
            const selected = resolveAttachments(credentials, input.attachmentIds);
            const saved = await this.store.update<Drafts, StoredDraft>(credentials, 'drafts', {}, drafts => {
                const previous = drafts[id];
                if (!previous && Object.keys(drafts).length >= 50) throw new Error('The local draft limit is 50 messages');
                const content = composeFields(input);
                delete content.attachmentIds;
                const attachments = selected.map(attachment => {
                    const { filename, contentType, size, contentId, inline } = attachment.metadata;
                    const metadata = { filename, contentType, size, contentId, inline };
                    return { metadata, base64: attachment.content.toString('base64') };
                });
                const fingerprint = createHash('sha256').update(JSON.stringify({ content, attachments })).digest('hex');
                if ((previous?.attemptedSync || previous?.syncState === 'error') && previous.fingerprint !== fingerprint) {
                    throw new Error('Retry the previous draft synchronization before changing this draft; the server outcome is uncertain.');
                }
                const stored: StoredDraft = {
                    ...content, id, updatedAt: new Date().toISOString(),
                    syncState: input.sync === false && previous?.attemptedSync ? previous.syncState : 'pending',
                    syncError: input.sync === false && previous?.attemptedSync ? previous.syncError : undefined,
                    attachments, fingerprint,
                    remote: previous?.remote,
                    attemptedSync: input.sync !== false || previous?.attemptedSync === true,
                    messageId: previous?.fingerprint === fingerprint ? previous.messageId : `<draft-${randomUUID()}@mailcowclient.local>`,
                };
                const others = Object.values(drafts).filter(draft => draft.id !== id);
                const encodedSize = [stored, ...others].reduce((total, draft) =>
                    total + draft.body.length + draft.attachments.reduce((sum, attachment) => sum + attachment.base64.length, 0), 0);
                if (encodedSize > 100 * 1024 * 1024) throw new Error('Encrypted drafts exceed the 100 MB storage limit');
                drafts[id] = stored;
                return stored;
            });
            // Retain the already-selected buffers rather than duplicating large attachment content.
            this.hydrated.set(`${mailAccountKey(credentials)}:${id}`, {
                updatedAt: saved.updatedAt, attachments: selected.map(attachment => attachment.metadata),
            });
            if (input.sync !== false) {
                try {
                    const composed = await composeMail(credentials, input, saved.messageId, true);
                    saved.remote = await syncRemoteDraft(credentials, composed.sentSource, saved.messageId, saved.remote);
                    saved.syncState = 'synced';
                    saved.attemptedSync = false;
                    delete saved.syncError;
                } catch (error) {
                    saved.syncState = 'error';
                    saved.syncError = `Saved locally, but IMAP synchronization failed: ${mailError(error)}`;
                }
                try {
                    await this.store.update<Drafts, void>(credentials, 'drafts', {}, drafts => { drafts[id] = saved; });
                } catch (error) {
                    saved.syncState = 'error';
                    saved.syncError = `Saved locally, but the synchronization outcome could not be persisted: ${mailError(error)}`;
                }
            }
            return this.publicDraft(credentials, saved);
        });
    }

    async delete(credentials: MailCredentials, id: string): Promise<void> {
        assertMailId(id, 'draft ID');
        return this.queue(credentials, async () => {
            const drafts = await this.store.read<Drafts>(credentials, 'drafts', {});
            const draft = drafts[id];
            if (!draft) throw new Error('Draft not found');
            if (draft.attemptedSync) throw new Error('Retry draft synchronization before deleting; the server outcome is uncertain.');
            if (draft.remote) {
                try {
                    await deleteRemoteDraft(credentials, draft.remote);
                } catch (error) {
                    draft.syncState = 'error';
                    draft.syncError = `Could not delete the server draft. The local draft was kept: ${mailError(error)}`;
                    await this.store.update<Drafts, void>(credentials, 'drafts', {}, current => { current[id] = draft; });
                    throw new Error(draft.syncError);
                }
            }
            await this.store.update<Drafts, void>(credentials, 'drafts', {}, current => { delete current[id]; });
            this.hydrated.delete(`${mailAccountKey(credentials)}:${id}`);
        });
    }
}
