import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import type { Destination, MailCheckpoint } from './desktop.js';
import { applyPreferences, defaultPreferences } from './desktop.js';

type AccountState = {
    preferences: typeof defaultPreferences;
    inbox?: MailCheckpoint;
    delivered: Record<string, number>;
    history: { at: number; destination: Destination }[];
};

const empty = (): AccountState => ({ preferences: { ...defaultPreferences }, delivered: {}, history: [] });
export const accountKey = (account: { host: string; email: string }) =>
    createHash('sha256').update(JSON.stringify([account.host.toLowerCase(), account.email.toLowerCase()])).digest('hex');
export const deliveryKey = (key: string) => createHash('sha256').update(key).digest('hex');

export class DesktopStore {
    private sequence: Promise<unknown> = Promise.resolve();
    constructor(private readonly file: string) {}

    private async read(): Promise<Record<string, AccountState>> {
        let text: string;
        try {
            text = await readFile(this.file, 'utf8');
        } catch (error) {
            if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
            throw error;
        }
        const data = JSON.parse(text);
        if (!data || data.version !== 1 || typeof data.accounts !== 'object' || !data.accounts || Array.isArray(data.accounts)) {
            throw new Error('Unrecognized desktop settings file; existing settings have been preserved.');
        }
        return data.accounts;
    }

    async get(key: string): Promise<AccountState> {
        await this.sequence;
        const record = (await this.read())[key] ?? empty();
        return { ...record, preferences: applyPreferences(defaultPreferences, record.preferences) };
    }

    async update(key: string, change: (current: AccountState) => void): Promise<void> {
        const task = this.sequence.then(async () => {
            const accounts = await this.read();
            const state = accounts[key] ?? empty();
            change(state);
            accounts[key] = state;
            const temp = `${this.file}.${randomUUID()}.tmp`;
            await writeFile(temp, JSON.stringify({ version: 1, accounts }), { mode: 0o600 });
            await rename(temp, this.file);
        });
        // A failed operation rejects its caller, but must not poison later independent writes.
        this.sequence = task.then(() => undefined, () => undefined);
        await task;
    }
}
