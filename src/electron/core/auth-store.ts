import type { AccountPublic, MailEndpoint } from './auth-contract.js';
import { address, AuthError, keyFor, plainHost } from './auth-net.js';
import type { Provider, Tokens } from './auth-native.js';

export type AccountRecord = AccountPublic & { imap: MailEndpoint; smtp: MailEndpoint; caldav?: string; carddav?: string; provider?: Provider };
export type Secret = { kind: 'password'; password: string } | { kind: 'native'; tokens: Tokens };
export type Directory = { version: 1; accounts: AccountRecord[]; selected: string | null };
export type TransportCredentials = Omit<AccountRecord, 'provider' | 'method'> & { password: string; accessToken?: string };
export interface Vault {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
    drop(key: string): Promise<void>;
}
export const unverified = () => ({ imap: false, smtp: false, caldav: false, carddav: false, sieve: false });
export const publicAccount = ({ id, email, host, verified, method, label }: AccountRecord): AccountPublic => ({ id, email, host, verified: { ...verified }, method, label });
export const credentialKey = (id: string) => `account.v2:${id}`;

/** Migrating in place is restartable: never delete original credentials until the new
 * per-account vault records AND the nonsecret index are durable. Profile tokens cannot migrate. */
export async function migrate(vault: Vault, existing: Directory | null, save: (dir: Directory) => Promise<void>): Promise<Directory> {
    const dir = existing ?? { version: 1, accounts: [], selected: null };
    if (!existing) {
        const [raw, email, host, password] = await Promise.all(['accounts', 'email', 'host', 'password'].map(key => vault.get(key)));
        let legacy: unknown;
        try { legacy = raw ? JSON.parse(raw) : []; } catch { throw new AuthError('vault'); }
        if (!Array.isArray(legacy)) throw new AuthError('vault');
        const active = email && host && password ? { email, host, password } : undefined;
        const entries: unknown[] = active ? [...legacy, active] : legacy;
        for (const entry of entries) {
            if (!entry || typeof entry !== 'object') throw new AuthError('vault');
            const old = entry as Record<string, unknown>;
            if (typeof old.email !== 'string' || typeof old.host !== 'string' || typeof old.password !== 'string' || !old.password) throw new AuthError('vault');
            const identity = address({ email: old.email, host: old.host });
            const id = keyFor(identity), hostname = plainHost(new URL(`https://${identity.host}`));
            const acc: AccountRecord = {
                ...identity, id, label: typeof old.label === 'string' ? old.label : undefined,
                imap: { host: hostname, port: 993, secure: true }, smtp: { host: hostname, port: 587, secure: false },
                caldav: `https://${identity.host}/.well-known/caldav`, carddav: `https://${identity.host}/.well-known/carddav`,
                method: 'password', verified: unverified(),
            };
            const index = dir.accounts.findIndex(a => a.id === id);
            if (index >= 0) dir.accounts[index] = { ...acc, label: acc.label ?? dir.accounts[index].label };
            else dir.accounts.push(acc);
            await vault.put(credentialKey(id), JSON.stringify({ kind: 'password', password: old.password } satisfies Secret));
            if (entry === active) dir.selected = id;
        }
        await save(dir);
    }
    for (const key of ['accounts', 'password', 'host', 'email', 'oauth2_host', 'oauth2_clientId', 'oauth2_email',
        'oauth2_accessToken', 'oauth2_refreshToken', 'mailcow_api_key']) await vault.drop(key);
    return dir;
}
