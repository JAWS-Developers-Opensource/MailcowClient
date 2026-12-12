import React, { useCallback, useState } from "react";
import type { DavCollection } from "../../../../electron/core/davTypes";
import { PopupContext, type AccountCalendarEntry } from './CalContext';
type DAVCalendar = DavCollection;

export const CalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isPopupOpen, setPopupOpen] = useState(false);
    const popUpProps = {
        addEvent: {
            isPopupOpen: isPopupOpen,
            popUpState: (status: "open" | "closed") => setPopupOpen(status === "open" ? true : false),
        }
    }

    const [calUpdateTrigger, setCaUpdatetrigger] = useState(false);
    const [reload, setReload] = useState(0);
    const [allEntries, setAllEntries] = useState<AccountCalendarEntry[]>([]);

    const saveCalendars = (cals: DAVCalendar[]) => {
        setAllEntries(prev => {
            // Preserve existing visibility state; add new entries visible by default
            const updated = cals.map(calendar => {
                const existing = prev.find(e => e.calendar === calendar || e.calendar.url === calendar.url);
                return {
                    accountEmail: '',
                    accountHost: '',
                    calendar,
                    visibility: existing?.visibility ?? true,
                };
            });
            return updated;
        });
        setCaUpdatetrigger(v => !v);
    };

    const saveAllAccountCalendars = useCallback((results: {accountEmail: string; accountHost: string; accountLabel?: string; calendars: DavCollection[]}[]) => {
        setAllEntries(prev => {
            const updated: AccountCalendarEntry[] = [];
            for (const result of results) {
                for (const calendar of result.calendars) {
                    const existing = prev.find(
                        e => e.calendar.url === calendar.url && e.accountHost === result.accountHost && e.accountEmail === result.accountEmail
                    );
                    updated.push({
                        accountEmail: result.accountEmail,
                        accountHost: result.accountHost,
                        accountLabel: result.accountLabel,
                        calendar,
                        visibility: existing?.visibility ?? true,
                    });
                }
            }
            return updated;
        });
        setCaUpdatetrigger(v => !v);
    }, []);

    const calendarsProps = {
        setCalendars: saveCalendars,
        setAllAccountCalendars: saveAllAccountCalendars,
        setCalendarVisibility: (calendar: DAVCalendar) => {
            setAllEntries(prev =>
                prev.map(item =>
                    item.calendar === calendar
                        ? { ...item, visibility: !item.visibility }
                        : item
                )
            );
            setCaUpdatetrigger(v => !v);
        },
        getCalendars: () => allEntries.map(e => ({ calendar: e.calendar, visibility: e.visibility })),
        getCalendarVisiblity: (calendar: DAVCalendar) => {
            const found = allEntries.find(e => e.calendar === calendar);
            return found?.visibility ?? true;
        },
        getCalendarsGroupedByAccount: () => {
            const groups: Record<string, { accountEmail: string; accountHost: string; accountLabel?: string; entries: AccountCalendarEntry[] }> = {};
            for (const entry of allEntries) {
                const key = `${entry.accountEmail}|${entry.accountHost}`;
                if (!groups[key]) {
                    groups[key] = { accountEmail: entry.accountEmail, accountHost: entry.accountHost, accountLabel: entry.accountLabel, entries: [] };
                }
                groups[key].entries.push(entry);
            }
            return Object.values(groups);
        },
    };

    const updateTriggers = {
        calendars: calUpdateTrigger
    };

    return (
        <PopupContext.Provider value={{ popUps: popUpProps, calendars: calendarsProps, updateTriggers, reload, refresh: () => setReload(n => n + 1) }}>
            {children}
        </PopupContext.Provider>
    );
};

