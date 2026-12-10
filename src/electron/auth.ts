import { randomUUID } from 'node:crypto';
import { shell } from 'electron';
import type { AccountAddress, AuthBridge, Discovery, LoginInput } from './core/auth-contract.js';
import { discoverServer, type Discovered } from './core/auth-discovery.js';
import { AuthError, keyFor, text } from './core/auth-net.js';
import { unverified, type AccountRecord } from './core/auth-store.js';
import { verifyProtocols } from './core/auth-verify.js';
import { activate, forget, getAccounts, getSelected, readForVerification, signOut } from './storage.js';
import { trustedHandle } from './utils.js';

type Ticket = { config: Discovered; expires: number };

export function registerAuthHandlers(onChange: () => void): AuthBridge {
    const tickets = new Map<string, Ticket>();
    let active: AbortController | undefined;

    async function operation<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
        if (active) throw new AuthError('invalid');
        const controller = new AbortController();
        active = controller;
        try {
            return await run(controller.signal);
        } finally {
            if (active === controller) active = undefined;
        }
    }

    function ticket(value: unknown): Discovered {
        const id = text(value, 128);
        const entry = tickets.get(id);
        if (!entry || entry.expires <= Date.now()) {
            tickets.delete(id);
            throw new AuthError('discovery');
        }
        return entry.config;
    }

    function trusted(config: Discovered, hosts: unknown): void {
        if (!Array.isArray(hosts) || hosts.length !== config.trustHosts.length ||
            hosts.some(host => typeof host !== 'string' || !config.trustHosts.includes(host)) ||
            new Set(hosts).size !== hosts.length) throw new AuthError('trust');
    }

    async function restore(id: string, signal: AbortSignal) {
        const { account, secret } = await readForVerification(text(id, 1024));
        const verified = await verifyProtocols(account, secret, signal);
        const result = await activate(verified, secret, signal);
        onChange();
        return result;
    }

    const api: AuthBridge = {
        discover: (input: AccountAddress) => operation(async signal => {
            const config = await discoverServer(input, signal);
            tickets.clear();
            const id = randomUUID();
            tickets.set(id, { config, expires: Date.now() + 5 * 60_000 });
            return {
                ticket: id, email: config.email, host: config.host, imap: config.imap, smtp: config.smtp,
                services: config.services, trustHosts: config.trustHosts, native: false,
            } satisfies Discovery;
        }),
        openWeb: async ({ ticket: id }) => {
            const config = ticket(id);
            await shell.openExternal(`https://${config.host}/`);
        },
        password: (input: LoginInput & { password: string }) => operation(async signal => {
            const config = ticket(input.ticket);
            trusted(config, input.trustHosts);
            const password = text(input.password, 4096);
            const account: AccountRecord = { ...config, id: keyFor(config), method: 'password', verified: unverified() };
            const secret = { kind: 'password' as const, password };
            const verified = await verifyProtocols(account, secret, signal);
            const result = await activate(verified, secret, signal);
            tickets.delete(input.ticket);
            onChange();
            return result;
        }),
        native: async () => { throw new AuthError('provider'); },
        restore: () => operation(async signal => {
            const id = await getSelected();
            return id ? restore(id, signal) : null;
        }),
        accounts: getAccounts,
        switchAccount: ({ id }) => operation(signal => restore(id, signal)),
        remove: async ({ id }) => { await forget(text(id, 1024)); onChange(); },
        logout: async () => { active?.abort(); await signOut(); onChange(); },
        cancel: async () => { active?.abort(); },
    };

    trustedHandle('auth:discover', api.discover);
    trustedHandle('auth:openWeb', api.openWeb);
    trustedHandle('auth:password', api.password);
    trustedHandle('auth:native', api.native);
    trustedHandle('auth:restore', api.restore);
    trustedHandle('auth:accounts', api.accounts);
    trustedHandle('auth:switchAccount', api.switchAccount);
    trustedHandle('auth:remove', api.remove);
    trustedHandle('auth:logout', api.logout);
    trustedHandle('auth:cancel', api.cancel);
    return api;
}
