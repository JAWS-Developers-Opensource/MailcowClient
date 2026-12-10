import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { advanceInbox, applyPreferences, defaultPreferences, isReminderDue } from '../src/electron/core/desktop';
import { accountKey, DesktopStore } from '../src/electron/core/desktop-store';

describe('notification settings and mailbox checkpoints', () => {
    it('never sends a toast for an initial mailbox snapshot or UIDVALIDITY reset', () => {
        expect(advanceInbox(undefined, { validity: 'A', lastUid: 800, unreadUids: [800] }).newMail).toBe(false);
        expect(advanceInbox({ validity: 'A', lastUid: 5 }, { validity: 'B', lastUid: 800, unreadUids: [800] }).newMail).toBe(false);
    });
    it('notifies once when new mail arrives and never rewinds on deletion', () => {
        const old = { validity: 'A', lastUid: 40 };
        const arriving = { validity: 'A', lastUid: 41, unreadUids: [41] };
        const delta = advanceInbox(old, arriving);
        expect(delta.newMail).toBe(true);
        expect(advanceInbox(delta.checkpoint, arriving).newMail).toBe(false);
        expect(advanceInbox(delta.checkpoint, { ...old, unreadUids: [] }).checkpoint).toEqual({ validity: 'A', lastUid: 41 });
        expect(advanceInbox(old, { validity: 'A', lastUid: 41, unreadUids: [] }).newMail).toBe(false);
    });
    it('can change just the lead time without enabling private previews', () => {
        expect(applyPreferences(defaultPreferences, { leadMinutes: 5 })).toEqual({ ...defaultPreferences, leadMinutes: 5, preview: false });
        expect(defaultPreferences.leadMinutes).toBe(15);
    });
    it('allows a reminder at event start after a short scheduling delay without delivering stale reminders', () => {
        expect(isReminderDue(100000, 100000, 100001)).toBe(true);
        expect(isReminderDue(100000, 100000, 190001)).toBe(false);
        expect(isReminderDue(90000, 100000, 100001)).toBe(false);
        expect(isReminderDue(100001, 110000, 100000)).toBe(false);
    });
    it.each([[null], [[]], [{ preview: 'false' }], [{ leadMinutes: -1 }], [{ leadMinutes: 1.5 }],
        [{ leadMinutes: NaN }], [{ leadMinutes: 10081 }], [{ signature: 3 }], [{ signature: 'x'.repeat(10001) }], [{ mystery: true }]])(
        'rejects invalid preference patches', patch => { expect(() => applyPreferences(defaultPreferences, patch)).toThrow(); });
});

describe('per-account desktop storage', () => {
    let dir: string;
    beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'mailcow-desktop-')); });
    afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
    it('serializes competing writes and restores preferences and checkpoints after restart', async () => {
        const file = path.join(dir, 'state.json');
        const store = new DesktopStore(file);
        const key = accountKey({ email: 'alex@example.test', host: 'cow.test' });
        await Promise.all([
            store.update(key, s => { s.preferences.paused = true; }),
            store.update(key, s => { s.delivered['appointment'] = 1; }),
        ]);
        const restarted = new DesktopStore(file);
        expect(await restarted.get(key)).toMatchObject({ preferences: { paused: true }, delivered: { appointment: 1 } });
        const different = await restarted.get(accountKey({ email: 'alex@example.test', host: 'other.test' }));
        expect(different.preferences.paused).toBe(false);
        expect(different.delivered).toEqual({});
    });
    it('surfaces invalid state without overwriting user data', async () => {
        const file = path.join(dir, 'state.json');
        await writeFile(file, '{"version":2}');
        const store = new DesktopStore(file);
        await expect(store.update('test', () => undefined)).rejects.toThrow('Unrecognized');
        expect(await readFile(file, 'utf8')).toEqual('{"version":2}');
    });
});
