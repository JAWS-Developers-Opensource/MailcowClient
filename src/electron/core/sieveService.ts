import { createHash } from 'node:crypto';
import type { SieveSession } from '../sieveProtocol.js';
import { emptyDocument, readManagedScript, renderScript, requiredExtensions, validateUpdate, type SieveSnapshot } from './sieve.js';

type Mailbox = { email: string; host: string };
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const conflict = () => new Error('The active mailbox script changed. Reload filters before applying changes.');
const sameScript = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

async function inspect(session: SieveSession, mailbox: Mailbox) {
    const { names, active: activeName } = await session.list();
    const activeSource = activeName === null ? '' : await session.get(activeName);
    const managedDocument = activeName === null ? undefined : readManagedScript(activeSource);
    const snapshot: SieveSnapshot = {
        revision: digest(JSON.stringify([mailbox.host, mailbox.email, activeName, activeSource])),
        extensions: session.extensions,
        activeName, activeSource,
        managed: !!managedDocument,
        document: managedDocument ?? emptyDocument(),
    };
    return { names, snapshot };
}

export async function loadFilters(session: SieveSession, mailbox: Mailbox) {
    return (await inspect(session, mailbox)).snapshot;
}

export async function applyFilters(session: SieveSession, mailbox: Mailbox, input: unknown): Promise<SieveSnapshot> {
    const request = validateUpdate(input);
    const { snapshot, names } = await inspect(session, mailbox);
    if (snapshot.revision !== request.revision) throw conflict();
    if (snapshot.activeName !== null && !snapshot.managed && !request.replaceExternal) {
        throw new Error('Export the existing script if needed and explicitly confirm replacement.');
    }
    if (!session.canCheck) throw new Error('This ManageSieve server does not advertise CHECKSCRIPT support. Nothing was activated.');
    for (const required of requiredExtensions(request.document)) {
        if (!session.extensions.includes(required)) throw new Error(`This mailbox does not support the ${required} extension.`);
    }
    const source = renderScript(request.document);
    if (snapshot.managed && renderScript(snapshot.document) === source) return snapshot;
    await session.check(source);
    // Never PUT to an existing name (especially an active script). Identical retries reuse the staged copy.
    const candidate = 'MailcowClient-' + digest(source).slice(0, 32);
    if (!names.includes(candidate)) await session.put(candidate, source);
    if (!sameScript(await session.get(candidate), source)) throw new Error('The staged script differs from the checked script. Nothing was activated.');
    if ((await loadFilters(session, mailbox)).revision !== request.revision) throw conflict();
    try {
        await session.activate(candidate);
        const applied = await loadFilters(session, mailbox);
        if (applied.activeName !== candidate || !sameScript(applied.activeSource, source)) throw conflict();
        return applied;
    } catch (error) {
        const detail = error instanceof Error ? error.message : 'No confirmation received.';
        throw new Error(`${detail} Could not confirm activation. Reload filters to check the server. The previous script was not deleted.`);
    }
}
