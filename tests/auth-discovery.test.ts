import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverServer, configMail, verifyDav } from '../src/electron/core/auth-discovery';
import { address } from '../src/electron/core/auth-net';

const mailbox = { email: 'alex@example.test', host: 'mail.example.test:8443' };
const config = `<clientConfig version="1.1"><emailProvider id="example.test">
  <incomingServer type="imap"><hostname>imap.example.test</hostname><port>8993</port><socketType>SSL</socketType></incomingServer>
  <outgoingServer type="smtp"><hostname>mail.example.test</hostname><port>587</port><socketType>STARTTLS</socketType></outgoingServer>
</emailProvider></clientConfig>`;
const multistatus = (tag: string, href: string) => `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><${tag}><d:href>${href}</d:href></${tag}></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`;
afterEach(() => vi.unstubAllGlobals());
describe('Mailcow service discovery', () => {
    it('discovers secure services on the entered origin and identifies additional credential recipients', async () => {
        const fetcher = vi.fn(async (url: URL, init: RequestInit) => {
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
            expect(url.origin).toBe('https://mail.example.test:8443');
            if (url.pathname === '/mail/config-v1.1.xml') return new Response(config);
            if (url.pathname === '/.well-known/caldav') return new Response(null, { status: 301, headers: { Location: '/SOGo/dav/' } });
            if (url.pathname === '/SOGo/dav/') return new Response(null, { status: 401 });
            return new Response(null, { status: 404 });
        });
        vi.stubGlobal('fetch', fetcher);
        const result = await discoverServer(mailbox);
        expect(result.imap).toEqual({ host: 'imap.example.test', port: 8993, secure: true });
        expect(result.smtp.secure).toBe(false);
        expect(result.trustHosts).toEqual(['imap.example.test']);
        expect(result.caldav).toBe('https://mail.example.test:8443/SOGo/dav/');
    });
    it('offers only TLS defaults for missing/ActiveSync configurations on explicitly entered private servers', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: URL) => url.pathname.includes('autodiscover')
            ? new Response('<Autodiscover><Response><Account><Protocol><Type>MobileSync</Type></Protocol></Account></Response></Autodiscover>')
            : new Response(null, { status: 404 })));
        const result = await discoverServer({ ...mailbox, host: '192.168.10.20' });
        expect(result.imap).toEqual({ host: '192.168.10.20', port: 993, secure: true });
        expect(result.services).toMatchObject({ imap: 'default', smtp: 'default', caldav: 'unavailable' });
        expect(() => address({ ...mailbox, host: 'user:pass@mail.example.test' })).toThrow();
        expect(() => address({ ...mailbox, host: 'https://mail.example.test/login' })).toThrow();
    });
    it('rejects insecure settings and document type declarations', () => {
        expect(configMail(config.replace('SSL', 'plain')).imap).toBeUndefined();
        expect(() => configMail('<!DOCTYPE clientConfig []>' + config)).toThrow('auth/discovery');
    });
    it('checks authenticated DAV principal and home-set, not just HTTP status', async () => {
        const root = 'https://mail.example.test/SOGo/dav/';
        const ok = vi.fn(async (url: URL) => new Response(url.pathname.endsWith('/principal')
            ? multistatus('c:calendar-home-set', '/cal/') : multistatus('d:current-user-principal', '/principal'), { status: 207 }));
        vi.stubGlobal('fetch', ok);
        expect(await verifyDav(root, 'caldav', 'Basic fixture')).toBe(true);
        expect(ok).toHaveBeenCalledTimes(2);
        vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Web sign-in</html>', { status: 200 })));
        expect(await verifyDav(root, 'caldav', 'Basic fixture')).toBe(false);
    });
    it('never forwards a DAV authorization header to an origin from an untrusted redirect', async () => {
        const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/collect' } }));
        vi.stubGlobal('fetch', fetcher);
        await expect(verifyDav('https://mail.example.test/.well-known/carddav', 'carddav', 'Basic fixture')).rejects.toThrow('auth/trust');
        expect(fetcher).toHaveBeenCalledTimes(1);
    });
});
