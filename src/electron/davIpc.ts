import { trustedHandle } from './utils.js';
import { allAccountCalendars, davCalendarRange, davEventAction, makeCalendar } from './calendarService.js';
import { davAddressBooks, davImportCard } from './carddav.js';
import type { DavBridge } from './core/davTypes.js';

export function registerDavHandlers(onMutation: () => void = () => {}) {
    const handlers: DavBridge = {
        davCalendars: allAccountCalendars, davCalendarRange, davAddressBooks,
        davCreateCalendar: async p => { await makeCalendar(p.account, p); onMutation(); },
        davEventAction: async p => { await davEventAction(p); onMutation(); },
        davImportCard,
    };
    trustedHandle('davCalendarRange', handlers.davCalendarRange);
    trustedHandle('davEventAction', handlers.davEventAction);
    trustedHandle('davCalendars', handlers.davCalendars);
    trustedHandle('davCreateCalendar', handlers.davCreateCalendar);
    trustedHandle('davAddressBooks', handlers.davAddressBooks);
    trustedHandle('davImportCard', handlers.davImportCard);
}
