import { davRequest } from 'tsdav';
import { getAccountsWithCredentials, getAccountCredentials, getCredentials } from './storage.js';
import { keyFor } from './core/auth-net.js';
import type { AccountRef, DavCollection, DavResource, TimeRange } from './core/davTypes.js';
import { condition, davUrl, objectUrl, privileges, requireSuccess, sameAccount } from './core/davPolicy.js';
import { validateRange } from './core/calendar.js';

type Service = 'caldav' | 'carddav';
type Credentials = AccountRef & { password: string; label?: string; accessToken?: string; caldav?: string; carddav?: string; verified?: { caldav: boolean; carddav: boolean } };
type Props = Record<string, unknown>;
const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:i="http://apple.com/ns/ical/"';
const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const text = (value: unknown) => typeof value === 'string' ? value : String((value as { _cdata?: string; _text?: string } | undefined)?._cdata ?? (value as { _text?: string } | undefined)?._text ?? '');
const asArray = <T>(x: T | T[] | undefined): T[] => x == null ? [] : Array.isArray(x) ? x : [x];
const tag = (s: string) => s.replace(/[-:]/g, '').slice(0, 15) + 'Z';
const options = () => ({ redirect: 'error' as const, signal: AbortSignal.timeout(20_000) });

export async function savedDavAccounts(): Promise<Credentials[]> {
    const accounts: Credentials[] = await getAccountsWithCredentials();
    return accounts;
}

export async function activeRef(): Promise<AccountRef> {
    const { email, host } = await getCredentials();
    if (!email || !host) throw new Error('Sign in to an account first.');
    return { email, host };
}

export function resourceRef(resource: { accountEmail?: string; accountHost?: string }) {
    if (!resource?.accountEmail || !resource.accountHost) throw new Error('Missing DAV account identity. Refresh and try again.');
    return { email: resource.accountEmail, host: resource.accountHost };
}

export class DavSession {
    private constructor(private credentials: Credentials, readonly service: Service, readonly root: string, readonly headers: Record<string, string>) {}
    home = '';
    scheduling = false;
    collections: DavCollection[] = [];
    get account() { return { email: this.credentials.email, host: this.credentials.host }; }

    static async open(account: AccountRef, service: Service, known?: Credentials) {
        if (!account || typeof account.email !== 'string' || typeof account.host !== 'string') throw new Error('Missing DAV account identity.');
        const creds = known ?? await getAccountCredentials(keyFor(account));
        if (!creds || !sameAccount(creds, account) || !creds.verified?.[service] || !creds[service]) throw new Error(`${service} is not verified for this account.`);
        const endpoint = davUrl(creds[service], `https://${creds.host}/`);
        if (!creds.password && !creds.accessToken) throw new Error('Missing DAV credentials.');
        const authorization = creds.accessToken ? `Bearer ${creds.accessToken}` : `Basic ${Buffer.from(`${creds.email}:${creds.password}`).toString('base64')}`;
        const session = new DavSession(creds, service, endpoint, { Authorization: authorization });
        const principalRows = await session.propfind(endpoint, '<d:current-user-principal/>');
        const principal = text((principalRows[0]?.props.currentUserPrincipal as Props)?.href);
        if (!principal) throw new Error('DAV principal is unavailable.');
        const cal = service === 'caldav', homeKey = cal ? 'calendarHomeSet' : 'addressbookHomeSet';
        const principalUrl = davUrl(principal, endpoint);
        const principalProps = (await session.propfind(principalUrl, cal ? '<c:calendar-home-set/>' : '<a:addressbook-home-set/>'))[0]?.props;
        const home = text((principalProps?.[homeKey] as Props)?.href);
        if (!home) throw new Error('DAV home collection is unavailable.');
        session.home = davUrl(home, principalUrl).replace(/\/?$/, '/');
        const rows = await session.propfind(session.home, '<d:resourcetype/><d:displayname/><d:current-user-privilege-set/>' +
            (cal ? '<i:calendar-color/><c:supported-calendar-component-set/>' : ''), '1');
        if (cal) {
            const response = await fetch(session.home, { method: 'OPTIONS', headers: session.headers, ...options() });
            session.scheduling = response.ok && /(?:^|,)\s*calendar-auto-schedule\s*(?:,|$)/i.test(response.headers.get('dav') ?? '');
        }
        for (const row of rows) {
            const type = row.props.resourcetype as Props | undefined;
            if (!type || !(cal ? 'calendar' in type : 'addressbook' in type)) continue;
            const components = asArray((row.props.supportedCalendarComponentSet as { comp?: { _attributes?: { name: string } }[] } | undefined)?.comp);
            if (cal && components.length && !components.some(c => c._attributes?.name === 'VEVENT')) continue;
            session.collections.push({
                url: davUrl(row.href, session.home).replace(/\/?$/, '/'), displayName: text(row.props.displayname) || row.href,
                calendarColor: text(row.props.calendarColor) || undefined, accountEmail: creds.email, accountHost: creds.host,
                scheduling: session.scheduling, ...privileges(row.props.currentUserPrivilegeSet),
            });
        }
        return session;
    }

    collection(url: string) {
        const collection = this.collections.find(c => c.url === url);
        if (!collection) throw new Error('Collection is not available to this account.');
        return collection;
    }

    private async multistatus(url: string, method: 'PROPFIND' | 'REPORT', body: string, depth: string) {
        const result = await davRequest({ url: davUrl(url, this.root), init: { method, headers: { ...this.headers, depth }, body },
            convertIncoming: false, fetchOptions: options() });
        requireSuccess(result[0]?.status ?? 500);
        const multi = result[0]?.raw?.multistatus;
        if (!multi) throw new Error('Invalid DAV multistatus response.');
        type Row = { href: string; status?: string; propstat?: { prop: Props; status: string }[] };
        return asArray<Row>(multi.response).map(row => {
            const props: Props = {};
            if (row.status) requireSuccess(Number(row.status.split(' ')[1]) || 500);
            for (const ps of asArray(row.propstat)) if (/^HTTP\/\S+ 2\d\d\b/.test(ps.status)) Object.assign(props, ps.prop);
            return { href: row.href, props };
        });
    }

    private propfind(url: string, properties: string, depth = '0') {
        return this.multistatus(url, 'PROPFIND', `<d:propfind ${NS}><d:prop>${properties}</d:prop></d:propfind>`, depth);
    }

    async objects(collection: DavCollection, filter?: TimeRange | string): Promise<DavResource[]> {
        this.collection(collection.url);
        if (typeof filter === 'object') validateRange(filter);
        const cal = this.service === 'caldav', name = cal ? 'c:calendar-query' : 'a:addressbook-query';
        const calendarFilter = `<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">${
            typeof filter === 'string' ? `<c:prop-filter name="UID"><c:text-match collation="i;octet">${xml(filter)}</c:text-match></c:prop-filter>` :
            filter ? `<c:time-range start="${tag(new Date(filter.startMs).toISOString())}" end="${tag(new Date(filter.endMs).toISOString())}"/>` : ''
        }</c:comp-filter></c:comp-filter></c:filter>`;
        const rows = await this.multistatus(collection.url, 'REPORT', `<${name} ${NS}><d:prop><d:getetag/>${cal ? '<c:calendar-data/>' : '<a:address-data/>'}</d:prop>${cal ? calendarFilter : '<a:filter/>'}</${name}>`, '1');
        return rows.map(({ href, props }) => {
            const data = text(props[cal ? 'calendarData' : 'addressData']);
            if (!data || data.length > 2_000_000) throw new Error('Missing or oversized DAV object; refresh failed.');
            return { url: objectUrl(href, collection.url), etag: text(props.getetag), data, accountEmail: collection.accountEmail, accountHost: collection.accountHost, collectionUrl: collection.url };
        });
    }

    private checkedResource(collection: DavCollection, resource: DavResource) {
        if (!sameAccount(this.account, resourceRef(resource)) || resource.collectionUrl !== collection.url) throw new Error('Resource account or collection does not match.');
        return objectUrl(resource.url, collection.url);
    }

    async original(collection: DavCollection, resource: DavResource) {
        const url = this.checkedResource(collection, resource);
        const r = await fetch(url, { method: 'GET', headers: { ...this.headers, ...condition(resource.etag) }, ...options() });
        requireSuccess(r.status);
        const data = await r.text();
        if (data.length > 2_000_000) throw new Error('Oversized DAV object.');
        return data;
    }

    async write(collection: DavCollection, data: string | null, existing?: DavResource) {
        const target = this.collection(collection.url);
        if (!(existing ? data === null ? target.canDelete : target.canEdit : target.canCreate)) throw new Error('This action is not permitted on the collection.');
        const url = existing ? this.checkedResource(collection, existing) : objectUrl(`${crypto.randomUUID()}.${this.service === 'caldav' ? 'ics' : 'vcf'}`, collection.url);
        const headers = existing ? condition(existing.etag) : { 'If-None-Match': '*' };
        const r = await fetch(url, { method: data === null ? 'DELETE' : 'PUT', body: data, headers: {
            ...this.headers, 'Content-Type': this.service === 'caldav' ? 'text/calendar; charset=utf-8' : 'text/vcard; charset=utf-8', ...headers,
        }, ...options() });
        requireSuccess(r.status);
    }

    async makeCalendar(displayName: string, color: string, description = '') {
        if (this.service !== 'caldav' || !displayName?.trim() || displayName.length > 255 || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(color)) throw new Error('Invalid calendar details.');
        const response = await fetch(davUrl(`${crypto.randomUUID()}/`, this.home), {
            method: 'MKCALENDAR', headers: { ...this.headers, 'Content-Type': 'application/xml' },
            body: `<c:mkcalendar ${NS}><d:set><d:prop><d:displayname>${xml(displayName)}</d:displayname><c:calendar-description>${xml(description)}</c:calendar-description><i:calendar-color>${color}</i:calendar-color></d:prop></d:set></c:mkcalendar>`,
            ...options(),
        });
        requireSuccess(response.status);
    }
}
