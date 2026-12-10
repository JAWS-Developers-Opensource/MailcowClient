import { describe, expect, it } from 'vitest';
import { changeEventData, createEventData, expandCalendar, importEventData, parseCalendar, validateRange } from '../src/electron/core/calendar';

const account = { email: 'alex@example.test', host: 'dav.example.test' }, calendar = 'https://dav.example.test/alex/work/';
const range = { startMs: Date.parse('2026-03-01'), endMs: Date.parse('2026-04-15') };
const wrap = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', ...events, 'END:VCALENDAR'].join('\r\n');
const event = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:weekly', ...lines, 'END:VEVENT'].join('\r\n');
const rule = 'RRULE:FREQ=WEEKLY;COUNT=5';
const day = 'DTSTART;TZID=America/New_York:20260301T090000';
const alarm = ['BEGIN:VALARM','UID:work-alarm','ACTION:DISPLAY','DESCRIPTION:Prepare','TRIGGER:-PT15M','END:VALARM'].join('\r\n');
const series = event('SUMMARY:Standup', day, 'DURATION:PT1H', rule, 'EXDATE;TZID=America/New_York:20260315T090000', 'X-CUSTOM:untouched', alarm);
const expand = (data: string) => expandCalendar(data, account, calendar, range);

describe('VEVENT resource and recurrence handling', () => {
    it('uses the TZID for local weekly starts and tracks moved/cancelled instances by the original recurrence ID', () => {
        const moved = event('RECURRENCE-ID;TZID=America/New_York:20260322T090000', 'DTSTART:20260323T150000Z','SUMMARY:Moved');
        const cancel = event('RECURRENCE-ID;TZID=America/New_York:20260329T090000','STATUS:CANCELLED');
        const rows = expand(wrap(series, moved, cancel));
        expect(rows.map(r => [r.title, new Date(r.startMs).toISOString()])).toEqual([
            ['Standup','2026-03-01T14:00:00.000Z'], ['Standup','2026-03-08T13:00:00.000Z'], ['Moved','2026-03-23T15:00:00.000Z']
        ]);
        expect(rows[2].recurrenceId).toBe('2026-03-22T13:00:00.000Z');
        expect(rows[1].alarms[0].triggerMs).toBe(rows[1].startMs - 900_000);
    });
    it('respects resource-local VTIMEZONE definitions ahead of operating-system TZIDs', () => {
        const zone = ['BEGIN:VTIMEZONE','TZID:America/New_York','BEGIN:STANDARD','DTSTART:19700101T000000','TZOFFSETFROM:+0530','TZOFFSETTO:+0530','END:STANDARD','END:VTIMEZONE'].join('\r\n');
        expect(new Date(expand(wrap(zone, series))[0].startMs).toISOString()).toBe('2026-03-01T03:30:00.000Z');
        expect(new Date(expand(wrap(series))[0].startMs).toISOString()).toBe('2026-03-01T14:00:00.000Z');
    });
    it('round-trips an edit to one instance without changing the series, timezone, alarm or other fields', () => {
        const raw = wrap(series), first = expand(raw)[1];
        const draft = { title: 'Special,\nRésumé', startDate: '2026-03-08T15:00:00Z', endDate: '2026-03-08T16:00:00Z' };
        const changed = changeEventData(raw, first.uid, account.email, { kind:'edit', recurrenceId: first.recurrenceId, draft })!;
        expect(changed).toContain(rule);
        expect(changed).toContain('RECURRENCE-ID;TZID=America/New_York:20260308T090000');
        expect(changed.match(/X-CUSTOM:untouched/g)).toHaveLength(2);
        expect(expand(changed).find(r => r.recurrenceId === first.recurrenceId)).toMatchObject({ title: draft.title, startMs: Date.parse(draft.startDate), alarms: [{ triggerMs: Date.parse(draft.startDate) - 900_000 }] });
        const removed = changeEventData(changed, first.uid, account.email, { kind:'remove', recurrenceId:first.recurrenceId })!;
        expect(expand(removed).some(r => r.recurrenceId === first.recurrenceId)).toBe(false);
        expect(changeEventData(removed, first.uid, account.email, { kind:'remove' })).toBe(null);
    });
    it('keeps end-exclusive dates in a local all-day event and rejects invalid intervals', () => {
        const draft = { title:'Holiday', allDay:true, startDate:'2026-03-10', endDate:'2026-03-12' };
        const data = createEventData(draft, 'holiday', account.email);
        expect(data).toContain('DTEND;VALUE=DATE:20260312');
        const [r] = expand(data);
        expect(r.allDay).toBe(true);
        expect(new Date(r.endMs).getDate()).toBe(12);
        expect(() => createEventData({ ...draft, endDate:draft.startDate }, 'holiday', account.email)).toThrow(/end/);
        expect(() => validateRange({startMs: 1, endMs: 1})).toThrow();
    });
    it('excludes detached instances moved out of range, includes ones moved in, supports RELATED=END and repeated triggers', () => {
        const data = wrap(series, event('RECURRENCE-ID;TZID=America/New_York:20260308T090000', 'DTSTART:20260601T120000Z'),
            event('RECURRENCE-ID:20260601T120000Z','DTSTART:20260310T143000Z','DURATION:PT1H','SUMMARY:Shifted',
                'BEGIN:VALARM','ACTION:AUDIO','TRIGGER;RELATED=END:-PT5M','REPEAT:1','DURATION:PT2M','END:VALARM'));
        const rows = expand(data);
        expect(rows.find(r => r.recurrenceId === '2026-03-08T13:00:00.000Z')).toBeUndefined();
        const actual = rows.find(r => r.title === 'Shifted')!;
        expect(actual.alarms.map(a => a.triggerMs)).toEqual([actual.endMs - 300000, actual.endMs - 180000]);
    });
    it('keeps invitation ownership, sequence and local alarms on REQUEST/CANCEL, and rejects duplicate REQUESTs', () => {
        const base = (seq: number, summary: string, attendee = account.email, org = 'organizer@example.test') =>
            event(day, `SEQUENCE:${seq}`,`SUMMARY:${summary}`,`ORGANIZER:mailto:${org}`,`ATTENDEE;RSVP=TRUE:mailto:${attendee}`);
        const request = (body: string) => wrap('METHOD:REQUEST', body);
        const before = wrap(base(1,'First').replace('END:VEVENT',alarm+'\r\nEND:VEVENT'));
        const latest = importEventData(request(base(2,'New')), account.email, before).data;
        expect(latest).toContain('ACTION:DISPLAY');
        expect(latest).not.toContain('METHOD:');
        expect(() => importEventData(request(base(2,'Again')), account.email, latest)).toThrow(/obsolete/);
        expect(() => importEventData(request(base(3,'Spoof',account.email,'different@example.test')), account.email, latest)).toThrow(/organizer/);
        expect(() => importEventData(request(base(3,'Other','other@example.test')), account.email)).toThrow(/account/);
        const replied = changeEventData(latest, 'weekly', account.email, {kind:'respond',participation:'ACCEPTED'})!;
        expect(replied).toContain('SEQUENCE:2');
        expect(expand(replied)[0].participation).toBe('ACCEPTED');
        expect(changeEventData(replied, 'weekly', account.email, {kind:'respond',participation:'ACCEPTED'})).toBe(replied);
        expect(() => changeEventData(replied, 'weekly', account.email, {kind:'remove'})).toThrow(/organizer/);
        expect(expand(importEventData(wrap('METHOD:CANCEL',base(3,'Cancelled')),account.email,replied).data)).toEqual([]);
    });
    it('creates a weekly local-time meeting with organizer, distinct recipients and a display alarm', () => {
        const data = createEventData({title:'Weekly',startDate:'2026-03-01T14:00:00Z',endDate:'2026-03-01T15:00:00Z',zone:'America/New_York',recurrence:'WEEKLY',attendees:['sam@example.test','sam@example.test'],alarmMinutes:15},'new',account.email);
        expect(parseCalendar(data).getFirstSubcomponent('vevent')?.getAllProperties('attendee')).toHaveLength(1);
        expect(expand(data)[1]).toMatchObject({ organizer:account.email, startMs:Date.parse('2026-03-08T13:00:00Z') });
    });
});
