import { app } from 'electron';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AuthError, keyFor } from './core/auth-net.js';
import { refreshTokens } from './core/auth-native.js';
import { credentialKey, migrate, publicAccount, unverified, type AccountRecord, type Directory, type Secret, type TransportCredentials, type Vault } from './core/auth-store.js';

const service = 'MailCowClient';
const testVault = new Map<string, string>();
let active: string | null = null;
let directory: Directory | undefined;
let queue: Promise<void> = Promise.resolve();
const file = () => join(app.getPath('userData'), 'accounts-v2.json');
const isolated = () => !app.isPackaged && !!process.env.MAILCOW_TEST_PROFILE;
async function vaultOperation<T>(run: (k: typeof import('keytar')) => Promise<T>): Promise<T> {
    try { return await run((await import('keytar')).default); } catch { throw new AuthError('vault'); }
}
const vault: Vault = {
    get: key => isolated() ? Promise.resolve(testVault.get(key) ?? null) : vaultOperation(k => k.getPassword(service, key)),
    put: async (key, value) => { if (isolated()) testVault.set(key, value); else await vaultOperation(k => k.setPassword(service, key, value)); },
    drop: async key => { if (isolated()) testVault.delete(key); else await vaultOperation(k => k.deletePassword(service, key)); },
};
async function save(dir: Directory) {
    const target = file(), next = `${target}.${randomUUID()}.new`;
    await writeFile(next, JSON.stringify(dir), { mode: 0o600, flag: 'wx' });
    await rename(next, target);
    directory = dir;
}
async function load(): Promise<Directory> {
    if (directory) return directory;
    let existing: Directory | null = null;
    try {
        existing = JSON.parse(await readFile(file(), 'utf8')) as Directory;
        if (existing?.version !== 1 || !Array.isArray(existing.accounts) || existing.accounts.some(a => a.id !== keyFor(a))) throw new AuthError('vault');
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new AuthError('vault'); }
    return directory = await migrate(vault, existing, save);
}
function locked<T>(operation: (dir: Directory) => Promise<T>): Promise<T> {
    const result = queue.then(async () => operation(await load()));
    queue = result.then(() => undefined, () => undefined);
    return result;
}
function find(dir: Directory, id: string) {
    const account = dir.accounts.find(a => a.id === id);
    if (!account) throw new AuthError('reauth');
    return account;
}
async function readIdentity(dir: Directory, id: string) {
    const account = find(dir, id), key = credentialKey(id);
    const raw = await vault.get(key);
    if (!raw) throw new AuthError('reauth');
    let secret: Secret;
    try { secret = JSON.parse(raw) as Secret; } catch { throw new AuthError('vault'); }
    if (secret?.kind !== account.method || (secret.kind === 'password' && typeof secret.password !== 'string')) throw new AuthError('vault');
    if (secret.kind === 'native') {
        if (!account.provider || !secret.tokens?.access || !Number.isFinite(secret.tokens.expiresAt)) throw new AuthError('vault');
        if (secret.tokens.expiresAt <= Date.now() + 30_000) {
            try { secret = { kind: 'native', tokens: await refreshTokens(account.provider, account.email, secret.tokens) }; }
            catch (e) {
                if (e instanceof AuthError && ['reauth', 'identity'].includes(e.code)) await vault.drop(key);
                throw e;
            }
            await vault.put(key, JSON.stringify(secret));
        }
    }
    return { account, secret };
}
export const getAccounts = () => locked(async d => d.accounts.map(publicAccount));
export const getSelected = () => locked(async d => d.selected);
export const getActiveId = () => active;
export const removeApiKey = () => vault.drop('mailcow_api_key');
export const readForVerification = (id: string) => locked(d => readIdentity(d, id));

export async function activate(account: AccountRecord, secret: Secret, signal: AbortSignal) {
    return locked(async d => {
        if (signal.aborted) throw new AuthError('cancelled');
        await vault.put(credentialKey(account.id), JSON.stringify(secret));
        await save({ ...d, selected: account.id, accounts: [...d.accounts.filter(a => a.id !== account.id), account] });
        active = account.id;
        return publicAccount(account);
    });
}
export function signOut() {
    return locked(async d => {
        const id = active ?? d.selected;
        active = null;
        if (id) await vault.drop(credentialKey(id));
        await save({ ...d, selected: null, accounts: d.accounts.map(a => a.id === id ? { ...a, verified: unverified() } : a) });
    });
}
export function forget(id: string) {
    return locked(async d => {
        find(d, id);
        if (active === id) active = null;
        await vault.drop(credentialKey(id));
        await save({ ...d, selected: d.selected === id ? null : d.selected, accounts: d.accounts.filter(a => a.id !== id) });
    });
}
export function getAccountCredentials(id: string): Promise<TransportCredentials> {
    return locked(async d => {
        if (!active) throw new AuthError('reauth');
        const { account, secret } = await readIdentity(d, id);
        if (!account.verified.imap) throw new AuthError('reauth');
        return { ...publicAccount(account), imap: account.imap, smtp: account.smtp,
            caldav: account.verified.caldav ? account.caldav : undefined, carddav: account.verified.carddav ? account.carddav : undefined,
            password: secret.kind === 'password' ? secret.password : '', accessToken: secret.kind === 'native' ? secret.tokens.access : undefined };
    });
}
export function getCredentials() {
    if (!active) return Promise.reject<TransportCredentials>(new AuthError('reauth'));
    return getAccountCredentials(active);
}
export async function getAccountsWithCredentials() {
    if (!active) throw new AuthError('reauth');
    const results: TransportCredentials[] = [];
    for (const account of await getAccounts()) {
        if (!account.verified.imap) continue;
        try { results.push(await getAccountCredentials(account.id)); }
        catch (e) { if (!(e instanceof AuthError) || e.code !== 'reauth') throw e; }
    }
    return results;
}
