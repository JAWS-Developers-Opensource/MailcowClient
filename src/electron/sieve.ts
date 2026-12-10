import { trustedHandle } from './utils.js';
import { getCredentials } from './storage.js';
import { validateUpdate } from './core/sieve.js';
import { applyFilters, loadFilters } from './core/sieveService.js';
import { withSieveSession } from './sieveProtocol.js';

export function registerSieveHandlers(): void {
    let busy = false;
    async function exclusive<T>(run: () => Promise<T>) {
        if (busy) throw new Error('A ManageSieve request is already in progress.');
        busy = true;
        try { return await run(); } finally { busy = false; }
    }
    trustedHandle('sieve:load', () => exclusive(async () => {
        const credentials = await getCredentials();
        return withSieveSession(credentials, session => loadFilters(session, credentials));
    }));
    trustedHandle('sieve:apply', (input: unknown) => exclusive(async () => {
        const update = validateUpdate(input);
        const credentials = await getCredentials();
        return withSieveSession(credentials, session => applyFilters(session, credentials, update));
    }));
}
