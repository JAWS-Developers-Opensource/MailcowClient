import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { MAX_SCRIPT_BYTES } from './core/sieve.js';
import { SieveWire, type SieveRows } from './sieveWire.js';

type Credentials = { host: string; email: string; password: string };
type Wire = Pick<SieveWire, 'command' | 'response'>;
type ScriptList = { active: string | null; names: string[] };
export interface SieveSession {
    extensions: string[];
    canCheck: boolean;
    list(): Promise<ScriptList>;
    get(name: string): Promise<string>;
    check(source: string): Promise<void>;
    put(name: string, source: string): Promise<void>;
    activate(name: string): Promise<void>;
}

function capabilities(rows: SieveRows) {
    const result = new Map<string, string>();
    for (const row of rows) {
        if (!row.length || row.length > 2 || row.some(item => !item.quoted) || !/^[a-z0-9._-]{1,80}$/i.test(row[0].value)) {
            throw new Error('Unexpected ManageSieve capabilities.');
        }
        result.set(row[0].value.toUpperCase(), row[1]?.value ?? '');
    }
    return result;
}

function scriptName(name: string) {
    if (!name || name.length > 512 || Array.from(name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
        throw new Error('Unsupported ManageSieve script name.');
    }
    return `"${name.replace(/["\\]/g, '\\$&')}"`;
}
function literal(source: string) {
    const length = Buffer.byteLength(source);
    if (length > MAX_SCRIPT_BYTES) throw new Error('Script exceeds the 256 KiB limit.');
    return `{${length}+}\r\n${source}`;
}

export async function negotiateSieve(plain: Wire, startTls: () => Promise<Wire>, credentials: Credentials): Promise<SieveSession> {
    const initial = capabilities(await plain.response('connection'));
    if (!initial.has('STARTTLS')) throw new Error('ManageSieve does not offer STARTTLS. No credentials were sent.');
    await plain.command('STARTTLS', 'STARTTLS');
    const secure = await startTls();
    const protectedCaps = capabilities(await secure.response('TLS capabilities'));
    if (!protectedCaps.get('SASL')?.toUpperCase().split(/\s+/).includes('PLAIN')) {
        throw new Error('ManageSieve does not offer mailbox password authentication over TLS.');
    }
    const auth = Buffer.from(`\0${credentials.email}\0${credentials.password}`, 'utf8').toString('base64');
    await secure.command(`AUTHENTICATE "PLAIN" "${auth}"`, 'mailbox sign-in (check your app password or Sieve access)');
    const caps = capabilities(await secure.command('CAPABILITY', 'authenticated capabilities'));
    if (!caps.has('SIEVE')) throw new Error('This mailbox does not advertise Sieve.');
    return {
        extensions: [...new Set(caps.get('SIEVE')!.toLowerCase().split(/\s+/).filter(Boolean))],
        canCheck: /^1(?:\.|$)/.test(caps.get('VERSION') ?? ''),
        async list() {
            const names = new Set<string>();
            let active: string | null = null;
            for (const row of await secure.command('LISTSCRIPTS', 'listing scripts')) {
                if (!row[0]?.quoted || row.length > 2 || names.has(row[0].value)) throw new Error('Invalid ManageSieve script list.');
                const name = row[0].value;
                scriptName(name);
                names.add(name);
                if (row[1]) {
                    if (row[1].quoted || row[1].value.toUpperCase() !== 'ACTIVE' || active !== null) throw new Error('Invalid active script list.');
                    active = name;
                }
            }
            return { names: [...names], active };
        },
        async get(name) {
            const rows = await secure.command(`GETSCRIPT ${scriptName(name)}`, 'reading the script');
            if (rows.length !== 1 || rows[0].length !== 1 || !rows[0][0].quoted) throw new Error('Invalid ManageSieve script data.');
            return rows[0][0].value;
        },
        async check(source) { await secure.command(`CHECKSCRIPT ${literal(source)}`, 'script validation'); },
        async put(name, source) { await secure.command(`PUTSCRIPT ${scriptName(name)} ${literal(source)}`, 'staging the new script'); },
        async activate(name) { await secure.command(`SETACTIVE ${scriptName(name)}`, 'script activation'); },
    };
}

function activeHost(credentials: Credentials): string {
    if (!credentials.password || !credentials.email || credentials.password.length > 8192 || credentials.email.length > 512 ||
        credentials.password.includes('\0') || credentials.email.includes('\0')) {
        throw new Error('ManageSieve needs a mailbox password or app password. Token-only accounts are not supported.');
    }
    if (!credentials.host || credentials.host.length > 320 || /[\s/@\\?#%]/u.test(credentials.host)) throw new Error('Invalid saved mailbox host.');
    const host = new URL(`https://${credentials.host}`).hostname.replace(/^\[|\]$/g, '');
    if (!host) throw new Error('Missing mailbox server.');
    return host;
}

export async function withSieveSession<T>(credentials: Credentials, operation: (session: SieveSession) => Promise<T>, timeoutMs = 20_000): Promise<T> {
    const host = activeHost(credentials);
    const raw = net.createConnection({ host, port: 4190 });
    let owner: net.Socket = raw;
    const plain = new SieveWire(raw);
    const handshake = new AbortController();
    const timeout = setTimeout(() => {
        const error = new Error('ManageSieve timed out. Reload filters before retrying.');
        handshake.abort(error);
        owner.destroy(error);
    }, timeoutMs);
    try {
        const session = await negotiateSieve(plain, async () => {
            plain.detachForTls();
            const secure = tls.connect({
                socket: raw, host, servername: net.isIP(host) ? undefined : host,
                rejectUnauthorized: true, minVersion: 'TLSv1.2',
            });
            owner = secure;
            const wire = new SieveWire(secure);
            const closed = () => handshake.abort(new Error('ManageSieve closed during the TLS handshake.'));
            secure.once('close', closed);
            try { await once(secure, 'secureConnect', { signal: handshake.signal }); }
            catch (reason) { throw handshake.signal.aborted ? handshake.signal.reason : reason; }
            finally { secure.off('close', closed); }
            if (!secure.authorized) throw new Error('ManageSieve server certificate was not verified.');
            return wire;
        }, credentials);
        return await operation(session);
    } finally {
        clearTimeout(timeout);
        owner.destroy();
        raw.destroy();
    }
}

export async function probeSieve(credentials: Credentials): Promise<boolean> {
    return withSieveSession(credentials, async () => true, 6_000);
}
