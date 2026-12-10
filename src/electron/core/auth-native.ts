import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { AuthError, boundedRequest, httpsUrl, jsonObject, text } from './auth-net.js';

type TokenProtocol = 'imap' | 'smtp' | 'caldav' | 'carddav';
export type Registration = {
    issuer: string; clientId: string; scopes: string[]; protocols: TokenProtocol[];
    callbackPort: number; refresh: boolean;
};
export type Provider = Registration & {
    authorize: string; token: string; userinfo: string; requireIssuerResponse: boolean;
};
export type Tokens = { access: string; refresh?: string; expiresAt: number };
function strings(value: unknown): string[] {
    return Array.isArray(value) && value.every(x => typeof x === 'string') ? value : [];
}

export function registration(value: unknown): Registration {
    if (!value || typeof value !== 'object') throw new AuthError('provider');
    const r = value as Record<string, unknown>;
    const issuer = httpsUrl(text(r.issuer, 1024));
    const scopes = strings(r.scopes), protocols = strings(r.protocols);
    if (issuer.search || !scopes.includes('openid') || !scopes.includes('email') || !scopes.some(s => !['openid', 'email', 'profile', 'offline_access'].includes(s))
        || scopes.length > 32 || scopes.some(s => !/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/.test(s))
        || !protocols.includes('imap') || protocols.some(p => !['imap', 'smtp', 'caldav', 'carddav'].includes(p))
        || typeof r.callbackPort !== 'number' || !Number.isInteger(r.callbackPort)
        || (r.callbackPort !== 0 && (r.callbackPort < 1024 || r.callbackPort > 65535))
        || ('clientSecret' in r) || ('client_secret' in r)) throw new AuthError('provider');
    return { issuer: r.issuer as string, clientId: text(r.clientId, 512), scopes, protocols: protocols as TokenProtocol[],
        callbackPort: r.callbackPort, refresh: r.refresh === true };
}

export async function inspectProvider(config: Registration, signal?: AbortSignal): Promise<Provider> {
    const origin = httpsUrl(config.issuer).origin;
    const response = await boundedRequest(httpsUrl(config.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration'), { signal });
    if (response.status !== 200) throw new AuthError('provider');
    const m = jsonObject(response.body);
    if (m.issuer !== config.issuer || !strings(m.response_types_supported).includes('code') ||
        !strings(m.code_challenge_methods_supported).includes('S256') || !strings(m.token_endpoint_auth_methods_supported).includes('none') ||
        (m.grant_types_supported !== undefined && !strings(m.grant_types_supported).includes('authorization_code')) ||
        (m.scopes_supported !== undefined && config.scopes.some(s => !strings(m.scopes_supported).includes(s)))) throw new AuthError('provider');
    const endpoint = (v: unknown) => httpsUrl(text(v, 2048), origin).href;
    return { ...config, authorize: endpoint(m.authorization_endpoint), token: endpoint(m.token_endpoint), userinfo: endpoint(m.userinfo_endpoint),
        refresh: config.refresh && strings(m.grant_types_supported).includes('refresh_token'),
        requireIssuerResponse: m.authorization_response_iss_parameter_supported === true };
}

type Callback = { status: 404 | 400 } | { status: 200; code: string } | { status: 200; denied: true };
export function callback(method: string | undefined, host: string | undefined, path: string, redirect: URL, state: string, provider: Pick<Provider, 'issuer' | 'requireIssuerResponse'>): Callback {
    if (method !== 'GET' || host !== redirect.host || !path.startsWith('/callback?') || path.length > 8192) return { status: 404 };
    const url = new URL(path, redirect);
    const q = url.searchParams;
    const a = Buffer.from(q.get('state') ?? ''), b = Buffer.from(state);
    if (url.pathname !== '/callback' || url.origin !== redirect.origin || url.hash || q.getAll('state').length !== 1 || a.length !== b.length || !timingSafeEqual(a, b)) return { status: 400 };
    if ((q.has('iss') || provider.requireIssuerResponse) && (q.getAll('iss').length !== 1 || q.get('iss') !== provider.issuer)) return { status: 400 };
    if (q.has('error')) return q.getAll('error').length === 1 && !q.has('code') ? { status: 200, denied: true } : { status: 400 };
    const code = q.get('code');
    if (q.getAll('code').length !== 1 || !code || !/^[\x21-\x7e]{1,4096}$/.test(code)) return { status: 400 };
    return { status: 200, code };
}

async function receiveCode(provider: Provider, verifier: string, open: (link: string) => Promise<void>, signal: AbortSignal) {
    const state = randomBytes(32).toString('base64url');
    let redirect: URL;
    const server = createServer({ maxHeaderSize: 12_288 });
    server.headersTimeout = 5000;
    server.requestTimeout = 8000;
    const listening = once(server, 'listening', { signal });
    try {
        server.listen(provider.callbackPort, '127.0.0.1');
        await listening;
        redirect = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`);
        const authorize = httpsUrl(provider.authorize);
        const parameters = { client_id: provider.clientId, scope: provider.scopes.join(' '), response_type: 'code',
            redirect_uri: redirect.href, state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') };
        for (const [k,v] of Object.entries(parameters)) authorize.searchParams.set(k, v);
        const result = await new Promise<string>((resolve, reject) => {
            const abort = () => reject(new AuthError('cancelled'));
            signal.addEventListener('abort', abort, { once: true });
            server.once('close', () => signal.removeEventListener('abort', abort));
            server.once('error', () => reject(new AuthError('network')));
            if (signal.aborted) { abort(); return; }
            server.on('request', (req, res) => {
                const r = callback(req.method, req.headers.host, req.url ?? '', redirect, state, provider);
                res.writeHead(r.status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
                res.end(r.status === 200 ? 'Return to MailcowClient to finish connecting your mailbox.' : 'Invalid callback.');
                if (r.status !== 200) return;
                if ('denied' in r) reject(new AuthError('denied'));
                else resolve(r.code);
            });
            open(authorize.href).catch(() => reject(new AuthError('provider')));
        });
        return { code: result, redirect: redirect.href };
    } finally {
        server.close();
        server.closeAllConnections();
    }
}

async function exchange(provider: Provider, body: URLSearchParams, signal?: AbortSignal, previousRefresh?: string): Promise<Tokens> {
    body.set('client_id', provider.clientId);
    const response = await boundedRequest(httpsUrl(provider.token, httpsUrl(provider.issuer).origin), {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal,
    }, 0, 64 * 1024);
    if (response.status >= 500) throw new AuthError('network');
    const raw = jsonObject(response.body);
    if (raw.error === 'invalid_grant') throw new AuthError('reauth');
    if (response.status !== 200 || typeof raw.token_type !== 'string' || raw.token_type.toLowerCase() !== 'bearer') throw new AuthError('provider');
    if (typeof raw.expires_in !== 'number' || !Number.isFinite(raw.expires_in) || raw.expires_in <= 0 ||
        (raw.scope !== undefined && (typeof raw.scope !== 'string' || provider.scopes.some(scope => scope !== 'offline_access' && !(raw.scope as string).split(' ').includes(scope))))) {
        throw new AuthError('provider');
    }
    return { access: text(raw.access_token, 16384),
        refresh: provider.refresh ? raw.refresh_token === undefined ? previousRefresh : text(raw.refresh_token, 16384) : undefined,
        expiresAt: Date.now() + Math.min(raw.expires_in, 365 * 86400) * 1000 };
}

async function verifyIdentity(provider: Provider, token: Tokens, email: string, signal?: AbortSignal) {
    const response = await boundedRequest(httpsUrl(provider.userinfo, httpsUrl(provider.issuer).origin), { signal, headers: { Authorization: `Bearer ${token.access}` } });
    if (response.status >= 500) throw new AuthError('network');
    if (response.status !== 200) throw new AuthError('identity');
    const profile = jsonObject(response.body);
    if (typeof profile.sub !== 'string' || !profile.sub || profile.email_verified !== true || typeof profile.email !== 'string' || profile.email.toLowerCase() !== email) {
        throw new AuthError('identity');
    }
}

export async function browserSignIn(provider: Provider, email: string, open: (url: string) => Promise<void>, cancel: AbortSignal): Promise<Tokens> {
    const timeout = AbortSignal.timeout(180_000);
    const signal = AbortSignal.any([cancel, timeout]);
    const verifier = randomBytes(48).toString('base64url');
    try {
        const { code, redirect } = await receiveCode(provider, verifier, open, signal);
        const tokens = await exchange(provider, new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect }), signal);
        await verifyIdentity(provider, tokens, email, signal);
        return tokens;
    } catch (e) {
        if (timeout.aborted) throw new AuthError('timeout');
        if (cancel.aborted) throw new AuthError('cancelled');
        if (e instanceof AuthError) throw e;
        throw new AuthError('provider');
    }
}

export async function refreshTokens(provider: Provider, email: string, prior: Tokens): Promise<Tokens> {
    if (!provider.refresh || !prior.refresh) throw new AuthError('reauth');
    const tokens = await exchange(provider, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: prior.refresh }), undefined, prior.refresh);
    await verifyIdentity(provider, tokens, email);
    return tokens;
}
