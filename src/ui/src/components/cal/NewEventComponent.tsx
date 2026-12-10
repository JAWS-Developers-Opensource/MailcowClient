import React from 'react';
import './NewEventComponent.css';
import type { DavCollection as DAVCalendar, EventDraft } from '../../../../electron/core/davTypes';
import { useLanguage } from '../../contexts/LanguageContext';
import DesktopDialog from '../frame/DesktopDialog';
import { localDate, useDavText } from './davUi';

type FlatCalendarEntry = {
    calendar: DAVCalendar;
    accountEmail: string;
    accountHost: string;
    accountLabel?: string;
};

interface NewEventProps {
    newEvent: {
        title: string;
        description: string;
        location: string;
        startDate: string;
        startTime: string;
        endDate: string;
        endTime: string;
        allDay: boolean;
        calendarIndex: number;
        recurrence: '' | NonNullable<EventDraft['recurrence']>;
        attendees: string; alarm: string;
    };
    setNewEvent: (event: NewEventProps['newEvent']) => void;
    handleSaveEvent: () => void;
    closePopup: () => void;
    flatCalendars: FlatCalendarEntry[];
    isEdit?: boolean;
    saving?: boolean;
    onDelete?: () => void;
}

const NewEventComponent: React.FC<NewEventProps> = ({
    newEvent,
    setNewEvent,
    handleSaveEvent,
    closePopup,
    flatCalendars,
    isEdit = false,
    saving = false,
    onDelete,
}) => {
    const { t } = useLanguage();
    const l = useDavText();
    const heading = isEdit ? l('Edit event','Modifica evento','Termin bearbeiten') : t('cal.newEvent');
    return (
        <DesktopDialog label={heading} onCancel={closePopup}>
            <div className="popup-container">
                <div className="popup-header">
                    <h2>{heading}</h2>
                    <button className="cancel-btn" aria-label={t('cal.close')} onClick={closePopup}>✕</button>
                </div>

                <div className="fields">
                    <div className="field">
                        <label htmlFor="dav-title">{t('cal.title')} *</label>
                        <input
                            type="text"
                            id="dav-title" autoFocus required
                            value={newEvent.title}
                            onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                        />
                    </div>

                    <div className="field">
                        <label htmlFor="dav-desc">{t('cal.description')}</label>
                        <textarea
                            id="dav-desc"
                            value={newEvent.description}
                            onChange={(e) => setNewEvent({ ...newEvent, description: e.target.value })}
                        />
                    </div>

                    <div className="field">
                        <label htmlFor="dav-location">{t('cal.location')}</label>
                        <input
                            type="text"
                            id="dav-location"
                            value={newEvent.location}
                            onChange={(e) => setNewEvent({ ...newEvent, location: e.target.value })}
                        />
                    </div>

                    <div className="field">
                        <label htmlFor="dav-collection">{t('cal.calendar')}</label>
                        <select
                            value={newEvent.calendarIndex}
                            id="dav-collection" disabled={isEdit}
                            onChange={(e) => setNewEvent({ ...newEvent, calendarIndex: Number(e.target.value) })}
                        >
                            {flatCalendars.map((entry, idx) => (
                                <option key={`${entry.accountEmail}|${entry.calendar.url}`} value={idx} disabled={!isEdit && !entry.calendar.canCreate}>
                                    {String(entry.calendar.displayName ?? entry.calendar.url)}
                                    {entry.accountEmail ? ` — ${entry.accountEmail}` : ''}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="checkbox-field">
                        <label>
                            <input
                                type="checkbox"
                                checked={newEvent.allDay}
                                onChange={(e) => {
                                    const next = new Date(`${newEvent.startDate}T12:00:00`); next.setDate(next.getDate()+1);
                                    setNewEvent({ ...newEvent, allDay: e.target.checked, endDate:e.target.checked && newEvent.endDate <= newEvent.startDate && Number.isFinite(+next) ? localDate(next) : newEvent.endDate });
                                }}
                            />
                            {t('cal.allDay')}
                        </label>
                    </div>

                    <div className="date-time-all-day">
                        <div className="field">
                            <label htmlFor="dav-start">{t('cal.startDate')} *</label>
                            <input
                                type="date" id="dav-start"
                                value={newEvent.startDate}
                                onChange={(e) => setNewEvent({ ...newEvent, startDate: e.target.value })}
                            />
                        </div>
                        {!newEvent.allDay && (
                            <div className="field">
                                <label htmlFor="dav-start-time">{t('cal.startTime')}</label>
                                <input
                                    type="time" id="dav-start-time"
                                    value={newEvent.startTime}
                                    onChange={(e) => setNewEvent({ ...newEvent, startTime: e.target.value })}
                                />
                            </div>
                        )}
                        <div className="field">
                            <label htmlFor="dav-end">{t('cal.endDate')} {newEvent.allDay ? l('(exclusive)','(esclusa)','(exklusiv)') : '*'}</label>
                            <input
                                type="date" id="dav-end"
                                value={newEvent.endDate}
                                onChange={(e) => setNewEvent({ ...newEvent, endDate: e.target.value })}
                            />
                        </div>
                        {!newEvent.allDay && (
                            <div className="field">
                                <label htmlFor="dav-end-time">{t('cal.endTime')}</label>
                                <input
                                    type="time" id="dav-end-time"
                                    value={newEvent.endTime}
                                    onChange={(e) => setNewEvent({ ...newEvent, endTime: e.target.value })}
                                />
                            </div>
                        )}
                        {!isEdit && <>
                            <div className="field"><label htmlFor="dav-rule">{l('Repeat','Ripeti','Wiederholung')}</label>
                                <select id="dav-rule" value={newEvent.recurrence} onChange={e => setNewEvent({...newEvent,recurrence:e.target.value as NewEventProps['newEvent']['recurrence']})}>
                                    {['','DAILY','WEEKLY','MONTHLY','YEARLY'].map((v,i) => <option key={v} value={v}>{[l('Never','Mai','Nie'),l('Daily','Giornaliera','Täglich'),l('Weekly','Settimanale','Wöchentlich'),l('Monthly','Mensile','Monatlich'),l('Yearly','Annuale','Jährlich')][i]}</option>)}
                                </select></div>
                            <div className="field"><label htmlFor="dav-alarm">{l('Reminder (minutes before)','Promemoria (minuti prima)','Erinnerung (Minuten vorher)')}</label>
                                <input id="dav-alarm" type="number" min={0} max={40320} value={newEvent.alarm} placeholder={l('Account default','Default account','Kontostandard')} onChange={e => setNewEvent({...newEvent,alarm:e.target.value})}/></div>
                            {flatCalendars[newEvent.calendarIndex]?.calendar.scheduling && <div className="field"><label htmlFor="dav-invite">{l('Invite by email (comma-separated)','Invita via email (separati da virgola)','Teilnehmer (durch Kommas getrennt)')}</label>
                                <input id="dav-invite" type="email" multiple value={newEvent.attendees} onChange={e => setNewEvent({...newEvent,attendees:e.target.value})}/></div>}
                        </>}
                    </div>
                </div>

                <div className="footer">
                    <button className="add-event-btn" disabled={saving} onClick={handleSaveEvent}>
                        {t(isEdit ? 'cal.save' : 'cal.create')}
                    </button>
                    {isEdit && onDelete && (
                        <button className="delete-event-btn" disabled={saving} onClick={onDelete}>
                            {t('cal.delete')}
                        </button>
                    )}
                    <button className="cancel-footer-btn" onClick={closePopup}>{t('contacts.cancel')}</button>
                </div>
            </div>
        </DesktopDialog>
    );
};

export default NewEventComponent;

