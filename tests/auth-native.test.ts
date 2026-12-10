import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'node:http';
import { createHash } from 'node:crypto';
import { browserSignIn, callback, inspectProvider, refreshTokens, registration } from '../src/electron/core/auth-native';

const issuer = 'https://id.example.test';
const config = registration({ issuer, clientId: 'fixture-public', scopes: ['openid', 'email', 'mail'], protocols: ['imap'], callbackPort: 8521, refresh: true });
const metadata = { issuer, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], grant_types_supported: ['authorization_code', 'refresh_token'],
    authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', userinfo_endpoint: issuer + '/userinfo' };
afterEach(() => vi.unstubAllGlobals());
describe('native provider eligibility', () => {
    it('accepts explicit protocol configuration, S256 and a public client', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json(metadata)));
        expect(await inspectProvider(config)).toMatchObject({ protocols: ['imap'], refresh: true, callbackPort: 8521 });
    });
    it.each([
        { code_challenge_methods_supported: ['plain'] }, { token_endpoint_auth_methods_supported: ['client_secret_post'] },
        { token_endpoint: 'https://other.example.test/token' }, { issuer: issuer + '/wrong' },
    ])('rejects incompatible or cross-origin metadata %j', async changes => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...metadata, ...changes })));
        await expect(inspectProvider(config)).rejects.toThrow();
    });
    it('does not count Mailcow profile-only OAuth, HTML sign-in or a shared secret as mailbox SSO', async () => {
        expect(() => registration({ ...config, scopes: ['openid', 'profile', 'email'] })).toThrow();
        expect(() => registration({ ...config, clientSecret: 'not-supported' })).toThrow();
        vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Sign in</html>')));
        await expect(inspectProvider(config)).rejects.toThrow('auth/provider');
    });
});
describe('browser callback', () => {
    const root = new URL('http://127.0.0.1:8521/callback');
    const read = (path: string, method = 'GET', host = root.host) => callback(method, host, path, root, 'nonce', { issuer, requireIssuerResponse: false });
    it('accepts exactly one code or a denial bound to the current session', () => {
        expect(read('/callback?code=ok&state=nonce')).toEqual({ status: 200, code: 'ok' });
        expect(read('/callback?error=access_denied&state=nonce')).toEqual({ status: 200, denied: true });
    });
    it.each(['/callback?code=ok', '/callback?error=denied&state=wrong', '/callback?code=x&code=y&state=nonce',
        '/callback?state=nonce&state=nonce&code=x', '/callback?state=nonce&code=x&error=denied',
        '/callback?state=nonce&code=', '/callback?state=nonce&iss=other&code=x'])('rejects invalid callback %s', path => {
        expect(read(path).status).toBe(400);
    });
    it('does not settle on mismatched method, host or path', () => {
        for (const [path, method, host] of [['/callback?state=nonce&code=x', 'POST', root.host], ['/other?code=x', 'GET', root.host],
            ['/callback?state=nonce&code=x', 'GET', 'other.test:8521']]) expect(read(path, method, host).status).toBe(404);
    });
});
describe('token rotation', () => {
    it('rotates refresh tokens only for a configured grant and verifies the returned mailbox identity', async () => {
        const provider = { ...config, authorize: metadata.authorization_endpoint, token: metadata.token_endpoint, userinfo: metadata.userinfo_endpoint, requireIssuerResponse: false };
        const fetcher = vi.fn(async (url: URL, opts: RequestInit) => {
            if (url.pathname === '/token') {
                expect((opts.body as URLSearchParams).get('grant_type')).toBe('refresh_token');
                return Response.json({ access_token: 'fixture-access', token_type: 'Bearer', expires_in: 600, refresh_token: 'fixture-next' });
            }
            return Response.json({ sub: 'synthetic-id', email_verified: true, email: 'a@example.test' });
        });
        vi.stubGlobal('fetch', fetcher);
        const old = { access: 'unused', refresh: 'fixture-before', expiresAt: 0 };
        await expect(refreshTokens({ ...provider, refresh: false }, 'a@example.test', old)).rejects.toThrow('auth/reauth');
        expect(fetcher).not.toHaveBeenCalled();
        await expect(refreshTokens(provider, 'a@example.test', old)).resolves.toMatchObject({ refresh: 'fixture-next' });
        await expect(refreshTokens(provider, 'other@example.test', old)).rejects.toThrow('auth/identity');
    });
});

it('binds the callback before opening the browser and exchanges exactly one matching S256 code', async () => {
            const provider = { ...config, authorize: metadata.authorization_endpoint, token: metadata.token_endpoint, userinfo: metadata.userinfo_endpoint,
                callbackPort: 0, requireIssuerResponse: false };
            let challenge = '', returnTo = '';
            const exchange = vi.fn(async (url: URL, init: RequestInit) => {
                if (url.pathname !== '/token') return Response.json({ sub: 'alex', email: 'alex@example.test', email_verified: true });
                const body = init.body as URLSearchParams;
                expect(body.get('redirect_uri')).toBe(returnTo);
                expect(body.has('client_secret')).toBe(false);
                expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(challenge);
                return Response.json({ token_type: 'Bearer', access_token: 'fixture-only', expires_in: 60 });
            });
            vi.stubGlobal('fetch', exchange);
            const open = async (raw: string) => {
                const link = new URL(raw);
                expect(link.origin).toBe(issuer);
                expect(link.searchParams.get('code_challenge_method')).toBe('S256');
                challenge = link.searchParams.get('code_challenge')!;
                returnTo = link.searchParams.get('redirect_uri')!;
                const redirect = new URL(returnTo);
                expect(redirect.hostname).toBe('127.0.0.1');
                redirect.searchParams.set('state', link.searchParams.get('state')!);
                redirect.searchParams.set('code', 'fixture-code');
                await new Promise<void>((resolve, reject) => {
                    const req = get(redirect, res => { res.resume(); res.once('end', resolve); });
                    req.once('error', reject);
                });
            };
            await expect(browserSignIn(provider, 'alex@example.test', open, new AbortController().signal)).resolves.toMatchObject({ access: 'fixture-only' });
            expect(exchange).toHaveBeenCalledTimes(2);
});
