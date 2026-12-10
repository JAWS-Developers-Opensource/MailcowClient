import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeEventData, expandCalendar } from '../src/electron/core/calendar';
import { evaluateReminders } from '../src/electron/core/reminders';

const account = {email:'user@example.test', host:'example.test'}, calendar = 'https://example.test/work/';
const data = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:talk\r\nDTSTART:20260403T100000Z\r\nDTEND:20260403T110000Z\r\nSUMMARY:Talk\r\nEND:VEVENT\r\nEND:VCALENDAR';
const range = {startMs:Date.parse('2026-04-03'),endMs:Date.parse('2026-04-04')};
const evaluate = (snapshot: string | null, delivered: string[] = []) => evaluateReminders({
    occurrences:snapshot ? expandCalendar(snapshot,account,calendar,range) : [], nowMs:Date.now(),sinceMs:range.startMs,defaultMinutes:15,delivered,
});
describe('fresh reminder snapshots', () => {
    beforeEach(() => {vi.useFakeTimers(); vi.setSystemTime(new Date('2026-04-03T09:45:00Z'));});
    afterEach(() => vi.useRealTimers());
    it('replaces pending times on a remote edit and removes them on cancellation/deletion', () => {
        expect(evaluate(data).due).toHaveLength(1);
        const changed = changeEventData(data,'talk',account.email,{kind:'edit',draft:{title:'Rescheduled',startDate:'2026-04-03T10:30:00Z',endDate:'2026-04-03T11:30:00Z'}})!;
        expect(evaluate(changed).due).toEqual([]);
        vi.setSystemTime(new Date('2026-04-03T10:15:00Z'));
        const [alert] = evaluate(changed).due;
        expect(alert.title).toBe('Rescheduled');
        expect(evaluate(changed,[alert.key]).due).toEqual([]);
        expect(evaluate(changed.replace('SUMMARY:','STATUS:CANCELLED\r\nSUMMARY:')).due).toEqual([]);
        expect(evaluate(null).due).toEqual([]);
    });
    it('summarizes overdue alerts instead of emitting them after resume', () => {
        vi.setSystemTime(new Date('2026-04-03T14:00:00Z'));
        const result = evaluate(data);
        expect(result.due).toEqual([]);
        expect(result.expired).toHaveLength(1);
    });
    it('prefers VALARM, supports a single personal override, and scopes identities to account and calendar', () => {
        const raw = data.replace('END:VEVENT','BEGIN:VALARM\r\nUID:a\r\nTRIGGER:-PT30M\r\nACTION:DISPLAY\r\nEND:VALARM\r\nEND:VEVENT');
        expect(evaluate(raw).due).toEqual([]);
        const occurrences = [...expandCalendar(raw,account,calendar,range), ...expandCalendar(raw,{...account,email:'other@example.test'},calendar,range)];
        const args = {occurrences, nowMs:Date.now(), sinceMs:range.startMs, defaultMinutes:15, overrideMinutes:15, delivered:[]};
        expect(new Set(evaluateReminders(args).due.map(r => r.key)).size).toBe(2);
        expect(evaluateReminders({...args,enabledCalendarUrls:[]}).due).toEqual([]);
    });
});
