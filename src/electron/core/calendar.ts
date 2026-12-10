import ICAL from 'ical.js';
import type { AccountRef, CalendarOccurrence, EventDraft, TimeRange } from './davTypes.js';

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;
type Event = InstanceType<typeof ICAL.Event>;
type Zone = InstanceType<typeof ICAL.Timezone>;
const DAY = 86_400_000;
const MAX_STEPS = 25_000;
const emailOf = (value: unknown) => String(value ?? '').replace(/^mailto:/i, '').toLowerCase();
const prop = (component: Component, name: string) => String(component.getFirstPropertyValue(name) ?? '');
const detached = (component: Component) => component.hasProperty('recurrence-id');
const cancelled = (component: Component) => prop(component, 'status').toUpperCase() === 'CANCELLED';
const clone = (component: Component) => new ICAL.Component(structuredClone(component.toJSON()));
const instant = (t: Time) => t.toJSDate().getTime();
const recurrenceKey = (t: Time) => t.isDate || t.zone === ICAL.Timezone.localTimezone ? t.toString() : new Date(instant(t)).toISOString();
const scopedAttendee = (component: Component, email: string) => component.getAllProperties('attendee').find(p => emailOf(p.getFirstValue()) === email.toLowerCase());

export function validateRange(range: TimeRange) {
    if (!Number.isSafeInteger(range.startMs) || !Number.isSafeInteger(range.endMs) || range.startMs >= range.endMs ||
        range.endMs - range.startMs > 370 * DAY || !Number.isFinite(+new Date(range.startMs)) || !Number.isFinite(+new Date(range.endMs))) {
        throw new Error('Invalid calendar range (maximum 370 days).');
    }
}

function intlZone(tzid: string) {
    const format = new Intl.DateTimeFormat('en-GB', {
        timeZone: tzid, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const offset = (ms: number) => {
        const parts = Object.fromEntries(format.formatToParts(ms).map(p => [p.type, Number(p.value)]));
        return (Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - ms) / 1000;
    };
    const zone = ICAL.Timezone.fromData({ tzid });
    zone.utcOffset = (t: Time) => {
        const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
        const before = offset(wall - DAY), after = offset(wall + DAY);
        // RFC 5545: choose the first instance in a fold and the pre-gap offset in a gap.
        return before === after || offset(wall - before * 1000) === before ? before :
            offset(wall - after * 1000) === after ? after : before;
    };
    return zone;
}

export function parseCalendar(data: string): Component {
    if (typeof data !== 'string' || data.length > 2_000_000) throw new Error('Invalid or oversized calendar resource.');
    const root = new ICAL.Component(ICAL.parse(data));
    if (root.name !== 'vcalendar') throw new Error('Expected a VCALENDAR.');
    const embedded = root.getTimeZoneByID.bind(root);
    const zones = new Map<string, Zone>();
    root.getTimeZoneByID = id => {
        const defined = embedded(id);
        if (defined) return defined;
        if (!zones.has(id)) zones.set(id, intlZone(id));
        return zones.get(id)!;
    };
    return root;
}

function alarms(component: Component, startMs: number, endMs: number): CalendarOccurrence['alarms'] {
    const result: CalendarOccurrence['alarms'] = [];
    for (const alarm of component.getAllSubcomponents('valarm')) {
        const action = prop(alarm, 'action').toUpperCase();
        if (action !== 'DISPLAY' && action !== 'AUDIO') continue;
        const trigger = alarm.getFirstProperty('trigger'), value = trigger?.getFirstValue();
        if (!trigger || !(value instanceof ICAL.Time || value instanceof ICAL.Duration)) continue;
        const relative = value instanceof ICAL.Duration;
        const related = String(trigger.getParameter('related') ?? 'START').toUpperCase();
        const first = relative ? (related === 'END' ? endMs : startMs) + value.toSeconds() * 1000 : instant(value);
        const id = prop(alarm, 'uid') || prop(alarm, 'x-wr-alarmuid') || JSON.stringify([action, related, value.toString()]);
        const repeat = Number(prop(alarm, 'repeat')), step = alarm.getFirstPropertyValue('duration');
        const count = step instanceof ICAL.Duration && step.toSeconds() > 0 ? Math.min(Math.floor(repeat), 128) : 0;
        for (let i = 0; i <= count; i++) result.push({
            id: JSON.stringify([id, i]), triggerMs: first + i * (step instanceof ICAL.Duration ? step.toSeconds() * 1000 : 0),
            absolute: !relative,
        });
    }
    return result;
}

/** Expansion is resource-local: no process-global timezone registry or mutable alarm queue. */
export function expandCalendar(data: string, account: AccountRef, calendarUrl: string, range: TimeRange): CalendarOccurrence[] {
    validateRange(range);
    const root = parseCalendar(data), components = root.getAllSubcomponents('vevent');
    if (prop(root, 'method').toUpperCase() === 'CANCEL') return [];
    const result = new Map<string, CalendarOccurrence>();
    const groups = new Map<string, Component[]>();
    for (const component of components) {
        const uid = prop(component, 'uid');
        if (!uid) throw new Error('Calendar event has no UID.');
        if (!groups.has(uid)) groups.set(uid, []);
        groups.get(uid)!.push(component);
    }
    let steps = 0;
    for (const [uid, group] of groups) {
        const base = group.find(c => !detached(c));
        if (base && cancelled(base)) continue;
        const exceptions = group.filter(detached);
        const exceptionIds = new Set(exceptions.map(c => recurrenceKey(new ICAL.Event(c).recurrenceId)));
        const master = base ? new ICAL.Event(base, { exceptions, strictExceptions: true }) : undefined;
        const add = (event: Event, start: Time, end: Time, recurrenceId: string) => {
            if (cancelled(event.component)) return;
            const startMs = instant(start), endMs = instant(end);
            if (startMs >= range.endMs || Math.max(startMs + 1, endMs) <= range.startMs) return;
            const series = master ?? event;
            const attendee = scopedAttendee(event.component, account.email) ?? (base && scopedAttendee(base, account.email));
            const occurrence: CalendarOccurrence = {
                accountEmail: account.email, accountHost: account.host, calendarUrl, uid, recurrenceId,
                recurring: !!recurrenceId, startMs, endMs, allDay: start.isDate,
                seriesStartMs: instant(series.startDate), seriesEndMs: instant(series.endDate),
                seriesTitle: series.summary || '', seriesLocation: series.location || '', seriesDescription: series.description || '',
                title: event.summary || '', location: event.location || '', description: event.description || '',
                organizer: emailOf(event.organizer || series.organizer),
                participation: attendee ? String(attendee.getParameter('partstat') ?? 'NEEDS-ACTION').toUpperCase() : '',
                alarms: alarms(event.component, startMs, endMs),
            };
            result.set(JSON.stringify([uid, recurrenceId]), occurrence);
        };
        // A detached instance may move into the window even when its original start is outside it.
        for (const exception of exceptions) {
            if (cancelled(exception)) continue;
            const event = new ICAL.Event(exception);
            add(event, event.startDate, event.endDate, recurrenceKey(event.recurrenceId));
        }
        if (!master) continue;
        if (!master.isRecurring()) {
            add(master, master.startDate, master.endDate, '');
            continue;
        }
        const movedEarlier = Math.max(0, ...exceptions.filter(c => !cancelled(c)).map(c => {
            const event = new ICAL.Event(c);
            return event.modifiesFuture() ? instant(event.recurrenceId) - instant(event.startDate) : 0;
        }));
        const iterator = master.iterator();
        for (let t = iterator.next(); t; t = iterator.next()) {
            if (++steps > MAX_STEPS) throw new Error('Calendar recurrence exceeds the expansion limit.');
            if (instant(t) >= range.endMs + movedEarlier) break;
            if (exceptionIds.has(recurrenceKey(t))) continue;
            // ical.js returns the recurrence ID string, despite its Event|null declaration.
            const rangeId = String(master.findRangeException(t) ?? '');
            if (rangeId && exceptions.some(c => cancelled(c) && new ICAL.Event(c).recurrenceId.toString() === rangeId)) continue;
            const detail = master.getOccurrenceDetails(t);
            add(detail.item, detail.startDate, detail.endDate, recurrenceKey(t));
        }
    }
    return [...result.values()].sort((a, b) => a.startMs - b.startMs);
}

function timeFromInput(input: string, allDay: boolean, zone: Zone): Time {
    if (allDay) {
        if (!/^\d{4}-\d\d-\d\d$/.test(input) || new Date(`${input}T00:00:00Z`).toISOString().slice(0, 10) !== input)
            throw new Error('Invalid all-day date.');
        return ICAL.Time.fromDateString(input);
    }
    const date = new Date(input);
    if (!Number.isFinite(+date)) throw new Error('Invalid event date.');
    if (zone === ICAL.Timezone.localTimezone) return ICAL.Time.fromJSDate(date, false);
    const utc = ICAL.Time.fromJSDate(date, true);
    if (zone === ICAL.Timezone.utcTimezone) return utc;
    // Find the local wall clock at this instant, preferring embedded VTIMEZONE over the OS registry.
    const guess = utc.convertToZone(zone);
    const delta = Math.round((+date - instant(guess)) / 1000);
    if (delta) guess.adjust(0, 0, 0, delta);
    return guess;
}

function stamp(component: Component, increment = true) {
    component.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
    if (increment) component.updatePropertyWithValue('sequence', Number(prop(component, 'sequence')) + 1);
}

function applyDraft(event: Event, draft: EventDraft, zone: Zone) {
    if (typeof draft.title !== 'string' || !draft.title.trim() || draft.title.length > 4000) throw new Error('An event title is required.');
    const start = timeFromInput(draft.startDate, !!draft.allDay, zone);
    const end = timeFromInput(draft.endDate, !!draft.allDay, event.component.hasProperty('dtend') ? event.endDate.zone : zone);
    if (instant(end) < instant(start) || (start.isDate && instant(end) === instant(start))) throw new Error('The end must follow the start (all-day end dates are exclusive).');
    if (!event.component.hasProperty('dtstart') || event.startDate.isDate !== start.isDate || event.startDate.compare(start)) event.startDate = start;
    if (event.endDate.compare(end) || event.endDate.isDate !== end.isDate) event.endDate = end;
    event.summary = draft.title;
    if (draft.description !== undefined && (event.description || '') !== draft.description) event.description = draft.description;
    if (draft.location !== undefined && (event.location || '') !== draft.location) event.location = draft.location;
}

export function createEventData(draft: EventDraft, uid: string, email: string): string {
    const root = new ICAL.Component('vcalendar');
    root.addPropertyWithValue('prodid', '-//MailcowClient//Calendar//EN');
    root.addPropertyWithValue('version', '2.0');
    const event = new ICAL.Event();
    root.addSubcomponent(event.component);
    event.uid = uid;
    const zone = draft.zone && !draft.allDay ? intlZone(draft.zone) : ICAL.Timezone.utcTimezone;
    applyDraft(event, draft, zone);
    if (draft.recurrence) {
        if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(draft.recurrence)) throw new Error('Invalid recurrence.');
        event.component.addPropertyWithValue('rrule', ICAL.Recur.fromString(`FREQ=${draft.recurrence}`));
    }
    if (draft.attendees?.length) {
        if (draft.attendees.length > 100) throw new Error('Too many attendees.');
        event.organizer = `mailto:${email}`;
        for (const address of new Set(draft.attendees.map(a => a.trim().toLowerCase()))) {
            if (!/^[^\s@,;:<>\r\n]+@[^\s@,;:<>\r\n]+$/.test(address)) throw new Error('Invalid attendee email.');
            const p = event.component.addPropertyWithValue('attendee', `mailto:${address}`);
            p.setParameter('rsvp', 'TRUE');
            p.setParameter('partstat', 'NEEDS-ACTION');
        }
    }
    if (draft.alarmMinutes !== undefined) {
        if (!Number.isInteger(draft.alarmMinutes) || draft.alarmMinutes < 0 || draft.alarmMinutes > 40_320) throw new Error('Invalid reminder.');
        const alarm = new ICAL.Component('valarm');
        alarm.addPropertyWithValue('action', 'DISPLAY');
        alarm.addPropertyWithValue('description', draft.title);
        alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-draft.alarmMinutes * 60));
        event.component.addSubcomponent(alarm);
    }
    stamp(event.component, false);
    return root.toString();
}

function eventForEdit(root: Component, uid: string, recurrenceId?: string): Event {
    const events = root.getAllSubcomponents('vevent').filter(c => prop(c, 'uid') === uid);
    const masterComponent = events.find(c => !detached(c));
    if (!recurrenceId && masterComponent) return new ICAL.Event(masterComponent);
    const existing = events.filter(detached).map(c => new ICAL.Event(c)).find(e => recurrenceKey(e.recurrenceId) === recurrenceId);
    if (existing) return existing;
    if (!masterComponent || !recurrenceId) throw new Error('Event no longer exists.');
    const master = new ICAL.Event(masterComponent);
    const original = timeFromInput(recurrenceId, master.startDate.isDate, master.startDate.zone);
    const detail = master.getOccurrenceDetails(original);
    const copy = clone(detail.item.component);
    for (const name of ['rrule', 'rdate', 'exdate', 'exrule', 'recurrence-id']) copy.removeAllProperties(name);
    root.addSubcomponent(copy);
    const instance = new ICAL.Event(copy);
    instance.recurrenceId = original;
    instance.startDate = detail.startDate;
    instance.endDate = detail.endDate;
    return instance;
}

export function changeEventData(data: string, uid: string, accountEmail: string, change:
    | { kind: 'edit'; draft: EventDraft; recurrenceId?: string }
    | { kind: 'remove'; recurrenceId?: string }
    | { kind: 'respond'; participation: 'ACCEPTED' | 'TENTATIVE' | 'DECLINED'; recurrenceId?: string }
): string | null {
    const root = parseCalendar(data), event = eventForEdit(root, uid, change.recurrenceId);
    if (change.kind === 'respond') {
        const attendee = scopedAttendee(event.component, accountEmail);
        if (!event.organizer || !attendee || !['ACCEPTED', 'TENTATIVE', 'DECLINED'].includes(change.participation)) throw new Error('Not an invitation for this account.');
        if (attendee.getParameter('partstat') === change.participation) return data;
        attendee.setParameter('partstat', change.participation);
        attendee.removeParameter('rsvp');
        stamp(event.component, false);
    } else {
        if (event.organizer && emailOf(event.organizer) !== accountEmail.toLowerCase()) throw new Error('Only the organizer can change this event.');
        if (change.kind === 'remove') {
            if (!change.recurrenceId) {
                for (const c of root.getAllSubcomponents('vevent').filter(c => prop(c, 'uid') === uid)) root.removeSubcomponent(c);
                return root.getFirstSubcomponent('vevent') ? root.toString() : null;
            }
            event.component.updatePropertyWithValue('status', 'CANCELLED');
        } else {
            applyDraft(event, change.draft, event.startDate.zone);
        }
        stamp(event.component);
    }
    return root.toString();
}

/** iTIP requests/cancellations require explicit user import, matching organizer and a newer sequence. */
export function importEventData(incoming: string, accountEmail: string, existing?: string): { uid: string; data: string } {
    const root = parseCalendar(incoming), events = root.getAllSubcomponents('vevent');
    const uid = events[0] && prop(events[0], 'uid'), method = prop(root, 'method').toUpperCase();
    if (!uid || events.some(c => prop(c, 'uid') !== uid) || root.getAllSubcomponents().some(c => !['vevent', 'vtimezone'].includes(c.name))) throw new Error('Import one event series at a time.');
    if (method && !['PUBLISH', 'REQUEST', 'CANCEL'].includes(method)) throw new Error('Unsupported invitation method.');
    const invitation = method === 'REQUEST' || method === 'CANCEL';
    const prev = existing && parseCalendar(existing);
    const priorEvents = prev ? prev.getAllSubcomponents('vevent') : [];
    const organizer = emailOf(prop(events[0], 'organizer'));
    if (invitation && (!organizer || organizer === accountEmail.toLowerCase() ||
        events.some(c => emailOf(prop(c, 'organizer')) !== organizer || (!scopedAttendee(c, accountEmail) && !(method === 'CANCEL' && priorEvents.some(p => scopedAttendee(p, accountEmail))))))) throw new Error('Invitation does not match this account.');
    if (prev && (!invitation || priorEvents.some(c => prop(c, 'uid') !== uid || emailOf(prop(c, 'organizer')) !== organizer))) throw new Error('Duplicate UID or different organizer; the existing event was not replaced.');
    if (method === 'CANCEL' && !prev) throw new Error('Cannot cancel an unknown event.');
    const output = prev || root;
    for (const c of events) {
        const id = detached(c) ? recurrenceKey(new ICAL.Event(c).recurrenceId) : '';
        const match = priorEvents.find(p => (detached(p) ? recurrenceKey(new ICAL.Event(p).recurrenceId) : '') === id);
        const reference = match ?? priorEvents.find(p => !detached(p));
        if (reference) {
            const seq = Number(prop(c, 'sequence')), old = Number(prop(reference, 'sequence'));
            if (seq < old || (seq === old && method !== 'CANCEL')) throw new Error('This invitation is already current or obsolete.');
        }
        if (method === 'CANCEL') {
            const target = eventForEdit(output, uid, id || undefined).component;
            target.updatePropertyWithValue('status', 'CANCELLED');
            target.updatePropertyWithValue('sequence', Number(prop(c, 'sequence')));
        } else if (prev) {
            const copy = clone(c);
            if (match) {
                if (!copy.getFirstSubcomponent('valarm')) for (const alarm of match.getAllSubcomponents('valarm')) copy.addSubcomponent(clone(alarm));
                output.removeSubcomponent(match);
            }
            output.addSubcomponent(copy);
        }
    }
    if (prev) for (const zone of root.getAllSubcomponents('vtimezone')) {
        const old = output.getAllSubcomponents('vtimezone').find(z => prop(z, 'tzid') === prop(zone, 'tzid'));
        if (old) output.removeSubcomponent(old);
        output.addSubcomponent(clone(zone));
    }
    output.removeAllProperties('method');
    return { uid, data: output.toString() };
}
