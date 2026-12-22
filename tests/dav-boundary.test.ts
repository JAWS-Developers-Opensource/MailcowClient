import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn(), credentials: vi.fn() }));
vi.mock('tsdav', () => ({ davRequest: mocks.request }));
vi.mock('../src/electron/storage', () => ({
    getAccountCredentials: mocks.credentials, getAccountsWithCredentials: vi.fn(), getCredentials: vi.fn(),
}));

import { condition, davUrl, objectUrl, privileges, requireSuccess, sameAccount } from '../src/electron/core/davPolicy';
import { DavSession } from '../src/electron/davTransport';

const origin = 'https://mail.example.test';
const account = { email: 'alex@example.test', host: 'mail.example.test' };
const saved = { ...account, password: 'fixture', caldav: `${origin}/dav/`, carddav: `${origin}/dav/`, verified: { caldav: true, carddav: true } };

describe('DAV URL and precondition policy', () => {
    it.each(['https://evil.test/x', '//evil.test/x', 'http://mail.example.test/x', 'https://a:b@mail.example.test/x',
        '/x?token=1', '/x#y', '/a%2fb', '/a%2e%2e%5cb', '/a%00', '\\\\evil.test\\x', '/x\r\nHost: evil.test', 'javascript:alert(1)',
    ])('rejects %j', href => { expect(() => davUrl(href, `${origin}/dav/`)).toThrow(); });
    it('keeps objects directly inside their collection', () => {
        const collection = `${origin}/dav/cal/`;
        expect(objectUrl('event.ics', collection)).toBe(`${collection}event.ics`);
        for (const href of ['../other/event.ics', 'nested/event.ics', '', './', '/dav/event.ics', '%2e%2e/event.ics']) {
            expect(() => objectUrl(href, collection)).toThrow('does not belong');
        }
    });
    it('requires a strong ETag so changes never overwrite blindly', () => {
        expect(condition('"abc"')).toEqual({ 'If-Match': '"abc"' });
        for (const tag of [undefined, '', '*', 'W/"abc"', 'abc', '"a"\r\nX: y']) expect(() => condition(tag)).toThrow('strong ETag');
    });
    it('maps statuses, privileges and account identity', () => {
        expect(() => requireSuccess(207)).not.toThrow();
        expect(() => requireSuccess(412)).toThrow('conflict');
        expect(() => requireSuccess(403)).toThrow('Permission');
        expect(() => requireSuccess(302)).toThrow('HTTP 302');
        expect(privileges(undefined)).toEqual({ canCreate: false, canEdit: false, canDelete: false });
        expect(privileges({ privilege: [{ read: {} }, { bind: {} }] })).toEqual({ canCreate: true, canEdit: false, canDelete: false });
        expect(privileges({ privilege: { all: {} } })).toEqual({ canCreate: true, canEdit: true, canDelete: true });
        expect(sameAccount(account, { ...account, email: 'ALEX@example.test' })).toBe(true);
        expect(sameAccount(account, { ...account, host: 'evil.test' })).toBe(false);
    });
});

describe('DAV session credentials', () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
    const rows = (...response: unknown[]) => [{ status: 207, raw: { multistatus: { response } } }];
    const ok = (href: string, prop: object) => ({ href, propstat: { status: 'HTTP/1.1 200 OK', prop } });
    const bookUrl = `${origin}/dav/book/`;
    const resource = { url: `${bookUrl}a.vcf`, etag: '"1"', data: '', collectionUrl: bookUrl, accountEmail: account.email, accountHost: account.host };
    let home: string, principal: string;
    beforeEach(() => {
        home = '/dav/'; principal = '/dav/principal/';
        mocks.credentials.mockReset().mockResolvedValue(saved);
        fetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetch);
        mocks.request.mockReset().mockImplementation(async ({ init }: { init: { body: string } }) => {
            if (init.body.includes('current-user-principal')) return rows(ok('/dav/', { currentUserPrincipal: { href: { _text: principal } } }));
            if (init.body.includes('addressbook-home-set')) return rows(ok(principal, { addressbookHomeSet: { href: { _text: home } } }));
            return rows(ok('/dav/book/', { resourcetype: { addressbook: {} }, currentUserPrivilegeSet: { privilege: { all: {} } } }));
        });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('never follows redirects with credentials attached', async () => {
        const session = await DavSession.open(account, 'carddav');
        await session.write(session.collection(bookUrl), 'BEGIN:VCARD', resource);
        for (const [params] of mocks.request.mock.calls) expect(params.fetchOptions.redirect).toBe('error');
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe(resource.url);
        expect(init).toMatchObject({ method: 'PUT', redirect: 'error', headers: { 'If-Match': '"1"' } });
    });
    it.each(['principal', 'home'])('sends nothing to a foreign %s URL chosen by the server', async which => {
        if (which === 'home') home = 'https://evil.test/dav/'; else principal = 'https://evil.test/dav/';
        await expect(DavSession.open(account, 'carddav')).rejects.toThrow('outside the verified account origin');
        for (const [params] of mocks.request.mock.calls) expect(new URL(params.url).origin).toBe(origin);
        expect(fetch).not.toHaveBeenCalled();
    });
    it('refuses unverified services and mismatched accounts', async () => {
        mocks.credentials.mockResolvedValueOnce({ ...saved, verified: { caldav: true, carddav: false } });
        await expect(DavSession.open(account, 'carddav')).rejects.toThrow('not verified');
        mocks.credentials.mockResolvedValueOnce({ ...saved, email: 'sam@example.test' });
        await expect(DavSession.open(account, 'carddav')).rejects.toThrow('not verified');
        mocks.credentials.mockResolvedValueOnce({ ...saved, carddav: 'https://evil.test/dav/' });
        await expect(DavSession.open(account, 'carddav')).rejects.toThrow('outside');
        expect(mocks.request).not.toHaveBeenCalled();
    });
    it('refuses renderer-supplied resources from elsewhere before any request', async () => {
        const session = await DavSession.open(account, 'carddav'), book = session.collection(bookUrl);
        for (const change of [{ url: 'https://evil.test/a.vcf' }, { url: `${origin}/dav/other/a.vcf` },
            { accountEmail: 'sam@example.test' }, { collectionUrl: `${origin}/dav/other/` }, { etag: undefined }]) {
            await expect(session.write(book, null, { ...resource, ...change })).rejects.toThrow();
            await expect(session.original(book, { ...resource, ...change })).rejects.toThrow();
        }
        expect(() => session.collection('https://evil.test/dav/book/')).toThrow('not available');
        expect(fetch).not.toHaveBeenCalled();
    });
});
