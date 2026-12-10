import { describe, expect, it, vi } from 'vitest';
import { emptyDocument, readManagedScript, renderScript, validateDocument, type SieveDocument } from '../src/electron/core/sieve';
import { applyFilters, loadFilters } from '../src/electron/core/sieveService';
import type { SieveSession } from '../src/electron/sieveProtocol';

const mailbox = { host: 'mail.example.test', email: 'alex@example.test' };
const edited: SieveDocument = {
    rules: [
        { field: 'from', contains: 'news "daily"', action: 'fileinto', folder: 'INBOX/News\\Local' },
        { field: 'subject', contains: 'Café', action: 'keep', folder: '' },
    ],
    vacation: { enabled: true, days: 3, message: 'Hello!\n.\n..still away' },
};

function fake(initial: string | null = null) {
    const scripts = new Map<string, string>(initial === null ? [] : [['SOGo', initial]]);
    const state = { active: initial === null ? null : 'SOGo' as string | null };
    const session = {
        extensions: ['fileinto', 'vacation'],
        canCheck: true,
        list: vi.fn(async () => ({ active: state.active, names: [...scripts.keys()] })),
        get: vi.fn(async (name: string) => {
            const script = scripts.get(name);
            if (script === undefined) throw new Error('Missing script');
            return script;
        }),
        check: vi.fn<SieveSession['check']>(async () => {}),
        put: vi.fn(async (name: string, script: string) => { scripts.set(name, script); }),
        activate: vi.fn(async (name: string) => { state.active = name; }),
    } satisfies SieveSession;
    return { session, scripts, state };
}

describe('Sieve editor document', () => {
    it('safely quotes conditions/folders, dot-stuffs vacation, and preserves rule order', () => {
        const source = renderScript(edited);
        expect(source).toContain('require ["vacation", "fileinto"];');
        expect(source).toContain('vacation :days 3 text:\r\nHello!\r\n..\r\n...still away\r\n.\r\n;');
        expect(source).toContain('if header :contains "from" "news \\"daily\\"" {\r\n  fileinto "INBOX/News\\\\Local";\r\n  stop;');
        expect(source.lastIndexOf('header :contains "from"')).toBeLessThan(source.lastIndexOf('header :contains "subject"'));
        expect(readManagedScript(source)).toEqual(edited);
        expect(readManagedScript(source.replace(/\r\n/g, '\n'))).toEqual(edited);
    });

    it('does not trust metadata when another editor changes or extends the Sieve program', () => {
        const source = renderScript(edited);
        for (const script of [source + 'keep;\r\n', source.replace('  keep;', '  discard;'), '# MailcowClient personal filters v1\n# {}\n']) {
            expect(readManagedScript(script)).toBeUndefined();
        }
    });

    it('rejects invalid IPC data and only emits supported, enabled actions', () => {
        for (const input of [
            { ...edited, rules: Array(33).fill(edited.rules[0]) },
            { ...edited, rules: [{ ...edited.rules[0], contains: 'invalid\nheader' }] },
            { ...edited, rules: [{ ...edited.rules[0], action: 'redirect' }] },
            { ...edited, rules: [{ ...edited.rules[0], folder: '' }] },
            { ...edited, vacation: { ...edited.vacation, days: 0 } },
            { ...edited, vacation: { ...edited.vacation, message: '\0' } },
        ]) expect(() => validateDocument(input)).toThrow();
        expect(renderScript(emptyDocument())).not.toMatch(/^(require|vacation|fileinto)/m);
    });
});

describe('server-side update', () => {
    it('requires consent, stages a different name, validates, then verifies activation while keeping the external script', async () => {
        const { session, scripts } = fake('require "imap4flags";\r\nkeep;\r\n');
        const before = await loadFilters(session, mailbox);
        expect(before.managed).toBe(false);
        const request = { revision: before.revision, replaceExternal: false, document: edited };
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('explicitly confirm');
        expect(session.put).not.toHaveBeenCalled();
        const saved = await applyFilters(session, mailbox, { ...request, replaceExternal: true });
        expect(saved).toMatchObject({ managed: true, document: edited });
        expect(saved.activeName).not.toBe('SOGo');
        expect(scripts.get('SOGo')).toBe(before.activeSource);
        expect(session.check.mock.invocationCallOrder[0]).toBeLessThan(session.put.mock.invocationCallOrder[0]);
        expect(session.put.mock.invocationCallOrder[0]).toBeLessThan(session.activate.mock.invocationCallOrder[0]);
        expect(session.list.mock.invocationCallOrder.at(-1)).toBeGreaterThan(session.activate.mock.invocationCallOrder[0]);
        await applyFilters(session, mailbox, { ...request, revision: saved.revision });
        expect(session.put).toHaveBeenCalledTimes(1);
    });

    it('detects changed accounts and external edits between loading, staging and activation', async () => {
        const { session, scripts, state } = fake('keep;\n');
        const before = await loadFilters(session, mailbox);
        const request = { revision: before.revision, replaceExternal: true, document: edited };
        await expect(applyFilters(session, { ...mailbox, host: 'other.example.test' }, request)).rejects.toThrow('changed');
        session.put.mockImplementationOnce(async (name, source) => { scripts.set(name, source); scripts.set('SOGo', 'keep; # edited\n'); });
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('changed');
        expect(session.activate).not.toHaveBeenCalled();
        expect(state.active).toBe('SOGo');
    });

    it('does not write without required capabilities or when the server rejects the script', async () => {
        const { session } = fake();
        const request = { revision: (await loadFilters(session, mailbox)).revision, replaceExternal: false, document: edited };
        session.canCheck = false;
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('CHECKSCRIPT');
        session.canCheck = true;
        session.extensions = ['fileinto'];
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('vacation');
        session.extensions.push('vacation');
        session.check.mockRejectedValueOnce(new Error('Invalid script'));
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('Invalid script');
        expect(session.put).not.toHaveBeenCalled();
        expect(session.activate).not.toHaveBeenCalled();
    });

    it('preserves active content on a failed activation and reuses an identical staged copy on retry', async () => {
        const { session, scripts, state } = fake('keep;');
        const request = { revision: (await loadFilters(session, mailbox)).revision, replaceExternal: true, document: edited };
        session.activate.mockRejectedValueOnce(new Error('Denied'));
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('Reload filters');
        expect([state.active, scripts.get('SOGo')]).toEqual(['SOGo', 'keep;']);
        await applyFilters(session, mailbox, request);
        expect(session.put).toHaveBeenCalledTimes(1);
    });

    it('will not overwrite or activate a conflicting inactive script at the candidate name', async () => {
        const { session, scripts } = fake();
        const request = { revision: (await loadFilters(session, mailbox)).revision, replaceExternal: false, document: edited };
        session.activate.mockRejectedValueOnce(new Error('Denied'));
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow();
        const [candidate] = scripts.keys();
        scripts.set(candidate, 'changed by another editor');
        await expect(applyFilters(session, mailbox, request)).rejects.toThrow('differs');
        expect(session.put).toHaveBeenCalledTimes(1);
        expect(session.activate).toHaveBeenCalledTimes(1);
    });
});
