import { changeEventData, createEventData, expandCalendar, importEventData, parseCalendar, validateRange } from './core/calendar.js';
import type { AccountRef, DavCollection, DavResource, DavTarget, EventAction, TimeRange } from './core/davTypes.js';
import { reminderCandidates } from './core/reminders.js';
import { activeRef, DavSession, resourceRef, savedDavAccounts } from './davTransport.js';

async function expandRange(session: DavSession, collection: DavCollection, range: TimeRange) {
    const objects = await session.objects(collection, range);
    return objects.map(resource => ({ resource, occurrences: expandCalendar(resource.data, session.account, collection.url, range) }));
}

export async function fetchUpcomingOccurrences(account: AccountRef, range: TimeRange) {
    validateRange(range);
    const session = await DavSession.open(account, 'caldav');
    const occurrences = [];
    for (const collection of session.collections) {
        for (const result of await expandRange(session, collection, range)) occurrences.push(...result.occurrences);
    }
    return occurrences;
}

export async function fetchReminderCandidates(account: AccountRef, range: TimeRange, defaultMinutes = 15, overrideMinutes?: number) {
    const events = await fetchUpcomingOccurrences(account, range);
    return reminderCandidates(events, defaultMinutes, overrideMinutes).map(({ key, uid: eventId, startMs: start, triggerMs: trigger, title, calendarUrl, recurrenceId }) =>
        ({ key, eventId, start, trigger, title, calendarUrl, recurrenceId }));
}

export async function davCalendarRange(params: DavTarget & TimeRange) {
    validateRange(params);
    const s = await DavSession.open(params.account, 'caldav');
    return expandRange(s, s.collection(params.collectionUrl), params);
}

export async function davEventAction(action: EventAction) {
    const s = await DavSession.open(action.account, 'caldav'), c = s.collection(action.collectionUrl);
    if (action.kind === 'create') {
        if (action.draft.attendees?.length && !c.scheduling) throw new Error('The server does not advertise automatic invitation scheduling.');
        return s.write(c, createEventData(action.draft, crypto.randomUUID(), s.account.email));
    }
    if (action.kind === 'import') {
        const parsed = parseCalendar(action.data), first = parsed.getFirstSubcomponent('vevent');
        const uid = String(first?.getFirstPropertyValue('uid') ?? '');
        if (!uid || uid.length > 1024) throw new Error('Missing or invalid event UID.');
        if (first?.hasProperty('attendee') && !c.scheduling) throw new Error('This collection does not advertise automatic scheduling.');
        const results = (await s.objects(c, uid)).filter(r => parseCalendar(r.data).getAllSubcomponents('vevent').some(e => e.getFirstPropertyValue('uid') === uid));
        if (results.length > 1) throw new Error('Ambiguous UID conflict.');
        const existing = results[0], update = importEventData(action.data, s.account.email, existing?.data);
        if (existing?.data === update.data) return;
        return s.write(c, update.data, existing);
    }
    if (!['edit', 'remove', 'respond'].includes(action.kind)) throw new Error('Unsupported calendar action.');
    const original = await s.original(c, action.resource);
    if (!c.scheduling && (action.kind === 'respond' || parseCalendar(original).getAllSubcomponents('vevent').some(e => e.hasProperty('attendee'))))
        throw new Error('The server does not advertise automatic scheduling. Use SOGo for invitations.');
    const changed = changeEventData(original, action.uid, s.account.email, action);
    if (changed !== original) await s.write(c, changed, action.resource);
}

export async function allAccountCalendars() {
    const accounts = (await savedDavAccounts()).filter(a => a.verified?.caldav);
    return Promise.all(accounts.map(async a => {
        try {
            const s = await DavSession.open(a, 'caldav', a);
            return { accountEmail: a.email, accountHost: a.host, accountLabel: a.label, calendars: s.collections };
        } catch {
            return { accountEmail: a.email, accountHost: a.host, accountLabel: a.label, calendars: [], error: 'Could not load calendars.' };
        }
    }));
}

export async function calendarsForActive() { return (await DavSession.open(await activeRef(), 'caldav')).collections; }
export async function monthObjects(account: AccountRef, calendarUrl: string, month: number, year: number) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11 || year < 1 || year > 9999) throw new Error('Invalid calendar month.');
    const s = await DavSession.open(account, 'caldav');
    return s.objects(s.collection(calendarUrl), { startMs: +new Date(year, month, 1), endMs: +new Date(year, month + 1, 1) });
}
export async function makeCalendar(account: AccountRef, p: { displayName: string; color?: string; description?: string }) {
    const s = await DavSession.open(account, 'caldav');
    await s.makeCalendar(p.displayName, p.color ?? '#486aa8', p.description);
}
export function legacyTarget(resource: DavResource) {
    return { account: resourceRef(resource), collectionUrl: resource.collectionUrl, uid: String(parseCalendar(resource.data).getFirstSubcomponent('vevent')?.getFirstPropertyValue('uid') ?? ''), resource };
}
