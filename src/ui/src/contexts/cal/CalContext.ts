import { createContext, useContext } from 'react';
import type { DavCollection } from '../../../../electron/core/davTypes';

export type AccountCalendarEntry = {
    accountEmail: string;
    accountHost: string;
    accountLabel?: string;
    calendar: DavCollection;
    visibility: boolean;
};

type PopupContextType = {
    popUps: {
        addEvent: {
            isPopupOpen: boolean;
            popUpState: (status: 'open' | 'closed') => void;
        };
    };
    calendars: {
        setCalendars: (calendars: DavCollection[]) => void;
        setAllAccountCalendars: (results: { accountEmail: string; accountHost: string; accountLabel?: string; calendars: DavCollection[] }[]) => void;
        setCalendarVisibility: (calendar: DavCollection) => void;
        getCalendars: () => { calendar: DavCollection; visibility: boolean }[];
        getCalendarVisiblity: (calendar: DavCollection) => boolean;
        getCalendarsGroupedByAccount: () => { accountEmail: string; accountHost: string; accountLabel?: string; entries: AccountCalendarEntry[] }[];
    };
    updateTriggers: { calendars: boolean };
    reload: number;
    refresh: () => void;
};

export const PopupContext = createContext<PopupContextType | undefined>(undefined);

export const useCalContext = () => {
    const context = useContext(PopupContext);
    if (!context) throw new Error('usePopup must be used within a PopupProvider');
    return context;
};
