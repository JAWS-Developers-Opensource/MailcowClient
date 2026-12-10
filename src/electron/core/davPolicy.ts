import type { AccountRef } from './davTypes.js';

export function sameAccount(a: AccountRef, b: AccountRef) {
    return typeof a?.host === 'string' && typeof a.email === 'string' &&
        a.host.toLowerCase() === b.host.toLowerCase() && a.email.toLowerCase() === b.email.toLowerCase();
}

export function davUrl(href: string, base: string): string {
    if (typeof href !== 'string' || /[\\\r\n]|%(?:2f|5c|00|25)/i.test(href)) throw new Error('Invalid DAV URL.');
    const url = new URL(href, base);
    if (url.protocol !== 'https:' || url.origin !== new URL(base).origin || url.username || url.password || url.search || url.hash)
        throw new Error('DAV URL is outside the verified account origin.');
    return url.href;
}

export function objectUrl(href: string, collection: string): string {
    const url = davUrl(href, collection);
    if (new URL('.', url).href !== collection.replace(/\/?$/, '/') || url.endsWith('/')) throw new Error('Resource does not belong to this collection.');
    return url;
}

export function condition(etag: string | undefined) {
    if (!etag || !/^"[^"\r\n]*"$/.test(etag)) throw new Error('Server supplied no strong ETag. Refresh; the object cannot be safely changed.');
    return { 'If-Match': etag };
}

export function requireSuccess(status: number) {
    if (status === 412 || status === 409) throw new Error('DAV conflict. Refresh and review the server version before trying again.');
    if (status === 401 || status === 403) throw new Error('Permission denied for this account or collection.');
    if (status < 200 || status >= 300) throw new Error(`DAV request failed (HTTP ${status}).`);
}

export function privileges(value: unknown) {
    const names = new Set<string>();
    function walk(node: unknown) {
        if (!node || typeof node !== 'object') return;
        for (const [k, child] of Object.entries(node)) { names.add(k); walk(child); }
    }
    walk(value);
    const write = names.has('all') || names.has('write');
    return { canCreate: write || names.has('bind'), canEdit: write || names.has('writeContent'), canDelete: write || names.has('unbind') };
}
