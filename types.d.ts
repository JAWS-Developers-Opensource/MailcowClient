// ─── Contacts ─────────────────────────────────────────────────────────────────

type ParsedContact = {
    uid: string;
    displayName: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company: string;
    notes: string;
    title?: string;
    birthday?: string;
    address?: string;
    city?: string;
    country?: string;
    website?: string;
    url?: string;
    etag?: string;
};

// ─── Updater ──────────────────────────────────────────────────────────────────

type UpdateInfo = {
    updateAvailable: boolean;
    /** The installer is downloaded and verified, so installUpdate() can run it. */
    ready: boolean;
    currentVersion: string;
    latestVersion: string;
    releaseUrl: string;
    releaseName: string;
    releaseNotes: string;
};

type DAVAddressBook = import('tsdav').DAVAddressBook;
type DAVVCard = import('tsdav').DAVVCard;
type DesktopPreferences = import('./src/electron/core/desktop.js').DesktopPreferences;
type DesktopDestination = import('./src/electron/core/desktop.js').Destination;

// ─── Window.electron interface ────────────────────────────────────────────────

interface Window {
    __MC_DEBUG__?: boolean;
    electron: import('./src/electron/core/davTypes.js').DavBridge & {
        desktop: import('./src/electron/core/desktop.js').DesktopBridge;
        mail: import('./src/electron/core/mail.js').MailBridge;
        sieve: import('./src/electron/core/sieve.js').SieveBridge;
        auth: import('./src/electron/core/auth-contract.js').AuthBridge;
        onNotificationOpen: (listener: (destination: DesktopDestination) => void) => () => void;
        // CardDAV
        cardFetchContacts: (addressBook: DAVAddressBook) => Promise<DAVVCard[]>;
        cardCreateContact: (params: {
            addressBook: DAVAddressBook;
            firstName: string;
            lastName: string;
            email: string;
            phone?: string;
            company?: string;
            notes?: string;
            title?: string;
            birthday?: string;
            address?: string;
            city?: string;
            country?: string;
            website?: string;
        }) => Promise<void>;
        cardUpdateContact: (params: {
            vCard: DAVVCard;
            firstName: string;
            lastName: string;
            email: string;
            phone?: string;
            company?: string;
            notes?: string;
            title?: string;
            birthday?: string;
            address?: string;
            city?: string;
            country?: string;
            website?: string;
        }) => Promise<void>;
        cardDeleteContact: (vCard: DAVVCard) => Promise<void>;
        // Updater
        checkForUpdates: () => Promise<UpdateInfo>;
        installUpdate: () => Promise<void>;
        getAppVersion: () => Promise<string>;
    };
}
