import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { bindRenderer, isDev, trustedHandle } from './utils.js';
import { hardenSession, hardenWindow } from './security.js';
import { getPreloadPath } from './pathResolver.js';
import { closeConnection, pollUnreadSnapshot } from './imap.js';
import { getAccountCredentials, getAccounts, getCredentials } from './storage.js';
import { registerAuthHandlers } from './auth.js';
import { registerMailHandlers } from './mail-ipc.js';
import { registerDavHandlers } from './davIpc.js';
import { registerSieveHandlers } from './sieve.js';
import { attachDesktop } from './desktop.js';
import { fetchReminderCandidates } from './calendarService.js';
import { mailAccountKey, type MailAccount } from './core/mail.js';
import { fetchContacts, createContact, updateContact, deleteContact } from './carddav.js';
import { checkForUpdates, getAppVersion, installUpdate } from './updater.js';
import Logger from './helpers/Logger.js';

if (!app.isPackaged && process.env.MAILCOW_TEST_PROFILE) {
    app.setPath('userData', path.resolve(process.env.MAILCOW_TEST_PROFILE));
}

async function credentialsFor(account?: MailAccount) {
    if (!account) return getCredentials();
    const saved = (await getAccounts()).find(entry => mailAccountKey(entry) === mailAccountKey(account));
    if (!saved) throw new Error('This account is no longer available.');
    return getAccountCredentials(saved.id);
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.whenReady().then(() => {
        app.setAppUserModelId('com.jawsdevelopers.mailcowclient');
        hardenSession(session.defaultSession);

        const mainWindow = new BrowserWindow({
            width: 1280,
            height: 850,
            webPreferences: {
                preload: getPreloadPath(),
                sandbox: true,
                nodeIntegration: false,
                contextIsolation: true,
                webSecurity: true,
                allowRunningInsecureContent: false,
                webviewTag: false,
            },
        });
        bindRenderer(mainWindow);
        hardenWindow(mainWindow);

        const desktop = attachDesktop(mainWindow, {
            async inbox(credentials, previous) {
                const snapshot = await pollUnreadSnapshot(credentials, previous && {
                    accountKey: mailAccountKey(credentials), uidValidity: previous.validity,
                    uidNext: previous.lastUid + 1, uids: [],
                });
                return { validity: snapshot.uidValidity, lastUid: snapshot.uidNext - 1, unreadUids: snapshot.uids };
            },
            reminders: (credentials, now, leadMinutes) => credentials.verified.caldav
                ? fetchReminderCandidates(credentials, {
                    startMs: now - 90000, endMs: now + Math.max(1, leadMinutes) * 60000 + 86400000,
                }, leadMinutes)
                : Promise.resolve([]),
        });
        registerAuthHandlers(() => {
            closeConnection();
            desktop.invalidate();
        });
        registerMailHandlers({ getCredentials: credentialsFor });
        registerDavHandlers(desktop.invalidate);
        registerSieveHandlers();

        trustedHandle('cardFetchContacts', fetchContacts);
        trustedHandle('cardCreateContact', createContact);
        trustedHandle('cardUpdateContact', updateContact);
        trustedHandle('cardDeleteContact', deleteContact);
        trustedHandle('checkForUpdates', checkForUpdates);
        trustedHandle('installUpdate', installUpdate);
        trustedHandle('getAppVersion', getAppVersion);
        app.once('before-quit', () => closeConnection());
        mainWindow.once('closed', () => app.quit());

        Logger.info('All IPC handlers registered');
        return isDev()
            ? mainWindow.loadURL('http://localhost:6969')
            : mainWindow.loadFile(path.join(app.getAppPath(), 'dist-react', 'index.html'));
    }).catch(() => {
        Logger.error('main', 'Could not initialize the application.');
        app.quit();
    });
}
