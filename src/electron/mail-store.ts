import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import { mailAccountKey, type MailAccount } from './core/mail.js';

export interface MailEncryption {
    isEncryptionAvailable(): boolean;
    getSelectedStorageBackend?(): string;
    encryptString(value: string): Buffer;
    decryptString(value: Buffer): string;
}

/** Fail closed: Electron's Linux basic_text backend is not encrypted storage. */
export class EncryptedMailStore {
    private readonly queues = new Map<string, Promise<void>>();

    constructor(private readonly directory: string, private readonly encryption: MailEncryption = safeStorage) {}

    private assertEncryption(): void {
        if (!this.encryption.isEncryptionAvailable() || this.encryption.getSelectedStorageBackend?.() === 'basic_text') {
            throw new Error('Encrypted mail storage is unavailable. Unlock the operating system keyring and try again.');
        }
    }

    private filename(account: MailAccount, collection: string): string {
        if (!/^[a-z-]+$/.test(collection)) throw new Error('Invalid mail collection');
        const key = createHash('sha256').update(mailAccountKey(account)).digest('hex');
        return path.join(this.directory, `${key}-${collection}.bin`);
    }

    async read<T>(account: MailAccount, collection: string, initial: T): Promise<T> {
        this.assertEncryption();
        let bytes: Buffer;
        try {
            bytes = await readFile(this.filename(account, collection));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return initial;
            throw error;
        }
        const envelope: unknown = JSON.parse(this.encryption.decryptString(bytes));
        if (!envelope || typeof envelope !== 'object' || !('account' in envelope) || !('value' in envelope)
            || envelope.account !== mailAccountKey(account)) throw new Error('Encrypted mail data does not belong to this account');
        return envelope.value as T;
    }

    private async write<T>(account: MailAccount, collection: string, value: T): Promise<void> {
        this.assertEncryption();
        const encrypted = this.encryption.encryptString(JSON.stringify({ account: mailAccountKey(account), value }));
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        const filename = this.filename(account, collection);
        const pending = `${filename}.${randomUUID()}.pending`;
        const file = await open(pending, 'wx', 0o600);
        try {
            await file.writeFile(encrypted);
            await file.sync();
        } finally {
            await file.close();
        }
        try {
            await rename(pending, filename);
        } catch (error) {
            try {
                await unlink(pending);
            } catch (cleanupError) {
                if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') {
                    throw new AggregateError([error, cleanupError], 'Could not persist or clean up encrypted mail data');
                }
            }
            throw error;
        }
    }

    async update<T, R>(
        account: MailAccount, collection: string, initial: T,
        operation: (state: T) => Promise<R> | R,
    ): Promise<R> {
        const key = this.filename(account, collection);
        const previous = this.queues.get(key) ?? Promise.resolve();
        const result = previous.then(async () => {
            const state = await this.read(account, collection, initial);
            const output = await operation(state);
            await this.write(account, collection, state);
            return output;
        });
        const settled = result.then(() => undefined, () => undefined);
        this.queues.set(key, settled);
        void settled.then(() => { if (this.queues.get(key) === settled) this.queues.delete(key); });
        return result;
    }
}

let defaultStore: EncryptedMailStore | undefined;
export function getMailStore(): EncryptedMailStore {
    return defaultStore ??= new EncryptedMailStore(path.join(app.getPath('userData'), 'encrypted-mail'));
}
