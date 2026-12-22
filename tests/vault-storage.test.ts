import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ dir: '', vault: new Map<string, string>(), locked: false }));
vi.mock('electron', () => ({ app: { isPackaged: true, getPath: () => mocks.dir }, safeStorage: {} }));
vi.mock('keytar', () => {
    const guard = async <T,>(run: () => T) => { if (mocks.locked) throw new Error('raw keyring detail'); return run(); };
    return { default: {
        getPassword: (_service: string, key: string) => guard(() => mocks.vault.get(key) ?? null),
        setPassword: (_service: string, key: string, value: string) => guard(() => { mocks.vault.set(key, value); }),
        deletePassword: (_service: string, key: string) => guard(() => mocks.vault.delete(key)),
    } };
});

import { keyFor } from '../src/electron/core/auth-net';
import type { AccountRecord } from '../src/electron/core/auth-store';
import { EncryptedMailStore } from '../src/electron/mail-store';

const identity = { email: 'alex@example.test', host: 'mail.example.test' };
const account: AccountRecord = {
    ...identity, id: keyFor(identity), method: 'password', imap: { host: identity.host, port: 993, secure: true },
    smtp: { host: identity.host, port: 587, secure: false }, verified: { imap: true, smtp: true, caldav: false, carddav: false, sieve: false },
    caldav: 'https://mail.example.test/dav/',
};
const secret = { kind: 'password' as const, password: 'fixture-app-password' };
const signal = () => new AbortController().signal;

beforeEach(async () => { mocks.dir = await mkdtemp(path.join(tmpdir(), 'mailcow-vault-')); mocks.vault.clear(); mocks.locked = false; vi.resetModules(); });
afterEach(async () => { await rm(mocks.dir, { recursive: true, force: true }); });

describe('account storage', () => {
    const load = () => import('../src/electron/storage');
    it('writes secrets only to the system vault, never to disk or public metadata', async () => {
        const storage = await load();
        const result = await storage.activate(account, secret, signal());
        expect(JSON.stringify([result, await storage.getAccounts()])).not.toContain(secret.password);
        const files = await readdir(mocks.dir);
        expect(files).toEqual(['accounts-v2.json']);
        const file = path.join(mocks.dir, files[0]);
        expect(await readFile(file, 'utf8')).not.toContain(secret.password);
        if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
        expect([...mocks.vault.values()].join()).toContain(secret.password);
    });
    it('withholds unverified service endpoints and requires a session', async () => {
        const storage = await load();
        await expect(storage.getCredentials()).rejects.toThrow('auth/reauth');
        await expect(storage.getAccountsWithCredentials()).rejects.toThrow('auth/reauth');
        await storage.activate(account, secret, signal());
        expect(await storage.getCredentials()).toMatchObject({ ...identity, password: secret.password, caldav: undefined });
        expect(await storage.getAccountsWithCredentials()).toHaveLength(1);
        vi.resetModules();
        await expect((await load()).getAccountCredentials(account.id)).rejects.toThrow('auth/reauth');
    });
    it('erases the secret on sign-out and account removal', async () => {
        const storage = await load();
        await storage.activate(account, secret, signal());
        await storage.signOut();
        expect(mocks.vault.size).toBe(0);
        await expect(storage.getCredentials()).rejects.toThrow('auth/reauth');
        await storage.activate(account, secret, signal());
        await storage.forget(account.id);
        expect(mocks.vault.size).toBe(0);
        expect(await storage.getAccounts()).toEqual([]);
    });
    it('does not store anything for a cancelled sign-in and hides keyring details', async () => {
        const storage = await load();
        await expect(storage.activate(account, secret, AbortSignal.abort())).rejects.toThrow('auth/cancelled');
        expect(mocks.vault.size).toBe(0);
        mocks.locked = true;
        await expect(storage.activate(account, secret, signal())).rejects.toThrow(/^auth\/vault$/);
    });
    it('rejects a tampered account directory without replacing it', async () => {
        const tampered = JSON.stringify({ version: 1, selected: null, accounts: [{ ...account, host: 'evil.test' }] });
        await writeFile(path.join(mocks.dir, 'accounts-v2.json'), tampered);
        await expect((await load()).getAccounts()).rejects.toThrow('auth/vault');
        expect(await readFile(path.join(mocks.dir, 'accounts-v2.json'), 'utf8')).toBe(tampered);
    });
});

describe('encrypted mail store', () => {
    const encryption = {
        isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: (value: string) => Buffer.from(Buffer.from(value).toString('base64')),
        decryptString: (value: Buffer) => Buffer.from(value.toString(), 'base64').toString(),
    };
    it.each([{ isEncryptionAvailable: () => false }, { getSelectedStorageBackend: () => 'basic_text' }])('fails closed without a real keyring', async override => {
        const store = new EncryptedMailStore(path.join(mocks.dir, 'mail'), { ...encryption, ...override });
        await expect(store.update(identity, 'drafts', {}, () => 1)).rejects.toThrow('unavailable');
        await expect(store.read(identity, 'drafts', {})).rejects.toThrow('unavailable');
        expect(await readdir(mocks.dir)).toEqual([]);
    });
    it('isolates accounts, serializes updates and rejects swapped files', async () => {
        const directory = path.join(mocks.dir, 'mail'), store = new EncryptedMailStore(directory, encryption);
        const add = (n: number) => store.update<Record<string, number>, void>(identity, 'drafts', {}, state => { state[`k${n}`] = n; });
        await Promise.all([1, 2, 3].map(add));
        expect(await store.read(identity, 'drafts', {})).toEqual({ k1: 1, k2: 2, k3: 3 });
        const other = { ...identity, email: 'sam@example.test' };
        expect(await store.read(other, 'drafts', {})).toEqual({});
        const [mine] = await readdir(directory);
        expect(mine).not.toContain('alex');
        const content = await readFile(path.join(directory, mine));
        await store.update(other, 'drafts', {}, () => undefined);
        const theirs = (await readdir(directory)).find(name => name !== mine)!;
        await writeFile(path.join(directory, theirs), content);
        await expect(store.read(other, 'drafts', {})).rejects.toThrow('does not belong');
        await expect(store.read(identity, '../escape', {})).rejects.toThrow('Invalid mail collection');
    });
});
