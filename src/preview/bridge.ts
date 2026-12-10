import type { AuthBridge } from '../electron/core/auth-contract'
import { applyPreferences, defaultPreferences, type DesktopBridge } from '../electron/core/desktop'
import { emptyDocument, renderScript, type SieveBridge, type SieveSnapshot } from '../electron/core/sieve'
import { demoAccount } from './account'
import { createDav } from './dav'
import { createMail } from './mail'
import { checkConnection, unavailable } from './scenario'

function createSieve(): SieveBridge {
    let revision = 0
    let snapshot: SieveSnapshot = {
        revision: String(revision).padStart(64, '0'), activeName: null, activeSource: '', managed: true,
        extensions: ['fileinto', 'vacation'], document: emptyDocument(),
    }
    return {
        async load() { checkConnection(); return structuredClone(snapshot) },
        async apply(request) {
            checkConnection()
            if (request.revision !== snapshot.revision) throw new Error('Demo filters changed. Reload and retry.')
            snapshot = {
                ...snapshot, revision: String(++revision).padStart(64, '0'), activeName: 'demo-filters',
                activeSource: renderScript(request.document), document: structuredClone(request.document),
            }
            return structuredClone(snapshot)
        },
    }
}

export function createDemoBridge(): Window['electron'] {
    const auth: AuthBridge = {
        async accounts() { return [structuredClone(demoAccount)] },
        async restore() { return structuredClone(demoAccount) },
        async switchAccount({ id }) { return id === demoAccount.id ? structuredClone(demoAccount) : unavailable() },
        discover: unavailable, password: unavailable, openWeb: unavailable, native: unavailable,
        logout: unavailable, remove: unavailable, cancel: unavailable,
    }
    let preferences = { ...defaultPreferences }
    const desktop: DesktopBridge = {
        async getPreferences() { return { ...preferences } },
        async updatePreferences(patch) { preferences = applyPreferences(preferences, patch); return { ...preferences } },
        async history() { return [] },
        testNotification: unavailable, forgetLegacyApiKey: unavailable,
    }
    const dav = createDav()
    return {
        auth, mail: createMail(), desktop, sieve: createSieve(), ...dav,
        // A demo tab cannot receive native notifications.
        onNotificationOpen: () => () => {},
        async checkForUpdates() {
            return { updateAvailable: false, currentVersion: 'demo', latestVersion: 'demo', releaseUrl: '', releaseName: '', releaseNotes: '' }
        },
        async getAppVersion() { return 'demo' },
        async getUserCredentials() { return { email: demoAccount.email, host: demoAccount.host } },
        getAccounts: auth.accounts,
        async switchAccount(request) {
            if (request.email !== demoAccount.email || request.host !== demoAccount.host) return unavailable()
        },
        removeAccount: unavailable,
        // Legacy transport entry points are not a route to the network.
        imapFetchFolders: unavailable, imapFetchEmails: unavailable, imapFetchEmailBody: unavailable,
        imapDeleteEmail: unavailable, imapMoveEmail: unavailable, imapMarkEmailSeen: unavailable,
        smtpSendEmail: unavailable, calCreateConn: unavailable,
        calGetCalendars: async () => (await dav.calGetAllAccountCalendars()).flatMap(item => item.calendars),
        calQueryCalendar: unavailable, calCreateEvent: unavailable, calUpdateEvent: unavailable,
        calDeleteEvent: unavailable, calCreateCalendar: unavailable, calQueryCalendarForAccount: unavailable,
        calCreateEventForAccount: unavailable, cardCreateConn: unavailable, cardFetchAddressBooks: dav.davAddressBooks,
    }
}
