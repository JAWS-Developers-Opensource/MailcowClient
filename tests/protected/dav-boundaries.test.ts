import { describe, expect, it } from 'vitest';
import { createEventData, expandCalendar, validateRange } from '../../src/electron/core/calendar';
import { parseVCard, saveVCard, splitVCards } from '../../src/electron/core/vcard';

const account = { email: 'alex@example.test', host: 'dav.example.test' };
const calendar = 'https://dav.example.test/calendars/default/';

describe('calendar and contact data boundaries', () => {
    it('uses end-exclusive time ranges for calendar events', () => {
        const start = Date.parse('2026-03-10T10:00:00Z');
        const end = Date.parse('2026-03-10T11:00:00Z');
        const event = createEventData({
            title: 'Meeting', startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString(),
        }, 'meeting-1', account.email);
        expect(expandCalendar(event, account, calendar, { startMs: end, endMs: end + 1000 })).toEqual([]);
        expect(expandCalendar(event, account, calendar, { startMs: start - 1000, endMs: start })).toEqual([]);
        expect(expandCalendar(event, account, calendar, { startMs: start, endMs: end }))
            .toMatchObject([{ uid: 'meeting-1', title: 'Meeting', startMs: start, endMs: end }]);
    });

    it('rejects non-finite, reversed and overlong calendar windows', () => {
        for (const range of [
            { startMs: NaN, endMs: 1 }, { startMs: 1, endMs: 1 },
            { startMs: 0, endMs: 371 * 86_400_000 },
        ]) expect(() => validateRange(range)).toThrow('Invalid calendar range');
    });

    it('round-trips contact punctuation and rejects extra input around a vCard', () => {
        const data = saveVCard({
            firstName: 'Alex', lastName: 'Example', email: 'alex@example.test', notes: 'First, line\nSecond; line',
        }, 'contact-1');
        expect(parseVCard(data)).toMatchObject({
            uid: 'contact-1', email: 'alex@example.test', notes: 'First, line\nSecond; line',
        });
        expect(splitVCards(data)).toHaveLength(1);
        expect(() => splitVCards(`${data}\r\nunexpected content`)).toThrow('Invalid vCard file');
    });
});
