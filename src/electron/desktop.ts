import { app, BrowserWindow, Menu, nativeImage, Notification, powerMonitor, Tray } from 'electron';
import path from 'node:path';
import { advanceInbox, applyPreferences, isReminderDue, type Destination, type DesktopBridge, type InboxSnapshot, type MailCheckpoint } from './core/desktop.js';
import type { TransportCredentials } from './core/auth-store.js';
import { accountKey, deliveryKey, DesktopStore } from './core/desktop-store.js';
import { getCredentials, getAccountsWithCredentials, removeApiKey } from './storage.js';
import { trustedHandle } from './utils.js';
import Logger from './helpers/Logger.js';

type Reminder = { key: string; eventId: string; start: number; trigger: number; title: string };
type Sources = {
    inbox(credentials: TransportCredentials, previous?: MailCheckpoint): Promise<InboxSnapshot>;
    reminders(credentials: TransportCredentials, now: number, leadMinutes: number): Promise<Reminder[]>;
};

export function attachDesktop(window: BrowserWindow, sources: Sources) {
    const store = new DesktopStore(path.join(app.getPath('userData'), 'desktop-state.json'));
    const icon = nativeImage.createFromPath(app.isPackaged ? path.join(process.resourcesPath, 'tray.png')
        : path.join(app.getAppPath(), 'desktopIcon.png'));
    let quitting = false;
    let epoch = 0;
    let nextPoll = 60000;
    let polling = false;
    let running = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const nativeToasts = new Set<Notification>();
    const failures = new Map<string, number>();
    type HistoryEntry = { at: number; destination: Destination };

    function showWindow() {
        if (window.isDestroyed()) return;
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
    }
    const notify = (title: string, body: string, destination: Destination) => {
        if (!Notification.isSupported()) throw new Error('System notifications are not supported on this device.');
        const note = new Notification({ title, body, icon });
        nativeToasts.add(note);
        note.once('close', () => nativeToasts.delete(note));
        note.once('failed', () => {
            nativeToasts.delete(note);
            Logger.warn('Windows could not display a notification; check system notification settings.');
        });
        note.once('click', () => {
            nativeToasts.delete(note);
            showWindow();
            if (!window.isDestroyed()) window.webContents.send('desktop:open', destination);
        });
        note.show();
    };

    async function activeAccount() {
        const account = await getCredentials();
        if (!account.host || !account.email) throw new Error('Sign in to a Mailcow account first.');
        return account;
    }

    async function record(key: string, at: number, destination: Destination, unique?: string) {
        let added = false;
        await store.update(key, state => {
            if (unique && state.delivered[unique]) return;
            if (unique) state.delivered[unique] = at;
            for (const [id, stamp] of Object.entries(state.delivered)) {
                if (stamp < at - 8 * 86400000) delete state.delivered[id];
            }
            state.history = [{ at, destination }, ...state.history].slice(0, 40);
            added = true;
        });
        return added;
    }

    function schedule(delay: number) {
        if (timer) clearTimeout(timer);
        if (running) timer = setTimeout(() => { void tick(); }, delay);
    }

    function invalidate() {
        epoch++;
        if (running && !polling) schedule(100);
    }

    async function tick() {
        if (!running || polling) return;
        polling = true;
        const version = epoch;
        const current = () => running && version === epoch;
        nextPoll = 60000;
        try {
            const primary = await getCredentials();
            if (!primary.email || !primary.host || !current()) return;
            const accounts = new Map((await getAccountsWithCredentials()).map(a => [accountKey(a), a]));
            accounts.set(accountKey(primary), primary);
            await Promise.all([...accounts.entries()].map(async ([key, account]) => {
                const state = await store.get(key);
                const prefs = state.preferences;
                if (!current() || prefs.paused) return;
                const identity = { host: account.host, email: account.email };
                const task = async (service: string, callback: () => Promise<void>) => {
                    const id = key + service;
                    try {
                        await callback();
                        if (current()) failures.delete(id);
                    } catch {
                        if (!current()) return;
                        const count = (failures.get(id) ?? 0) + 1;
                        failures.set(id, count);
                        if (count === 1) Logger.warn(`Background ${service} synchronization failed; retrying.`);
                        if (count === 3 && prefs.syncErrors) {
                            const destination: Destination = { ...identity, kind: 'sync' };
                            await record(key, Date.now(), destination);
                            if (current()) notify('Mailcow Client', `${service} needs attention. Open settings to reconnect.`, destination);
                        }
                    }
                };
                await Promise.all([
                    task('Mail', async () => {
                        if (!prefs.newMail && !prefs.syncErrors) return;
                        const snapshot = await sources.inbox(account, state.inbox);
                        if (!current()) return;
                        const delta = advanceInbox(state.inbox, snapshot);
                        if (!state.inbox || delta.checkpoint.validity !== state.inbox.validity ||
                            delta.checkpoint.lastUid !== state.inbox.lastUid) {
                            await store.update(key, s => { s.inbox = delta.checkpoint; });
                        }
                        if (current() && delta.newMail && prefs.newMail) {
                            const destination: Destination = { ...identity, kind: 'mail', uid: delta.newUid };
                            await record(key, Date.now(), destination);
                            if (current()) notify('New mail', prefs.preview && snapshot.subject ? snapshot.subject : 'Open your inbox to read your new mail.', destination);
                        }
                    }),
                    task('Calendar', async () => {
                        if (!prefs.calendar) return;
                        // Always reconcile the current DAV snapshot, including at a pending alarm's deadline.
                        // A timer never directly delivers an event that may have been moved or deleted.
                        const events = await sources.reminders(account, Date.now(), prefs.leadMinutes);
                        if (!current()) return;
                        const now = Date.now();
                        for (const event of events) {
                            if (!current()) return;
                            if (event.trigger > now) {
                                nextPoll = Math.min(nextPoll, Math.max(100, event.trigger - now));
                            } else if (isReminderDue(event.trigger, event.start, now)) {
                                const id = deliveryKey(event.key);
                                if (state.delivered[id]) continue;
                                const destination: Destination = { ...identity, kind: 'calendar', start: event.start, eventId: event.eventId };
                                if (await record(key, now, destination, id) && current()) {
                                    notify('Calendar reminder', prefs.preview ? event.title : 'An appointment is coming up.', destination);
                                }
                            }
                        }
                    }),
                ]);
            }));
        } catch {
            Logger.warn('Desktop synchronization could not access account state. Check the system keyring and local settings.');
        } finally {
            polling = false;
            schedule(version === epoch ? nextPoll : 100);
        }
    }

    const api: DesktopBridge = {
        async getPreferences() { return (await store.get(accountKey(await activeAccount()))).preferences; },
        async updatePreferences(patch) {
            const key = accountKey(await activeAccount());
            await store.update(key, s => { s.preferences = applyPreferences(s.preferences, patch); });
            invalidate();
            return (await store.get(key)).preferences;
        },
        async testNotification() {
            const { email, host } = await activeAccount();
            notify('Mailcow Client', 'Desktop notifications are enabled.', { email, host, kind: 'sync' });
        },
        forgetLegacyApiKey: removeApiKey,
        async history(): Promise<HistoryEntry[]> { return (await store.get(accountKey(await activeAccount()))).history; },
    };
    trustedHandle('desktop:getPreferences', api.getPreferences);
    trustedHandle('desktop:updatePreferences', api.updatePreferences);
    trustedHandle('desktop:testNotification', api.testNotification);
    trustedHandle('desktop:forgetLegacyApiKey', api.forgetLegacyApiKey);
    trustedHandle('desktop:history', api.history);

    // Hide on close only when a tray icon can actually bring the window back.
    let tray: Tray | undefined;
    if (process.platform === 'win32' || process.platform === 'darwin') {
        if (!icon.isEmpty()) {
            tray = new Tray(icon.resize({ width: 20, height: 20 }));
            tray.setToolTip('Mailcow Client');
            tray.setContextMenu(Menu.buildFromTemplate([
                { label: 'Open Mailcow Client', click: showWindow },
                { label: 'Pause / resume account notifications', click: () => {
                    void api.getPreferences().then(p => api.updatePreferences({ paused: !p.paused }))
                        .catch(() => { showWindow(); Logger.warn('Could not change account notifications from the tray.'); });
                } },
                { type: 'separator' }, { label: 'Quit', click: () => app.quit() },
            ]));
            tray.on('click', showWindow);
            window.on('close', event => { if (!quitting) { event.preventDefault(); window.hide(); } });
        } else Logger.warn('Tray icon is unavailable; closing the window will quit the application.');
    }
    app.on('second-instance', showWindow);
    app.on('activate', showWindow);
    powerMonitor.on('resume', invalidate);
    app.once('before-quit', () => {
        quitting = true; running = false; invalidate();
        if (timer) clearTimeout(timer);
        powerMonitor.removeListener('resume', invalidate);
        tray?.destroy();
        for (const note of nativeToasts) note.close();
        nativeToasts.clear();
    });
    schedule(1500);
    return { invalidate, showWindow };
}
