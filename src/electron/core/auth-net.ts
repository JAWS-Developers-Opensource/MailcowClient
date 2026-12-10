export type ErrorCode = 'invalid' | 'network' | 'discovery' | 'mailbox' | 'identity' | 'reauth'
    | 'denied' | 'cancelled' | 'provider' | 'trust' | 'vault' | 'timeout';

export class AuthError extends Error {
    constructor(readonly code: ErrorCode) { super(`auth/${code}`); }
}

export function text(value: unknown, limit: number): string {
    if (typeof value !== 'string' || value.length === 0 || value.length > limit || Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) {
        throw new AuthError('invalid');
    }
    return value;
}

export function httpsUrl(value: string, origin?: string): URL {
    let url: URL;
    try { url = new URL(value); } catch { throw new AuthError('invalid'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || (origin && url.origin !== origin)) {
        throw new AuthError('trust');
    }
    return url;
}

export function address(input: { email: string; host: string }) {
    const email = text(input?.email, 254).trim().toLowerCase();
    const authority = text(input?.host, 300).trim();
    if (!/^[^\s@:<>,]+@[^\s@:<>,]+$/u.test(email) || /[/\\?#@\s%]/u.test(authority)) throw new AuthError('invalid');
    const url = httpsUrl(`https://${authority}`);
    return { email, host: url.host };
}

export function keyFor(input: { email: string; host: string }): string {
    const { email, host } = address(input);
    return Buffer.from(JSON.stringify([host, email])).toString('base64url');
}

export function plainHost(url: URL): string {
    return url.hostname.replace(/^\[|\]$/g, '');
}

/** Redirects are manual even for discovery. In particular, never replay a credential-bearing
 * request (or an autodiscover body) to a URL chosen by the remote endpoint. */
export async function boundedRequest(url: URL, init: RequestInit = {}, redirects = 0, cap = 96 * 1024) {
    const origin = httpsUrl(url.href).origin;
    const timeout = AbortSignal.timeout(6000);
    const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
    let target = url;
    try {
        for (let count = 0; ; count++) {
            const response = await fetch(target, { ...init, signal, redirect: 'manual', credentials: 'omit', cache: 'no-store' });
            if ([301, 302, 303, 307, 308].includes(response.status)) {
                await response.body?.cancel();
                if (count >= redirects || !response.headers.get('location')) throw new AuthError('trust');
                target = httpsUrl(new URL(response.headers.get('location')!, target).href, origin);
                continue;
            }
            const reader = response.body?.getReader();
            const chunks: Uint8Array[] = [];
            let size = 0;
            if (reader) {
                try {
                    for (;;) {
                        const { value, done } = await reader.read();
                        if (done) break;
                        size += value.byteLength;
                        if (size > cap) { await reader.cancel(); throw new AuthError('discovery'); }
                        chunks.push(value);
                    }
                } finally { reader.releaseLock(); }
            }
            return { status: response.status, headers: response.headers, body: Buffer.concat(chunks).toString('utf8'), url: target.href };
        }
    } catch (error) {
        if (error instanceof AuthError) throw error;
        if (init.signal?.aborted) throw new AuthError('cancelled');
        if (timeout.aborted) throw new AuthError('timeout');
        throw new AuthError('network');
    }
}

export function jsonObject(raw: string): Record<string, unknown> {
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new AuthError('provider'); }
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new AuthError('provider');
    return value as Record<string, unknown>;
}
