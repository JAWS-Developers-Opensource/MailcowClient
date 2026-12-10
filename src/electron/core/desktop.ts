export type DesktopPreferences = {
    calendar: boolean;
    newMail: boolean;
    syncErrors: boolean;
    preview: boolean;
    paused: boolean;
    leadMinutes: number;
    signature: string;
};

export const defaultPreferences: DesktopPreferences = {
    calendar: true, newMail: true, syncErrors: true, preview: false, paused: false,
    leadMinutes: 15, signature: '',
};

export function applyPreferences(previous: DesktopPreferences, patch: unknown): DesktopPreferences {
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
        throw new Error('Invalid desktop preferences.');
    }
    const next = { ...previous };
    for (const [key, value] of Object.entries(patch)) {
        switch (key) {
            case 'calendar': case 'newMail': case 'syncErrors': case 'preview': case 'paused':
                if (typeof value !== 'boolean') throw new Error(`Invalid ${key} setting.`);
                next[key] = value;
                break;
            case 'leadMinutes':
                if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10080) {
                    throw new Error('Reminder lead time must be between 0 and 10080 minutes.');
                }
                next.leadMinutes = value;
                break;
            case 'signature':
                if (typeof value !== 'string' || value.length > 10000) throw new Error('Invalid signature.');
                next.signature = value;
                break;
            default: throw new Error('Unknown desktop preference.');
        }
    }
    return next;
}

export type Destination = {
    kind: 'mail' | 'calendar' | 'sync';
    email: string;
    host: string;
    uid?: number;
    eventId?: string;
    start?: number;
};

export type InboxSnapshot = { validity: string; lastUid: number; unreadUids: number[]; subject?: string };
export type MailCheckpoint = Pick<InboxSnapshot, 'validity' | 'lastUid'>;

export function isReminderDue(trigger: number, start: number, now: number): boolean {
    return trigger <= now && trigger >= now - 90000 &&
        (start >= now || (trigger === start && start >= now - 90000));
}

export function advanceInbox(previous: MailCheckpoint | undefined, current: InboxSnapshot) {
    const sameMailbox = previous?.validity === current.validity;
    const newUid = sameMailbox
        ? current.unreadUids.filter(uid => uid > previous.lastUid && uid <= current.lastUid).reduce((max, uid) => Math.max(max, uid), 0)
        : 0;
    return {
        newMail: newUid > 0,
        newUid,
        checkpoint: {
            validity: current.validity,
            lastUid: sameMailbox ? Math.max(previous.lastUid, current.lastUid) : current.lastUid,
        },
    };
}

export interface DesktopBridge {
    getPreferences(): Promise<DesktopPreferences>;
    updatePreferences(patch: Partial<DesktopPreferences>): Promise<DesktopPreferences>;
    testNotification(): Promise<void>;
    forgetLegacyApiKey(): Promise<void>;
    history(): Promise<{ at: number; destination: Destination }[]>;
}
