import xml from 'xml-js';
import type { Element } from 'xml-js';
import type { AccountAddress, Discovery, MailEndpoint, ServiceState } from './auth-contract.js';
import { address, AuthError, boundedRequest, httpsUrl, plainHost } from './auth-net.js';

type Settings = Partial<Record<'imap' | 'smtp', MailEndpoint>>;
export type Discovered = Omit<Discovery, 'ticket' | 'native' | 'issuer'> & { caldav?: string; carddav?: string };
const local = (node: Element) => (node.name ?? '').split(':').pop()!.toLowerCase();
const children = (node: Element, name: string) => (node.elements ?? []).filter(n => n.type === 'element' && local(n) === name);
const content = (node?: Element) => node?.elements?.filter(n => n.type === 'text' || n.type === 'cdata').map(n => n.text ?? n.cdata).join('').trim() ?? '';
const prop = (node: Element, name: string) => content(children(node, name)[0]);
function parse(raw: string): Element {
    if (raw.length > 100_000 || /<!DOCTYPE|<!ENTITY/i.test(raw)) throw new AuthError('discovery');
    let root: Element;
    try { root = xml.xml2js(raw, { compact: false, ignoreComment: true, ignoreInstruction: true }) as Element; }
    catch { throw new AuthError('discovery'); }
    const roots = root.elements?.filter(n => n.type === 'element');
    if (roots?.length !== 1) throw new AuthError('discovery');
    return roots[0];
}

function endpoint(host: string, portText: string, security: string): MailEndpoint | undefined {
    if (!host || host.length > 253 || !/^[a-z0-9.[\]:-]+$/i.test(host) || !/^\d{1,5}$/.test(portText)) return;
    const port = Number(portText);
    if (port < 1 || port > 65535 || !['SSL', 'TLS', 'STARTTLS'].includes(security)) return;
    let u: URL;
    try { u = httpsUrl(`https://${host}`); } catch { return; }
    if (u.hostname.toLowerCase() !== host.toLowerCase()) return;
    return { host: plainHost(u), port, secure: security !== 'STARTTLS' };
}

export function configMail(raw: string): Settings {
    const root = parse(raw);
    const result: Settings = {};
    if (local(root) === 'clientconfig') {
        for (const provider of children(root, 'emailprovider')) {
            for (const [type, tag] of [['imap', 'incomingserver'], ['smtp', 'outgoingserver']] as const) {
                for (const n of children(provider, tag)) {
                    if (n.attributes?.type !== type || result[type]) continue;
                    result[type] = endpoint(prop(n, 'hostname'), prop(n, 'port'), prop(n, 'sockettype').toUpperCase());
                }
            }
        }
    } else if (local(root) === 'autodiscover') {
        for (const response of children(root, 'response')) {
            for (const account of children(response, 'account')) {
                for (const n of children(account, 'protocol')) {
                    const type = prop(n, 'type').toLowerCase();
                    if (type !== 'imap' && type !== 'smtp') continue;
                    const security = prop(n, 'encryption').toUpperCase() || (prop(n, 'ssl').toLowerCase() === 'on' ? 'SSL' : '');
                    result[type] ??= endpoint(prop(n, 'server'), prop(n, 'port'), security);
                }
            }
        }
    }
    return result;
}

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function mail(origin: string, email: string, signal?: AbortSignal) {
    const settings: Settings = {};
    let failure = false;
    for (const path of ['/.well-known/autoconfig/mail/config-v1.1.xml', '/mail/config-v1.1.xml', '/autodiscover/autodiscover.xml']) {
        const url = new URL(path, origin);
        const post = path.startsWith('/autodiscover/');
        if (!post) url.searchParams.set('emailaddress', email);
        try {
            const response = await boundedRequest(url, post ? {
                signal, method: 'POST', headers: { 'Content-Type': 'text/xml' },
                body: `<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006"><Request><EMailAddress>${xmlEscape(email)}</EMailAddress><AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema></Request></Autodiscover>`,
            } : { signal }, post ? 0 : 2);
            if (response.status === 200) {
                const found = configMail(response.body);
                settings.imap ??= found.imap;
                settings.smtp ??= found.smtp;
                if (settings.imap && settings.smtp) break;
            } else if (response.status >= 500) failure = true;
        } catch (e) {
            if (!(e instanceof AuthError) || e.code === 'cancelled') throw e;
            failure = true;
        }
    }
    return { settings, failure };
}

const davBody = (tag: string) => `<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:b="urn:ietf:params:xml:ns:carddav"><d:prop><${tag}/></d:prop></d:propfind>`;
function propfind(url: URL, tag: string, auth?: string, signal?: AbortSignal) {
    return boundedRequest(url, {
        method: 'PROPFIND', headers: { Depth: '0', 'Content-Type': 'application/xml', ...(auth ? { Authorization: auth } : {}) },
        body: davBody(tag), signal,
    }, 2);
}
async function dav(origin: string, type: 'caldav' | 'carddav', signal?: AbortSignal): Promise<{ state: ServiceState; url?: string }> {
    let state: ServiceState = 'unavailable';
    for (const path of [`/.well-known/${type}`, '/SOGo/dav/']) {
        try {
            const r = await propfind(new URL(path, origin), 'd:current-user-principal', undefined, signal);
            if ([207, 401, 403].includes(r.status)) return { state: 'discovered', url: r.url };
            if (r.status >= 500) state = 'temporarily-failing';
        } catch (e) {
            if (!(e instanceof AuthError) || e.code === 'cancelled') throw e;
            state = e.code === 'trust' ? 'configuration-required' : 'temporarily-failing';
        }
    }
    return { state };
}

function davHref(raw: string, name: string, base: string): URL | undefined {
    const root = parse(raw);
    if (local(root) !== 'multistatus') return;
    for (const response of children(root, 'response')) {
        for (const result of children(response, 'propstat')) {
            if (!/^HTTP\/\d(?:\.\d)? 200(?: |$)/i.test(prop(result, 'status'))) continue;
            for (const properties of children(result, 'prop')) {
                const field = children(properties, name)[0];
                const href = field && prop(field, 'href');
                if (href) return httpsUrl(new URL(href, base).href, new URL(base).origin);
            }
        }
    }
}

export async function verifyDav(root: string, type: 'caldav' | 'carddav', authorization: string, signal?: AbortSignal) {
    const r = await propfind(httpsUrl(root), 'd:current-user-principal', authorization, signal);
    if (r.status !== 207) return false;
    const principal = davHref(r.body, 'current-user-principal', r.url);
    if (!principal) return false;
    const property = type === 'caldav' ? 'calendar-home-set' : 'addressbook-home-set';
    const home = await propfind(principal, `${type === 'caldav' ? 'c' : 'b'}:${property}`, authorization, signal);
    return home.status === 207 && !!davHref(home.body, property, home.url);
}

export async function discoverServer(input: AccountAddress, signal?: AbortSignal): Promise<Discovered> {
    const { email, host } = address(input);
    const origin = `https://${host}`;
    const hostname = plainHost(new URL(origin));
    const [{ settings, failure }, cal, card] = await Promise.all([mail(origin, email, signal), dav(origin, 'caldav', signal), dav(origin, 'carddav', signal)]);
    const imap = settings.imap ?? { host: hostname, port: 993, secure: true };
    const smtp = settings.smtp ?? { host: hostname, port: 587, secure: false };
    return {
        email, host, imap, smtp, caldav: cal.url, carddav: card.url,
        trustHosts: [...new Set([imap.host, smtp.host].filter(h => h !== hostname))],
        services: { imap: settings.imap ? 'discovered' : failure ? 'temporarily-failing' : 'default',
            smtp: settings.smtp ? 'discovered' : failure ? 'temporarily-failing' : 'default',
            caldav: cal.state, carddav: card.state, sieve: 'default' },
    };
}
