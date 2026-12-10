import { app, BrowserWindow, shell, session } from 'electron';
import path from 'node:path';
import { bindRenderer, isAppPage, isDev, trustedHandle } from './utils.js';
import { getPreloadPath } from './pathResolver.js';
import { closeConnection, fetchFolders, fetchEmails, fetchEmailBody, deleteEmail, moveEmail, markEmailSeen, pollUnreadSnapshot } from './imap.js';
import { getAccountCredentials, getAccounts, getCredentials } from './storage.js';
import { registerAuthHandlers } from './auth.js';
import { registerMailHandlers } from './mail-ipc.js';
import { registerDavHandlers } from './davIpc.js';
import { registerSieveHandlers } from './sieve.js';
import { attachDesktop } from './desktop.js';
import { fetchReminderCandidates } from './calendarService.js';
import { mailAccountKey, type MailAccount, type MailSendRequest } from './core/mail.js';
import { sendMail } from './mail-smtp.js';
import { createConn, getCalendars, queryCalendar, createEvent, updateEvent, deleteEvent, createCalendar, getCalendarsAllAccounts, queryCalendarForAccount, createEventForAccount, createCalendarForAccount } from './caldav.js';
import { createCardDavConn, fetchAddressBooks, fetchContacts, createContact, updateContact, deleteContact } from './carddav.js';
import { checkForUpdates, getAppVersion } from './updater.js';
import Logger from './helpers/Logger.js';

if (!app.isPackaged && process.env.MAILCOW_TEST_PROFILE) {
    app.setPath('userData', path.resolve(process.env.MAILCOW_TEST_PROFILE));
}

const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
].join('; ');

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
        if (!isDev()) {
            session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
                callback({
                    responseHeaders: {
                        ...details.responseHeaders,
                        'Content-Security-Policy': [CSP],
                        'X-Content-Type-Options': ['nosniff'],
                        'X-Frame-Options': ['DENY'],
                    },
                });
            });
        }
        session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
        session.defaultSession.setPermissionCheckHandler(() => false);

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
        mainWindow.webContents.on('will-navigate', (event, url) => {
            try {
                if (isAppPage(url)) return;
            } catch {
                Logger.warn('Blocked malformed navigation.');
            }
            event.preventDefault();
        });
        mainWindow.webContents.on('will-attach-webview', event => event.preventDefault());
        mainWindow.webContents.setWindowOpenHandler(({ url }) => {
            if (/^https?:/.test(url)) {
                void shell.openExternal(url).catch(() => Logger.warn('Could not open the link in your browser.'));
            }
            return { action: 'deny' };
        });
        if (!isDev()) {
            mainWindow.webContents.on('devtools-opened', () => mainWindow.webContents.closeDevTools());
        }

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
        const auth = registerAuthHandlers(() => {
            closeConnection();
            desktop.invalidate();
        });
        registerMailHandlers({ getCredentials: credentialsFor });
        registerDavHandlers(desktop.invalidate);
        registerSieveHandlers();

        trustedHandle('getUserCredentials', async () => {
            const { email, host } = await getCredentials();
            return { email, host };
        });
        trustedHandle('getAccounts', getAccounts);
        const accountId = async (account: MailAccount) => {
            const saved = (await getAccounts()).find(entry => mailAccountKey(entry) === mailAccountKey(account));
            if (!saved) throw new Error('This account is no longer available.');
            return saved.id;
        };
        trustedHandle('switchAccount', async (account: MailAccount) => { await auth.switchAccount({ id: await accountId(account) }); });
        trustedHandle('removeAccount', async (account: MailAccount) => { await auth.remove({ id: await accountId(account) }); });

        trustedHandle('imapFetchFolders', async () => fetchFolders(await getCredentials()));
        trustedHandle('imapFetchEmails', async (params: { folder: string; page: number; limit: number }) =>
            fetchEmails({ ...params, ...await getCredentials() }));
        trustedHandle('imapFetchEmailBody', async (params: { folder: string; uid: number }) =>
            fetchEmailBody({ ...params, ...await getCredentials() }));
        trustedHandle('imapDeleteEmail', async (params: { folder: string; uid: number }) =>
            deleteEmail({ ...params, ...await getCredentials() }));
        trustedHandle('imapMoveEmail', async (params: { folder: string; uid: number; toFolder: string }) =>
            moveEmail({ ...params, ...await getCredentials() }));
        trustedHandle('imapMarkEmailSeen', async (params: { folder: string; uid: number; seen: boolean }) =>
            markEmailSeen({ ...params, ...await getCredentials() }));
        trustedHandle('smtpSendEmail', async (params: MailSendRequest) => sendMail(await getCredentials(), params));

        trustedHandle('calCreateConn', createConn);
        trustedHandle('calGetCalendars', getCalendars);
        trustedHandle('calQueryCalendar', queryCalendar);
        const calendarMutation = <T>(handler: (params: T) => Promise<void>) => async (params: T) => {
            await handler(params);
            desktop.invalidate();
        };
        trustedHandle('calCreateEvent', calendarMutation(createEvent));
        trustedHandle('calUpdateEvent', calendarMutation(updateEvent));
        trustedHandle('calDeleteEvent', calendarMutation(deleteEvent));
        trustedHandle('calCreateCalendar', calendarMutation(createCalendar));
        trustedHandle('calGetAllAccountCalendars', getCalendarsAllAccounts);
        trustedHandle('calQueryCalendarForAccount', queryCalendarForAccount);
        trustedHandle('calCreateEventForAccount', calendarMutation(createEventForAccount));
        trustedHandle('calCreateCalendarForAccount', calendarMutation(createCalendarForAccount));
        trustedHandle('cardCreateConn', createCardDavConn);
        trustedHandle('cardFetchAddressBooks', fetchAddressBooks);
        trustedHandle('cardFetchContacts', fetchContacts);
        trustedHandle('cardCreateContact', createContact);
        trustedHandle('cardUpdateContact', updateContact);
        trustedHandle('cardDeleteContact', deleteContact);
        trustedHandle('checkForUpdates', checkForUpdates);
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
