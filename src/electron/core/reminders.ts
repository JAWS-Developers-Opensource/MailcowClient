import type { CalendarOccurrence } from './davTypes.js';

export type ReminderAlert = Pick<CalendarOccurrence, 'accountEmail' | 'accountHost' | 'calendarUrl' | 'uid' | 'recurrenceId' | 'title' | 'startMs'> & {
    key: string; triggerMs: number;
};

export function reminderCandidates(occurrences: readonly CalendarOccurrence[], defaultMinutes = 15, overrideMinutes?: number) {
    const candidates = new Map<string, ReminderAlert>();
    for (const occ of occurrences) {
        if (occ.participation === 'DECLINED') continue;
        const alarms = overrideMinutes === undefined && occ.alarms.length ? occ.alarms : [{
            id: 'personal', triggerMs: occ.startMs - (overrideMinutes ?? defaultMinutes) * 60_000
        }];
        for (const { id, triggerMs, absolute } of alarms) {
            if (!Number.isFinite(triggerMs)) continue;
            const { accountEmail, accountHost, calendarUrl, uid, recurrenceId, startMs, title } = occ;
            const key = JSON.stringify([accountHost, accountEmail, calendarUrl, uid, absolute ? 'absolute' : recurrenceId, id]);
            if (!candidates.has(key)) candidates.set(key, { key, accountEmail, accountHost, calendarUrl, uid, recurrenceId, startMs, title, triggerMs });
        }
    }
    return [...candidates.values()].sort((a, b) => a.triggerMs - b.triggerMs);
}

/** Evaluates only the supplied, authoritative snapshot. Never retain pending alerts between snapshots. */
export function evaluateReminders(params: {
    occurrences: readonly CalendarOccurrence[]; nowMs: number; sinceMs: number;
    defaultMinutes: number; overrideMinutes?: number; delivered: readonly string[];
    enabledCalendarUrls?: readonly string[]; graceMs?: number;
}): { due: ReminderAlert[]; expired: ReminderAlert[] } {
    const seen = new Set(params.delivered);
    const due: ReminderAlert[] = [], expired: ReminderAlert[] = [];
    for (const alert of reminderCandidates(params.occurrences, params.defaultMinutes, params.overrideMinutes)) {
        if ((params.enabledCalendarUrls && !params.enabledCalendarUrls.includes(alert.calendarUrl)) || seen.has(alert.key) ||
            alert.triggerMs <= params.sinceMs || alert.triggerMs > params.nowMs) continue;
        const stale = params.nowMs - alert.triggerMs > (params.graceMs ?? 5 * 60_000) || params.nowMs > Math.max(alert.startMs, alert.triggerMs);
        (stale ? expired : due).push(alert);
    }
    return { due, expired };
}
