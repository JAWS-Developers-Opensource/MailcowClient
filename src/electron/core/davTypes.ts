export type AccountRef = { email: string; host: string };
export type TimeRange = { startMs: number; endMs: number };
export type DavCollection = {
    url: string; displayName: string; accountEmail: string; accountHost: string;
    calendarColor?: string; canCreate: boolean; canEdit: boolean; canDelete: boolean;
    scheduling: boolean;
};
export type DavResource = {
    url: string; etag?: string; data: string; accountEmail: string; accountHost: string; collectionUrl: string;
};
export type CalendarOccurrence = {
    accountEmail: string; accountHost: string; calendarUrl: string;
    uid: string; recurrenceId: string; recurring: boolean;
    title: string; description: string; location: string;
    startMs: number; endMs: number; allDay: boolean;
    seriesStartMs: number; seriesEndMs: number; seriesTitle: string; seriesDescription: string; seriesLocation: string;
    organizer: string; participation: string;
    alarms: { id: string; triggerMs: number; absolute?: boolean }[];
};
export type EventDraft = {
    title: string; description?: string; location?: string; startDate: string; endDate: string;
    allDay?: boolean; recurrence?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    attendees?: string[]; alarmMinutes?: number; zone?: string;
};
export type DavTarget = { account: AccountRef; collectionUrl: string };
export type EventAction = DavTarget & (
    | { kind: 'create'; draft: EventDraft }
    | { kind: 'edit'; resource: DavResource; uid: string; recurrenceId?: string; draft: EventDraft }
    | { kind: 'remove'; resource: DavResource; uid: string; recurrenceId?: string }
    | { kind: 'respond'; resource: DavResource; uid: string; recurrenceId?: string; participation: 'ACCEPTED' | 'TENTATIVE' | 'DECLINED' }
    | { kind: 'import'; data: string }
);
export interface DavBridge {
    davCalendars(): Promise<{accountEmail: string; accountHost: string; accountLabel?: string; calendars: DavCollection[]; error?: string}[]>;
    davCreateCalendar(params: {account: AccountRef; displayName: string; color?: string; description?: string}): Promise<void>;
    davCalendarRange(params: DavTarget & TimeRange): Promise<{ resource: DavResource; occurrences: CalendarOccurrence[] }[]>;
    davEventAction(params: EventAction): Promise<void>;
    davAddressBooks(): Promise<DavCollection[]>;
    davImportCard(params: DavTarget & { data: string; replace?: DavResource }): Promise<void>;
}
